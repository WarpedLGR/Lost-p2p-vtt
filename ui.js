/* L.O.S.T. section tabs + host-only saved player list. Only shows/hides existing DOM. */
(() => {
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  const main = document.getElementById("main");
  const nav = el("nav", { id: "ui-tabs" });
  nav.setAttribute("aria-label", "Sections");
  const show = (t) => {
    document.body.dataset.tab = t;
    document.body.classList.toggle("nw-panels", t === "combat" || t === "lib"); // keep sidebars visible beside an open NIGHTWAY sheet
    nav.querySelectorAll("button").forEach((b) => { b.classList.toggle("on", b.dataset.t === t); b.setAttribute("aria-pressed", b.dataset.t === t); });
  };
  [["main", "◉ MAIN"], ["combat", "⚔︎ COMBAT"], ["inv", "▣ ITEMS"], ["lib", "▤ LIBRARIES"], ["session", "✎ SESSION"]].forEach(([t, label]) => {
    const b = el("button", { type: "button", className: "b", textContent: label, onclick: () => show(t) });
    b.dataset.t = t;
    nav.append(b);
  });
  const panel = el("details", { id: "ui-players", className: "w", hidden: true });
  const head = el("summary", { className: "tb" }), list = el("div", { className: "pd" });
  panel.append(head, list);
  panel.open = sessionStorage.getItem("ui-players") === "1";
  panel.ontoggle = () => sessionStorage.setItem("ui-players", panel.open ? "1" : "0");
  main.prepend(nav, panel);
  show("main");

  function forget(names) {
    const gone = names.filter((p) => !lostConns.has(p.uid)); // never a connected player
    if (!gone.length || !confirm(`Remove ${gone.map((p) => p.username).join(", ")} from the list? Characters are kept.`)) return;
    gone.forEach((p) => delete lostPlayersData[p.uid]);
    lostSavePlayers();
  }
  const button = (text, onclick) => el("button", { type: "button", className: "b s rd", textContent: text, onclick });
  let last = "";
  const labels = { main: ["◉ MAIN", "◉ PRINCIPAL"], combat: ["⚔︎ COMBAT", "⚔︎ COMBATE"], inv: ["▣ ITEMS", "▣ ITENS"], lib: ["▤ LIBRARIES", "▤ BIBLIOTECAS"], session: ["✎ SESSION", "✎ SESSÃO"] };
  setInterval(() => {
    const nw = document.documentElement.lang === "pt-BR" ? 1 : 0;
    nav.querySelectorAll("button").forEach((b) => { const l = labels[b.dataset.t][nw]; if (b.textContent !== l) b.textContent = l; });
    const dt = document.body.classList.contains("dt");
    nav.querySelectorAll('[data-t="inv"]').forEach((b) => (b.hidden = !dt));
    if (!dt && document.body.dataset.tab === "inv") show("main");
    const host = !!lostHost && !!admin;
    nav.querySelectorAll('[data-t="lib"],[data-t="session"]').forEach((b) => (b.hidden = !admin));
    panel.hidden = !host;
    if (!host) return;
    const rows = lostPlayerProfiles.map((p) => ({ uid: p.uid, username: p.username || p.uid, on: lostConns.has(p.uid), char: C.find((c) => c.id === p.characterId)?.name || "no character" }));
    const key = JSON.stringify(rows);
    if (key === last) return;
    last = key;
    head.textContent = `PLAYERS (${rows.filter((p) => p.on).length} online · ${rows.length} saved)`;
    list.replaceChildren(...rows.map((p) => {
      const row = el("div", { className: "row sp" });
      row.append(el("span", { textContent: `${p.on ? "●" : "○"} ${p.username} · ${p.char}` }));
      if (!p.on) row.append(button("REMOVE", () => forget([p])));
      return row;
    }));
    const off = rows.filter((p) => !p.on);
    if (off.length > 1) list.append(button("REMOVE ALL OFFLINE", () => forget(off)));
    if (!rows.length) list.append(el("div", { className: "mt", textContent: "No saved names." }));
  }, 1000);
})();
