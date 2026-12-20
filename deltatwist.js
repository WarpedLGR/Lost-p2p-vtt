/* DELTATWIST shared state: TP bar and team inventory (host edits, everyone sees). */
const DT = (() => {
  const KEY = "lost_dt";
  let S = { tp: 0, inv: [] };
  try { S = Object.assign(S, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
  const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
  const active = () => Mode.id === "deltatwist";
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} if (typeof lostQueueBroadcast === "function") lostQueueBroadcast(); };
  const esc2 = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function render() {
    let el = document.getElementById("dt-team");
    if (!el) {
      const ref = document.getElementById("workspace");
      if (!ref) return;
      el = document.createElement("section");
      el.id = "dt-team"; el.className = "w";
      ref.after(el);
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-dt]");
        if (!b || !admin) return;
        const d = b.dataset;
        if (d.dt === "tp") S.tp = clamp(S.tp + +d.d);
        else if (d.dt === "rm") S.inv.splice(+d.i, 1);
        else if (d.dt === "add") { const f = document.getElementById("dt-add"), v = f.value.trim(); if (!v) return; S.inv.push(v); }
        save(); render();
      });
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "dt-add") el.querySelector('[data-dt="add"]').click(); });
    }
    el.hidden = !active();
    if (!active()) return;
    const ad = !!admin, tp = clamp(S.tp);
    // render() runs on every network tick: only touch the DOM when TP / inventory / role really changed,
    // and never wipe the host's half-typed inventory item
    const key = JSON.stringify([tp, S.inv, ad]);
    if (el._k === key) return;
    el._k = key;
    const typing = document.getElementById("dt-add"), keep = typing ? { v: typing.value, f: document.activeElement === typing } : null;
    el.innerHTML = `<div class="tb"><span>TP</span><span>${tp}%</span></div><div class="pd">
      <div class="dttp" role="progressbar" aria-label="TP" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${tp}"><i style="width:${tp}%"></i></div>
      ${ad ? `<div class="row">${[-10, -5, 5, 10].map((n) => `<button type="button" class="b s" data-dt="tp" data-d="${n}">${n > 0 ? "+" : "−"}${Math.abs(n)}</button>`).join("")}</div>` : ""}
      <div class="mt">+30% every turn</div></div>
      <div class="tb"><span>TEAM INVENTORY</span><span>${S.inv.length}</span></div><div class="pd">
      ${S.inv.map((t, i) => `<div class="row sp"><span>■ ${esc2(t)}</span>${ad ? `<button type="button" class="b s" data-dt="rm" data-i="${i}" aria-label="Remove ${esc2(t)}">✕</button>` : ""}</div>`).join("") || '<div class="mt">Empty.</div>'}
      ${ad ? `<div class="row"><input id="dt-add" aria-label="New item" placeholder="Item" maxlength="80"><button type="button" class="b s" data-dt="add">ADD</button></div>` : ""}</div>`;
    const nf = keep && document.getElementById("dt-add");
    if (nf) { nf.value = keep.v; if (keep.f) nf.focus({ preventScroll: true }); }
  }
  return {
    get: () => S,
    set: (s) => { S = { tp: clamp(s.tp || 0), inv: Array.isArray(s.inv) ? s.inv : [] }; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} },
    turn: () => { if (!active()) return; S.tp = clamp(S.tp + 30); save(); },
    render,
  };
})();
