# Info board computer (#2129) — plan

Spec: `docs/superpowers/specs/2026-12-22-info-board-computer-design.md`. TDD: failing node `--test` first (`node --test tests/<file>.mjs`), then code, then run, then the full `node --test tests/*.test.mjs`. Edit `game.js`, not `index.html`'s script. No Playwright except Task 6 (one file, foreground, `PW_CDP_ENDPOINT`, never SwiftShader). Memory only: no `localStorage`, no netsync.

### Task 1: Word filter
**Files:** `wordfilter.js`, `tests/wordfilter.test.mjs`

Tests first (`filterText_<state>_<expected>`): `Arschloch` and `ARSCHLOCH` give `***`; `sch31sse` and `sch.e.i.s.s.e` and `s c h e i s s e` match; `fuuuuck` and `f_u-c.k` match; `@rsch` and `$h1t` match; `Kühe` and `Klasse 4 war hier!` stay untouched; `ß` equals `ss`. `cleanLines(['  a'.repeat(9), 'b', 'c', 'd'])` gives 3 lines of at most 16 chars, trailing empty lines dropped. Then implement: `filterText(text) -> string`, `cleanLines(rawLines) -> string[]`, constants `MAX_LINES = 3`, `MAX_CHARS = 16`, a `BLOCKLIST` (about 60 de, Swiss German and en stems, word-start matching), and a private `normalise(word)` (lower case, umlauts and `ß`, leetspeak map, separators and repeats removed). Run `node --test tests/wordfilter.test.mjs`.

### Task 2: Custom page in the pure board logic
**Files:** `infoboard.js`, `tests/infoboard.test.mjs`

Tests first, appended to the existing file: `pagesFor(SUMMER, custom)` has `PAGES.length + 1` entries and the custom page is first; `pageLines(0, SUMMER, custom)` returns `custom.lines`; `pageIndex(0, SUMMER, custom)` is 0 and wraps after `PAGES.length + 1` pages; `boardKey` differs for two texts and two colours but is equal for equal input; `pageColors('custom', custom).fg` is `custom.color`; every existing assertion without `custom` still passes. Implement: `LED_COLORS = [{ id: 'amber', hex: '#ffb000' }, { id: 'green', hex: '#39ff6a' }, { id: 'red', hex: '#ff3b30' }, { id: 'cyan', hex: '#4fd8ff' }]`; add an optional `custom` (`{ lines, color }`) to `pagesFor` (line 104), `pageIndex` (106, put `custom` before `cfg`; grep callers), `pageLines`, `boardKey` and `pageColors`. Run `node --test tests/infoboard.test.mjs`.

### Task 3: Context action `computer`
**Files:** `controls.js`, `tests/controls.test.mjs`

Test first: `contextKeyAction({ computerPrompt: true })` is `'computer'`; with `stopPrompt` also true the timetable wins (the two never overlap in practice, keep the order after `stopPrompt`); `contextLabel('computer')` is `'barComputer'`. Implement in `contextKeyAction` (line 128) a `computerPrompt = false` parameter returning `'computer'` after the `stopPrompt` check, and `computer: 'barComputer'` in `CONTEXT_LABELS` (line 89). Run `node --test tests/controls.test.mjs`, then the full node suite (the key-bar tests check that every label has a string).

### Task 4: Switch boxes and the context hook-up
**Files:** `game.js`, `strings.js`

In `infoBoardsBuild` (`game.js:2539`, already under `ERA_COLLECT` so `ERA.group` hides it) add per stele a grey `0.6 x 0.9 x 0.35` box on the side away from the road, flush with the plinth, solid via `addPropSolid` like the plinth. Add `INFOCOMPUTER = { reach: 3, boxes }` and `computerNear()` modelled on `adventNear` (`game.js:1174`): false with `ERA.on`, `FLY.on`, `PLANE.on`, `NET.session` or no boxes. Wire it: `contextAction` (6029) passes `computerPrompt: !!computerNear()` on foot and adds `computerNear() ? 'computer'` in the car chain; `runContextKey` (6035) handles `'computer'` with `openInfoComputer()`; the prompt chain (6159) gets `computerPrompt`. Strings, `en` and `de` in `strings.js`: `barComputer` ('Computer'), `computerPrompt` ('E: Computer' / 'E: Computer'), `keyComputer` (help line, next to `keyTimetable` line 401). Verify: `node --test tests/*.test.mjs` (a string-parity test exists); no browser.

### Task 5: SisselnOS dialog and the display
**Files:** `game.js`, `index.html`, `strings.js`

Markup `#sisselnos` in `index.html` after `#timetable` (line 1344), `role="dialog" aria-modal="true"`, with desktop, taskbar "Start" button and one icon "Infotafel", the app pane (three `<input maxlength="16">`, four colour radios from `LED_COLORS`, buttons `#ic-send`, `#ic-reset`, `#ic-close`), CSS in the same file and `#sisselnos:not([hidden])` added to the keybar-hiding selector (line 535). In `game.js` next to `TTV` (10299): `INFOPC = { open: false, app: null }`, `INFO_APPS = [{ id: 'infotafel', titleKey, render }]`, `openInfoComputer()` / `closeInfoComputer()` (`releaseFootLock()`, clear `keys`, focus, blur on close), `infoPcKey(e)` (Esc closes, everything else swallowed except Tab/Enter/Space). Hook it as the first branch of the keydown handler (5172) and add `INFOPC.open` to `menuHeld` (10086) and the pause-blocking list (6068). Send: `cleanLines(inputs.map(filterText))`; empty means reset, else `INFOBOARDS.custom = { lines, color }; INFOBOARDS.t = 0; INFOBOARDS.key = null`. Reset: `custom = null; key = null`. `stepInfoBoards` (2573) and `drawPage` (2586) pass `INFOBOARDS.custom` to `pagesFor`/`pageIndex`/`boardKey`/`pageLines` and draw the custom page with `drawInfoPage(..., pageColors('custom', custom))`. Import `wordfilter.js`. All dialog strings in `strings.js` `en` + `de` (`icTitle`, `icStart`, `icApp`, `icLine`, `icColor`, `icSend`, `icReset`, `icClose`). Hook: `window.__mm.infoComputer = () => ({ open, near, text, color })` and `window.__mm.infoComputerOpen()` next to `__mm.infoBoards` (6631). Verify: `node --test tests/*.test.mjs`.

### Task 6: One Playwright test for the flow
**Files:** `tests/test_info_computer.py`

Model on `tests/test_advent.py` (`open_game`, `READY`, `needs_world`, `server` fixture from `tests/conftest.py`; the GPU browser comes from `PW_CDP_ENDPOINT` automatically). One test `test_info_computer_send_and_reset`: wait for `__mm.infoBoards`, `__mm.infoComputerOpen()`, assert `#sisselnos` visible and `infoComputer().open`; type "Klasse 4 war hier" into line 1 and a blocklisted word into line 2; click `#ic-send`; assert `infoComputer().text[0] == 'Klasse 4 war hier'`, line 2 is `***`, and `infoBoards().pages` grew by one; click `#ic-reset`, assert `text is None`; press Escape, assert closed; assert no page errors. Run only this file in the foreground: `python3 -m pytest tests/test_info_computer.py -x`.

### Task 7: Changelog
**Files:** `CHANGELOG.md`

One entry under `[Unreleased]` → `### Added`, newest first, stamp from `TZ=Europe/Zurich date '+%F %H:%M'`: German line with 1–3 bold keywords (**Computer**, **Infotafel**), keys in `<kbd>E</kbd>`, then an indented `  - en:` line. Text: at the grey box beside the Sisseln info steles <kbd>E</kbd> opens the **Computer**; in "Infotafel" a short text appears on both boards until reset or reload.
