/* modes.js — the mode core. Loads in <head>, right after nightway/nwstore.js and before everything else.

   One small module owns: which mode is active, what that mode is allowed to show (feature flags),
   which assets it needs (loaded only when that mode is picked), and the shell paint (body classes,
   header title, labels). Rules live elsewhere: nightway/nightway.js (+ deltatwist.js) are rule adapters.

   Feature gating is data-driven. <html data-has="…"> lists the features of the active mode and any
   element marked data-needs="feature" is hidden by modes.css when the mode lacks that feature.
   No scattered `if (mode)` in markup. */
const Mode = (() => {
  "use strict";
  const KEY = "lost_mode", CK = "nw_crt";
  const NWCSS = ["nightway/nightway-base.css", "nightway/nightway.css"];
  const FONT_CINZEL = "https://fonts.googleapis.com/css2?family=Cinzel:wght@600;800&display=swap";

  const CFG = {
    lost: {
      id: "lost", name: "LOST", title: "◉ L.O.S.T.", lang: "en", resource: "SAN",
      vitals: [["hp", "HP"], ["shield", "SHIELD"], ["san", "SAN"]],
      leave: "Return to the start screen to switch mode? (Your current session ends; each mode keeps its own saved data.)",
      has: ["status", "shield", "loot", "weapons", "regen", "resource", "mirror", "lostImport"],
    },
    nightway: {
      id: "nightway", name: "NIGHTWAY", title: "☾ NIGHTWAY", lang: "pt-BR", resource: "STA",
      vitals: [["hp", "HP"], ["san", "STA"]],
      leave: "Voltar à tela inicial para trocar o modo? (sua sessão atual será encerrada; os dados de cada modo ficam salvos)",
      has: ["resource", "charIO", "crt"],
    },
    deltatwist: {
      id: "deltatwist", name: "DELTATWIST", title: "◆ DELTATWIST", lang: "en", resource: "",
      vitals: [["hp", "HP"]],
      leave: "Return to the start screen to switch mode? (Your current session ends; each mode keeps its own saved data.)",
      has: ["charIO", "tp"],
    },
  };

  /* Assets per mode. `at` is the <link> that the stylesheet must sit BEFORE so the cascade order is the
     same whether it was written at load time or injected later (when a player follows a host's mode). */
  const ASSETS = {
    nightway: {
      css: [{ href: NWCSS[0], at: "responsive.css" }, { href: NWCSS[1], at: "responsive.css" }, { href: FONT_CINZEL, at: "responsive.css" }],
      js: ["nightway/nightway.js"],
    },
    deltatwist: {
      css: [{ href: NWCSS[0], at: "responsive.css" }, { href: NWCSS[1], at: "responsive.css" }, { href: "deltatwist.css", at: "ux.css" }],
      js: ["nightway/nightway.js", "deltatwist.js"],
    },
  };
  const done = new Set();                       // asset URLs already on the page
  const norm = (m) => (CFG[m] ? m : "lost");
  const saved = () => { try { return norm(localStorage.getItem(KEY)); } catch (e) { return "lost"; } };
  let id = saved(), crt = "on", booted = false;
  try { const v = localStorage.getItem(CK); crt = ({ "1": "on", "0": "off" })[v] || (["on", "warp", "off"].includes(v) ? v : "on"); } catch (e) {}
  const CRTS = ["on", "warp", "off"];
  const hooks = [];                              // fn() run after every paint (mode-local presentation)
  const cfg = () => CFG[id];
  const on = () => id !== "lost";
  const has = (f) => cfg().has.includes(f);

  const need = (m) => {
    const a = ASSETS[m];
    return a ? { css: a.css.filter((x) => !done.has(x.href)), js: a.js.filter((x) => !done.has(x)) } : { css: [], js: [] };
  };
  const ready = (m) => { const n = need(norm(m)); return !n.css.length && !n.js.length; };

  /* ---- load-time (synchronous, parser-blocking: identical behaviour to the old static tags) ---- */
  function writeCss(slot) {                      // slot "a": before responsive.css · slot "b": before ux.css
    const m = ASSETS[id]; if (!m) return;
    m.css.forEach((x) => {
      if ((slot === "a") === (x.at === "responsive.css") && !done.has(x.href)) {
        done.add(x.href);
        document.write(`<link rel="stylesheet" href="${x.href}">`);
      }
    });
  }
  function writeScripts() {
    const m = ASSETS[id]; if (!m) return;
    m.js.forEach((src) => { if (!done.has(src)) { done.add(src); document.write(`<script src="${src}"><\/script>`); } });
  }

  /* ---- run-time (a player follows the host's mode): fetch only what is missing, then resolve ---- */
  const pending = {};
  function ensure(m) {
    m = norm(m);
    if (ready(m)) return Promise.resolve(m);
    if (pending[m]) return pending[m];
    const n = need(m);
    const css = n.css.map((x) => new Promise((ok, bad) => {
      done.add(x.href);
      const l = document.createElement("link");
      l.rel = "stylesheet"; l.href = x.href; l.onload = ok; l.onerror = () => { done.delete(x.href); bad(new Error("css " + x.href)); };
      const anchor = document.querySelector(`link[href="${x.at}"]`);
      anchor ? anchor.before(l) : document.head.append(l);
      // The web font is cosmetic (it has a fallback): a blocked or slow Google Fonts must not abort the join.
      if (x.href === FONT_CINZEL) ok();
    }));
    const js = n.js.reduce((p, src) => p.then(() => new Promise((ok, bad) => {
      done.add(src);
      const s = document.createElement("script");
      s.src = src; s.async = false; s.onload = ok; s.onerror = () => { done.delete(src); bad(new Error("js " + src)); };
      document.head.append(s);
    })), Promise.resolve());
    return (pending[m] = Promise.all([...css, js]).then(() => m).finally(() => { delete pending[m]; }));
  }

  /* ---- paint: everything the shell shows per mode ---- */
  const $ = (s) => document.querySelector(s);
  function paint() {
    const c = cfg(), root = document.documentElement, b = document.body;
    root.dataset.mode = id;
    root.dataset.has = c.has.join(" ");
    root.lang = c.lang;
    if (!b) return;
    b.classList.toggle("nw", on());
    b.classList.toggle("dt", id === "deltatwist");
    b.classList.toggle("nw-crt", id === "nightway" && crt !== "off");
    b.classList.toggle("nw-warp", id === "nightway" && crt === "warp");
    document.title = id === "lost" ? "L.O.S.T." : c.name;
    const h1 = $("h1"); if (h1 && h1.textContent !== c.title) h1.textContent = c.title;
    const mb = $("#nwbtn"); if (mb) mb.textContent = "⚙ MODE: " + c.name;
    const cb = $("#nwcrtbtn"); if (cb) cb.textContent = "CRT: " + crt.toUpperCase();
    document.querySelectorAll("[data-m]").forEach((x) => x.classList.toggle("on", x.dataset.m === id));
    // the one resource bar (SAN in LOST, STA in NIGHTWAY, none in DELTATWIST) is labelled from config
    if (c.resource) { // (DELTATWIST has no second bar: those controls are gated off by data-needs="resource")
      document.querySelectorAll('[data-a="max"][data-k="san"]').forEach((x) => { x.textContent = "MAX " + c.resource; });
      document.querySelectorAll('[data-a="zero"][data-k="san"]').forEach((x) => { x.textContent = "ZERO " + c.resource; });
      const ds = $("#ds"); if (ds) ds.placeholder = c.resource + " Drain";
    }
    hooks.forEach((f) => { try { f(); } catch (e) { console.warn(e); } });
  }

  function bootRules() {                         // rule adapters register their actions once
    if (!booted && typeof NW !== "undefined" && NW.boot) { booted = true; NW.boot(); }
  }
  function setMode(m, silent, persist) {
    m = norm(m);
    if (!ready(m)) return ensure(m).then(() => setMode(m, silent, persist));
    id = m;
    if (persist) try { localStorage.setItem(KEY, id); } catch (e) {}
    paint(); bootRules();
    if (!silent && typeof C !== "undefined") { C.forEach(mth); render(); }
  }
  /* back at the start screen: return to the mode that was picked there */
  function restore() {
    const s = saved();
    if (id === s) return;
    const r = setMode(s, true), fin = () => { lostResetSessionMemory(); render(); };
    r && r.then ? r.then(fin) : fin();
  }
  function checkImport(p) {
    const m = Array.isArray(p) ? "lost" : norm(p && p.mode);
    if (m !== id) throw new Error(`This save is a ${CFG[m].name} session. Pick ${CFG[m].name} on the start screen first.`);
  }
  function boot() {
    XP.nwmode = () => { if (confirm(cfg().leave)) lostLeave(); };
    XP.nwcrt = () => { crt = CRTS[(CRTS.indexOf(crt) + 1) % 3]; try { localStorage.setItem(CK, crt); } catch (e) {} paint(); };
    XP.nwpick = (t) => { const m = norm(t.dataset.m); if (m === saved()) return; try { localStorage.setItem(KEY, m); } catch (e) {} location.reload(); };
    paint(); bootRules();
    if (on()) { C.forEach(mth); render(); }
  }

  // assets of the mode this page was loaded in are written synchronously by the loader calls in index.html
  return {
    get id() { return id; }, get cfg() { return cfg(); }, get crt() { return crt; },
    on, has, norm, saved, ready, ensure, setMode, restore, checkImport, boot, paint, hooks, writeCss, writeScripts, names: Object.keys(CFG),
  };
})();
