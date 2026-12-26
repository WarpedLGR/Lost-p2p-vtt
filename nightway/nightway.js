/* NIGHTWAY mode — alternate ruleset layered on top of L.O.S.T. (LOST mode is untouched). */
const NW = (() => {
  const ST = [
    ["TRIPAS", "Quanto um indivíduo aguenta fisicamente. Cada ponto dá +2 de vida (base 6). Cada 2 HP = 1 coração."],
    ["MIOLOS", "Raciocínio e compreensão rápida. Lógica e precisão de ataques críticos."],
    ["CARNE", "Força exercida só com o corpo. Cada ponto dá +1 slot de inventário (base 2)."],
    ["CHEIRO", "Perceber o mundo ao redor. Percepção e intuição."],
    ["SANGUE", "Movimento, destreza e reação. Velocidade, furtividade, iniciativa e ataques à distância."],
    ["STAMINA", "Cada ponto adiciona +1 entalhe à barra de stamina (base 3). Substitui sanidade."],
    ["TEMPERO", "Energias do destino. Sorte e eventos aleatórios no Nightway."],
  ];
  const K = ST.map((x) => x[0]), MIN = -1, MAX = 6, POOL = 4, BASE_STAT = 0;
  const ALIAS = { VIDA: "hpmax", BARRA: "sanmax", DANO: "dmg" };
  /* mode state, CRT, labels and asset loading live in modes.js (Mode); this file is the NIGHTWAY / DELTATWIST rules adapter */
  const dtOn = () => Mode.id === "deltatwist";
  const on = () => Mode.on();
  const dtKeys = (c) => ["INTELLIGENCE", "CHARISMA", "STRENGTH", "AGILITY", "RESISTANCE", (c.nw?.info?.kind || "Human") === "Human" ? "DETERMINATION" : "MAGIC"];
  const eff0 = (b, g) => cl((b || 0) + (g || 0), MIN, MAX);
  const base = (c, k) => {
    const v = c.nw?.st?.[k];
    return v === undefined || v === null ? BASE_STAT : v;
  };
  // Equipment no longer modifies attribute stats — hard-locked to sheet values.
  const eff = (c, k) => eff0(base(c, k), 0);
  const init = (n) => {
    n.nw ??= {};
    const w = n.nw;
    w.st ??= {};
    // Ensure every stat defaults to 0 when first created
    K.forEach((k) => { if (w.st[k] === undefined || w.st[k] === null) w.st[k] = BASE_STAT; });
    w.info ??= {};
    if (dtOn()) { w.info.kind ??= "Human"; dtKeys(n).forEach((k) => { if (w.st[k] == null) w.st[k] = BASE_STAT; }); }
    w.pool ??= POOL;
    // slots are formula-driven (2 + CARNE); keep a stored value only as optional override cache
    w.slots ??= null;
    w.armor ??= [{}, {}, {}];
    w.acc ??= [{}, {}];
    w.weapons ??= [{}, {}];
    w.skills ??= [];      // Ações especiais (custam stamina)
    w.pericias ??= [];    // Perícias (rolagens nomeadas custom)
    while (w.armor.length < 3) w.armor.push({});
    while (w.acc.length < 2) w.acc.push({});
    while (w.weapons.length < 2) w.weapons.push({});
    n.inv ??= [];
    if (dtOn()) dtInit(n);
    // NIGHTWAY resources are character data, so they persist in saves and live session snapshots.
    // DELTATWIST shares this adapter but intentionally does not use the NIGHTWAY resource system.
    if (!dtOn()) {
      w.resources ??= {};
      const r = w.resources;
      if (!Array.isArray(r.ammo)) r.ammo = [
        { n: "Leve", d: "Pistolas e outras armas de munição leve.", qty: 0 },
        { n: "Pesada", d: "Rifles e outras armas de munição pesada.", qty: 0 },
        { n: "Escopeta", d: "Cartuchos para escopetas.", qty: 0 },
        { n: "Explosivo", d: "Munição Explosiva.", qty: 0 },
        { n: "Flecha", d: "Munição para Arcos e Bestas.", qty: 0 },
      ];
      if (!Array.isArray(r.components)) r.components = [];
      [r.ammo, r.components].forEach((list) => list.forEach((item, i) => {
        if (!item || typeof item !== "object") list[i] = item = {};
        item.n = String(item.n || "");
        item.d = String(item.d || "");
        item.qty = Math.max(0, Math.floor(num(item.qty)));
      }));
    }
    return w;
  };
  const FN = Object.create(null);
  /* ---- DELTATWIST gear: one weapon (nw.dtw) and two armor pieces (nw.dta) ---- */
  const DT_CAP = { HP: 20, TP: 5, roll: 15 }; // max per bonus line
  const dtCap = (t) => DT_CAP[t] || DT_CAP.roll;
  const dtInit = (n) => {
    const w = n.nw;
    w.dtw ??= {};
    if (!Array.isArray(w.dta)) w.dta = [];
    for (let i = 0; i < 2; i++) {
      const a = (w.dta[i] ||= {});
      if (!Array.isArray(a.b)) a.b = [];
      for (let j = 0; j < 3; j++) {
        const x = (a.b[j] ||= { t: "", v: 0 });
        x.v = x.t ? cl(Math.round(num(x.v)) || 1, 1, dtCap(x.t)) : 0;
      }
    }
  };
  const dtBonus = (c, t) => (c.nw?.dta || []).slice(0, 2).reduce((sum, a) =>
    sum + (a?.off ? 0 : (a?.b || []).reduce((s, x) => s + (x?.t === t ? num(x.v) : 0), 0)), 0);
  const items = (c) => [...(c.nw?.armor || []), ...(c.nw?.acc || [])];
  const parseMod = (s) => {
    const out = [];
    String(s || "").replace(/([A-ZÀ-Ú]+)\s*([+-]\s*\d+)/gi, (_, k, v) => {
      k = k.toUpperCase();
      // Attribute stats (TRIPAS, CARNE, …) are ignored from gear — hard-locked on the sheet.
      if (K.includes(k)) return;
      const t = ALIAS[k];
      if (t) out.push({ t, v: parseInt(v.replace(/\s/g, ""), 10) });
    });
    return out;
  };
  function mods(c) {
    init(c);
    const m = { roll: 0, hpmax: 0, sanmax: 0, regen: 0, dmg: 0, hpMultiplier: 1, initiativeFirst: false, stat: Object.fromEntries(K.map((k) => [k, 0])) };
    if (dtOn()) m.hpArmor = m.hpmax = dtBonus(c, "HP");
    else items(c).forEach((p) => {
      if (!p || p.off) return;
      delete p.err;
      parseMod(p.mod).forEach((g) => (g.t.startsWith("stat:") ? (m.stat[g.t.slice(5)] += g.v) : (m[g.t] += g.v)));
      if (p.code)
        try { (FN[p.code] ??= new Function("c", "m", p.code))(J(c), m); } catch (e) { p.err = e.message; }
    });
    // Force attribute stats from gear to zero (code may have tried to set them)
    K.forEach((k) => { m.stat[k] = 0; });
    return m;
  }
  // HP: base 6, +2 per TRIPAS. Min 1.
  const hp = (c, m) => dtOn() ? Math.max(1, 100 + 25 * eff0(base(c, "RESISTANCE"), 0) + (m?.hpmax || 0)) : Math.max(1, 6 + 2 * eff0(base(c, "TRIPAS"), 0) + (m?.hpmax || 0));
  // Stamina: base 3, +1 per STAMINA point. Min 1.
  const sta = (c, m) => Math.max(1, 3 + eff0(base(c, "STAMINA"), 0) + (m?.sanmax || 0));
  const resourceTotal = (list) => (Array.isArray(list) ? list : []).reduce(
    (sum, item) => sum + Math.max(0, Math.floor(num(item?.qty))), 0,
  );
  const resourceSummary = (c) => {
    if (dtOn()) return "";
    const r = c.nw?.resources || {};
    return `<div class="nw-resource-summary" aria-label="Resumo de recursos">
      <span title="Munição">✎${resourceTotal(r.ammo)}</span>
      <span title="Componentes de criação">⛭${resourceTotal(r.components)}</span>
    </div>`;
  };
  // Inventory slots: base 2 + CARNE
  const slots = (c) => {
    init(c);
    const fromCarne = 2 + eff(c, "CARNE");
    // If author manually set slots, respect a stored override only when explicitly set via UI
    if (c.nw.slots != null && c.nw._slotsManual) return Math.max(1, c.nw.slots);
    return Math.max(1, fromCarne);
  };
  const dice = (p) => (p >= 1 ? { n: p, best: true } : { n: 2 - p, best: false });
  const lbl = (p) => { const x = dice(p); return x.n === 1 ? "1d20" : `${x.n}d20 ${x.best ? (dtOn() ? "▲ best" : "▲ melhor") : (dtOn() ? "▼ worst" : "▼ pior")}`; };
  function rollK(c, k) {
    const p = eff(c, k), { n, best } = dice(p);
    const d = Array.from({ length: n }, () => randomInt(20) + 1);
    const kept = best ? Math.max(...d) : Math.min(...d), sum = d.reduce((a, x) => a + x, 0);
    return { p, n, best, d, kept, sum };
  }
  function ini(c) { const r = rollK(c, dtOn() ? "AGILITY" : "SANGUE"); const b = dtOn() ? dtBonus(c, "AGILITY") : 0; return { t: r.kept + b, d: r.d, b }; }
  function doRoll(c, k, title, extra = []) {
    const r = rollK(c, k), drop = r.sum - r.kept, e = [...extra];
    if (drop) e.push(["dados descartados", -drop]);
    const bonus = dtOn() ? dtBonus(c, k) : 0;
    if (bonus) e.push(["armor", bonus]);
    const x = { nb: bonus, f: lbl(r.p), d: r.d, z: 20, s: r.sum, b: 0, t: r.sum, lo: 1 + drop, hi: 20 + drop, k: 1 };
    show(c.name, `${title || k} (${lbl(r.p)})`, x, e);
  }
  const mDmg = (c) => c.mod?.dmg || 0;
  const setPath = (o, path, v) => {
    const p = path.split(".");
    while (p.length > 1) { const k = p.shift(); o = o[k] ??= /^\d+$/.test(p[0]) ? [] : {}; }
    o[p[0]] = v;
  };
  const canEdit = () => admin;
  const inp = (path, v, ph = "", cls = "") => canEdit() ? `<input data-nw="${path}" value="${esc(v ?? "")}" placeholder="${esc(ph)}" class="${cls}">` : `<b>${esc(v || "—")}</b>`;
  const area = (path, v, ph = "", rows = 3) => canEdit() ? `<textarea data-nw="${path}" rows="${rows}" placeholder="${esc(ph)}">${esc(v ?? "")}</textarea>` : `<div class="nwtxt">${esc(v || "—")}</div>`;

  /* ---- N64-style heart containers (2 HP per full heart) + notched stamina bar ---- */
  function heartsHtml(cur, max) {
    const m = Math.max(0, Math.floor(max)), v = Math.max(0, Math.min(m, Math.floor(cur)));
    const nHearts = Math.ceil(m / 2) || 1;
    // Classic heart path in a 32x32 viewBox
    const path = "M16 28 C16 28 4 20 4 12 C4 7.5 7.5 4 12 4 C14.2 4 15.5 5.2 16 6.5 C16.5 5.2 17.8 4 20 4 C24.5 4 28 7.5 28 12 C28 20 16 28 16 28 Z";
    let h = "";
    for (let i = 0; i < nHearts; i++) {
      const need = i * 2;
      const half = "M16 28C16 28 4 20 4 12C4 7.5 7.5 4 12 4C14.2 4 15.5 5.2 16 6.5Z";
      const fill = v >= need + 2 ? path : v >= need + 1 ? half : "";
      // no clipPath/ids: duplicate ids resolved into the hidden party card and blanked the sheet hearts
      h += `<span class="nw-heart" aria-hidden="true"><svg viewBox="0 0 32 32" width="28" height="28" focusable="false"><path d="${path}" fill="#1a1a1a" stroke="#c8c8c8" stroke-width="1.5" stroke-linejoin="round"/>${fill ? `<path d="${fill}" fill="#e22828"/>` : ""}</svg></span>`;
    }
    return `<div class="nw-vitals"><div class="lb"><span>HEALTH</span><span>${v}/${m} HP</span></div><div class="nw-hearts" title="${v}/${m} HP">${h}</div></div>`;
  }
  function notchesHtml(cur, max) {
    const m = Math.max(0, Math.floor(max)), v = Math.max(0, Math.min(m, Math.floor(cur)));
    let h = "";
    for (let i = 0; i < m; i++) {
      h += `<span class="nw-notch${i < v ? " on" : ""}"></span>`;
    }
    if (!m) h = '<span class="nw-notch"></span>';
    return `<div class="nw-vitals"><div class="lb"><span>STAMINA</span><span>${v}/${m} STA</span></div><div class="nw-sta" title="${v}/${m} STA">${h}</div></div>`;
  }
  function bar(v, m, k) {
    if (dtOn()) return k === "hp" ? `<div class="nw-vitals"><div class="lb"><span>HP</span><span>${v}/${m}</span></div><div class="dttp" role="progressbar" aria-valuemin="0" aria-valuemax="${m}" aria-valuenow="${v}" aria-label="HP"><i style="width:${m ? Math.max(0, Math.min(100, (v / m) * 100)) : 0}%"></i></div></div>` : "";
    if (k === "hp") return heartsHtml(v, m);
    if (k === "sn" || k === "san") return notchesHtml(v, m);
    // fallback
    return `<div class="lb"><span>${k}</span><span>${v}/${m}</span></div><div class="m ${k}"><i style="width:${m ? cl((v / m) * 100, 0, 100) : 0}%"></i></div>`;
  }

  const itemCard = (c, kind, i, label) => {
    const it = c.nw[kind][i] || {}, p = `nw.${kind}.${i}`, tags = parseMod(it.mod);
    return `<div class="nwslot${it.off ? " off" : ""}"><div class="row sp"><b class="o">${label}</b>${canEdit() && it.n ? `<button class="b s${it.off ? "" : " on"}" data-a="nw" data-op="toggle" data-p="${kind}.${i}">${it.off ? "DESLIGADO" : "ATIVO"}</button>` : ""}</div>
${inp(p + ".n", it.n, "Nome do item")}${area(p + ".d", it.d, "Descrição", 2)}
${canEdit() ? `<label>MODIFICADORES <span class="mt">(apenas VIDA / BARRA / DANO — stats de atributo estão travados na ficha)</span></label>${inp(p + ".mod", it.mod, "VIDA+2, BARRA+1, DANO+1")}<details><summary class="b s">{ } CÓDIGO INLINE</summary><textarea data-nw="${p}.code" rows="2" placeholder="m.hpmax += 2;  // recebe (c, m) — NÃO altere stats de atributo">${esc(it.code || "")}</textarea></details>` : ""}
${tags.map((g) => `<span class="chip o">${esc(g.t.replace("hpmax", "VIDA").replace("sanmax", "BARRA").replace("dmg", "DANO"))} ${sg(g.v)}</span>`).join("")}${it.code && !it.off ? '<span class="chip">{ } código</span>' : ""}${it.err ? `<div class="pz">Erro: ${esc(it.err)}</div>` : ""}</div>`;
  };
  const stats = (c) => {
    const used = K.reduce((a, k) => a + (base(c, k) - BASE_STAT), 0);
    const left = c.nw.pool - used;
    return `<div class="nwhead">STATS</div><div class="mt">Cada atributo começa em <b class="o">0</b> · mínimo <b>−1</b> · máximo <b>${MAX}</b> · pool de <b>${c.nw.pool}</b> pontos para distribuir. Equipamentos <b>não</b> alteram atributos (travados na ficha). <b class="${left < 0 ? "pz" : "o"}">Restantes: ${left}</b>${admin ? ` · pool <input type="number" data-nw="nw.pool" value="${c.nw.pool}" style="width:54px;display:inline-block">` : ""}</div>` +
      ST.map(([k, d]) => {
        const b = base(c, k), e = eff(c, k);
        return `<div class="nwstat"><div class="nwsn"><b>${k}</b><span class="mt">${d}</span></div><div class="nwsc">${admin ? `<button class="b s" data-a="nw" data-op="st" data-k="${k}" data-d="-1">−</button>` : ""}<span class="nwv ${b < 0 ? "neg" : ""}">${b}</span>${admin ? `<button class="b s" data-a="nw" data-op="st" data-k="${k}" data-d="1">+</button>` : ""}</div><div class="nwsd"><span class="chip">${lbl(e)}</span>${canRollCharacter(c) ? `<button class="b s am" data-a="nw" data-op="roll" data-k="${k}">ROLAR</button>` : ""}</div></div>`;
      }).join("");
  };
  const weapons = (c) => (c.nw?.weapons || [{}, {}]).map((w, i) => {
    w = w || {};
    const p = `nw.weapons.${i}`, canR = typeof canRollCharacter === "function" && canRollCharacter(c);
    return `<div class="nwslot"><b class="o">ARMA ${i + 1}</b>${inp(p + ".n", w.n, "Nome da arma")}
${admin ? `<div class="r3"><div><label>STAT DE ACERTO</label><select data-nw="${p}.stat">${opts([["", "CARNE"], ...K.map((k) => [k, k])], w.stat || "")}</select></div><div><label>DANO (NdS+B)</label><input data-nw="${p}.f" value="${esc(w.f || "")}" placeholder="1d8+2"></div></div>` : `<div class="mt">Acerto: ${esc(w.stat || "CARNE")} · Dano: ${esc(w.f || "—")}${mDmg(c) ? ` ${sg(mDmg(c))} equip` : ""}</div>`}
${area(p + ".d", w.d, "Notas / efeitos", 2)}${w.n && canR ? `<div class="row"><button class="b am" data-a="nw" data-op="hit" data-i="${i}">ACERTAR</button>${w.f ? `<button class="b rd" data-a="nw" data-op="dmg" data-i="${i}">DANO</button>` : ""}</div>` : ""}<div class="nw-damage"><span>damage</span>${[1, 2].map((n) => `<input type="checkbox" data-nw="${p}.damage${n}" aria-label="damage ${n}, arma ${i + 1}"${w["damage" + n] ? " checked" : ""}${admin ? "" : " disabled"}>`).join("")}</div></div>`;
  }).join("");

  /* Perícias = custom dice rolls, NdS+B (no stamina cost). Old stat-based entries still roll their stat. */
  const pericias = (c) => {
    const list = c.nw?.pericias || [];
    if (!list.length) return '<div class="mt">— nenhuma perícia —</div>';
    return list.map((s, i) => {
      s = s || {};
      const p = `nw.pericias.${i}`;
      return `<div class="nwslot"><div class="row sp"><b class="o">${admin ? "" : esc(s.n || "Perícia")}</b><span class="row">${typeof canRollCharacter === "function" && canRollCharacter(c) && (s.f ? R(s.f) : s.stat) ? `<button class="b s am" data-a="nw" data-op="pericia" data-i="${i}">ROLAR</button>` : ""}${admin ? `<button class="b s rd" data-a="nw" data-op="delpericia" data-i="${i}">✕</button>` : ""}</span></div>
${admin ? `<div class="row"><input data-nw="${p}.n" value="${esc(s.n || "")}" placeholder="Nome da perícia" style="flex:2"><input data-nw="${p}.f" value="${esc(s.f || "")}" placeholder="${s.stat ? "Rola " + esc(s.stat) : "2d20+3"}" aria-label="Rolagem (NdS+B)" autocapitalize="off" style="flex:1;min-width:0"></div>${s.f && !R(s.f) ? '<div class="pz">Rolagem inválida. Use NdS+B, ex.: 2d20+3.</div>' : ""}` : `<div class="mt">${s.f ? "Rola " + esc(s.f) : s.stat ? "Rola " + esc(s.stat) : "Sem rolagem"}</div>`}${area(p + ".d", s.d, "Descrição / efeito", 2)}</div>`;
    }).join("");
  };

  /* Ações especiais = stamina-consuming abilities (former Perícias) */
  const acoes = (c) => {
    const list = c.nw?.skills || [];
    if (!list.length) return '<div class="mt">— nenhuma ação especial —</div>';
    return list.map((s, i) => {
      s = s || {};
      const p = `nw.skills.${i}`;
      return `<div class="nwslot"><div class="row sp"><b class="o">${admin ? "" : esc(s.n || "Ação")}</b><span class="row"><span class="chip o">${num(s.cost)} STA</span>${typeof canRollCharacter === "function" && canRollCharacter(c) && s.n ? `<button class="b s am" data-a="nw" data-op="skill" data-i="${i}">USAR</button>` : ""}${admin ? `<button class="b s rd" data-a="nw" data-op="delskill" data-i="${i}">✕</button>` : ""}</span></div>
${admin ? `<div class="row"><input data-nw="${p}.n" value="${esc(s.n || "")}" placeholder="Nome da ação" style="flex:2"><input type="number" data-nw="${p}.cost" value="${num(s.cost)}" placeholder="Custo STA" style="flex:1"><select data-nw="${p}.stat" style="flex:1">${opts([["", "sem rolagem"], ...K.map((k) => [k, k])], s.stat || "")}</select></div>` : `<div class="mt">${s.stat ? "Rola " + esc(s.stat) : "Sem rolagem"} · Custo ${num(s.cost)} STA</div>`}${area(p + ".d", s.d, "Descrição / efeito", 2)}</div>`;
    }).join("");
  };

  /* Unlimited, named resource entries. Only the author edits campaign inventory. */
  const resourceRows = (c, key, label) => {
    const list = c.nw.resources[key] || [];
    if (!list.length) return `<div class="mt">— nenhum ${label.toLowerCase()} cadastrado —</div>`;
    return list.map((entry, i) => {
      const item = entry || {}, p = `nw.resources.${key}.${i}`;
      const qty = Math.max(0, Math.floor(num(item.qty)));
      return `<div class="nwslot nw-resource-entry">
        <div class="row sp nw-resource-entry-head">
          ${admin ? `<input data-nw="${p}.n" value="${esc(item.n || "")}" placeholder="Nome ${label.toLowerCase()}" aria-label="Nome ${label.toLowerCase()}" style="flex:1;min-width:0">` : `<b class="o">${esc(item.n || label)}</b>`}
          <span class="row nw-resource-entry-controls">
            ${admin ? `<input type="number" min="0" step="1" data-nw="${p}.qty" value="${qty}" aria-label="Quantidade de ${esc(item.n || label)}" title="Quantidade" style="width:84px">` : `<span class="chip">${qty} un.</span>`}
            ${admin ? `<button class="b s rd" data-a="nw" data-op="${key === "ammo" ? "delammo" : "delcomponent"}" data-i="${i}" aria-label="Excluir ${esc(item.n || label)}">✕</button>` : ""}
          </span>
        </div>
        ${admin ? `<textarea data-nw="${p}.d" rows="2" placeholder="Descrição / observações…">${esc(item.d || "")}</textarea>` : `<div class="mt nwtxt">${esc(item.d || "—")}</div>`}
      </div>`;
    }).join("");
  };
  const resourcesUI = (c) => {
    const r = c.nw.resources;
    return `<div class="nw-resource-grid">
      <section class="nw-resource-card">
        <div class="row sp"><div class="nwhead">✎ MUNIÇÃO</div>${admin ? `<button class="b s am" data-a="nw" data-op="addammo">+ TIPO</button>` : ""}</div>
        <div class="nw-resource-list">${resourceRows(c, "ammo", "Munição")}</div>
      </section>
      <section class="nw-resource-card">
        <div class="row sp"><div class="nwhead">⛭ COMPONENTES DE CRIAÇÃO</div>${admin ? `<button class="b s am" data-a="nw" data-op="addcomponent">+ COMPONENTE</button>` : ""}</div>
        <div class="nw-resource-list">${resourceRows(c, "components", "Componente")}</div>
      </section>
    </div>`;
  };

  /* accessible names + sheet-only panel toggle, applied after each render */
  function a11y(el) {
    el.querySelectorAll("[data-nw]").forEach((f) => {
      f.id = "f-" + f.dataset.nw.replace(/\./g, "-");
      const l = f.previousElementSibling;
      if (l && l.tagName === "LABEL") l.htmlFor = f.id;
      else if (!f.hasAttribute("aria-label")) f.setAttribute("aria-label", f.placeholder || (f.dataset.nw.endsWith(".stat") ? "Atributo da rolagem" : f.dataset.nw));
    });
    el.querySelectorAll("button").forEach((b) => {
      const t = b.textContent.trim();
      if (!["+", "−", "-", "✕"].includes(t)) return;
      const box = b.closest(".nwstat, .sl, .nwslot");
      const name = b.dataset.k || box?.querySelector("input, span, b")?.value || box?.querySelector("span, b")?.textContent || "item";
      b.title = (t === "✕" ? "Excluir " : t === "+" ? "Aumentar " : "Diminuir ") + name;
      b.setAttribute("aria-label", b.title);
    });
    const bar = el.querySelector(".tb .row");
    if (bar) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "b s"; b.textContent = dtOn() ? "☰ PANELS" : "☰ PAINÉIS";
      const sync = () => b.setAttribute("aria-pressed", document.body.classList.contains("nw-panels"));
      b.onclick = () => { document.body.classList.toggle("nw-panels"); sync(); };
      sync(); bar.prepend(b);
    }
    const h = document.querySelector("header");
    el.style.setProperty("--nw-top", (h && /sticky|fixed/.test(getComputedStyle(h).position) ? h.offsetHeight : 0) + "px");
  }

  const dtGear = (c) => {
    const ed = canEdit(), w = c.nw.dtw, keys = dtKeys(c);
    const canR = typeof canRollCharacter === "function" && canRollCharacter(c);
    const sel = (path, list, v, label) => `<select data-nw="${path}" aria-label="${label}">${opts(list, v || "")}</select>`;
    const hit = w.stat || "STRENGTH";
    const weapon = `<div class="nwhead">WEAPON</div><div class="nwslot"><b class="o">${esc(w.n || "Weapon")}</b>${ed ? inp("nw.dtw.n", w.n, "Weapon name") : ""}
${ed ? `<div class="r3"><div><label>HIT STAT</label>${sel("nw.dtw.stat", keys.map((k) => [k, k]), hit, "Hit stat")}</div><div><label>DAMAGE (NdS+B)</label><input data-nw="nw.dtw.f" value="${esc(w.f || "")}" placeholder="2d6+4"></div></div>` : `<div class="mt">Hit: ${esc(hit)} · Damage: ${esc(w.f || "—")}</div>`}
${w.f && !R(w.f) ? '<div class="pz">Invalid damage formula</div>' : ""}${area("nw.dtw.d", w.d, "Notes / effects", 2)}
${w.n && canR ? `<div class="row"><button class="b am" data-a="nw" data-op="hit">HIT</button>${w.f && R(w.f) ? '<button class="b rd" data-a="nw" data-op="dmg">DAMAGE</button>' : ""}</div>` : ""}
<div class="nw-damage"><span>damage</span>${[1, 2].map((n) => `<input type="checkbox" data-nw="nw.dtw.damage${n}" aria-label="damage ${n}"${w["damage" + n] ? " checked" : ""}${ed ? "" : " disabled"}>`).join("")}</div></div>`;
    const name = (t) => (t === "TP" ? "TP GAIN" : t);
    const armor = c.nw.dta.slice(0, 2).map((a, i) => {
      const p = `nw.dta.${i}`;
      const lines = ed
        ? a.b.map((x, j) => `<div class="row">${sel(`${p}.b.${j}.t`, [["", "— no bonus —"], ...[...new Set([...keys, "HP", "TP", ...(x.t ? [x.t] : [])])].map((t) => [t, name(t)])], x.t, "Bonus target")}${x.t ? `<input type="number" min="1" max="${dtCap(x.t)}" data-nw="${p}.b.${j}.v" value="${x.v}" aria-label="Bonus value (max ${dtCap(x.t)})" style="width:72px">` : ""}</div>`).join("")
        : a.b.filter((x) => x.t).map((x) => `<span class="chip o">${esc(name(x.t))} +${num(x.v)}</span>`).join("");
      return `<div class="nwslot${a.off ? " off" : ""}"><div class="row sp"><b class="o">ARMOR ${"AB"[i]}</b>${ed ? `<button class="b s${a.off ? "" : " on"}" data-a="nw" data-op="toggle" data-p="dta.${i}">${a.off ? "OFF" : "ACTIVE"}</button>` : a.off ? '<span class="chip">OFF</span>' : ""}</div>
${inp(p + ".n", a.n, "Armor name")}${area(p + ".d", a.d, "Description", 2)}${lines}</div>`;
    }).join("");
    return `${weapon}<div class="nwhead">ARMOR</div>${ed ? `<div class="mt">Max per line: stat roll +${DT_CAP.roll} · HP +${DT_CAP.HP} · TP gain +${DT_CAP.TP}</div>` : ""}<div class="nwgrid">${armor}</div>`;
  };

  function dtView(c) {
    try {
      init(c);
      const i = c.nw.info, ed = canEdit();
      const fld = (label, path, v, extra = "") => `<div class="dtf"><label>${label}</label>${ed ? `<input data-nw="${path}" value="${esc(v ?? "")}" ${extra}>` : `<span>${esc(v || "—")}</span>`}</div>`;
      const kind = ed ? `<select data-nw="nw.info.kind">${["Human", "Monster", "Darkner"].map((k) => `<option ${i.kind === k ? "selected" : ""}>${k}</option>`).join("")}</select>` : `<span>${esc(i.kind)}</span>`;
      const st = dtKeys(c).map((k) => {
        const b = base(c, k);
        return `<div class="nwstat"><div class="nwsn"><b>${k}</b></div><div class="nwsc">${ed ? `<button class="b s" data-a="nw" data-op="st" data-k="${k}" data-d="-1" aria-label="Decrease ${k}">−</button>` : ""}<span class="nwv">${b}</span>${ed ? `<button class="b s" data-a="nw" data-op="st" data-k="${k}" data-d="1" aria-label="Increase ${k}">+</button>` : ""}<button class="b s" data-a="nw" data-op="roll" data-k="${k}">ROLL · ${lbl(eff(c, k))}${dtBonus(c, k) ? " " + sg(dtBonus(c, k)) : ""}</button></div></div>`;
      }).join("");
      const html = `<div class="tb"><span style="color:${/^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "inherit"}">▸ ${esc(c.name)}</span><div class="row"><button class="b s" data-a="nwexpchar">EXPORT</button>${admin ? `<button class="b s" data-a="edit">EDIT</button>` : ""}<button class="b s" data-a="close">CLOSE</button></div></div><div class="pd"><div class="im dt-im">${im(c, "NO IMAGE")}</div>${fld("Name", "name", c.name)}<div class="dtf"><label>Kind</label>${kind}</div>${fld("Age", "nw.info.age", i.age)}<div class="dtf"><label>Colour</label>${ed ? `<input type="color" data-nw="color" value="${/^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "#ffffff"}" aria-label="Character colour">` : `<span class="dtsw" style="background:${/^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "#fff"}"></span>`}</div>${fld("Gift", "nw.info.gift", i.gift, 'placeholder="Describe the ability"')}<div class="nwhead">HP</div><div class="nwstat"><div class="nwsc">${ed ? [-10, -5].map((n) => `<button class="b s" data-a="nw" data-op="hp" data-d="${n}" aria-label="Lose ${-n} HP">−${-n}</button>`).join("") : ""}<span class="nwv">${c.hp[0]}/${c.hp[1]}</span>${ed ? [5, 10].map((n) => `<button class="b s" data-a="nw" data-op="hp" data-d="${n}" aria-label="Gain ${n} HP">+${n}</button>`).join("") : ""}</div>${bar(c.hp[0], c.hp[1], "hp")}</div><div class="row nwtabs">${[["main", "STATS"], ["gear", "WEAPON & ARMOR"]].map(([k, t]) => `<button class="b${(TAB === "gear") === (k === "gear") ? " on" : ""}" data-a="tab" data-k="${k}" aria-pressed="${(TAB === "gear") === (k === "gear")}">${t}</button>`).join("")}</div>${TAB === "gear" ? dtGear(c) : `<div class="nwhead">STATS</div>${st}`}</div>`;
      const el = $("#v");
      el._h = null; setH(el, html); el.classList.remove("hid"); a11y(el);
      document.body.classList.add("full");
    } catch (err) { console.error("Deltatwist view error", err); }
  }
  function view(c) {
    if (!c) return;
    if (dtOn()) return dtView(c);
    try {
      init(c);
      if (typeof mth === "function") mth(c);
      const w = c.nw,
        i = w.info || {},
        [h, s] = [c.hp || [0, 0], c.san || [0, 0]];
      const weaponsList = w.weapons || [{}, {}],
        armorList = w.armor || [{}, {}, {}],
        accList = w.acc || [{}, {}];
      const tab = (typeof TAB !== "undefined" && ["imp", "cmb", "inv", ...(dtOn() ? [] : ["res"])].includes(TAB)) ? TAB : "main",
        used = (c.inv || []).length,
        slotCount = slots(c);
      const inv = Array.from({ length: Math.max(slotCount, used) }, (_, j) =>
        j < used
          ? `<div class="sl${j >= slotCount ? " ov" : ""}"><span>${esc(c.inv[j])}</span>${admin ? `<button class="b s rd" data-a="nw" data-op="rmi" data-i="${j}">✕</button>` : ""}</div>`
          : '<div class="sl e">vazio</div>',
      ).join("");
      const body =
        tab === "imp"
          ? `<div class="nwhead">ARMADURA</div><div class="mt">Armaduras e acessórios <b>não</b> modificam atributos da ficha (TRIPAS, CARNE, etc. ficam travados). Podem afetar apenas VIDA, BARRA (stamina) e DANO.</div><div class="nwgrid">${["TOPO", "MEIO", "BAIXO"].map((l, j) => itemCard(c, "armor", j, l)).join("")}</div><div class="nwhead">ACESSÓRIOS</div><div class="nwgrid">${["ACESSÓRIO 1", "ACESSÓRIO 2"].map((l, j) => itemCard(c, "acc", j, l)).join("")}</div>`
          : tab === "main" ? `<div class="nwhead">VOCÊ.</div><div class="nwid"><div><label>Seu Nome</label>${inp("name", c.name)}</div><div><label>Seu Gênero</label>${inp("nw.info.gender", i.gender)}</div><div><label>Sua Idade</label>${inp("nw.info.age", i.age)}</div><div><label>Sua "Classe" (Guerreiro, mago, etc.)</label>${inp("nw.info.cls", i.cls)}</div></div>
<div class="mt">Equipamentos: ${weaponsList.filter((x) => x && x.n).length}/2 armas · ${armorList.filter((x) => x && x.n).length}/3 armaduras · ${accList.filter((x) => x && x.n).length}/2 acessórios · Inventário base 2 + CARNE</div>
<label>Sua história <span class="mt">(Não mencione o lorde das sombras. Mas você sabe que uma hora ele apareceu, e ele é seu objetivo.)</span></label>${area("nw.info.story", i.story, "⚿> …", 4)}
${stats(c)}`
          : tab === "cmb" ? `<div class="nwhead">ARMAS</div><div class="nwgrid">${weapons(c)}</div>
<div class="row sp"><div class="nwhead" style="flex:1">PERÍCIAS <span class="mt">(rolagens custom — sem custo de stamina)</span></div>${admin ? '<button class="b s am" data-a="nw" data-op="addpericia">+ PERÍCIA</button>' : ""}</div><div class="nwgrid">${pericias(c)}</div>
<div class="row sp"><div class="nwhead" style="flex:1">AÇÕES ESPECIAIS <span class="mt">(consomem stamina)</span></div>${admin ? '<button class="b s am" data-a="nw" data-op="addskill">+ AÇÃO</button>' : ""}</div><div class="nwgrid">${acoes(c)}</div>`
          : tab === "res" ? resourcesUI(c)
          : `<div class="row sp"><div class="nwhead" style="flex:1">INVENTÁRIO · <span class="${used > slotCount ? "pz" : "o"}">${used}/${slotCount}</span> <span class="mt">(2 + CARNE)</span></div>${admin ? `<span class="row"><button class="b s" data-a="nw" data-op="slot" data-d="-1">−</button><button class="b s" data-a="nw" data-op="slot" data-d="1">+</button></span>` : ""}</div>
<div class="inv">${inv}</div>${admin ? '<div class="row" style="margin-top:4px"><input id="nwadd" placeholder="Novo item…" style="flex:1"><button class="b am" data-a="nw" data-op="addi">ADICIONAR</button></div>' : ""}`;
      const html = `<div class="tb"><span>▸ ${esc(c.name)}</span><span class="row">${typeof sb === "function" ? sb(c) : ""}<button class="b s" data-a="nwexpchar" title="Baixar só este personagem (.json)">⇧ EXPORTAR</button>${admin ? '<button class="b s" data-a="edit">EDIT</button>' : ""}<button class="b s" data-a="close">FECHAR</button></span></div>
<div class="pd sh nwm"><div><div class="im">${im(c, "SEM IMAGEM")}</div></div><div>
<div class="two nw-two-vitals">${bar(h[0], h[1], "hp")}${bar(s[0], s[1], "sn")}</div>${resourceSummary(c)}${typeof lostVitalsControls === "function" ? lostVitalsControls(c) : ""}
<div class="row nwtabs">${[["main", "PERSONAGEM"], ["cmb", "COMBATE"], ["inv", "INVENTÁRIO"], ["imp", "ARMADURA"], ...(dtOn() ? [] : [["res", "RECURSOS"]])].map(([k, t]) => `<button class="b${tab == k ? " on" : ""}" data-a="tab" data-k="${k}" aria-pressed="${tab == k}">${t}</button>`).join("")}</div>${body}</div></div>`;
      const el = $("#v");
      if (el) {
        el._h = null;
        setH(el, html);
        el.classList.remove("hid");
        a11y(el);
      }
      document.body.classList.add("full");
    } catch (err) {
      console.error("Nightway view error", err);
      const el = $("#v");
      if (el) {
        el._h = null;
        el.innerHTML = `<div class="tb"><span>▸ Erro ao abrir personagem</span><button class="b s" data-a="close">FECHAR</button></div><div class="pd"><div class="pz">${esc(err && err.message ? err.message : String(err))}</div><div class="mt">Abra o console (F12) para detalhes. Tente recarregar a página.</div></div>`;
        el.classList.remove("hid");
      }
    }
  }
  function act(t) {
    const d = t.dataset, id = sel, c = cur();
    const e = (fn) => mut((n) => { init(n); fn(n.nw, n); });
    switch (d.op) {
      case "st": return e((w) => (w.st[d.k] = cl(base({ nw: w }, d.k) + +d.d, MIN, MAX)));
      case "roll": return doRoll(c, d.k);
      case "hp": return lostUser ? lostAdjustVital(c.id, "hp", +d.d) : e((w, n) => (n.hp[0] = cl(n.hp[0] + +d.d, 0, n.hp[1])));
      case "hit": {
        if (dtOn()) { const w = c.nw.dtw; return doRoll(c, w.stat || "STRENGTH", "Hit · " + (w.n || "Weapon")); }
        const x = c.nw.weapons[+d.i]; return doRoll(c, x.stat || "CARNE", "Acerto · " + (x.n || "Arma")); }
      case "dmg": { const x = dtOn() ? c.nw.dtw : c.nw.weapons[+d.i], r = R(x.f); return show(c.name, (dtOn() ? "Damage · " : "Dano · ") + (x.n || (dtOn() ? "Weapon" : "Arma")), r, mDmg(c) ? [["equip.", mDmg(c)]] : []); }
      case "skill": {
        const s = c.nw.skills[+d.i], cost = Math.max(0, Math.floor(num(s.cost)));
        if (c.san[0] < cost) return alert(`Stamina insuficiente (${c.san[0]}/${cost}).`);
        if (cost) lostUser ? lostAdjustVital(c.id, "san", -cost) : mut((n) => (n.san[0] = cl(n.san[0] - cost, 0, n.san[1])));
        return s.stat ? doRoll(c, s.stat, "Ação · " + s.n) : show(c.name, "Ação · " + s.n, R("1d2"), []);
      }
      case "pericia": {
        const s = c.nw.pericias[+d.i];
        const label = "Perícia · " + (s.n || s.f || s.stat);
        return s.f ? show(c.name, label, R(s.f), []) : doRoll(c, s.stat, label);
      }
      case "toggle": return e((w) => { const [k, i] = d.p.split("."); w[k][i].off = !w[k][i].off; });
      case "addammo": if (!canEdit()) return; return e((w) => w.resources.ammo.push({ n: "", d: "", qty: 0 }));
      case "delammo": if (!canEdit()) return; return e((w) => w.resources.ammo.splice(+d.i, 1));
      case "addcomponent": if (!canEdit()) return; return e((w) => w.resources.components.push({ n: "", d: "", qty: 0 }));
      case "delcomponent": if (!canEdit()) return; return e((w) => w.resources.components.splice(+d.i, 1));
      case "addskill": return e((w) => w.skills.push({ n: "", cost: 1, stat: "", d: "" }));
      case "delskill": return e((w) => w.skills.splice(+d.i, 1));
      case "addpericia": return e((w) => w.pericias.push({ n: "", f: "", d: "" }));
      case "delpericia": return e((w) => w.pericias.splice(+d.i, 1));
      case "slot": return e((w) => {
        // Manual override of inventory slots
        w._slotsManual = true;
        w.slots = Math.max(1, (w.slots != null ? w.slots : slots({ nw: w })) + +d.d);
      });
      case "rmi": return e((w, n) => n.inv.splice(+d.i, 1));
      case "addi": { const v = $("#nwadd")?.value.trim(); if (v) e((w, n) => n.inv.push(v)); }
    }
  }
  /* ---- single-character JSON export / import (works across sessions) ---- */
  const CHAR_FMT = "L.O.S.T. character";
  const fslug = (v) => String(v || "personagem").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "personagem";
  function exportChar() {
    const c = typeof cur === "function" ? cur() : null;
    if (!c) return;
    const ch = J(c);
    delete ch.libraryId; delete ch.last;
    const pack = { format: CHAR_FMT, mode: "nightway", version: 1, exportedAt: new Date().toISOString(), character: ch };
    const a = document.createElement("a"), u = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" }));
    a.href = u;
    a.download = "nightway_char_" + fslug(c.name) + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  async function importChar(file) {
    let txt = await file.text();
    if (txt.charCodeAt(0) === 0xfeff) txt = txt.slice(1);
    const p = JSON.parse(txt);
    let ch = p;
    if (p && Array.isArray(p.characters)) {
      if (p.characters.length !== 1) throw new Error("Este arquivo é uma sessão completa. Use LOAD SESSION JSON para ela.");
      ch = p.characters[0];
    } else if (p && p.character) ch = p.character;
    if (p && p.mode === "lost") throw new Error("Este personagem é do modo LOST, não do NIGHTWAY.");
    if (!ch || typeof ch !== "object" || Array.isArray(ch) || !ch.nw || typeof ch.nw !== "object")
      throw new Error("Este arquivo não é um personagem Nightway.");
    const n = J(ch);
    delete n.libraryId;
    n.name = String(n.name || "Novo Personagem");
    let id = "nw-" + Date.now();
    while (C.some((x) => x.id === id)) id += "x";
    n.id = id;
    n.order = C.length + 1;
    init(n);
    mth(n);
    put(n);
    ed = null;
    editFromLibrary = false;
    sel = n.id;
    location.hash = n.id;
    view(n);
  }
  function boot() {
    XP.nw = act;
    XP.nwexpchar = exportChar;
    XP.nwimpchar = () => { if (!on() || !admin) return; const f = document.getElementById("nwcf"); if (f) f.click(); };
    document.addEventListener("change", async (ev) => {
      const t = ev.target;
      if (t.id !== "nwcf") return;
      try {
        if (!on() || !admin || !t.files?.[0]) return;
        await importChar(t.files[0]);
      } catch (x) {
        console.error(x);
        alert("Não foi possível importar: " + (x instanceof SyntaxError ? "o arquivo não é um JSON válido." : x.message || "arquivo não suportado."));
      } finally { t.value = ""; }
    });
    document.addEventListener("change", (ev) => {
      const t = ev.target, p = t.dataset?.nw;
      if (!p || !on() || !admin) return;
      let v = t.type === "checkbox" ? t.checked : t.type === "number" ? num(t.value) : t.value;
      if (p === "nw.pool") v = cl(Math.round(v), 0, 99);
      mut((n) => { init(n); if (p === "name") n.name = String(v).trim() || n.name; else setPath(n, p, v); if (p.startsWith("nw.resources.") || p.startsWith("nw.dt")) init(n); });
    });
  }
  return { mode: () => Mode.id, on, mods, hp, sta, slots, ini, view, boot, bar, summary: resourceSummary, dtBonus, STATS: K, MIN, MAX, BASE_STAT };
})();
