/* ux.js — phone dock (latest roll · quick rolls · my sheet), author-panel collapse, a11y.
   Pure DOM helpers: only reads the page and proxies clicks to existing buttons. No app.js changes. */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var el = function (tag, props, html) { var e = document.createElement(tag); if (props) Object.assign(e, props); if (html) e.innerHTML = html; return e; };
  var mq = window.matchMedia("(max-width:700px)");
  var L = $("#L"), T = $("#T"), rollBtn = $("#roll-toggle"), panel = $("#roll-panel");
  var store = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

  /* ---------- a11y: strengthen the roll log live region ---------- */
  if (L) { L.setAttribute("aria-relevant", "additions"); L.setAttribute("aria-atomic", "false"); L.setAttribute("tabindex", "0"); L.setAttribute("aria-label", "Roll history, newest first"); }

  /* ---------- author panel: primary row always, the rest behind MORE ---------- */
  var adm = $("#adm");
  if (adm) {
    var kids = Array.prototype.slice.call(adm.children), firstRow = adm.querySelector(":scope > .pd.row");
    var seen = false;
    kids.forEach(function (k) {
      if (k === firstRow) { seen = true; return; }
      if (seen && k.tagName !== "INPUT") k.classList.add("adm-extra");
    });
    var more = el("button", { type: "button", id: "adm-more", className: "b s" });
    var tbRow = adm.querySelector(".tb .row");
    var setMin = function (min) {
      adm.classList.toggle("min", min);
      more.textContent = min ? "MORE ▾" : "LESS ▴";
      more.setAttribute("aria-expanded", String(!min));
      more.setAttribute("aria-label", min ? "Show more author tools" : "Hide extra author tools");
      store.set("ux-adm-min", min ? "1" : "0");
    };
    more.onclick = function () { setMin(!adm.classList.contains("min")); };
    (tbRow || adm.querySelector(".tb")).append(more);
    setMin(store.get("ux-adm-min") !== "0");
  }

  /* ---------- phone dock ---------- */
  var dock = el("div", { id: "dock" });
  dock.setAttribute("role", "toolbar"); dock.setAttribute("aria-label", "Table controls");
  var bSheet = el("button", { type: "button", className: "b", id: "dock-sheet" }, '<span class="ic" aria-hidden="true">☰</span><span>MY SHEET</span>');
  var bQuick = el("button", { type: "button", className: "b", id: "dock-quick" }, '<span class="ic" aria-hidden="true">⚄</span><span>QUICK</span>');
  var bRoll = el("button", { type: "button", className: "b", id: "dock-roll" },
    '<span class="dr-txt"><span class="dr-tag">LAST ROLL</span><span class="dr-line">No rolls yet</span></span><span class="dr-tot" aria-hidden="true">–</span><span class="dr-car" aria-hidden="true">▲</span>');
  bQuick.setAttribute("aria-haspopup", "dialog"); bQuick.setAttribute("aria-expanded", "false"); bQuick.setAttribute("aria-controls", "qr");
  bRoll.setAttribute("aria-label", "Latest roll. Open roll history"); bRoll.setAttribute("aria-expanded", "false"); bRoll.setAttribute("aria-controls", "L");
  dock.append(bSheet, bQuick, bRoll);

  var qr = el("div", { id: "qr", hidden: true });
  qr.setAttribute("role", "dialog"); qr.setAttribute("aria-label", "Quick rolls");
  document.body.append(dock, qr);

  var isAdmin = function () { try { return !!admin; } catch (e) { return false; } };
  var myBtn = function () { return $('[data-a="mycharacter"]'); };
  var goTab = function (t) { var b = $('#ui-tabs [data-t="' + t + '"]'); if (b && !b.hidden) b.click(); };
  var sheetOpen = function () { var v = $("#v"); return !!v && !v.classList.contains("hid") && v.children.length > 0; };

  function refreshSheetBtn() {
    var admin_ = isAdmin(), mine = !!myBtn();
    bSheet.lastChild.textContent = admin_ ? "TABLE" : "MY SHEET";
    bSheet.firstChild.textContent = admin_ ? "◉" : "☰";
    bSheet.disabled = !admin_ && !mine && !sheetOpen();   // slot stays, never disappears
  }
  bSheet.onclick = function () {
    closeQuick();
    if (isAdmin()) { goTab("main"); window.scrollTo({ top: 0 }); return; }
    var b = myBtn(); if (b) b.click();
  };

  /* ---------- quick rolls: proxies to the open sheet's real buttons ---------- */
  var ROLL_SEL = '#v [data-a="rs"],#v [data-a="rw"],#v [data-a="nw"][data-op="roll"],#v [data-a="nw"][data-op="pericia"],#v [data-a="nw"][data-op="skill"],#v [data-a="nw"][data-op="hit"],#v [data-a="nw"][data-op="dmg"]';
  var clean = function (t) { return (t || "").replace(/\s+/g, " ").trim(); };
  function labelFor(b) {
    var c;
    if ((c = b.closest("tr")) && c.querySelector("th,td")) return clean(c.querySelector("th,td").textContent);
    if ((c = b.closest(".nwstat")) && c.querySelector(".nwsn b")) return clean(c.querySelector(".nwsn b").textContent);
    if ((c = b.closest(".nwslot,.wb,.ab")) && c.querySelector("b")) return clean(c.querySelector("b").textContent);
    return clean(b.textContent);
  }
  function buildQuick() {
    qr.replaceChildren();
    var head = el("div", { className: "qr-h" }, "<span>⚄ QUICK ROLLS</span>");
    var x = el("button", { type: "button", className: "b s", textContent: "✕ CLOSE" });
    x.setAttribute("aria-label", "Close quick rolls"); x.onclick = function () { closeQuick(true); };
    head.append(x);
    var grid = el("div", { className: "qr-grid" });
    var btns = sheetOpen() ? Array.prototype.slice.call(document.querySelectorAll(ROLL_SEL)).filter(function (b) { return !b.disabled; }).slice(0, 40) : [];
    if (!btns.length) grid.append(el("div", { className: "mt qr-empty", textContent: isAdmin() ? "Open a character sheet to see its rolls here." : "Open MY SHEET first — its rolls will appear here." }));
    btns.forEach(function (b) {
      var q = el("button", { type: "button", className: "b" });
      q.append(el("span", { className: "qr-n", textContent: labelFor(b) || "Roll" }), el("span", { className: "qr-f", textContent: clean(b.textContent) }));
      q.onclick = function () { b.click(); };
      grid.append(q);
    });
    qr.append(head, grid);
  }
  function openQuick() {
    if (!sheetOpen() && !isAdmin() && myBtn()) { myBtn().click(); setTimeout(function () { buildQuick(); show(); }, 200); return; }
    buildQuick(); show();
    function show() {
      if (panel) panel.classList.remove("open"); syncAria();
      qr.hidden = false; bQuick.setAttribute("aria-expanded", "true");
      var f = qr.querySelector(".qr-grid .b") || qr.querySelector(".qr-h .b"); if (f) f.focus({ preventScroll: true });
    }
  }
  function closeQuick(refocus) { if (qr.hidden) return; qr.hidden = true; bQuick.setAttribute("aria-expanded", "false"); if (refocus) bQuick.focus(); }
  bQuick.onclick = function () { qr.hidden ? openQuick() : closeQuick(); };

  /* ---------- history: one tap on the latest-roll slot ---------- */
  function syncAria() { bRoll.setAttribute("aria-expanded", String(!!panel && panel.classList.contains("open"))); }
  bRoll.onclick = function () {
    closeQuick();
    var t = document.body.dataset.tab; if (t === "lib" || t === "session") goTab("main");
    if (rollBtn) rollBtn.click(); syncAria();
  };
  if (panel) new MutationObserver(syncAria).observe(panel, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { closeQuick(true); setTimeout(syncAria); } });
  document.addEventListener("pointerdown", function (e) {
    if (!qr.hidden && !qr.contains(e.target) && !dock.contains(e.target)) closeQuick();
  });

  /* ---------- latest roll mirrored into the dock (fixed slots = nothing shifts) ---------- */
  var tag = bRoll.querySelector(".dr-tag"), line = bRoll.querySelector(".dr-line"), tot = bRoll.querySelector(".dr-tot");
  var lastFx = { v: "", ts: 0 }, first = true, pingT;
  if (T) new MutationObserver(function (ms) {
    ms.forEach(function (m) { m.addedNodes.forEach(function (n) {
      if (n.nodeType !== 1) return;
      var t = n.querySelector(".tot");
      if (t) lastFx = { v: t.classList.contains("cr") ? "cr" : t.classList.contains("fl") ? "fl" : "", ts: Date.now() };
    }); });
  }).observe(T, { childList: true });

  function syncRoll() {
    var f = L && L.querySelector(".lg");
    if (!f) { tag.textContent = "LAST ROLL"; line.textContent = "No rolls yet"; tot.textContent = "–"; dock.dataset.fx = ""; return; }
    var fx = Date.now() - lastFx.ts < 500 ? lastFx.v : "";
    dock.dataset.fx = fx;
    var totals = f.querySelectorAll("b.o"), t = totals.length ? totals[totals.length - 1].textContent : "";
    var txt = clean(f.textContent).replace(/^\[[^\]]*\]\s*/, "");
    tag.textContent = fx === "cr" ? "★ CRITICAL" : fx === "fl" ? "✕ FAILURE" : "LAST ROLL";
    line.textContent = txt; tot.textContent = t || "–";
    bRoll.setAttribute("aria-label", "Latest roll: " + txt + ". Open roll history");
    if (!first) {
      if (panel && !panel.classList.contains("open")) { dock.classList.add("ping"); clearTimeout(pingT); pingT = setTimeout(function () { dock.classList.remove("ping"); }, 700); }
      if (navigator.vibrate) { try { navigator.vibrate(fx ? [30, 40, 30] : 15); } catch (e) {} }
    }
    first = false;
  }
  if (L) new MutationObserver(syncRoll).observe(L, { childList: true });
  syncRoll();

  /* ---------- roll popups: always closable ---------- */
  if (panel && rollBtn) {
    var closeB = el("button", { type: "button", className: "b rp-close", textContent: "✕" });
    closeB.setAttribute("aria-label", "Close roll history");
    closeB.onclick = function () { if (panel.classList.contains("open")) rollBtn.click(); syncAria(); };
    var tb = panel.querySelector(".tb"); if (tb) tb.append(closeB);
    document.addEventListener("pointerdown", function (e) {      // tap outside the sheet closes it
      if (mq.matches && panel.classList.contains("open") && !panel.contains(e.target) && !dock.contains(e.target) && !qr.contains(e.target)) { rollBtn.click(); syncAria(); }
    });
  }
  if (T) T.addEventListener("click", function (e) {              // tap a dice toast anywhere to dismiss it
    var w = e.target.closest && e.target.closest("#T>.w");
    if (w && !e.target.closest("[data-a]")) w.remove();
  });

  /* ---------- keep the sheet button honest ---------- */
  var ws = $("#workspace-tools"), v = $("#v");
  var mo = new MutationObserver(refreshSheetBtn);
  if (ws) mo.observe(ws, { childList: true, subtree: true });
  if (v) mo.observe(v, { childList: true, attributes: true, attributeFilter: ["class"] });
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-auth-action]")) setTimeout(refreshSheetBtn, 300); });
  setInterval(function () { if (!document.hidden) refreshSheetBtn(); }, 1500);   // role changes (admin/player) are not DOM events
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refreshSheetBtn(); });
  refreshSheetBtn();
  if (mq.addEventListener) mq.addEventListener("change", function () { closeQuick(); });
})();
