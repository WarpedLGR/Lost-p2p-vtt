/* DELTATWIST shared state: TP bar and team inventory (host edits, everyone sees). */
const DT = (() => {
  const KEY = "lost_dt";
  let S = { tp: 0, inv: [] };
  try { S = Object.assign(S, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
  const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
  const active = () => typeof NW !== "undefined" && NW.mode() === "deltatwist";
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} if (typeof lostQueueBroadcast === "function") lostQueueBroadcast(); };
  const esc2 = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function act(e) {
    const b = e.target.closest("[data-dt]");
    if (!b || !admin) return;
    const d = b.dataset;
    if (d.dt === "tp") S.tp = clamp(S.tp + +d.d);
    else if (d.dt === "rm") S.inv.splice(+d.i, 1);
    else if (d.dt === "add") { const f = document.getElementById("dt-add"), v = f.value.trim(); if (!v) return; S.inv.push(v); }
    save(); render();
  }
  function render() {
    // TP: fixed widget, always on screen (outside every tab)
    let tp = document.getElementById("dt-tp");
    if (!tp) {
      tp = document.createElement("aside"); tp.id = "dt-tp"; tp.setAttribute("aria-label", "Team points");
      document.body.append(tp); tp.addEventListener("click", act);
    }
    // Inventory: its own tab (ITEMS)
    let el = document.getElementById("dt-team");
    if (!el) {
      const ref = document.getElementById("shared-initiative");
      if (!ref) return;
      el = document.createElement("section");
      el.id = "dt-team"; el.className = "w";
      ref.after(el);
      el.addEventListener("click", act);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "dt-add") el.querySelector('[data-dt="add"]').click(); });
    }
    tp.hidden = el.hidden = !active();
    if (!active()) return;
    const ad = !!admin, v = clamp(S.tp);
    tp.innerHTML = `<div class="tpn" role="progressbar" aria-label="TP" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v}"><b>T</b><b>P</b><i>${v >= 100 ? "MAX" : v}</i>${v >= 100 ? "" : "<u>%</u>"}</div><div class="tpbar" aria-hidden="true"><span class="tpf" style="height:${v}%;--v:${v}%"></span></div>${ad ? `<div class="tpb"><button type="button" class="b s" data-dt="tp" data-d="5" aria-label="TP plus 5">+5</button><button type="button" class="b s" data-dt="tp" data-d="-5" aria-label="TP minus 5">−5</button></div>` : ""}`;
    el.innerHTML = `<div class="tb"><span>▣ TEAM ITEMS</span><span>${S.inv.length}</span></div><div class="pd">
      ${S.inv.map((t, i) => `<div class="row sp"><span>■ ${esc2(t)}</span>${ad ? `<button type="button" class="b s" data-dt="rm" data-i="${i}" aria-label="Remove ${esc2(t)}">✕</button>` : ""}</div>`).join("") || '<div class="mt">Empty.</div>'}
      ${ad ? `<div class="row"><input id="dt-add" aria-label="New item" placeholder="Item"><button type="button" class="b am" data-dt="add">ADD</button></div>` : ""}</div>
      ${ad ? `<div class="tb"><span>TEAM POINTS</span><span>${v}%</span></div><div class="pd"><div class="row">${[-10, -5, 5, 10].map((n) => `<button type="button" class="b s" data-dt="tp" data-d="${n}">${n > 0 ? "+" : "−"}${Math.abs(n)}</button>`).join("")}</div><div class="mt">+5% every player turn, plus armor bonuses</div></div>` : ""}`;
  }
  return {
    get: () => S,
    set: (s) => { S = { tp: clamp(s.tp || 0), inv: Array.isArray(s.inv) ? s.inv : [] }; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} },
    turn: () => {   // called as a turn ends: +5% only when it was a player character's turn (enemies have no id)
      if (!active()) return;
      const o = typeof BT !== "undefined" && BT.order ? BT.order[BT.i] : null;
      if (o && !o.id) return;
      const raw = o && C.find((x) => A(x).id === o.id);
      S.tp = clamp(S.tp + 5 + (raw ? NW.dtBonus(A(raw), "TP") : 0)); save();
    },
    render,
  };
})();
