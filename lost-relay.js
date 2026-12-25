/* lost-relay.js — encrypted WebSocket relay fallback + hybrid transport for L.O.S.T.
 *
 * WHY: WebRTC needs UDP/NAT traversal. Players on CGNAT, symmetric NAT, VPNs or strict firewalls can't
 * connect without a TURN relay, and the free public TURN everyone used to rely on is gone. This file adds a
 * second path that is plain WebSocket-over-TLS (port 443-ish), which passes almost every network:
 *
 *   player <--wss--> free public MQTT brokers <--wss--> host
 *
 * Everything is AES-GCM encrypted with a key derived from the room code, so the brokers only see ciphertext.
 * No accounts, no keys, no servers of your own, no cost.
 *
 * API mirrors LostNet exactly, so app.js barely changes:
 *   LostHybrid.host(room, handlers)         -> same object shape as LostNet.host
 *   LostHybrid.join(room, name, handlers)   -> same object shape as LostNet.join
 *
 * The host listens on BOTH transports at once. A player tries WebRTC first; if that hasn't connected after
 * ~7 s, the relay starts in parallel and whichever links first wins.
 *
 * Load order: peerjs (optional now) -> app.js (contains LostNet) -> this file -> then app.js's bootstrap uses
 * LostHybrid. See the integration notes in the chat reply.
 */
(function (global) {
  "use strict";

  var RCFG = Object.assign(
    {
      // The host connects to ALL of these; a player connects to all and keeps the first that answers.
      // Verify endpoints on each broker's site occasionally — public brokers change.
      brokers: [
        "wss://broker.emqx.io:8084/mqtt",
        "wss://broker.hivemq.com:8884/mqtt",
        "wss://test.mosquitto.org:8081/",
        "wss://broker.connectmq.com:8084/mqtt",
        "wss://mqtt.eclipseprojects.io:443/mqtt",
      ],
      // Tried in order. mqtt.min.js ships in the repo root so nothing depends on a CDN.
      mqttSrc: [
        "mqtt.min.js",
        "https://cdn.jsdelivr.net/npm/mqtt@5.15.1/dist/mqtt.min.js",
        "https://unpkg.com/mqtt@5.15.1/dist/mqtt.min.js",
      ],
      relayDelayMs: 7000, // how long a player waits on WebRTC before also trying the relay
      heartbeatMs: 4000,
      deadAfterMs: 14000,
      giveUpMs: 60000, // first join: stop trying after this long
      chunkBytes: 24000, // plaintext bytes per MQTT packet
      connectTimeoutMs: 8000,
      debug: false,
    },
    global.LOST_RELAY_CONFIG || {},
  );

  var MAXCHUNKS = 2000;
  var enc = new TextEncoder(),
    dec = new TextDecoder();

  function log() {
    if (RCFG.debug) console.log.apply(console, ["[relay]"].concat([].slice.call(arguments)));
  }
  function rid() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }
  function getClientId() {
    // identical scheme to LostNet so a player keeps one identity across transports
    try {
      var k = "lost_client_id",
        v = sessionStorage.getItem(k);
      if (!v) {
        v = Math.random().toString(36).slice(2) + Date.now().toString(36);
        sessionStorage.setItem(k, v);
      }
      return v;
    } catch (e) {
      return Math.random().toString(36).slice(2) + Date.now().toString(36);
    }
  }
  function cleanCid(s) {
    return String(s || "")
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 64);
  }
  function toB64(buf) {
    var b = new Uint8Array(buf),
      s = "";
    for (var i = 0; i < b.length; i += 0x8000)
      s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(s) {
    var bin = atob(s),
      b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  function hex2(n) {
    return (n < 16 ? "0" : "") + n.toString(16);
  }

  // LostNet's background-safe timer, or a plain one if the relay is loaded on its own
  function every(fn, ms) {
    if (global.LostNet) return global.LostNet.every(fn, ms);
    var t = setInterval(fn, ms);
    return function () {
      clearInterval(t);
    };
  }

  /* ---------- crypto: topic + AES-GCM key derived from the room code ---------- */
  var keyCache = {};
  function roomKeys(room) {
    var r = String(room || "")
      .trim()
      .toLowerCase();
    if (keyCache[r]) return keyCache[r];
    var subtle = global.crypto && global.crypto.subtle;
    if (!subtle)
      return Promise.reject(new Error("Web Crypto is unavailable (page must be served over https)"));
    keyCache[r] = (async function () {
      var th = new Uint8Array(await subtle.digest("SHA-256", enc.encode("lost-relay-topic|" + r)));
      var topic = "lostrpg1/" + Array.from(th.slice(0, 12)).map(hex2).join("");
      var base = await subtle.importKey("raw", enc.encode(r), "PBKDF2", false, ["deriveKey"]);
      var key = await subtle.deriveKey(
        { name: "PBKDF2", salt: enc.encode("lost-relay-key|v1"), iterations: 150000, hash: "SHA-256" },
        base,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
      return { topic: topic, key: key };
    })();
    keyCache[r].catch(function () {
      delete keyCache[r];
    });
    return keyCache[r];
  }

  // Object -> array of encrypted envelopes (one per chunk). `dir` binds a message to its direction.
  async function seal(key, dir, obj) {
    var bytes = enc.encode(JSON.stringify(obj)),
      cb = RCFG.chunkBytes,
      n = Math.max(1, Math.ceil(bytes.length / cb)),
      id = rid(),
      out = [];
    for (var k = 0; k < n; k++) {
      var iv = global.crypto.getRandomValues(new Uint8Array(12));
      var ct = await global.crypto.subtle.encrypt(
        { name: "AES-GCM", iv: iv, additionalData: enc.encode(dir + "|" + id + "|" + k + "|" + n) },
        key,
        bytes.subarray(k * cb, (k + 1) * cb),
      );
      out.push(JSON.stringify({ i: id, k: k, n: n, v: toB64(iv), d: toB64(ct) }));
    }
    return out;
  }

  // Ordered, de-duplicating, reassembling receiver. Forged / wrong-key packets fail GCM and are dropped.
  function Inbox(key, dir, onMsg) {
    this.key = key;
    this.dir = dir;
    this.onMsg = onMsg;
    this.rx = new Map();
    this.seen = new Set();
    this.seenQ = [];
    this.chain = Promise.resolve();
  }
  Inbox.prototype.push = function (env, tag) {
    var self = this;
    this.chain = this.chain
      .then(function () {
        return self._one(env, tag);
      })
      .catch(function (e) {
        log("inbox", e);
      });
  };
  Inbox.prototype._one = async function (env, tag) {
    var o;
    try {
      o = JSON.parse(env);
    } catch (e) {
      return;
    }
    if (
      !o ||
      typeof o.i !== "string" ||
      !Number.isInteger(o.k) ||
      !Number.isInteger(o.n) ||
      o.n < 1 ||
      o.n > MAXCHUNKS ||
      o.k < 0 ||
      o.k >= o.n ||
      typeof o.v !== "string" ||
      typeof o.d !== "string"
    )
      return;
    if (this.seen.has(o.i)) return;
    var ent = this.rx.get(o.i);
    if (ent && ent.parts[o.k]) return;
    var plain;
    try {
      plain = new Uint8Array(
        await global.crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: fromB64(o.v),
            additionalData: enc.encode(this.dir + "|" + o.i + "|" + o.k + "|" + o.n),
          },
          this.key,
          fromB64(o.d),
        ),
      );
    } catch (e) {
      return;
    }
    if (!ent) {
      ent = { parts: new Array(o.n), got: 0, at: Date.now(), n: o.n };
      this.rx.set(o.i, ent);
    }
    if (ent.n !== o.n || ent.parts[o.k]) return;
    ent.parts[o.k] = plain;
    ent.got++;
    var now = Date.now();
    this.rx.forEach(function (e, id, m) {
      if (now - e.at > 60000) m.delete(id);
    });
    if (ent.got !== ent.n) return;
    this.rx.delete(o.i);
    this.seen.add(o.i);
    this.seenQ.push(o.i);
    if (this.seenQ.length > 3000) this.seen.delete(this.seenQ.shift());
    var total = 0,
      i;
    for (i = 0; i < ent.parts.length; i++) total += ent.parts[i].length;
    var all = new Uint8Array(total),
      off = 0;
    for (i = 0; i < ent.parts.length; i++) {
      all.set(ent.parts[i], off);
      off += ent.parts[i].length;
    }
    var obj;
    try {
      obj = JSON.parse(dec.decode(all));
    } catch (e) {
      return;
    }
    this.onMsg(obj, tag);
  };

  /* ---------- MQTT library loader (local vendor file first, CDNs as fallback) ---------- */
  var mqttP = null;
  function loadMqtt() {
    if (global.mqtt && global.mqtt.connect) return Promise.resolve(global.mqtt);
    if (mqttP) return mqttP;
    var srcs = [].concat(RCFG.mqttSrc);
    mqttP = new Promise(function (resolve, reject) {
      (function next() {
        var src = srcs.shift();
        if (!src) {
          mqttP = null;
          reject(new Error("could not load the MQTT library"));
          return;
        }
        var s = document.createElement("script");
        s.src = src;
        s.async = true;
        s.onload = function () {
          if (global.mqtt && global.mqtt.connect) resolve(global.mqtt);
          else next();
        };
        s.onerror = function () {
          s.remove();
          next();
        };
        document.head.appendChild(s);
      })();
    });
    return mqttP;
  }

  function openBroker(url, topics, hdl) {
    var b = { url: url, up: false, ended: false, idx: -1 };
    var c = (b.c = global.mqtt.connect(url, {
      clientId: "lost_" + rid() + rid(),
      clean: true,
      keepalive: 30,
      reconnectPeriod: 2500,
      connectTimeout: RCFG.connectTimeoutMs,
      resubscribe: false,
      protocolVersion: 4,
    }));
    c.on("connect", function () {
      if (b.ended) return;
      c.subscribe(topics, { qos: 1 }, function (err) {
        if (err || b.ended) return;
        if (!b.up) {
          b.up = true;
          hdl.onUp(b);
        }
      });
    });
    c.on("message", function (topic, payload) {
      if (!b.ended) hdl.onMsg(b, topic, payload.toString());
    });
    c.on("close", function () {
      if (b.up) {
        b.up = false;
        if (hdl.onDown) hdl.onDown(b);
      }
    });
    c.on("error", function (e) {
      log(url, "error", e && e.message);
    });
    b.pub = function (topic, str, qos) {
      if (!b.up || b.ended) return;
      try {
        c.publish(topic, str, { qos: qos == null ? 1 : qos });
      } catch (e) {}
    };
    b.end = function () {
      b.ended = true;
      b.up = false;
      try {
        c.end(true);
      } catch (e) {}
    };
    return b;
  }

  /* ---------- RELAY HOST ---------- */
  function relayHost(room, h) {
    h = h || {};
    var closed = false,
      keys = null,
      T = null,
      inbox = null,
      brokers = [],
      clients = new Map(),
      chain = Promise.resolve(),
      stopHb = null,
      readyFired = false;
    function say(m, l) {
      if (h.onStatus) h.onStatus(m, l || "info");
    }
    function upCount() {
      return brokers.filter(function (b) {
        return b.up;
      }).length;
    }
    function targets() {
      // every live broker; receivers drop duplicates by message id
      return brokers.filter(function (x) {
        return x.up;
      });
    }
    function publish(topic, obj, prefer, qos) {
      if (!keys) return;
      chain = chain
        .then(function () {
          return seal(keys.key, "c", obj);
        })
        .then(function (envs) {
          var ts = targets();
          envs.forEach(function (env) {
            ts.forEach(function (b) {
              b.pub(topic, env, qos);
            });
          });
        })
        .catch(log);
    }
    function out(cid, obj, prefer, qos) {
      publish(T + "/c/" + cid, obj, prefer, qos);
    }

    function onLogical(m, tag) {
      if (closed || !m || typeof m !== "object") return;
      var cid = cleanCid(m.c);
      if (!cid) return;
      var now = Date.now(),
        e = clients.get(cid);
      if (m.__n === "hello") {
        var nonce = String(m.nonce || ""),
          name = String(m.name || "").slice(0, 32);
        if (e && e.nonce === nonce) {
          e.last = now;
          e.broker = tag.b;
          out(cid, { __n: "welcome", nonce: nonce }, tag.b);
          return;
        }
        clients.set(cid, { name: name, nonce: nonce, last: now, broker: tag.b });
        out(cid, { __n: "welcome", nonce: nonce }, tag.b);
        if (h.onPeerJoin) h.onPeerJoin(cid, name, !!e);
        return;
      }
      if (!e) {
        out(cid, { __n: "rehello" }, tag.b); // host restarted / forgot this client
        return;
      }
      e.last = now;
      e.broker = tag.b;
      if (m.__n === "rtc") {
        if (h.onSignal) h.onSignal(cid, m.sdp);
      } else if (m.__n === "ping") out(cid, { __n: "pong", t: m.t }, tag.b, 0);
      else if (m.__n === "m") {
        if (h.onMessage) h.onMessage(cid, m.d);
      } else if (m.__n === "bye") {
        clients.delete(cid);
        if (h.onPeerLeave) h.onPeerLeave(cid, "bye");
      }
    }

    (async function () {
      try {
        await loadMqtt();
        keys = await roomKeys(room);
      } catch (e) {
        say("Relay unavailable: " + e.message, "warn");
        if (h.onError) h.onError("Relay unavailable: " + e.message, false);
        return;
      }
      if (closed) return;
      T = keys.topic;
      inbox = new Inbox(keys.key, "h", onLogical);
      say("Opening relay…");
      brokers = RCFG.brokers.map(function (url, i) {
        var b = openBroker(url, [T + "/h"], {
          onUp: function () {
            if (!readyFired) {
              readyFired = true;
              if (h.onReady) h.onReady(T);
            }
            say("Relay online (" + upCount() + "/" + brokers.length + " brokers)", "ok");
          },
          onDown: function () {
            if (!upCount()) say("Relay offline, reconnecting…", "warn");
          },
          onMsg: function (bk, topic, str) {
            inbox.push(str, { b: bk.idx, topic: topic });
          },
        });
        b.idx = i;
        return b;
      });
      stopHb = every(function (slept) {
        var now = Date.now();
        clients.forEach(function (e, cid) {
          if (slept) e.last = now; // the host was asleep, give everyone a fresh window
          if (now - e.last > RCFG.deadAfterMs) {
            clients.delete(cid);
            if (h.onPeerLeave) h.onPeerLeave(cid, "timeout");
          }
        });
      }, RCFG.heartbeatMs);
    })();

    function send(cid, msg) {
      var e = clients.get(cid);
      if (e && T) out(cid, { __n: "m", d: msg }, e.broker);
    }
    return {
      clients: function () {
        var a = [];
        clients.forEach(function (e, k) {
          a.push({ id: k, name: e.name, rttMs: null });
        });
        return a;
      },
      send: send,
      signal: function (cid, sdp) {
        out(cid, { __n: "rtc", sdp: sdp });
      },
      broadcast: function (msg, exceptId) {
        if (!T) return;
        if (!exceptId) publish(T + "/b", { __n: "m", d: msg }, -1);
        else
          clients.forEach(function (e, cid) {
            if (cid !== exceptId) send(cid, msg);
          });
      },
      kick: function (cid) {
        var e = clients.get(cid);
        if (!e || !T) return;
        out(cid, { __n: "kick" }, e.broker);
        clients.delete(cid);
        if (h.onPeerLeave) h.onPeerLeave(cid, "kicked");
      },
      pathInfo: function () {
        return Promise.resolve({ path: "relay", rttMs: null });
      },
      has: function (cid) {
        return clients.has(cid);
      },
      close: function () {
        closed = true;
        if (stopHb) stopHb();
        var bs = brokers;
        setTimeout(function () {
          bs.forEach(function (b) {
            b.end();
          });
        }, 300);
        clients.clear();
      },
    };
  }

  /* ---------- RELAY JOIN ---------- */
  function relayJoin(room, name, h) {
    h = h || {};
    var cid = cleanCid(getClientId()) || rid(),
      closed = false,
      keys = null,
      T = null,
      inbox = null,
      brokers = [],
      linked = false,
      everOpen = false,
      nonce = rid(),
      lastSeen = 0,
      lastHello = 0,
      lastPing = 0,
      downSince = 0,
      rtt = null,
      chain = Promise.resolve(),
      raceTimer = null,
      startedAt = Date.now();
    function say(m, l) {
      if (h.onStatus) h.onStatus(m, l || "info");
    }

    function toHost(obj, qos) {
      if (!anyUp() || !keys) return false;
      obj.c = cid;
      var bs = brokers.slice(); // leave() empties the list before the goodbye is sent
      chain = chain
        .then(function () {
          return seal(keys.key, "h", obj);
        })
        .then(function (envs) {
          envs.forEach(function (env) {
            bs.forEach(function (b) {
              b.pub(T + "/h", env, qos);
            });
          });
        })
        .catch(log);
      return true;
    }
    function sendHello() {
      lastHello = Date.now();
      toHost({ __n: "hello", name: name, nonce: nonce, v: 1 }, 1);
    }
    function teardown() {
      brokers.forEach(function (b) {
        b.end();
      });
      brokers = [];
    }
    function anyUp() {
      return brokers.some(function (b) {
        return b.up;
      });
    }
    function becomeLinked() {
      var re = everOpen;
      everOpen = true;
      linked = true;
      lastSeen = Date.now();
      lastPing = 0;
      say("Connected (relay)", "ok");
      if (h.onOpen) h.onOpen({ reconnect: re });
    }
    function relink(reason) {
      if (linked) {
        linked = false;
        if (h.onClose) h.onClose(reason);
      }
      nonce = rid();
      lastHello = 0;
    }
    function fullRestart(reason) {
      relink(reason);
      if (closed) return;
      clearTimeout(raceTimer);
      raceTimer = setTimeout(race, 300);
    }

    function onLogical(m, tag) {
      if (closed || !m || typeof m !== "object") return;
      if (linked) lastSeen = Date.now();
      switch (m.__n) {
        case "welcome":
          if (!linked && m.nonce === nonce) becomeLinked();
          return;
        case "pong":
          if (typeof m.t === "number") rtt = Date.now() - m.t;
          return;
        case "rehello":
          if (linked) relink("rehello");
          else lastHello = 0;
          return;
        case "rtc":
          if (h.onSignal) h.onSignal(m.sdp);
          return;
        case "kick":
          relink("kicked");
          return;
        case "m":
          // A host message on our private topic proves the link even if the 'welcome' control was lost.
          if (!linked) {
            if (tag.topic !== T + "/c/" + cid) return;
            becomeLinked();
          }
          if (h.onMessage) h.onMessage(m.d);
          return;
      }
    }

    function race() {
      if (closed || !keys) return;
      teardown();
      linked = false;
      nonce = rid();
      lastHello = 0;
      say((everOpen ? "Reconnecting" : "Connecting") + " via relay…");
      var topics = [T + "/c/" + cid, T + "/b"];
      brokers = RCFG.brokers.map(function (url, i) {
        var b = openBroker(url, topics, {
          onUp: function () {
            if (closed) return;
            downSince = 0;
            if (!linked) sendHello();
          },
          onMsg: function (bk, topic, str) {
            inbox.push(str, { b: bk.idx, topic: topic });
          },
        });
        b.idx = i;
        return b;
      });
    }

    var stopTick = every(function (slept) {
      if (closed) return;
      var now = Date.now();
      if (slept) lastSeen = now;
      if (!everOpen && !h.persist && now - startedAt > RCFG.giveUpMs) {
        leave();
        if (h.onError)
          h.onError(
            "Could not reach the host through the relay. Check the room code and that the host's session is open.",
            true,
          );
        return;
      }
      if (brokers.length && !anyUp()) {
        if (!downSince) downSince = now;
        if (now - downSince > 8000) fullRestart("relay-down");
        return;
      }
      if (!anyUp()) return;
      downSince = 0;
      if (!linked) {
        if (now - lastHello > 2500) sendHello();
        return;
      }
      if (now - lastSeen > RCFG.deadAfterMs) {
        fullRestart("timeout");
        return;
      }
      if (now - lastPing > RCFG.heartbeatMs) {
        lastPing = now;
        toHost({ __n: "ping", t: now }, 0);
      }
    }, 1000);

    function onlineWake() {
      if (!closed && !linked && !anyUp()) race();
    }
    if (typeof global.addEventListener === "function") global.addEventListener("online", onlineWake);

    (async function () {
      try {
        await loadMqtt();
        keys = await roomKeys(room);
      } catch (e) {
        leave();
        if (h.onError) h.onError("Relay unavailable: " + e.message, true);
        return;
      }
      if (closed) return;
      T = keys.topic;
      inbox = new Inbox(keys.key, "c", onLogical);
      race();
    })();

    function leave() {
      if (closed) return;
      if (linked) toHost({ __n: "bye" }, 1);
      closed = true;
      stopTick();
      clearTimeout(raceTimer);
      if (typeof global.removeEventListener === "function")
        global.removeEventListener("online", onlineWake);
      var bs = brokers;
      brokers = [];
      setTimeout(function () {
        bs.forEach(function (b) {
          b.end();
        });
      }, 500);
    }
    return {
      send: function (msg) {
        return linked ? toHost({ __n: "m", d: msg }, 1) : false;
      },
      signal: function (sdp) {
        toHost({ __n: "rtc", sdp: sdp }, 1);
      },
      connected: function () {
        return linked;
      },
      pathInfo: function () {
        return Promise.resolve(linked ? { path: "relay", rttMs: rtt } : null);
      },
      leave: leave,
    };
  }

  /* ---------- DIRECT LINK introduced over the relay ---------- */
  // Looks enough like a PeerJS DataConnection for LostNet.Link to drive it.
  function directConn(pc, dc) {
    var on = {};
    function fire(e, a) {
      if (on[e]) on[e](a);
    }
    dc.onmessage = function (ev) {
      var d;
      try {
        d = JSON.parse(ev.data);
      } catch (e) {
        return;
      }
      fire("data", d);
    };
    dc.onclose = function () {
      fire("close");
    };
    pc.onconnectionstatechange = function () {
      if (pc.connectionState === "failed") fire("close");
    };
    return {
      peerConnection: pc,
      dataChannel: dc,
      get open() {
        return dc.readyState === "open";
      },
      on: function (e, f) {
        on[e] = f;
      },
      send: function (o) {
        dc.send(JSON.stringify(o));
      },
      close: function () {
        try {
          dc.close();
          pc.close();
        } catch (e) {}
      },
    };
  }
  async function newPc() {
    return new global.RTCPeerConnection({ iceServers: await global.LostNet.loadIce() });
  }
  // All ICE candidates go inside one offer/answer, so the relay is needed only twice.
  async function describe(pc, desc) {
    await pc.setLocalDescription(desc);
    for (var i = 0; i < 30 && pc.iceGatheringState !== "complete"; i++)
      await new Promise(function (r) {
        setTimeout(r, 100);
      });
    return { type: pc.localDescription.type, sdp: pc.localDescription.sdp };
  }

  /* ---------- HYBRID HOST: WebRTC + relay at the same time ---------- */
  function hybridHost(room, h) {
    h = h || {};
    var owner = new Map(), // cid -> "rtc" | "relay" (whichever transport the client most recently joined on)
      rtc = null,
      relay = null,
      readyFired = false,
      closed = false;
    var haveRtc = typeof global.Peer !== "undefined" && !!global.LostNet;

    function handlers(tag) {
      return {
        onStatus: function (t, l) {
          if (h.onStatus) h.onStatus((tag === "relay" ? "[relay] " : "") + t, l);
        },
        onReady: function (id) {
          if (readyFired) return;
          readyFired = true;
          if (h.onReady) h.onReady(id);
        },
        onPeerJoin: function (cid, nm, re) {
          var prev = owner.get(cid),
            other = tag === "rtc" ? relay : rtc;
          owner.set(cid, tag);
          // Moving relay -> direct: the player leaves the relay itself. A kick would race the switch.
          if (prev && prev !== tag && other && tag !== "rtc") {
            try {
              other.kick(cid); // its leave event is suppressed because owner already moved
            } catch (e) {}
          }
          if (h.onPeerJoin) h.onPeerJoin(cid, nm, !!re || (!!prev && prev !== tag));
        },
        onPeerLeave: function (cid, r) {
          if (owner.get(cid) !== tag) return;
          owner.delete(cid);
          if (h.onPeerLeave) h.onPeerLeave(cid, r);
        },
        onMessage: function (cid, m) {
          if (owner.get(cid) === tag && h.onMessage) h.onMessage(cid, m);
        },
        onError: function (text, fatal) {
          if (h.onError) h.onError(text, fatal);
        },
        onSignal: answerDirect,
      };
    }
    async function answerDirect(cid, offer) {
      if (!rtc || !global.RTCPeerConnection || !offer || offer.type !== "offer") return;
      try {
        var pc = await newPc(),
          opened = false;
        pc.ondatachannel = function (ev) {
          opened = true;
          rtc.accept(directConn(pc, ev.channel));
        };
        await pc.setRemoteDescription(offer);
        relay.signal(cid, await describe(pc, await pc.createAnswer()));
        setTimeout(function () {
          if (!opened) pc.close();
        }, 25000);
      } catch (e) {
        log("direct answer failed", e);
      }
    }
    if (haveRtc) rtc = global.LostNet.host(room, handlers("rtc"));
    relay = relayHost(room, handlers("relay"));

    function route(cid) {
      return owner.get(cid) === "relay" ? relay : rtc || relay;
    }
    return {
      id: rtc && rtc.id,
      clients: function () {
        return (rtc ? rtc.clients() : []).concat(relay.clients());
      },
      send: function (cid, msg) {
        var t = route(cid);
        if (t) t.send(cid, msg);
      },
      broadcast: function (msg, exceptId) {
        if (rtc) rtc.broadcast(msg, exceptId);
        relay.broadcast(msg, exceptId);
      },
      kick: function (cid) {
        var t = route(cid);
        if (t) t.kick(cid);
      },
      pathInfo: function (cid) {
        var t = route(cid);
        return t ? t.pathInfo(cid) : Promise.resolve(null);
      },
      close: function () {
        if (closed) return;
        closed = true;
        try {
          if (rtc) rtc.close();
        } catch (e) {}
        try {
          relay.close();
        } catch (e) {}
        owner.clear();
      },
    };
  }

  /* ---------- HYBRID JOIN: WebRTC first, relay joins the race after a delay ---------- */
  function hybridJoin(room, name, h) {
    h = h || {};
    var closed = false,
      active = null, // "rtc" | "relay" | "direct" | null
      direct = null,
      pending = null,
      upTimer = null,
      upTries = 0,
      rtc = null,
      relay = null,
      dead = { rtc: false, relay: false },
      everOpen = false,
      relayTimer = null,
      lastStatus = "";
    var haveRtc = typeof global.Peer !== "undefined" && !!global.LostNet;

    function say(t, l) {
      if (h.onStatus) h.onStatus(t, l);
    }
    function stop(tag) {
      var x = tag === "rtc" ? rtc : relay;
      if (tag === "rtc") rtc = null;
      else relay = null;
      try {
        if (x) x.leave();
      } catch (e) {}
    }
    function startRtc() {
      if (closed || rtc || dead.rtc || !haveRtc) return;
      rtc = global.LostNet.join(room, name, wrap("rtc"));
    }
    function startRelay() {
      if (closed || relay || dead.relay) return;
      say("Direct connection is slow, trying relay…", "warn");
      var handlers = wrap("relay");
      handlers.persist = everOpen; // after a first join, never give up
      handlers.onSignal = function (answer) {
        if (pending && answer && answer.type === "answer" && !pending.remoteDescription)
          pending.setRemoteDescription(answer).catch(log);
      };
      relay = relayJoin(room, name, handlers);
    }
    function scheduleUpgrade(ms) {
      clearTimeout(upTimer);
      upTimer = setTimeout(upgrade, ms);
    }
    // While relayed, use the relay to set up a direct link, then drop the relay.
    async function upgrade() {
      if (closed || active !== "relay" || !global.RTCPeerConnection || !haveRtc) return;
      scheduleUpgrade(upTries++ < 2 ? 30000 : 120000); // retry if this one fails
      try {
        if (pending) pending.close();
        var pc = (pending = await newPc()),
          conn = directConn(pc, pc.createDataChannel("lost")),
          link = null;
        var commit = function () {
          if (closed || pending !== pc) return;
          pending = null;
          direct = link;
          active = "direct";
          clearTimeout(upTimer);
          clearTimeout(relayTimer);
          stop("rtc");
          stop("relay");
          say("Connected (direct), relay no longer needed", "ok");
          if (h.onOpen) h.onOpen({ reconnect: true, transport: "rtc" });
        };
        conn.dataChannel.onopen = function () {
          link = new global.LostNet.Link(conn, {
            onControl: function (d) {
              if (d.__n === "welcome") commit();
            },
            onMessage: function (m) {
              if (direct === link && h.onMessage) h.onMessage(m);
            },
            onEnd: function (r) {
              if (closed || direct !== link) return;
              direct = null;
              active = null;
              upTries = 0;
              if (h.onClose) h.onClose(r);
              startRelay();
              relayTimer = setTimeout(startRtc, 2500);
            },
          });
          link._raw({ __n: "hello", clientId: getClientId(), name: name, v: 1 });
        };
        var offer = await describe(pc, await pc.createOffer());
        if (relay && pending === pc) relay.signal(offer);
      } catch (e) {
        log("upgrade failed", e);
      }
    }
    function current() {
      return active === "direct" ? direct : active === "rtc" ? rtc : active === "relay" ? relay : null;
    }
    function wrap(tag) {
      var other = tag === "rtc" ? "relay" : "rtc";
      return {
        onStatus: function (t, l) {
          if (!active || active === tag) say((tag === "relay" ? "[relay] " : "") + t, l);
        },
        onOpen: function () {
          if (closed) return;
          if (active && active !== tag) {
            stop(tag);
            return;
          }
          var re = everOpen;
          everOpen = true;
          active = tag;
          clearTimeout(relayTimer);
          stop(other); // loser leaves
          if (h.onOpen) h.onOpen({ reconnect: re, transport: tag });
          if (tag === "relay") scheduleUpgrade(1000);
        },
        onClose: function (r) {
          if (active !== tag) return;
          active = null;
          if (h.onClose) h.onClose(r);
          // The transport that dropped keeps reconnecting by itself; also bring the other one in.
          clearTimeout(relayTimer);
          if (tag === "rtc") relayTimer = setTimeout(startRelay, 2500);
          else if (haveRtc) relayTimer = setTimeout(startRtc, 2500);
        },
        onMessage: function (m) {
          if (active === tag && h.onMessage) h.onMessage(m);
        },
        onError: function (text, fatal) {
          if (closed) return;
          if (!fatal) {
            if (!active) say(text, "warn");
            return;
          }
          dead[tag] = true;
          if (tag === "rtc") rtc = null;
          else relay = null;
          if (active) return;
          if (tag === "rtc" && !relay && !dead.relay) {
            startRelay();
            return;
          }
          if ((other === "rtc" && rtc) || (other === "relay" && relay)) return; // other still trying
          closeAll();
          if (h.onError)
            h.onError(
              "Could not reach the host (direct or relay). Check the room code and that the host's session is open.",
              true,
            );
        },
      };
    }
    function closeAll() {
      closed = true;
      clearTimeout(relayTimer);
      clearTimeout(upTimer);
      if (pending) pending.close();
      if (direct) direct.close();
      stop("rtc");
      stop("relay");
      active = null;
    }

    if (haveRtc) {
      startRtc();
      relayTimer = setTimeout(startRelay, RCFG.relayDelayMs);
    } else startRelay();

    return {
      send: function (msg) {
        var t = current();
        if (!t) return false;
        if (t !== direct) return t.send(msg);
        t.send(msg);
        return true;
      },
      connected: function () {
        return !!active;
      },
      pathInfo: function () {
        var t = current();
        return t && t.pathInfo ? t.pathInfo() : Promise.resolve(null);
      },
      leave: closeAll,
    };
  }

  global.LostRelay = { host: relayHost, join: relayJoin, config: RCFG };
  global.LostHybrid = { host: hybridHost, join: hybridJoin, config: RCFG };
})(typeof window !== "undefined" ? window : globalThis);
