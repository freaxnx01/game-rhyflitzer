# Christmas tree with Advent calendar (#1422): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** From 1 Dec to 6 Jan a big decorated tree stands at (490, 170); <kbd>E</kbd> there opens a 24-door calendar; each due door gives one timed car gift once; fair in multiplayer and for best times.

**Architecture:** Pure `advent.js` (dates, doors, gifts, storage) and `adventtree.js` (instance placements), node-tested; `game.js` builds the tree under `ERA_COLLECT`, adds the `'advent'` context action, the `#advent` dialog and `GIFT` timers beside `SURP`.

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-06-christmas-tree-advent-design.md` (site, gift table, fairness, hooks, strings).

## Global Constraints

- TDD per task: failing test first, minimal code, green, commit.
- No `rr()`/`rnd()` in new files or added lines (#439); placements use `mulberry32(1422)`.
- `grep -n "<name>" game.js` before every new top-level name; `ADVENT_ON` before `const TEX` (TDZ).
- Tests: `node --test tests/advent.test.mjs tests/adventtree.test.mjs tests/landmarks.test.mjs`, then ONE Playwright file `tests/test_advent.py` in the foreground. Commit and push before the browser test. Never the full suite.
- CHANGELOG by hand, German, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`; never `git cliff -o`.

## Review Focus

- Future doors never open (`doorState`, `disabled` buttons, `openDoor` null, `__mm.adventOpen(7)` null on day 6).
- `giftDrive(D, ZERO_GIFT) === D`; `R.gifted` joins both `clean` tests; nothing offered while `NET.session`.
- `?advent=0` page identical to today: no J entry, no solid, `free()` unchanged.

---

### Task 1: pure rules (`advent.js`)

**Files:** create `advent.js`, `tests/advent.test.mjs`.
```js
export const ADVENT = { x: 490, z: 170, reach: 14, near: 60, keep: 12, sparkleEvery: 0.4 };
export const GIFTS;  // 24 × { day, kinds: [{ kind, secs }] }, table from the spec
export function adventFor(date, param = null): { shown, day, year };   // '0' off, '1'..'24' forced, else date rule
export function seasonYear(date): number;                              // Jan → year - 1
export function doorState(day, opened, door): 'locked' | 'due' | 'opened';
export function openDoor(day, opened, door): { opened, gift } | null;  // sorted opened; gift = GIFTS[door - 1]
export function storageKey(year), loadOpened(storage, year): number[], saveOpened(storage, year, opened);
export const ZERO_GIFT = { turbo: 0, nitro: 0, grip: 0, moon: 0, sparkle: 0 };
export function startGift(timers, gift): { timers, repair };           // max(existing, secs) per kind
export function tickGifts(timers, dt), giftDrive(drive, timers), driveGiftRunning(timers);
export function inAdventSite(x, z, pad = 0, cfg = ADVENT): boolean;    // circle keep + pad
```
- [ ] Write `tests/advent.test.mjs`, asserting:
```js
adventFor(new Date(2026, 10, 30)).shown === false; adventFor(new Date(2026, 11, 1)) deepEquals { shown: true, day: 1, year: 2026 };
adventFor(new Date(2026, 11, 6)).day === 6; adventFor(new Date(2027, 0, 6)) deepEquals { shown: true, day: 24, year: 2026 };
adventFor(new Date(2027, 0, 7)).shown === false; adventFor(new Date(2026, 5, 1), '12').day === 12 && .shown;
adventFor(d, '0').shown === false; adventFor(new Date(2026, 11, 6), '99').day === 6;
doorState(6, [3], 7) === 'locked'; doorState(6, [3], 3) === 'opened'; doorState(6, [3], 6) === 'due';
openDoor(6, [3], 7) === null; openDoor(6, [3], 3) === null; openDoor(6, [3], 1).opened deepEquals [1, 3], .gift.kinds[0].kind === 'turbo';
GIFTS.length === 24; GIFTS[23].kinds.length === 4; every kind in {turbo,nitro,grip,moon,sparkle,repair};
giftDrive(D, ZERO_GIFT) === D (same object); with GIFTS[3] (nitro): topNitro 90 → 112.5, accelNitro 34 → 42.5, top/grip unchanged;
with GIFTS[2] (grip): grip 9 → 13.5; tickGifts({ ...ZERO_GIFT, turbo: 1 }, 5).turbo === 0; driveGiftRunning({ ...ZERO_GIFT, sparkle: 9 }) === false;
saveOpened(st, 2026, [3, 1]) then loadOpened → [1, 3]; storageKey(2026) === 'mm.advent.2026'; '{bad' → []; a throwing getItem → [];
inAdventSite(490, 170) && inAdventSite(503, 170, 2) && !inAdventSite(520, 170)
```
- [ ] Run `node --test tests/advent.test.mjs`. Expected: fails, cannot find `advent.js`.
- [ ] Implement `advent.js` per the spec's Design. Run again: pass. Commit `feat(advent): pure Advent calendar rules (#1422)`.

### Task 2: tree placements (`adventtree.js`) and the J entry

**Files:** create `adventtree.js`, `tests/adventtree.test.mjs`; edit `landmarks.js`, `tests/landmarks.test.mjs`.
```js
export const TREE = { h: 18, r: 3.5, trunkR: 0.6, trunkH: 2, baubles: 120, lights: 160, boxes: 6, boxR: 4, solid: 2.6 };
export function conePoints(n, cfg, rng): [x, y, z][];   // on the cone surface, y in [trunkH + 0.5, trunkH + h - 1]
export function starShape(): [x, y][];                  // 10 points, outer r 1.2, inner 0.5
export function boxRing(cfg): { x, z, rot }[];
// landmarks.js: landmarkEntries(info, anchors, buildings, gemeinden, { advent = false } = {}) drops an { advent: true } item unless advent
```
- [ ] Tests: `conePoints(120, TREE, mulberry32(1422))` → 120 points, each `hypot(x, z) <= r * (1 - (y - trunkH) / h) + 0.05`, y in range, same seed → same first point; `starShape().length === 10`; `boxRing(TREE)` 6 entries at radius 4. Landmarks: with `{ advent: true }` the list has `{ n: 'Weihnachtsbaum', g: 'Eiken', x: 490, z: 170, modern: true }`; without, it is absent.
- [ ] Run: fail. Add `{ name: 'Weihnachtsbaum', gemeinde: 'Eiken', at: [490, 170], look: [490, 170], modern: true, advent: true }` after `landmarks.js:43` plus the filter; implement `adventtree.js`.
- [ ] Run: pass. Commit `feat(advent): tree placements and the J entry (#1422)`.

### Task 3: strings, dialog markup, hint, key bar label

**Files:** `strings.js`, `index.html`, `hints.js`, `controls.js`, `tests/controls.test.mjs`, the de/en parity test.
- [ ] Tests: parity covers `adventTitle`, `adventDoor(n)`, `adventLocked`, `barAdvent`, `hintAdvent`, `giftTurbo/giftNitro/giftGrip/giftMoon/giftSparkle(secs)`, `giftRepair`, `giftFinale(secs)`; `contextLabel('advent') === 'barAdvent'`. Run: fail.
- [ ] Add the strings (de e.g. "Adventskalender", "Türchen {n}", "Noch nicht!", "Turbo für 90 Sekunden!", "Winterreifen für 3 Minuten!", "Alles auf einmal für 5 Minuten!"), the `#advent` dialog after `#timetable` (`index.html:1090` pattern: `.box`, `.head` with `#adventtitle` + `#adventx`, `#adventgrid` of 24 `<button data-day>`), `place('advent', ['KeyE'], { touchSel: '#tE', icon: '🎄' })` (`hints.js:42`), `advent: 'barAdvent'` in `CONTEXT_LABELS` (`controls.js:78`).
- [ ] Run: pass. Commit `feat(advent): strings, dialog markup, hint, key bar label (#1422)`.

### Task 4: game glue (`game.js`), Playwright, CHANGELOG

**Files:** `game.js`, `tests/test_advent.py`, `CHANGELOG.md`.
**Interfaces:** `ADVENT_ON`, `GIFT`, `R.gifted`, `contextAction() → 'advent'`, `openAdvent()/closeAdvent()/adventKey(e)/renderAdvent()`, `window.__mm.advent()`, `window.__mm.adventOpen(day)` (spec "Test hooks").
- [ ] Write `tests/test_advent.py` (helpers as `tests/test_ostriches.py:18`, J rows from `test_jump`):
```python
def test_tree_calendar_opens_due_doors_only(server):   # page ?advent=6, jump to 'Weihnachtsbaum' via the J dialog
    wait: "a = __mm.advent(); a.on && a.day === 6 && a.tree.shown && a.near"
    press KeyE → '#advent' not hidden; button[data-day="7"] disabled, [data-day="3"] enabled; click 3
    a = __mm.advent(): a.opened == [3], a.timers.grip > 0, a.tree.drawCalls <= 6; localStorage 'mm.advent.2026' == '[3]'
    __mm.adventOpen(7) is None; reload → __mm.advent().opened == [3]; no page errors
def test_tree_off_and_hidden_in_1952(server):
    ?advent=0: advent().on False, 'Weihnachtsbaum' not in J names
    ?advent=6 + Ctrl+Y: tree.shown False and name gone; Ctrl+Y again: back
```
- [ ] Run `python -m pytest tests/test_advent.py -x` in the foreground. Expected: fails (`__mm.advent` missing).
- [ ] Edit `game.js` (grep each anchor first): import both modules; `ADVENT_ON` beside `DEPOT_ON` (`:1321`) from `adventFor(new Date(), q.get('advent'))`; `inAdventSite(x, z, rad + 3)` in `free()` (`:1329`); `landmarkEntries(..., { advent: ADVENT_ON })` (`:4687`); build the tree under `ERA_COLLECT = true` next to the Hallenbad (`:2667`) with `addOBB` for the trunk and `snowTreeHSL` tint when `SNOW`; per frame: light colour breathe, star turn, `GIFT = tickGifts(GIFT, dt)` unless `NET.session`, sparkle puffs via `burstConfetti`; `const D = giftDrive(VEH.drive, NET.session ? ZERO_GIFT : GIFT)` (`:5977`); `P.nitro` adds `GIFT.turbo > 0` (`:5973`); `gravityScale({ moon: Math.max(SURP.moon, GIFT.moon) })` (`:5988`); `R.gifted` set while `driveGiftRunning(GIFT)` in `armed|racing`, reset in `startRace`, joined to both `clean` tests (`:6303`, `:6305`) and the delivery best; `contextAction` (`:5066`) → `'advent'` when `ADVENT_ON && !ERA.on && !NET.session && dist <= ADVENT.reach`; `runContextKey` → `openAdvent()`; keydown chain (`:4447`) `if (!$('advent').hidden) { adventKey(e); return; }` after the `#jump` clause; `HINT_SPOTS.advent`; `umamiTrack('advent-door', { day, gift })`; both hooks.
- [ ] CHANGELOG `[Unreleased]`: ``- `<ts>` Im Dezember steht beim Fahrzeug-Depot ein grosser **Weihnachtsbaum** mit **Adventskalender**: hinfahren, <kbd>E</kbd> drücken und das Türchen des Tages öffnen; dahinter warten Turbo, stärkerer Nitro, Winterreifen und mehr. Verpasste Türchen lassen sich nachholen, kommende nie.``
- [ ] `node --test tests/advent.test.mjs tests/adventtree.test.mjs tests/landmarks.test.mjs tests/controls.test.mjs`: pass. Commit `feat(advent): Christmas tree with Advent calendar (#1422)`, push, then `python -m pytest tests/test_advent.py tests/test_depot.py -x` in the foreground with a generous timeout. Expected: all pass, no page errors.
