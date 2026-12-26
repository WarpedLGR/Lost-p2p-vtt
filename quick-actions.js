/* Global quick-action dock.
   Uses the character sheet's existing action buttons as the single source of truth:
   no duplicate dice, stamina/SAN, weapon, or multiplayer logic is introduced. */
(function () {
  "use strict";

  var $ = function (selector, root) { return (root || document).querySelector(selector); };
  var clean = function (value) { return String(value || "").replace(/\s+/g, " ").trim(); };
  var dock = $("#dock");
  var quick = $("#dock-quick");
  var panel = $("#qr");
  var rollPanel = $("#roll-panel");
  var rollToggle = $("#roll-toggle");
  if (!dock || !quick || !panel) return;

  dock.classList.add("qa-global-dock");
  panel.classList.add("qa-global-quick");
  panel.setAttribute("aria-modal", "false");
  panel.setAttribute("aria-label", "Quick actions");

  var isOpen = function () {
    var sheet = $("#v");
    return !!sheet && !sheet.classList.contains("hid") && sheet.children.length > 0;
  };
  var isNightway = function () { return document.body.classList.contains("nw"); };
  var isDelta = function () { return document.body.classList.contains("dt"); };
  var ownCharacterButton = function () { return $('[data-a="mycharacter"]'); };

  function groupsForMode() {
    var statsSelector = isDelta() || isNightway()
      ? '#v [data-a="nw"][data-op="roll"]'
      : '#v [data-a="rs"]';
    var groups = [{ title: "QUICK STATS", tab: "main", selector: statsSelector }];
    if (isDelta()) return groups.concat([
      { title: "QUICK WEAPON", tab: "gear", selector: '#v [data-a="nw"][data-op="hit"],#v [data-a="nw"][data-op="dmg"]' }
    ]);
    if (isNightway()) return groups.concat([
      { title: "QUICK ABILITY", tab: "cmb", selector: '#v [data-a="nw"][data-op="skill"]' },
      { title: "QUICK WEAPON", tab: "cmb", selector: '#v [data-a="nw"][data-op="hit"],#v [data-a="nw"][data-op="dmg"]' },
      { title: "QUICK SKILL", tab: "cmb", selector: '#v [data-a="nw"][data-op="pericia"]' }
    ]);
    return groups.concat([
      { title: "QUICK ABILITY", tab: "cmb", selector: '#v [data-a="ua"]' },
      { title: "QUICK WEAPON", tab: "cmb", selector: '#v [data-a="rw"]' }
    ]);
  }

  function selectTab(tab, done) {
    var sheet = $("#v");
    var button = sheet && sheet.querySelector('[data-a="tab"][data-k="' + tab + '"]');
    if (button && !button.classList.contains("on")) {
      button.click();
      window.setTimeout(done, 100);
    } else {
      window.setTimeout(done, 0);
    }
  }

  function captureActions(group) {
    return Array.prototype.slice.call(document.querySelectorAll(group.selector))
      .filter(function (button) {
        return !button.disabled && button.getAttribute("aria-disabled") !== "true";
      })
      .map(function (button) {
        var identity = {};
        ["a", "op", "k", "i", "m"].forEach(function (key) {
          if (button.dataset[key] !== undefined) identity[key] = button.dataset[key];
        });
        return {
          title: group.title,
          tab: group.tab,
          selector: group.selector,
          identity: identity,
          name: actionName(button),
          detail: clean(button.textContent) || group.title
        };
      });
  }

  function collectAllActions() {
    var sheet = $("#v");
    var activeTabButton = sheet && sheet.querySelector('[data-a="tab"].on');
    var originalTab = activeTabButton && activeTabButton.dataset.k;
    var groups = groupsForMode();
    var collected = [];

    // The character sheet renders only its active tab. Switch synchronously
    // so each mode-specific action group exists before capturing its buttons.
    groups.forEach(function (group) {
      var tabButton = sheet && sheet.querySelector('[data-a="tab"][data-k="' + group.tab + '"]');
      if (tabButton && !tabButton.classList.contains("on")) tabButton.click();
      collected.push({ title: group.title, actions: captureActions(group) });
    });

    // Restore the player's previous view without introducing timer delays.
    if (originalTab) {
      var restoreButton = sheet && sheet.querySelector('[data-a="tab"][data-k="' + originalTab + '"]');
      if (restoreButton && !restoreButton.classList.contains("on")) restoreButton.click();
    }
    return collected;
  }

  function findCurrentAction(action) {
    var candidates = document.querySelectorAll(action.selector);
    for (var i = 0; i < candidates.length; i++) {
      var button = candidates[i], match = true;
      Object.keys(action.identity).forEach(function (key) {
        if (button.dataset[key] !== action.identity[key]) match = false;
      });
      if (match && !button.disabled) return button;
    }
    return null;
  }

  function actionName(button) {
    var wrap = button.closest(".nwstat,.nwslot,.wb,.ab,tr");
    if (!wrap) return clean(button.textContent) || "Roll";
    if (wrap.matches("tr")) {
      var cell = wrap.querySelector("th");
      if (cell) return clean(cell.textContent);
    }

    // In the NIGHTWAY author view, the item title is an editable input rather
    // than visible heading text. Read that value for each individual perícia
    // (and ability) so Quick Skill never degenerates into a list of "ROLAR".
    if (button.dataset.a === "nw" &&
        (button.dataset.op === "pericia" || button.dataset.op === "skill")) {
      var itemName = wrap.querySelector('input[data-nw$=".n"]');
      if (itemName && clean(itemName.value)) return clean(itemName.value);
    }

    var heading = wrap.querySelector(".nwsn b,.row > b,b.o,.row b,b");
    return clean(heading && heading.textContent) || clean(button.textContent) || "Roll";
  }

  function makeActionButton(action) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "b qa-action";
    var name = document.createElement("span");
    name.className = "qa-action-name";
    name.textContent = action.name;
    var detail = document.createElement("span");
    detail.className = "qa-action-detail";
    detail.textContent = action.detail;
    button.append(name, detail);
    button.addEventListener("click", function () {
      selectTab(action.tab, function () {
        var original = findCurrentAction(action);
        if (!original) {
          renderPanel(latestGroups);
          return;
        }
        original.click();
        closePanel(false);
      });
    });
    return button;
  }

  var latestGroups = [];

  function renderPanel(groups) {
    if (groups) latestGroups = groups;
    groups = latestGroups;
    panel.replaceChildren();
    var mode = isDelta() ? "DELTATWIST" : isNightway() ? "NIGHTWAY" : "LOST";
    var header = document.createElement("div");
    header.className = "qr-h qa-header";
    var title = document.createElement("span");
    title.textContent = isDelta() ? "◆ DELTATWIST · QUICK DICE" : "⚄ " + mode + " · QUICK ACTIONS";
    var close = document.createElement("button");
    close.type = "button";
    close.className = "b s";
    close.textContent = "✕ CLOSE";
    close.setAttribute("aria-label", "Close quick actions");
    close.addEventListener("click", function () { closePanel(true); });
    header.append(title, close);
    panel.append(header);

    if (!isOpen()) {
      var missing = document.createElement("div");
      missing.className = "qa-empty";
      missing.textContent = ownCharacterButton()
        ? "Your assigned character sheet is not available yet. Reopen QUICK after your character loads."
        : "Open a character sheet first. Connected players are taken straight to their assigned character.";
      panel.append(missing);
      return;
    }

    (groups || []).forEach(function (group) {
      var section = document.createElement("section");
      section.className = "qa-section";
      var heading = document.createElement("h3");
      heading.textContent = group.title;
      section.append(heading);
      if (!group.actions.length) {
        var empty = document.createElement("div");
        empty.className = "qa-empty";
        empty.textContent = "No " + group.title.toLowerCase().replace("quick ", "") + " actions available on this character.";
        section.append(empty);
      } else {
        var grid = document.createElement("div");
        grid.className = "qa-grid";
        group.actions.slice(0, 60).forEach(function (action) {
          grid.append(makeActionButton(action));
        });
        section.append(grid);
      }
      panel.append(section);
    });
  }

  function showPanel(groups) {
    if (rollPanel) rollPanel.classList.remove("open");
    if (rollToggle) rollToggle.setAttribute("aria-expanded", "false");
    renderPanel(groups);
    panel.hidden = false;
    quick.setAttribute("aria-expanded", "true");
  }

  function closePanel(refocus) {
    panel.hidden = true;
    quick.setAttribute("aria-expanded", "false");
    if (refocus) quick.focus({ preventScroll: true });
  }

  function prepareAndShow() {
    if (isOpen()) {
      showPanel(collectAllActions());
      return;
    }

    // The sheet may be created asynchronously after a player opens their
    // assigned character. Observe the sheet instead of polling with delays.
    showPanel([]);
    var sheet = $("#v");
    if (!sheet || !window.MutationObserver) return;
    var observer = new MutationObserver(function () {
      if (!isOpen()) return;
      observer.disconnect();
      renderPanel(collectAllActions());
    });
    observer.observe(sheet, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  }

  function openPanel() {
    var mine = ownCharacterButton();
    // Only open the assigned sheet if one is not already open; avoid toggling
    // an already-open sheet closed on every Quick click.
    if (!isOpen() && mine) mine.click();
    prepareAndShow();
  }

  // Replace the phone-only quick-roll builder with one mode-aware panel on every screen size.
  quick.onclick = function () {
    if (panel.hidden) openPanel();
    else closePanel(false);
  };

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !panel.hidden) closePanel(true);
  });
  document.addEventListener("pointerdown", function (event) {
    if (!panel.hidden && !panel.contains(event.target) && !dock.contains(event.target)) closePanel(false);
  });

  // The INIT badge used to share the phone dock's left edge with QUICK. Move it to the
  // opposite edge and keep it below the quick-action popover's stacking layer.
  var style = document.createElement("style");
  style.id = "qa-global-styles";
  style.textContent = `
    @media (min-width:701px) {
      #dock.qa-global-dock {
        display:grid!important; grid-template-columns:74px 74px; gap:6px;
        position:fixed; right:14px; bottom:14px; left:auto; z-index:75;
        width:170px; min-height:58px; padding:6px;
        box-sizing:border-box; background:#120a1a; border:1px solid var(--b);
        border-top:2px solid var(--b); border-radius:10px; box-shadow:0 6px 24px #000c;
      }
      body.nw #dock.qa-global-dock { background:#101010; }
      body.dt #dock.qa-global-dock { background:#000; border-color:var(--yl); }
      #dock.qa-global-dock .b { min-height:44px; justify-content:center; }
      #dock.qa-global-dock #dock-sheet,#dock.qa-global-dock #dock-quick { width:100%; flex-direction:column; gap:2px; }
      #qr.qa-global-quick { display:block!important; position:fixed; right:14px; left:auto; bottom:82px; z-index:76;
        width:min(500px,calc(100vw - 28px)); max-height:min(58vh,560px); overflow:auto; overscroll-behavior:contain;
        background:#160c1f; border:2px solid var(--b); border-radius:10px; box-shadow:0 8px 28px #000d; }
      body.nw #qr.qa-global-quick { background:#101010; border-color:#666; }
      body.dt #qr.qa-global-quick { background:#000; border-color:var(--yl); }
      #qr.qa-global-quick[hidden] { display:none!important; }
    }
    .qa-header { position:sticky; top:0; z-index:2; display:flex; align-items:center; justify-content:space-between;
      gap:8px; padding:8px 10px; background:#1d0e2e; font-weight:700; letter-spacing:1px; }
    body.nw .qa-header { background:#181818; }
    body.dt .qa-header { background:#000; border-bottom:2px solid var(--yl); }
    .qa-section { padding:8px; border-top:1px solid var(--d); }
    .qa-section h3 { margin:0 0 6px; font-size:var(--fs-0,11px); letter-spacing:1px; }
    .qa-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(145px,1fr)); gap:6px; }
    .qa-action { display:flex!important; flex-direction:column; align-items:flex-start!important; justify-content:center; gap:2px!important;
      min-width:0; min-height:48px; padding:6px 9px!important; text-align:left; overflow:hidden; }
    .qa-action-name,.qa-action-detail { display:block; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .qa-action-name { font-weight:700; }
    .qa-action-detail { font-size:var(--fs-0,11px); opacity:.78; }
    .qa-empty { padding:8px; color:var(--dim,#999); font-size:var(--fs-0,11px); }
    @media (max-width:700px) {
      #rd-badge { left:auto!important; right:max(10px,var(--safe-r,0px))!important; z-index:74!important; }
      #qr.qa-global-quick { z-index:76; }
    }
  `;
  document.head.append(style);
})();