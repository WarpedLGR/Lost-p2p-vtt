/* Host-only quick controls, docked above the QUICK dock (desktop with mouse only, all modes).
   Buttons reuse the app's data-a actions, so battle and damage logic stays in app.js. */
var gmDock = (function () {
  "use strict";
  const KEY = "lost_gm_dock";
  const wide = matchMedia("(min-width:1870px)"); // room beside the 1480px page
  let pref = null;
  try { pref = localStorage.getItem(KEY); } catch (e) {}

  const style = document.createElement("style");
  style.textContent = `
    #gm-dock,#gm-toggle{display:none}
    @media (min-width:1000px) and (hover:hover) and (pointer:fine){
      #gm-toggle.gm-host{display:block;position:fixed;right:14px;bottom:84px;width:196px;z-index:71}
      #gm-dock.gm-host.open{display:grid;gap:8px;align-content:start;position:fixed;right:14px;bottom:128px;width:196px;
        max-height:calc(100vh - 190px);overflow:auto;box-sizing:border-box;padding:8px;z-index:70;
        background:#120a1a;border:2px solid var(--b);border-radius:10px;box-shadow:0 6px 24px #000c}
      body.nw #gm-dock.gm-host.open{background:#101010}
      body.dt #gm-dock.gm-host.open{background:#000;border-color:var(--yl)}
      body.gm-open #T{right:222px}
      body.dt.gm-open #dt-tp{right:222px}
    }
    #gm-dock .b,#gm-toggle{justify-content:center;text-align:center}
    #gm-dock select,#gm-dock input{width:100%;min-width:0;box-sizing:border-box;margin:0}
    #gm-dock .gm-2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px}
    #gm-dock .gm-1{display:grid;gap:6px}
    #gm-dock b{font-size:11px;letter-spacing:1px}
    #gm-status{overflow-wrap:anywhere}
  `;
  document.head.append(style);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.id = "gm-toggle";
  toggle.className = "b am";
  const box = document.createElement("aside");
  box.id = "gm-dock";
  box.setAttribute("aria-label", "Host quick controls");
  box.innerHTML = `<b>FIGHT</b><div id="gm-status" class="mt" aria-live="polite"></div><div id="gm-fight" class="gm-1"></div>
    <b>QUICK DAMAGE</b><select id="gm-who" aria-label="Target"></select>
    <div class="gm-2"><input id="gm-hp" type="number" min="0" placeholder="HP" aria-label="HP amount"><input id="gm-res" type="number" min="0" aria-label="Resource amount"></div>
    <div class="gm-2"><button type="button" class="b rd" id="gm-hit">DAMAGE</button><button type="button" class="b" id="gm-heal">HEAL</button></div>
    <b>SCENE</b><div class="gm-2"><button type="button" class="b s" data-a="max" data-k="both">MAX ALL</button><button type="button" class="b s" data-a="pushscene">PUSH</button></div>`;
  document.body.append(box, toggle);
  const q = (id) => box.querySelector("#" + id);

  const open = () => (pref === null ? wide.matches : pref === "1");
  const btn = (a, label, cls) => `<button type="button" class="b ${cls || ""}" data-a="${a}">${label}</button>`;
  const set = (el, html) => { if (el._h !== html) el._h = el.innerHTML = html; };

  function update() {
    const host = !!admin;
    box.classList.toggle("gm-host", host);
    toggle.classList.toggle("gm-host", host);
    box.classList.toggle("open", open());
    document.body.classList.toggle("gm-open", host && open());
    toggle.textContent = open() ? "▼ HIDE GM TOOLS" : "▲ GM TOOLS";
    toggle.setAttribute("aria-expanded", String(open()));
    if (!host) return;

    const order = Array.isArray(BT.order) ? BT.order : [];
    let status = "No initiative rolled.", html = btn("start_fight", "⚔︎ START FIGHT", "am") + btn("roll", "⚄ ROLL ONLY");
    if (BT.on && order.length) {
      const now = order[BT.i], next = order[(BT.i + 1) % order.length];
      status = `Round ${num(BT.round) || 1} · turn ${num(BT.i) + 1}/${order.length}<br>Now: <b>${esc(now?.n || "—")}</b><br>Next: ${esc(next?.n || "—")}`;
      html = btn("bnext", "► NEXT TURN", "am") +
        (Mode.has("status") ? btn("turn", "APPLY ROUND EFFECTS") : "") +
        btn("bend", "⚑ END FIGHT", "rd");
    } else if (order.length) {
      status = `Initiative ready · ${order.length} in order.`;
      html = btn("bstart", "⚔︎ BEGIN FIGHT", "am") + btn("roll", "⚄ RE-ROLL");
    }
    set(q("gm-status"), status);
    set(q("gm-fight"), html + '<button type="button" class="b s" id="gm-panel">BATTLE PANEL</button>');

    const who = q("gm-who");
    set(who, opts(sceneChars().map((r) => [r.id, A(r).name]).concat(EN.map((e, i) => ["enemy:" + i, "☠ " + e.n])), who.value));
    const res = Mode.cfg.resource;
    q("gm-res").hidden = !res;
    q("gm-res").placeholder = res;
  }

  function apply(sign) {
    const target = q("gm-who").value,
      hp = Math.abs(num(q("gm-hp").value)) * sign,
      res = Mode.cfg.resource ? Math.abs(num(q("gm-res").value)) * sign : 0;
    if (!admin || !target || (!hp && !res)) return;
    if (target.startsWith("enemy:")) {
      const e = EN[+target.slice(6)];
      if (!e || !hp) return; // enemies only track HP
      e.hp = cl(num(e.hp) - hp, 0, num(e.hpMax));
      esv();
      renderSidebars();
      if (!$("#ib").classList.contains("hid")) bpanel();
      lostFlushBroadcast(true);
    } else {
      $("#who2").value = target;
      $("#dh").value = hp || "";
      $("#ds").value = res || "";
      XA.send();
    }
    q("gm-hp").value = q("gm-res").value = "";
  }

  // The battle panel is only visible on the COMBAT tab, so go there first.
  q("gm-fight").addEventListener("click", (e) => {
    if (!e.target.closest("#gm-panel")) return;
    if (location.hash) location.hash = ""; // close an open sheet
    $('#ui-tabs [data-t="combat"]')?.click();
    $("#ib").classList.remove("hid");
    bpanel();
    $("#ib").scrollIntoView({ block: "start" });
  });
  q("gm-hit").onclick = () => apply(1);
  q("gm-heal").onclick = () => apply(-1);
  toggle.onclick = () => {
    pref = open() ? "0" : "1";
    try { localStorage.setItem(KEY, pref); } catch (e) {}
    update();
  };
  wide.addEventListener?.("change", update);
  update();
  return update;
})();
