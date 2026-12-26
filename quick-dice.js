/* Universal quick dice + DELTATWIST sheet polish + roll-toast close-button fix.
   Loaded after quick-actions.js and reuses the app's validated R()/show() dice pipeline. */
(function () {
  "use strict";
  var panel = document.getElementById("qr");
  if (!panel) return;

  function addUniversalDice() {
    if (!panel.isConnected || panel.querySelector(".qa-universal-dice")) return;
    var form = document.createElement("form");
    form.className = "qa-universal-dice";
    form.setAttribute("aria-label", "Quick dice roll");

    var label = document.createElement("label");
    label.textContent = "QUICK DICE · ANY MODE";
    label.htmlFor = "qa-dice-formula";
    var row = document.createElement("div");
    row.className = "qa-dice-row";
    var input = document.createElement("input");
    input.id = "qa-dice-formula";
    input.type = "text";
    input.inputMode = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.maxLength = 50;
    input.placeholder = "1d20+3";
    input.setAttribute("aria-label", "Dice formula, for example 2d6+4");
    var roll = document.createElement("button");
    roll.type = "submit";
    roll.className = "b am";
    roll.textContent = "ROLL";
    row.append(input, roll);
    var hint = document.createElement("div");
    hint.className = "qa-dice-hint";
    hint.textContent = "NdS+B · e.g. 2d6+4 · works in LOST, NIGHTWAY and DELTATWIST";
    form.append(label, row, hint);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var formula = input.value.trim();
      if (typeof window.R !== "function" || typeof window.show !== "function") {
        hint.textContent = "Dice roller is still loading. Try again in a moment.";
        return;
      }
      var result = window.R(formula);
      if (!result) {
        hint.textContent = "Invalid formula. Use NdS+B, e.g. 2d6+4 (1–100 dice, 2–10000 sides).";
        input.focus();
        return;
      }
      var who = (document.getElementById("who")?.textContent || "QUICK DICE").trim();
      window.show(who || "QUICK DICE", "Quick Dice · " + formula, result, []);
      hint.textContent = "Rolled " + formula + ".";
      input.select();
    });

    var header = panel.querySelector(".qa-header,.qr-h");
    if (header) header.insertAdjacentElement("afterend", form);
    else panel.prepend(form);
  }

  function polishDeltaTwistSheet() {
    if (!document.body.classList.contains("dt")) return;
    var sheet = document.getElementById("v");
    if (!sheet || sheet.classList.contains("hid")) return;
    var content = sheet.querySelector(":scope > .pd");
    if (!content) return;
    var portrait = content.querySelector(":scope > .dt-im");
    var movedTop = content.querySelector(":scope > .dt-sheet-top");
    if (!portrait && movedTop) { applyDtColor(sheet, content, movedTop); return; }
    var heading = Array.prototype.find.call(content.querySelectorAll(":scope > .nwhead"), function (node) {
      return node.textContent.trim().toUpperCase() === "HP";
    });
    var hp = heading && heading.nextElementSibling;
    if (!portrait || !heading || !hp || !hp.classList.contains("nwstat")) return;

    var top = content.querySelector(":scope > .dt-sheet-top");
    if (!top) {
      top = document.createElement("div");
      top.className = "dt-sheet-top";
      var vitals = document.createElement("div");
      vitals.className = "dt-sheet-hp";
      top.append(portrait, vitals);
      vitals.append(heading, hp);
      content.insertBefore(top, content.firstChild);
    }
    applyDtColor(sheet, content, top);
  }

  function applyDtColor(sheet, content, top) {
    var color = "#ffffff";
    var title = sheet.querySelector(":scope > .tb > span");
    var editor = content.querySelector('input[data-nw="color"]');
    var swatch = content.querySelector(".dtsw");
    var titleColor = title && title.style.color;
    var candidate = editor?.value || (swatch && swatch.style.backgroundColor) || titleColor || "";
    if (/^#[0-9a-f]{6}$/i.test(candidate)) color = candidate;
    else if (/^rgb\(/i.test(candidate)) color = candidate;

    var hpBox = top.querySelector(".dt-sheet-hp");
    // deltatwist.css paints every .dttp bar from --dt-c (with !important), so the sheet needs it too
    if (hpBox) { hpBox.style.setProperty("--dt-hp-color", color); hpBox.style.setProperty("--dt-c", color); }
  }

  var style = document.createElement("style");
  style.id = "qa-universal-dice-styles";
  style.textContent = `
    .qa-universal-dice{padding:10px;border-bottom:1px solid var(--d,#555);display:grid;gap:6px}
    .qa-universal-dice>label{font-size:11px;letter-spacing:1px;font-weight:700}
    .qa-dice-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:stretch}
    .qa-dice-row input{width:100%;min-width:0;box-sizing:border-box}
    .qa-dice-row button{min-width:76px}
    .qa-dice-hint{font-size:11px;color:var(--dim,#999);line-height:1.35}
    body.dt .qa-universal-dice{border-bottom:2px solid var(--faint)}
    body.dt .qa-universal-dice>label{color:var(--yl)}
    body.dt .qa-dice-row input{background:#000;color:#fff;border:2px solid var(--line);font:20px VT323,monospace;min-height:40px}
    body.dt .dt-sheet-top{display:grid;grid-template-columns:minmax(128px,200px) minmax(0,1fr);gap:14px;align-items:start;margin-bottom:12px}
    body.dt .dt-sheet-top .dt-im{width:100%;height:auto;aspect-ratio:1;margin:0;min-width:0}
    body.dt .dt-sheet-hp{min-width:0;--dt-hp-color:#fff}
    body.dt .dt-sheet-hp .nwhead{margin-top:0}
    body.dt .dt-sheet-hp .nwv{color:var(--dt-hp-color)!important}
    body.dt .dt-sheet-hp .dttp i{background-color:var(--dt-hp-color)!important}
    body.dt .dt-sheet-hp .dttp{background:#242424!important}
    #T>.w>.tb{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:nowrap}
    #T>.w>.tb>span:first-child{flex:1 1 auto;min-width:0;overflow-wrap:anywhere;word-break:normal}
    #T>.w>.tb>button{position:static!important;inset:auto!important;flex:0 0 38px;width:38px;min-width:38px;height:36px;margin:0!important;padding:0!important;display:inline-flex;align-items:center;justify-content:center}
    @media(max-width:700px){body.dt .dt-sheet-top{grid-template-columns:minmax(112px,144px) minmax(0,1fr);gap:10px}}
    @media(max-width:360px){body.dt .dt-sheet-top{grid-template-columns:112px minmax(0,1fr);gap:8px}}
  `;
  document.head.append(style);

  var observer = new MutationObserver(function () {
    addUniversalDice();
    polishDeltaTwistSheet();
  });
  observer.observe(panel, { childList: true, subtree: true });
  var sheet = document.getElementById("v");
  if (sheet) observer.observe(sheet, { childList: true, subtree: true });
  document.addEventListener("click", function (event) {
    if (event.target.closest('[data-a="edit"],[data-a="close"],[data-a="nw"]')) {
      window.setTimeout(polishDeltaTwistSheet, 0);
    }
  });
  document.addEventListener("input", function (event) {
    if (event.target.matches('input[data-nw="color"]')) polishDeltaTwistSheet();
  });
  addUniversalDice();
  polishDeltaTwistSheet();
})();
