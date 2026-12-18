# Sisseln Info Board Steles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The two Sisseln LED info boards (#750) become the real steles from the maintainer's video, at the measured positions, with an Advent page in Advent (#2126).

**Architecture:**
- `infoboard.js` stays the pure module for placement, pages and the Advent date rule (`node --test`).
- A new pure-canvas module `infoboardart.js` draws the stele faces (coat of arms, lettering, wave) and the Advent page onto a given 2D context.
- `game.js` `infoBoardsBuild` builds the meshes.

**Tech Stack:** vanilla JS ES modules, three.js (vendored), `node --test`, Playwright (Python) page tests.

**Spec:** `docs/superpowers/specs/2026-12-18-sisseln-info-board-steles-design.md`. Read it first: dimensions, look, decisions and the builder-check calls are there. Reference frames: `docs/ai-notes/feedback/2026-12-15-info-boards/`.

## Global Constraints

- No new dependencies and no image files for the stele graphics: canvas only.
- Stele 2.9 m high × 1.2 m wide × 0.3 m deep; plinth about 0.15 m high.
- LED screen 1.5 × 1.0 m × 0.12 m; its top edge 0.4 m below the slab top; it sticks out about half its width past the slab edge on the road side.
- Plinth ≥ 0.5 m off the asphalt; the screen's outer edge ≥ 0.3 m off the asphalt.
- The boards stay modern: built under `ERA_COLLECT` into `ERA.group`, hidden in 1952 (#1240).
- The LED canvas is redrawn only when `boardKey` changes; stele textures are drawn once. The screen material is unlit (`MeshBasicMaterial`).
- Advent text, de/en via `strings.js`: "Wir wünschen eine schöne Adventszeit" / "Have a lovely Advent season".
- Logging per house rule: `console.info` before and after the build, with the final board positions.
- CHANGELOG entry under `[Unreleased]` → `### Changed`, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, for the player.

## Review Focus

1. 24 December (in Advent) vs 25 December (not) and the first Advent Sunday boundary in different years: pinned in Task 1.
2. A board redraw when the Advent page appears or disappears while the page clock runs: pinned in Task 1 (`boardKey` includes the page count).
3. The screen side: the screen end must be nearer the road than the slab centre, at both boards: pinned in Task 4.
4. Plinth or screen on the asphalt at the corrected west position: pinned in Task 4.
5. 1952 still hides both boards (stele, plinth, screen): pinned in Task 4.

---

### Task 1: Advent pages (pure)

**Files:** `infoboard.js`, `strings.js`, `tests/infoboard.test.mjs`

**Interfaces:**
- Produces:
  - `firstAdvent(year)` → `Date` (local midnight): the 4th Sunday before 25 December.
  - `inAdvent(date)` → boolean: from `firstAdvent(year)` 00:00 through 24 December 23:59.
  - `adventWeek(date)` → 1–4, or 0 outside Advent.
  - `pagesFor(date)` → `PAGES` plus `{ kind: 'advent' }` appended while `inAdvent(date)` holds.
  - `pageIndex(t, date, cfg = BOARD)`.
  - `pageLines(index, date)`: for `advent` it returns `[]`, since the art module draws it.
  - `boardKey(index, date)` with the page count in the key, e.g. `"5:4"` or `"5:1:13:07"`.
  - `pageColors('advent')` → `{ bg: '#7a1f1f', fg: '#ffe7a3' }`.
  - strings `infoAdvent` (de/en).

- [ ] **Step 1: Write the failing tests** in `tests/infoboard.test.mjs`:
  - `firstAdvent(2026)` is 29 Nov 2026, `firstAdvent(2027)` is 28 Nov 2027, `firstAdvent(2028)` is 3 Dec 2028.
  - `inAdvent(new Date(2026, 11, 24, 23, 0))` is true; `inAdvent(new Date(2026, 11, 25, 0, 1))` is false; `inAdvent(new Date(2026, 10, 28))` is false.
  - `adventWeek(new Date(2026, 10, 29)) === 1`, `adventWeek(new Date(2026, 11, 20)) === 4`, `adventWeek(new Date(2026, 6, 1)) === 0`.
  - `pagesFor(new Date(2026, 11, 18)).length === 5` and its last `kind` is `'advent'`; `pagesFor(new Date(2026, 6, 1)).length === 4`.
  - `boardKey(0, new Date(2026, 11, 18)) !== boardKey(0, new Date(2026, 11, 26))`: the page count is in the key.
  - `pageIndex(4 * 6 + 0.1, new Date(2026, 11, 18)) === 4` and `pageIndex(4 * 6 + 0.1, new Date(2026, 6, 1)) === 0`.
  - Update the existing tests to the date-taking signatures; their assertions stay.

- [ ] **Step 2:** Run `node --test tests/infoboard.test.mjs`. Expected: FAIL.

- [ ] **Step 3:** Implement in `infoboard.js` with local-time getters only (as `clockDate` does). Add the strings to `strings.js` (en and de blocks).

- [ ] **Step 4:** Run `node --test tests/infoboard.test.mjs`. Expected: PASS.

- [ ] **Step 5:** Commit `feat(world): Advent page for the Sisseln info boards (#2126)`.

### Task 2: Measured positions

**Files:** `infoboard.js`, `tests/infoboard.test.mjs`

**Interfaces:**
- Produces: `INFO_BOARDS` east `{ x: 2058.1, z: -310.6 }` and west `{ x: 1343.0, z: -146.6 }` as the measured feet. `approach` stays unless Task 4 finds the west road direction differs; any correction is noted in a comment.
- Adds `STELE` dimensions `{ h: 2.9, w: 1.2, d: 0.3, plinthH: 0.15, plinthPad: 0.08 }` and `SCREEN` `{ w: 1.5, h: 1.0, d: 0.12, topDrop: 0.4, overhang: 0.75 }`. These replace `BOARD.w/h/y/depth/posts`; keep `BOARD.tex` and `BOARD.page`. Set `BOARD.tex` to 480×320, matching the screen's 3:2.

- [ ] **Step 1: Write the failing test** `test('the boards stand at the maintainer measurements (2026-12-18)')`: each board is within 1.0 m of its measured point.
- [ ] **Step 2:** Run `node --test tests/infoboard.test.mjs`. Expected: FAIL on west, which is 24 m off.
- [ ] **Step 3:** Update `INFO_BOARDS`, `STELE`, `SCREEN` and `BOARD` in `infoboard.js`.
- [ ] **Step 4:** Run `node --test tests/infoboard.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `fix(world): Sisseln info boards at the measured positions (#2126)`.

### Task 3: Stele and screen art

**Files:** `infoboardart.js`, `tests/infoboardart.test.mjs`

**Interfaces:**
- Produces (all take a 2D context `g`, the width `w` and the height `h`, and draw synchronously):
  - `drawSteleFront(g, w, h)`: coat of arms (green shield, white diagonal river upper-right → lower-left, a second river joining from the lower left, white three-pronged fish spear in the upper-right corner), "Gemeinde" / "Sisseln", vertical "Herzlich willkommen" reading bottom → top, blue wave on the bottom third.
  - `drawSteleBack(g, w, h)`: the same, with "Auf Wiedersehen".
  - `drawSteleSide(g, w, h)`: grey with vent grilles at the top and the bottom.
  - `drawAdventPage(g, w, h, week, text, colors)`: warm background, the text, and a wreath of 4 candles with `week` of them lit.
  - `STELE_TEX = { w: 256, h: 620 }`: the canvas size for a 1.2 × 2.9 m face.
- Pure apart from the context it is handed: no DOM lookups, no three.js.

- [ ] **Step 1: Write the failing tests** with a recording fake context (an object whose methods push their name and arguments into an array):
  - `drawSteleFront` calls `fillText` with `'Herzlich willkommen'` and `'Sisseln'`, and `rotate` once for the vertical text.
  - `drawSteleBack` calls `fillText` with `'Auf Wiedersehen'`.
  - `drawAdventPage(g, 480, 320, 2, 'X', c)` draws exactly 2 flames: count the calls tagged by a `// flame` path. Expose a `FLAME` marker, e.g. `g.fillStyle` set to the flame colour `'#ffcc33'` twice.
- [ ] **Step 2:** Run `node --test tests/infoboardart.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement `infoboardart.js`.
- [ ] **Step 4:** Run `node --test tests/infoboardart.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(world): canvas art for the Sisseln steles (#2126)`.

### Task 4: Build the steles in the game

**Files:** `game.js`, `tests/test_info_boards.py`

**Interfaces:**
- Consumes:
  - from Task 1: `pagesFor`, `pageIndex`, `pageLines`, `boardKey`, `pageColors`, `adventWeek`;
  - from Task 2: `STELE`, `SCREEN`, `INFO_BOARDS`;
  - from Task 3: the art functions.
- Produces: `__mm.infoBoards(dt)` additionally returns `pages` (the current page count). Each board entry adds `screenSide` (−1 or +1 in local x), `screenEnd: {x, z}` (the world position of the screen's outer edge) and `foot: {x, z}` (the final plinth centre).

- [ ] **Step 1: Write the failing page tests** in `tests/test_info_boards.py`:
  - Change the page assertion to `(p0 + 1) % s["pages"]`. This is an intended behaviour change: the page count now follows the date.
  - `test_screen_sticks_out_towards_the_road`: for each board, the distance from `screenEnd` to the nearest road centreline is smaller than from `foot`. Use the existing road query debug hook if there is one, otherwise compare against the asphalt edge as the clearance test does.
  - `test_steles_clear_the_asphalt`: the plinth corners are ≥ 0.5 m and `screenEnd` is ≥ 0.3 m off the asphalt. Use the same ground/surface query the #750 placement used.
  - Keep and extend the 1952 test: stele, plinth and screen are all hidden while `ERA.on`.
- [ ] **Step 2:** Run `pytest tests/test_info_boards.py -v` in the foreground on the GPU browser (`PW_CDP_ENDPOINT`). Expected: FAIL.
- [ ] **Step 3: Rewrite `infoBoardsBuild`.**
  - Build the plinth box, the slab box (front, back and side materials from the art canvases, drawn once), and the screen box. The screen face carries the LED canvas; its back is grey.
  - The screen side is the sign that puts `screenEnd` nearer the road centreline, computed per board from the road data.
  - If the measured foot puts the plinth within 0.5 m of the asphalt, shift it straight off the road and log it.
  - In `stepInfoBoards` and the initial draw, pass `new Date()` to the date-taking functions. For an `advent` page call `drawAdventPage(…, adventWeek(date), tr('infoAdvent'), pageColors('advent'))`; otherwise call `drawInfoPage`.
- [ ] **Step 4:** Run `pytest tests/test_info_boards.py -v` and `node --test tests/infoboard.test.mjs tests/infoboardart.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(world): the Sisseln info boards as the real steles (#2126)`.

### Task 5: World fingerprint

**Files:** `tests/world_fingerprint/hochrhein.json`, `tests/world_fingerprint/hochrhein-future.json`

- [ ] **Step 1:** Run `RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py -q`, then `RECORD_WORLD_FINGERPRINT=2 python -m pytest tests/test_world_fingerprint.py -q`.
- [ ] **Step 2:** Run `git diff --stat tests/world_fingerprint/`.
  - Only `hochrhein.json` and `hochrhein-future.json` may change, and only `geo/` keys of the board meshes.
  - `hand.json`, `ehrendingen.json` and `hochrhein-era.json` must be unchanged; the boards are hidden in 1952.
  - Anything else means a bug: stop and fix it.
- [ ] **Step 3:** Run `python -m pytest tests/test_world_fingerprint.py -q`. Expected: PASS.
- [ ] **Step 4:** Commit `test(world): re-record the fingerprint for the Sisseln steles (#2126)`.

### Task 6: Changelog and visual check

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Add under `[Unreleased]` → `### Changed`: ``- `<timestamp>` Die **Infotafeln** am Dorfeingang und -ausgang von **Sisseln** sehen jetzt aus wie in echt: hohe **Stele** mit Wappen, „Herzlich willkommen“ und blauer Welle, der **Bildschirm** seitlich zur Strasse; in der Adventszeit mit **Adventskranz**.`` followed by the `  - en:` line in English.
- [ ] **Step 2:** On the GPU browser, take one screenshot per board from the driver's view and one from the side. Compare them with `docs/ai-notes/feedback/2026-12-15-info-boards/` and attach them to the PR.
- [ ] **Step 3:** Commit `docs(changelog): Sisseln info board steles (#2126)`.
