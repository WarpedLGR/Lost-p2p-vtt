# ◉ L.O.S.T. — Peer-to-Peer Virtual Tabletop (VTT)

**L.O.S.T.** is a serverless, browser-based multiplayer Virtual Tabletop (VTT) and campaign manager built in vanilla JavaScript, HTML5, and CSS3. Built specifically for my own custom tabletop RPG system and personal campaign, it turns the Game Master's browser into an authoritative host that syncs character sheets, combat state, and dice rolls in real time via WebRTC.

> **Note:** Because this app powers a custom, homebrew RPG ruleset, some game-specific mechanics and terminology may not be immediately obvious without the campaign rulebook—this README highlights the technical architecture and core system features.

▸ **[Live Demo](https://warpedlgr.github.io/Lost-p2p-vtt/)**
![Pretty cool, right?](https://imgur.com/j2zEvWM.png)
---

## ✦ Key Features

### ◎ Serverless P2P Multiplayer (WebRTC)
* **Host-Authoritative Architecture:** Powered by `PeerJS` with custom STUN/TURN fallback routing so players can connect across different networks without requiring a dedicated backend server.
* **Role-Based Access & Data Privacy:** Game Masters (Authors) retain the full campaign locally and can lock specific players to assigned characters. Private GM libraries and loot tables are stripped from network payloads, and session data is automatically wiped from player browsers upon disconnect.
* **One-Click Room Invites:** Generates shareable URLs with pre-filled room codes for instant player onboarding.

### ⚔ Custom System & Automated Rules Engine
* **Homebrew Stats & Dual-Form Sheets:** Tracks custom attributes (`STR`, `DEX`, `CON`, `SPD`, `INT`, `LCK`, `SAN`), Sanity regeneration, cybernetic/gear **Implants**, and dual-sided **"Mirror"** characters that swap active forms mid-session.
* **Tiered Weapons & Charge Attributes:** Supports customizable weapon tiers (`Basic`, `Special`, `Unique`, `Eclipse`), charge capacities, and modular elemental/code attributes (`Blood`, `Soul`, `Mass`, `Order`, `Chance`, `Awareness`, `Art`, `Code`).
* **Initiative & Status Automation:** Automatically rolls and sorts turn order across party members and multi-turn bosses, shifting the UI into a red **Battle Mode**. Tracks 18+ status conditions with stack counters and automated state escalations (e.g., *Bleed* → *Hemorrhage* at 4 stacks, *Fire* → *Combustion*, and *Wet* neutralizing *Fire* or doubling *Shocked* damage).
* **Custom Dice & Formula Parser:** Supports standard `NdS+B` notation with automated stat modifiers, unbiased Web Crypto RNG, critical hit/fail detection, and a synchronized live roll log.

### ▤ Campaign & Audio Tools
* **JSON State Persistence:** Full campaign export and import via local `.json` files for offline backups and multi-session continuity.
* **Synthesized Retro Audio:** Uses the native Web Audio API (`AudioContext`) to generate UI and dice-roll sound effects with zero external audio assets.

---

## ⚙ Tech Stack
* **Frontend:** Vanilla JavaScript (ES6+), HTML5, CSS3 (Custom Properties, CSS Grid, CRT scanline styling)
* **Networking:** WebRTC via [PeerJS](https://peerjs.com)
* **APIs:** Web Audio API, Web Crypto API, LocalStorage

---

## ► How to Run Locally or Host a Session

1. **Clone the repository:**
   ```bash
   git clone https://github.com/WarpedLGR/Lost-p2p-vtt/
   ```
2. **Open `index.html`** in any modern web browser (or visit the [GitHub Pages link](https://warpedlgr.github.io/Lost-p2p-vtt/)).
3. **To Host (Game Master):** Optionally load a saved campaign `.json` file, enter your name and a custom Room Code, and click **HOST SESSION (AUTHOR)**.
4. **To Join (Player):** Enter your name and the host's Room Code, then click **JOIN SESSION**.

## ☾ NIGHTWAY mode (alternate ruleset)

Pick **LOST** (default, untouched) or **NIGHTWAY** on the start screen before hosting/joining (the header **⚙ MODE** button takes you back there). Each mode keeps its own characters, libraries and saves; players follow the host's mode. Extra files live in the `nightway/` folder (`nightway.js`, `nightway.css`, `nightway-base.css`, `nwstore.js`); `app.js` only gained small `NWon()` hooks.

- **Stats (7 pts, −3…5 each):** TRIPAS, MIOLOS, CARNE, CHEIRO, SANGUE, STAMINA, TEMPERO.
- **Dice:** p ≥ 1 → p×d20 keep best (1 point = one d20); p ≤ 0 → (2 − p)×d20 keep worst.
- **Vitals:** HP = 100 + 25×TRIPAS; stamina bar = 15 + 5×STAMINA (reuses the SAN bar).
- **Armor tab:** 3 armor pieces + 2 accessories. Each item has modifiers (`CARNE+1, VIDA+10, BARRA+5, DANO+2`) and optional inline JS `(c, m)`.
- **Perícias** replace active skills and spend stamina. Inventory defaults to 24 slots.
- N64 "Select Item" styling with optional CRT distortion (**CRT** button).
- **Single-character JSON:** **⇧ EXPORTAR** on a character sheet downloads just that character (`nightway_char_<name>.json`). The author can bring it into any Nightway session with **⇩ IMPORT CHARACTER** in the author panel (it gets a new id and lands in the main scene).

## ◈ How modes are structured

- `modes.js` is the **mode core**: the active mode, a per-mode config (vitals, labels, feature list, assets), the shell paint (body classes, title, header labels) and lazy asset loading. It runs in `<head>`, so there is no flash of the wrong mode.
- **Feature gating is data-driven.** `<html data-has="…">` lists the active mode's features; anything marked `data-needs="loot"` (or `status`, `resource`, `charIO`, `tp`, `crt`…) is hidden by `modes.css` when the mode lacks it. Add a feature to a mode in `modes.js`; do not sprinkle `if (mode)` checks in markup.
- **Rule adapters** (`nightway/nightway.js`, `deltatwist.js`) only exist in the page when their mode is active. LOST loads none of the NIGHTWAY/DELTATWIST CSS, fonts or JS. A player who joins a host in another mode downloads just that mode's files at that moment.
- Shared by all modes: transport (PeerJS + relay), session/roles, roll log, layout shell. Mode-local: sheets, vitals, status rules, loot, theme.

