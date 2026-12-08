# Sisseln LCD Info Boards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two LCD information boards stand beside the Hauptstrasse at the Sisseln village entrance (west) and exit (east), facing incoming traffic and cycling through short German pages.

**Architecture:** A pure module `infoboard.js` (placement, pages, keys, colours; node-tested) plus a thin three.js layer in `game.js` that builds both boards with one shared live `CanvasTexture` and redraws it only when the page key changes — the #745 speed-display pattern (`speeddisplay.js`, `game.js:2345-2373`).

**Tech Stack:** Vanilla ES modules, three.js (vendored), `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-08-sisseln-lcd-info-boards-design.md`

## Global Constraints

- Board feet: west `(1367.05, −147.46)`, approach `[0.99870, −0.05088]`; east `(2056.73, −306.92)`, approach `[−0.99693, 0.07836]`. Normalise the approach vectors in the module like `speeddisplay.js:3-8`.
- `BOARD = { w: 2.0, h: 1.2, y: 2.4, depth: 0.15, posts: 0.8, tex: { w: 512, h: 256 }, page: 6 }`.
- Page text is German only, exactly: `Willkommen` / `in Sisseln`; clock `Di 08.12.2026` / `20:15` style (weekday abbreviations `So Mo Di Mi Do Fr Sa`, `DD.MM.YYYY`, `HH:MM`, zero-padded, local time); `Gemeinde Sisseln` / `www.sisseln.ch`; `Vorsicht` / `Schulweg`.
- Colours: background `#050607`; text pages amber `#ffb000`; clock page white `#f2f2f2`; posts `#9aa0a8`; housing `#2b2f36`.
- Built only under `at('smileKreisel')`, inside `ERA_COLLECT = true … false` (hidden in 1952); no collision, no HUD, no gameplay.
- Redraw only on key change — never per frame. The page clock runs on game `dt`, not wall time.
- No new packages, no framework, no edits outside the files listed.
- Run only the targeted tests below, never the full Playwright suite; Playwright in the foreground.

## Review Focus

- `pageIndex` with `t` exactly on a page boundary (6.0 s) → already the next page; pinned in Task 1.
- Midnight / single-digit hours and minutes → zero-padded (`00:05`, `01.01.2027`); pinned in Task 1.
- `stepInfoBoards` while `ERA.on` (1952, <kbd>Ctrl</kbd>+<kbd>Y</kbd>) → no time advance, no redraw; pinned in Task 2's Playwright check (`keyboard.press('Control+y')`, `__mm.era().on`).
- Same key twice in a row (e.g. `dt = 0`) → `redraws` unchanged; pinned in Task 2.
- A world rebuild that moves the Hauptstrasse → the data guard fails with a clear message instead of a board in a field; pinned in Task 1.

---

### Task 1: Pure module `infoboard.js`

**Files:**
- Create: `infoboard.js`
- Test: `tests/infoboard.test.mjs`

**Interfaces:**
- Produces:
  - `INFO_BOARDS: Array<{ id: 'west'|'east', x: number, z: number, approach: [number, number] }>`
  - `BOARD` (constants above)
  - `PAGES: Array<{ kind: 'welcome'|'clock'|'notice', lines?: string[] }>` in the order welcome, clock, notice (Gemeinde), notice (Schulweg)
  - `boardYaw(board) -> number` = `Math.atan2(-approach[0], -approach[1])`
  - `pageIndex(t: number, cfg = BOARD) -> number` = `Math.floor(t / cfg.page) % PAGES.length`
  - `pageLines(index: number, date: Date) -> string[]`
  - `boardKey(index: number, date: Date) -> string` — `'0'`, `'2'`, `'3'`, or `'1:HH:MM'` for the clock page
  - `pageColors(kind) -> { bg: string, fg: string }`

- [ ] **Step 1: Write the failing tests** in `tests/infoboard.test.mjs` (header comment `// #750: …`, imports as in `tests/speeddisplay.test.mjs:1-5`):

```js
const D = new Date(2026, 11, 8, 20, 15, 30);   // Tuesday, local time
test('pageIndex_EverySixSeconds_NextPageAndWraps', () => {
  assert.equal(pageIndex(0), 0); assert.equal(pageIndex(5.99), 0); assert.equal(pageIndex(6), 1);
  assert.equal(pageIndex(6 * PAGES.length), 0);
});
test('pageLines_ClockPage_SwissWeekdayDateAndTime', () => {
  assert.deepEqual(pageLines(1, D), ['Di 08.12.2026', '20:15']);
  assert.deepEqual(pageLines(1, new Date(2027, 0, 1, 0, 5)), ['Fr 01.01.2027', '00:05']);
});
test('pageLines_TextPages_ExactCopy', () => {
  assert.deepEqual(pageLines(0, D), ['Willkommen', 'in Sisseln']);
  assert.deepEqual(pageLines(2, D), ['Gemeinde Sisseln', 'www.sisseln.ch']);
  assert.deepEqual(pageLines(3, D), ['Vorsicht', 'Schulweg']);
});
test('boardKey_StaticWithinPageClockPerMinute', () => {
  assert.equal(boardKey(0, D), '0'); assert.equal(boardKey(0, new Date(2026, 11, 8, 21, 0)), '0');
  assert.equal(boardKey(1, D), '1:20:15'); assert.notEqual(boardKey(1, D), boardKey(1, new Date(2026, 11, 8, 20, 16)));
});
test('boardYaw_FaceTurnsAgainstApproach_BothBoards', () => {
  for (const b of INFO_BOARDS) { const y = boardYaw(b);
    assert.ok(Math.abs(Math.sin(y) + b.approach[0]) < 1e-9 && Math.abs(Math.cos(y) + b.approach[1]) < 1e-9); }
});
test('pageColors_ClockWhiteOthersAmber', () => {
  assert.deepEqual(pageColors('clock'), { bg: '#050607', fg: '#f2f2f2' });
  assert.deepEqual(pageColors('welcome'), { bg: '#050607', fg: '#ffb000' });
});
```

Plus `INFO_BOARDS_StandRightOfTheHauptstrasse_InTheWorldFile` with the skip and `segDist`/`nearest` helpers copied from `tests/speeddisplay.test.mjs:82-86`: for each board, the nearest road's `n === 'Hauptstrasse'`, edge distance in `[1.0, 1.5]`, and the foot lies on the right of travel: `(foot − nearestRoadPoint) · (−approach[1], approach[0]) > 0`.

- [ ] **Step 2: Run** `node --test tests/infoboard.test.mjs` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement `infoboard.js`** with the exports above; header comment `// #750: …` pointing at the spec. Pure (no DOM, no three.js). Date formatting by hand from `getDay/getDate/getMonth/getFullYear/getHours/getMinutes` (no `toLocale*`, results must not depend on the runner's ICU).

- [ ] **Step 4: Run** `node --test tests/infoboard.test.mjs` and `node --test tests/speeddisplay.test.mjs` — Expected: all PASS.

- [ ] **Step 5: Commit** — `git add infoboard.js tests/infoboard.test.mjs && git commit -m "feat(world): info board pages and placement for Sisseln (#750)"`

### Task 2: Build, step and debug hook in `game.js`, Playwright check, changelog

**Files:**
- Modify: `game.js:68` (import next to the speed-display import), after `stepSpeedDisplay` (`game.js:2373`), `game.js:2830` (build call), `game.js:5760` (debug hook), `game.js:9191` (loop call)
- Create: `tests/test_info_boards.py`
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Added`)

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces: `window.__mm.infoBoards(dt = 0) -> { boards: [{ id, x, z, yaw }], page: number, key: string, redraws: number } | null`.

- [ ] **Step 1: Write the failing Playwright test** `tests/test_info_boards.py`, copying `WORLD`, `MMH_ROUTE`, `ARGS`, `needs_world` and `open_page` from `tests/test_speed_display.py:1-22` (wait for `window.__mm.infoBoards` instead of `speedDisplay`):

```python
@needs_world
def test_info_boards_stand_at_both_ends_and_page_on_the_game_clock(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        s = page.evaluate("() => window.__mm.infoBoards(0)")
        assert [x["id"] for x in s["boards"]] == ["west", "east"]
        assert abs(s["boards"][0]["x"] - 1367.05) < 0.01 and abs(s["boards"][1]["z"] + 306.92) < 0.01
        r0, p0 = s["redraws"], s["page"]
        assert page.evaluate("() => window.__mm.infoBoards(0).redraws") == r0   # same key: no redraw
        s2 = page.evaluate("() => window.__mm.infoBoards(6.05)")
        assert s2["page"] == (p0 + 1) % 4 and s2["redraws"] == r0 + 1
        page.keyboard.press("Control+y")                                         # 1952: boards hidden, clock paused
        if page.evaluate("() => window.__mm.era().on"):
            assert page.evaluate("() => window.__mm.infoBoards(6.05).redraws") == r0 + 1
        assert errors == []
        b.close()
```

- [ ] **Step 2: Run** `pytest tests/test_info_boards.py -x` (foreground, generous timeout) — Expected: FAIL (`__mm.infoBoards` never appears → timeout).

- [ ] **Step 3: Implement in `game.js`:**
  - `let INFOBOARDS = null;` and `infoBoardsBuild()` after `stepSpeedDisplay`: one canvas `BOARD.tex.w × BOARD.tex.h`, one `THREE.CanvasTexture` (`SRGBColorSpace`, `anisotropy = 4`); per `INFO_BOARDS` entry a `THREE.Group` with two posts (`CylinderGeometry(POLE_R, …)`, height `poleTop({ shape: 'rect', y: BOARD.y, h: BOARD.h }, POLE_R, 0.05)`, at local x `±BOARD.posts`, local z `−BOARD.depth/2 − POLE_R`), housing `BoxGeometry(w, h, depth)` at `y`, face `PlaneGeometry(w − 0.1, h − 0.1)` with `MeshBasicMaterial({ map: tex })` at local z `depth/2 + 0.005`; `position (x, terrainH(x, z), z)`, `rotation.y = boardYaw(b)`, added to `ERA_COLLECT ? ERA.group : signs`. State `{ tex, canvas, t: 0, page: 0, key: null, redraws: 0, boards: [{ id, x, z, yaw }] }`; draw page 0 once.
  - `drawInfoPage(g, w, h, lines, colors)`: fill `bg`; LED dot grid every 4 px at 10 % alpha of `fg`; lines centred vertically and horizontally in `700` Barlow Condensed, font size `min(0.38 h, size where the widest line = 0.9 w)`.
  - `stepInfoBoards(dt)`: `if (!INFOBOARDS || ERA.on) return;` advance `t`, `page = pageIndex(t)`, `key = boardKey(page, new Date())`; on change redraw with `pageLines`/`pageColors(PAGES[page].kind)`, `needsUpdate = true`, `redraws++`.
  - Build call: on the `at('smileKreisel')` line at `game.js:2830`, call `infoBoardsBuild()` right after `speedDisplayBuild()` inside the same `ERA_COLLECT` bracket; comment `// #750`.
  - Loop: `stepInfoBoards(dt);` right after `stepSpeedDisplay(dt);` at `game.js:9191`.
  - Debug hook next to `game.js:5760`.

- [ ] **Step 4: Run** `pytest tests/test_info_boards.py tests/test_speed_display.py -x` and `node --test tests/infoboard.test.mjs tests/speeddisplay.test.mjs` — Expected: PASS, no page errors.

- [ ] **Step 5: CHANGELOG** — under `## [Unreleased]` → `### Added`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  `` - `<timestamp>` At the **Sisseln** village entrance and exit two **LCD info boards** now greet you, with the date and time and notes from the Gemeinde. ``

- [ ] **Step 6: Commit** — `git add game.js tests/test_info_boards.py CHANGELOG.md && git commit -m "feat(world): LCD info boards at the Sisseln village entrance and exit (#750)"`
