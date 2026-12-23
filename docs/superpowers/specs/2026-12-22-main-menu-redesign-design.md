# Main menu redesign: four tiles over the intro

Date: 2026-12-22 · Status: approved by the maintainer in conversation, Variant A
Preview: Design canvas "Rhyflitzer Hauptmenü – Entwurf" (https://claude.ai/artifact/2uQbp563ubyyft3uyj3R6u), artboard A is the target.

## Why

The start screen now shows the Intro (#2071: attract-mode scenes and loading stills) behind the menu. With about 28 visible
elements (12 big buttons, 7 small buttons, tags, footer lines) the menu covers the scenes and reads as cluttered. The goal is
a calm menu that lets the Intro carry the first impression, while every function stays reachable.

## Goals

- At most four big buttons on the start screen, one of them the obvious first action (Drive).
- The Intro stays visible: no full-width button rows, no second row of small buttons.
- Every mode stays reachable in at most two clicks from the start screen.
- Works on desktop, tablet and phone (school visit 2027-01-12: beamer and tablets).

## Non-goals

- No change to the modes themselves, the pause menu, About or Settings content (except what this spec names).
- No new modes, no gamepad navigation rework (#1058 stays separate).

## Anti-goals

- The Intro hidden behind a solid panel.
- A function that silently disappears: anything removed from the menu must be reachable elsewhere (listed below).

## Decisions (maintainer)

### Removed from the start screen

| Element | Still reachable at |
|---|---|
| Subtitle tag "Map Madness · vX.Y" (`.start .sub`) | version: `#game-nav` badge, About, debug panel |
| Car tag (`#cartag`) | the car itself; car choice in the pause menu |
| Choose car (`#carbtn`) | pause menu "Change vehicle" (`#pausevehicle`) |
| Style: Original (`#stylebtn2`) | pause menu "Style" (`#pausestyle`), key <kbd>T</kbd> |
| Reload (`#reloadbtn`) | pause menu "Reload" (`#pausereload`) |
| Music switch (`#musicbtn`) | Settings › Music |
| ▶ YouTube (`#ytbtn`) | About › Game › YouTube link |
| Sources fold (`#sources`, `#blurb`) | About › Sources / Credits; plus the mini attribution line (below) |
| Terrain status line (`#mmhstatus` line) | About, debug panel |
| World button (`#worldbtn`) | the Edition plate becomes the world picker (below) |

Already implemented and tested on branch `fix/menu-drop-tags` (not pushed): removal of the subtitle tag and the car tag,
including `tests/test_start_screen.py` and `tests/test_i18n.py` updates. That branch is the starting point.

### Kept

- Logo **Rhyflitzer** and the **Edition plate** ("Hochrhein Edition"). The plate becomes a button with a ▾ that opens the
  existing world picker (what `#worldbtn` opens today, `openWorlds()`).
- **About** and **Settings**, as small text links.
- **Load time** line (`#loadtime`) until the load optimisations (#2200) are finished.
- `#game-nav` footer (version, More Games, Source, Feedback, EN/DE): shared across all games, the stack requires the version badge.
- Device hints `#kbhint` and `#ioshint`, unchanged (shown only on the devices they target).
- The world-gone alert (`#worldgone`), the loading box (`#loadbox`) and the sticker, unchanged in behaviour.

### New layout (Variant A)

- Four tiles in one row, centred near the bottom:
  1. **Losfahren / Drive**: today's Cruise (`#cruisebtn`), primary (yellow) style.
  2. **Herausforderungen / Challenges ▸**: opens a sub-row with Time trial, Blitz, Überraschungsjagd (Surprise hunt),
     Aussichtspunkte (Viewpoints), Lieferung (Delivery).
  3. **Zeitreise / Time travel ▸**: opens a sub-row with 1952 and Zukunft (Future).
  4. **Mit Freunden / With friends**: today's Race friends (`#mpbtn`).
- The sub-row appears directly above the tiles, in a translucent dark panel. Only one sub-row is open at a time; the open
  tile shows a selected state; clicking the open tile again closes it. The sub-row buttons are today's buttons (same ids
  and handlers), just moved.
- Under the tiles one text-link row: **Erste Schritte / First steps** (today's Tutorial `#tutorialbtn`) · About · Settings.
- Bottom left: a small attribution line "© OpenStreetMap-Mitwirkende · swisstopo" (en: "© OpenStreetMap contributors ·
  swisstopo"), always visible on the start screen, a link that opens About on the Sources tab. Reason: the OSMF attribution
  guidelines want attribution visible without interaction.
- Bottom right: the load-time line.
- The text/result slot (`#ovtext`, `#result`: "Building the world…", last run's result) shows above the tiles only when it
  has something to say; otherwise it takes no space.
- Phone (narrow viewport): the four tiles form a 2×2 grid; the sub-row wraps above them.

### Behaviour carried over

- The existing disabled/locked rules apply per button (`renderModeButtons`: world gone, vehicle not ready, stage-2 wait
  where only Cruise starts, Delivery needs the OSM world, MP waits for stage 2). A tile whose sub-buttons are all disabled
  is shown disabled with the same tooltip.
- Era/future specifics stay as today (e.g. the 1952 button's own handler).

### First visit (maintainer)

- On the very first visit (today: START_MODE `'tutorial'`, the `.first` glow on `#tutorialbtn`, focus and the slot text,
  game.js ~7796/7811) the **Erste Schritte** link carries that glow, takes the focus and the slot shows the short hint.
  From the second visit on it is a quiet link again and **Losfahren** is the main action.

### Settled after the builder check (Claude's calls, correct if wrong)

- **Last mode / `?mode=`:** when START_MODE or the last mode played lives in a sub-row, that sub-row opens and the button
  gets the focus as today (`startModeButton`, `firstModeButton`, `refocusStart`); Cruise focuses the Drive tile.
- **Mode descriptions:** sub-row buttons keep their hover/focus text (`showModeText`); each tile gets a one-line
  description too (new de/en strings). The slot sits above the sub-row and keeps its reserved height
  (`reserveSlotHeight`, `SLOT_BUTTONS` extended to the tiles), so nothing jumps.
- **NEW chips (#2051):** a group tile shows a NEW chip while any of its children carries `data-new`; the child keeps its own chip.
- **Locked groups:** a tile whose children are all disabled is disabled itself, shows the children's tooltip
  (e.g. stage-2 wait) and does not open. If at least one child is enabled, the tile opens and the disabled children
  show their own tooltips as today.
- **Hidden groups:** a tile whose children are all hidden (e.g. RACELESS worlds hiding Time trial and Blitz while the
  others stay) hides only those children; a tile with no visible child is hidden. Delivery sits in Challenges and keeps
  its own rule (needs the OSM world).
- **Car choice:** accepted that the car is chosen in the pause menu; the start screen keeps no car picker. If the chosen
  vehicle is not ready (`raceBlocked`), the existing locked/tooltip rules apply; no new picker.
- **Edition plate:** follows today's `#worldbtn` rules (disabled while loading, the world-gone case as today), label
  `editionText(REGION)` with the ▾, `aria-label` naming the action ("Welt wählen" / "Choose world").
- **Attribution line:** visible during loading too; the load-time line appears once the world is built, as today.

## Left to the builder

- Exact sizes, spacing and the tile/sub-row styling, within the game's existing Sunset Steel button look (`.btn`, `.btn.primary`).
- Keyboard: Tab order follows the visual order; Esc or a second click closes an open sub-row; Enter/Space on a tile opens it.
  Keep the current start-screen focus rules (`refocusStart`, touch: nothing focused).
- Strings: new keys in `strings.js` for de and en; remove keys that become unused (`carTag` already removed).
- Tests: update the start-screen and i18n browser tests to the new structure (four tiles, sub-rows, attribution link,
  removed elements absent), keep the existing per-mode start tests working through the sub-rows. Node tests for any pure
  helper (e.g. which sub-row a mode belongs to).
- CHANGELOG entry (player-facing, de + en).
