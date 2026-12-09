# «?» mode help on the start screen (#825)

## Intent

Players see one intro sentence per mode (the start-screen slot, `modeTextKey`, `startscreen.js:30`) and the command
list (F1 / Ctrl+P, `#help`, `index.html:629`), but the **rules** of a mode are written nowhere. The maintainer had to
ask how viewpoint points work. A «?» button on the start screen opens a help dialog: one short card per mode, and a
detailed Viewpoints card (where to stand, how to aim, how points are computed, the album).

## Goals

- A «?» button in the start screen's secondary row opens a full-screen help dialog `#modehelp`; Esc and «‹ Back» close
  it and return focus to the «?» button.
- One card per mode the start screen offers **in this world** (same visibility as the mode buttons): Cruise, Time
  trial, Blitz, Surprise hunt, Viewpoints, Tutorial, Sisslerfeld tomorrow, Delivery — in the button order.
- The Viewpoints card lists every viewpoint of the world (`n` → `subjectN`, «from the deck» where the spot needs height),
  explains aiming (subject in the middle of the screen, then <kbd>X</kbd>), the points in plain words and the album.
- Every number comes from code: `VIEW.aimDeg`, `VIEW.base`, `VIEW.base + VIEW.bonus`, `maxPoints(VIEWPOINTS)`; the list
  from the resolved `VIEWPOINTS` (`game.js:6287`). A 5th viewpoint (#804) shows up without touching the help.
- DE and EN via `strings.js`; switching language while it is open re-renders it.
- Works on a 390×844 touch phone: no sideways scroll, the «?» button reachable, cards stacked.

## Non-goals

- No change to any mode's rules, scoring or intro text.
- No help entry in the pause menu or the command search (start screen only, as the issue asks).
- No rebinding of the `?` key: `?` / F1 keep opening the command list (`game.js:4600`).
- «Race friends» (multiplayer lobby) gets no card: it is a connection flow, not a mode with rules.

## Anti-goals

- Hard-coded copies of 30°, 150 or 600 in the strings — they would drift from `viewpoints.js`.
- A second, longer copy of each mode's intro that drifts from the slot text.

## Approaches

1. **Dialog framed like Settings/About, cards reuse the intro strings, Viewpoints adds a detail block** (chosen).
   `#settings` (#842, `index.html:331`, `game.js:6794`) is the newest full-screen dialog and the pattern every recent
   dialog follows (key swallowing, focus return, phone CSS). Reusing `modeTextKey` keeps one text per mode.
2. Popover / tooltip on each mode button. Rejected: buttons already show the intro on hover/focus in the slot
   (`game.js:6590`); a popover cannot hold the viewpoint list and fails on touch.
3. A new tab inside About. Rejected: About is about the people and the project; the issue asks for a menu «?».

## Design

**Pure module `modehelp.js`** (no DOM, node-tested):

- `HELP_MODES = ['cruise','trial','blitz','hunt','view','tutorial','future','delivery']`
- `helpCards(isShown, regionStrings)` → `[{ mode, titleKey, textKey }]` for each mode with `isShown(mode)`; `titleKey` is
  the button's string (`startDelivery` for delivery, else the mode name), `textKey` = `modeTextKey(mode, regionStrings)`
  or `deliveryIntro`.
- `viewpointRows(spots)` → `[{ n, subjectN, deck }]`, `deck = Number.isFinite(minY)`.
- `viewScore(spots)` → `{ aimDeg, min: VIEW.base, max: VIEW.base + VIEW.bonus, total: maxPoints(spots) }`.
- `modeHelpKeyAction(e)`: Esc → `back`; Tab/Enter/Space/arrows/Page/Home/End → `pass`; everything else `ignore`.

**Markup** (`index.html`): `<button id="modehelpbtn" class="btn small">?</button>` first in `.row.secondary` with
`data-i18n-aria="mhelpBtn"` and `data-i18n-title="mhelpBtn"`; a `#modehelp` dialog (`role=dialog aria-modal`) with the
`.ws-head` (title, sub, `#modehelpback`) and `#modehelpcards`, a scrolling column of `<section class="mh-card">`.
CSS copies the `#settings` frame; cards are a 2-column grid on desktop, one column ≤ 600 px; `#modehelp` joins the
`body:has(...)` rules that hide the HUD (`index.html:345-347`).

**game.js**: `MODEHELP = { on }`, `openModeHelp()` / `closeModeHelp()` / `modeHelpKey(e)` like the Settings trio;
the keydown dispatcher routes to `modeHelpKey` while open (next to `SETTINGS.on`); `renderModeHelp()` builds the cards
from `helpCards(m => !$(btnFor(m)).hidden, REGION.strings)` with `textContent` only (no innerHTML of composed strings
except the existing intro strings, which are ours); it re-runs on `gg-langchange`; `closeModeHelp()` joins the
"close every dialog" line (`game.js:7980`); the pause/clock guard at `game.js:5260` gets `MODEHELP.on`;
`window.__mm.modeHelp = () => ({ open, cards: [...modes] })` for tests.

**Viewpoint texts** (new strings, EN/DE): `mhelpViewHow` (stand in the circle the arrow leads to, put the subject in
the middle of the screen, press X; only the horizontal direction counts), `mhelpViewPoints(aim, min, max)` («Dead
centre scores {max}. The further off, the fewer: {min} at {aim}° off, nothing beyond {aim}°.»), `mhelpViewTotal(total)`,
`mhelpViewAlbum` (the album keeps your best photo of each viewpoint), `mhelpViewDeck` («from the deck»), `mhelpViewList`.

## Left to the builder

Exact CSS values within the `#settings` look; card heading style; wording polish of the new strings.
