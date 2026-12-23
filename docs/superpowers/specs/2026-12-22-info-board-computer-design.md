# Info board computer: type a text onto the Sisseln info boards (#2129): design

**Issue:** #2129 (milestone `gemeinde-sisseln`). **Builds on:** the two LED info steles (#750, #2126; `infoboard.js`,
`infoBoardsBuild`/`stepInfoBoards`/`drawInfoPage` at `game.js:2539`/`2573`/`2506`, spec
`2026-12-08-sisseln-lcd-info-boards-design.md`), the PostAuto timetable dialog (#801, `TTV`, `openTimetable` at
`game.js:10308`) and the Advent calendar (#1422, `ADV`, `adventNear` at `game.js:1174`). Approved by the maintainer
on 2026-12-22.

## Intent

For the school class visit on **2027-01-12** a child walks up to one of the two steles, presses <kbd>E</kbd> at a grey
switch box, writes "Klasse 4 war hier!" on an in-game computer, and the text appears on both LED screens, visible
on the beamer. It must be fun, safe on a shared school tablet, and gone after a reload.

## Goals

- A switch box at the foot of each stele; <kbd>E</kbd> (touch: the context button "Computer") opens the "SisselnOS"
  dialog within about 3 m, on foot and in the car.
- A retro desktop with one app icon, "Infotafel", built so that more apps can be added later.
- The app writes at most 3 lines of about 16 characters in one of 4 LED colours onto both boards at once.
- A word filter that masks swear and insult words (de, Swiss German, en) before anything is displayed.

## Non-goals

Gemeindehaus; other apps (Postauto #810, Smiley #745); images on the board; persistence of any kind
(no `localStorage`); multiplayer or `netsync` of the text.

## Design

### 1. Pure page logic in `infoboard.js` (node --test)

`pagesFor(date, custom = null)` returns `[CUSTOM, ...base]` when `custom` is set, so the custom page is **first** in
the rotation until reset. `custom` is `{ lines: string[], color: '#rrggbb' }`. `pageIndex`, `pageLines`, `boardKey`
and `pageColors` take the same optional `custom`. `boardKey` includes a hash of `lines` and the colour, so sending a
new text redraws once and nothing redraws per frame. `pageColors('custom', custom)` returns `{ bg: '#050607', fg: custom.color }`.
Existing calls without `custom` behave exactly as before.

### 2. Pure `wordfilter.js` (node --test)

`LED_COLORS` stays in `infoboard.js`; `wordfilter.js` exports `filterText(text)` and `cleanLines(rawLines, limits)`.

- Normalisation per word candidate: lower case, `ä ö ü ß` to `ae oe ue ss` and to `a o u` as a second form, leetspeak
  (`0 o`, `1 i/l`, `3 e`, `4 a`, `@ a`, `$ 5 s`, `7 t`), separators between letters (dot, space, dash, underscore)
  removed, runs of repeated letters collapsed.
- A match on the normalised form replaces the original span with `***`. Blocklist: a small list of German, Swiss
  German and English swear and insult words (builder's call: about 60 stems, matched as whole words or as the
  start of a word, to avoid the Scunthorpe problem on short stems).
- `cleanLines` trims, caps at 3 lines and 16 characters per line, filters, and drops empty trailing lines.

### 3. Switch boxes (`game.js`)

In `infoBoardsBuild` (under `ERA_COLLECT`, so `ERA.group` hides them in 1952) each stele gets a grey box of
0.6 w x 0.9 h x 0.35 d m beside the plinth, on the side **away from the road** (the opposite of `placed.screenSide`
mirrored to the plinth edge, builder's call: `-placed.screenSide` local x, flush with the plinth). It is solid via
`addPropSolid`. `computerNear()` mirrors `adventNear`: false with `ERA.on`, `FLY.on`, `PLANE.on`, or without
boards; true within `INFOCOMPUTER.reach = 3` m of a box. Not offered in multiplayer sessions (builder's call, like
`adventNear`'s `NET.session`).

### 4. Context action

`contextAction()` (`game.js:6029`) and `contextKeyAction` (`controls.js:128`) get the action `'computer'`
(`computerPrompt` parameter, after `stopPrompt`), `CONTEXT_LABELS` (`controls.js:89`) maps it to `barComputer`
("Computer" de + en). `runContextKey` (`game.js:6035`) opens the dialog; the on-screen prompt (`game.js:6159`) shows
`computerPrompt` ("E: Computer"). A key line goes into the help list like `keyTimetable`.

### 5. The "SisselnOS" dialog

A DOM overlay `#sisselnos` (`role="dialog"`, `aria-modal`, markup in `index.html` next to `#timetable`, CSS in the
same file). State `INFOPC = { open, app }`, `openInfoComputer()` / `closeInfoComputer()` like `openTimetable`:
`releaseFootLock()`, clear `keys`, focus the first control. The `keydown` handler (`game.js:5172`) gets
`if (INFOPC.open) { infoPcKey(e); return; }` first, so typing never reaches the game; Esc closes, Tab/Enter/Space
stay the browser's. Backdrop click and "Schliessen" close. `menuHeld` (`game.js:10086`) and the `6068` list include
`INFOPC.open`, as for `TTV`/`ADV`.

Look: dark teal desktop, a taskbar with a "Start" button (opens a small menu with "Infotafel" and "Schliessen"), one
desktop icon "Infotafel". Apps are entries in an `INFO_APPS` list `{ id, titleKey, render }`; only `infotafel` exists.

App "Infotafel": a `<textarea>` or three `<input maxlength=16>` (builder's call: three inputs, one per line, so the
limit matches the board and no wrapping logic is needed), four colour radio buttons (amber, green, red, cyan), the
buttons "Senden", "Tafel zurücksetzen", "Schliessen". All labels in `strings.js`, `en` and `de`.

### 6. Display

`INFOBOARDS.custom` (null by default). Send: `cleanLines`, then if all lines are empty it counts as reset, otherwise
`INFOBOARDS.custom = { lines, color }`, `INFOBOARDS.t = 0`, `key = null`, so both boards jump to it at once and it
is page 0 of the rotation. `stepInfoBoards` passes `custom` to `pageIndex`/`boardKey`; `drawPage` (`game.js:2586`)
draws the custom page with the boards' own `drawInfoPage(g, w, h, lines, pageColors('custom', custom))`. Reset sets
`custom = null`. Memory only: nothing is written to storage or sent over `netsync`; a reload clears it.

### 7. Test hook

`window.__mm.infoComputer = () => ({ open, near, text: custom?.lines ?? null, color })` and
`window.__mm.infoComputerOpen()` (opens it without walking, builder's call, for the one browser test).

## Builder's calls (summary)

Three inputs instead of one textarea; box on the side away from the road, flush with the plinth; no offer in a
multiplayer session; about 60 blocklist stems with whole-word or word-start matching; colours amber `#ffb000`,
green `#39ff6a`, red `#ff3b30`, cyan `#4fd8ff`; an empty send counts as reset; the test hook can open the dialog.

## Test strategy

- node `--test`: `tests/wordfilter.test.mjs` (case, umlauts, leetspeak, separators, repeats, clean words untouched,
  length caps), `tests/infoboard.test.mjs` (custom first, key changes with text/colour, no custom = unchanged),
  `tests/controls.test.mjs` (`computer` wins/loses against the other actions, label).
- One Playwright file `tests/test_info_computer.py` on the GPU browser (`PW_CDP_ENDPOINT`): open via the hook, type,
  send, assert `__mm.infoComputer().text`, reset, Esc closes. Run only this file, in the foreground.
- Manual: walk to the box on foot and by car, E key and touch button, beamer legibility of 16 characters.
