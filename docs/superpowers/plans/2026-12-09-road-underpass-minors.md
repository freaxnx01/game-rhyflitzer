# Road-underpass code and test minors (#1057) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the code / test minors #1044's reviews left in #1057, with no change a player can see.

**Architecture:** Small pure helpers go into `world.js` (unit-tested in `tests/world.test.mjs`) and are called from
`buildCuts` / `cutFloorMin` in `game.js`. Two new `window.__mm` debug hooks feed two new Playwright tests in
`tests/test_road_underpass.py`.

**Tech Stack:** Vanilla ES modules, `node --test`, pytest + Playwright (Chromium, swiftshader).

**Spec:** `docs/superpowers/specs/2026-12-09-road-underpass-minors-design.md`

## Global Constraints

- No visible change: kept / dropped cuts, floors, walls, deck seats as on main. `EXPECTED = 15`, `DROPPED`, `SEATS`
  and every existing assertion in `tests/test_road_underpass.py` stay **unedited**. If one fails, stop and report; never
  edit it to pass.
- `DECK_END_JOIN = 0.5` (m); the far-end cap test keeps its 0.6 m line distance; span widened by `PATCH_BLEED` (`game.js:797`).
- Guard bbox pad: `hw + Math.max(0.5, bleed)`.
- Tie rule in `nearbyWaterLevel`: equal distance → the higher `level` wins.
- `roadCutMinFloor(level, u = ROAD_UNDERPASS)`: `null` → `-Infinity`, else `level + u.waterMargin`.
- Continuity samples s = -3, -2, -1, -0.5, 0, 0.5, 1, 2, 3 m; max step 0.3 m.
- No CHANGELOG entry (nothing changes in the game). No world / pipeline rebuild. No new packages.
- Playwright tests run in the foreground; commit and push before starting them.

## Review Focus

- A far end at the span edge (just inside span end + bleed) — must still cap (inclusive bound), tested in Task 2.
- A guard whose `ext` is a single segment with zero length (`pts` of two equal points) — box must still contain its
  own points; tested in Task 3.
- `nearbyWaterLevel` with two polygons at equal distance given in either order — same answer; Task 1.
- A water polygon without `level` (falls back to 0 today) in a tie — `?? 0` is compared, not `undefined`; Task 1.
- A deck over a kept road cut with no bank road — `__mm.roadCutDeckEnds()` simply has no row for it; the test must not
  fail on an empty deck; Task 5.

---

### Task 1: `DECK_END_JOIN`, `roadCutMinFloor`, water tie rule

**Files:**
- Modify: `world.js:208` (constant), `world.js:217-226` (`deckGuards`), `world.js:229-252` (`ROAD_UNDERPASS`, `nearbyWaterLevel`)
- Modify: `game.js:998` (`buildCuts` min floor), `game.js:1000` (far-end pick), `game.js:1421` (`deckEndDiscDrops`), `game.js:2509` (`overCut`), import line `game.js:6`
- Test: `tests/world.test.mjs` (after the `nearbyWaterLevel_NearestLargePolygonWithinRadius` test, ~line 1837)

**Interfaces:**
- Produces: `export const DECK_END_JOIN = 0.5;` `export function roadCutMinFloor(level: number|null, u = ROAD_UNDERPASS): number`

- [ ] **Step 1: Write the failing tests**

```js
import { DECK_END_JOIN, roadCutMinFloor } from '../world.js';
test('deckEndJoin_IsHalfAMetre_DeckGuardsUseIt', () => {
  assert.equal(DECK_END_JOIN, 0.5);
  const deck = [[0, 0], [20, 0]], mk = (x) => ({ id: 1, w: 6, bridge: false, pts: [[x, 0], [x - 30, 0]] });
  assert.equal(deckGuards(deck, [mk(-DECK_END_JOIN)]).length, 1);
  assert.equal(deckGuards(deck, [mk(-DECK_END_JOIN - 0.01)]).length, 0);
});
test('roadCutMinFloor_NoWater_MinusInfinity_Water_LevelPlusMargin', () => {
  assert.equal(roadCutMinFloor(null), -Infinity);
  assert.equal(roadCutMinFloor(-1.49), -1.49 + ROAD_UNDERPASS.waterMargin);
  assert.equal(roadCutMinFloor(2, { ...ROAD_UNDERPASS, waterMargin: 0.5 }), 2.5);
});
test('nearbyWaterLevel_TieAtEqualDistance_HigherLevelWinsInEitherOrder', () => {
  const sq = (x, z, s, level) => ({ level, rings: [[[x, z], [x + s, z], [x + s, z + s], [x, z + s]]] });
  const a = sq(100, -20, 40, -2), b = sq(-140, -20, 40, 3);   // both 100 m from (0, 0)
  assert.equal(nearbyWaterLevel([a, b], 0, 0), 3);
  assert.equal(nearbyWaterLevel([b, a], 0, 0), 3);
  const c = { rings: a.rings };                                // no level: counts as 0
  assert.equal(nearbyWaterLevel([a, c], 0, 0), 0);
});
test('nearbyWaterLevel_OnlyAPondInRange_Null', () => {
  const pond = { level: 5, rings: [[[50, 0], [55, 0], [55, 5], [50, 5]]] };   // 25 m² < waterArea
  assert.equal(nearbyWaterLevel([pond], 0, 0), null);
});
```

(Use whatever import style the file already uses for `deckGuards`; it is imported at ~line 1794.)

- [ ] **Step 2: Run, expect FAIL** — `node --test tests/world.test.mjs` → the new tests fail (`DECK_END_JOIN` / `roadCutMinFloor` undefined, tie returns the later polygon's level).

- [ ] **Step 3: Implement**
  - `world.js`: add `DECK_END_JOIN` beside `DECK_END_GAP`; use it in `deckGuards`' `near`. Add `roadCutMinFloor`. In
    `nearbyWaterLevel`, take a polygon when `d < bd`, or when `d === bd` and its `level ?? 0` is higher than the current best;
    start with `best = null`, `bd = u.waterRadius` as today (the first polygon at `d <= radius` still counts).
  - `game.js`: import both; `buildCuts` passes `roadCutMinFloor(level)` to `makeCut` instead of the inline ternary;
    replace the bare `0.5` deck-end tests at the far-end pick (`<= 0.5`), `overCut` and `deckEndDiscDrops` with `DECK_END_JOIN`.

- [ ] **Step 4: Run, expect PASS** — `node --test tests/*.test.mjs` all green; `rg -n "<= 0\.5" game.js world.js` lists none of the four sites.

- [ ] **Step 5: Commit** — `refactor(world): name the deck-end join distance, extract the water floor bound (#1057)`

### Task 2: `meetsFar` only over the lowered reach

**Files:**
- Modify: `world.js` (new helper near `armSpan`, `world.js:478`)
- Modify: `game.js:1000-1002` (`buildCuts`)
- Test: `tests/world.test.mjs`

**Interfaces:**
- Consumes: `armSpan(c)` (`world.js:478`), `nearestOnPolyline`
- Produces: `export function farEndInSpan(a: {pts, t, reach, out?, tail?}, p: [x, z], bleed: number): boolean` —
  true when `nearestOnPolyline(a.pts, ...p).d < 0.6` and its `t` lies in `[span0 - bleed, span1 + bleed]` (inclusive).

- [ ] **Step 1: Write the failing test**

```js
import { farEndInSpan } from '../world.js';
test('farEndInSpan_InsideSpan_True_PastSpanPlusBleed_False_OffLine_False', () => {
  const a = { pts: [[0, 0], [200, 0]], t: 100, reach: [20, 30] };   // span [80, 130]
  assert.equal(farEndInSpan(a, [100, 0.3], 0.7), true);
  assert.equal(farEndInSpan(a, [130.69, 0], 0.7), true);             // just inside span end + bleed (the bound is inclusive)
  assert.equal(farEndInSpan(a, [131, 0], 0.7), false);
  assert.equal(farEndInSpan(a, [79.2, 0], 0.7), false);
  assert.equal(farEndInSpan(a, [100, 0.7], 0.7), false);             // 0.7 m off the line
  assert.equal(farEndInSpan({ ...a, out: [{ len: 10 }, null], tail: [5, 0] }, [66, 0], 0.7), true);   // span [65, 130]
});
```

- [ ] **Step 2: Run, expect FAIL** (`farEndInSpan` not exported).
- [ ] **Step 3: Implement `farEndInSpan`; in `buildCuts` replace `meetsFar(a.road)` with `far.some((p) => farEndInSpan(a, p, PATCH_BLEED))`.**
  The check runs after `makeCut`, so `reach`, `out`, `tail` are set on the cut and every arm.
- [ ] **Step 4: Run `node --test tests/*.test.mjs`, expect PASS.** Commit and push the branch.
- [ ] **Step 5: Run `pytest tests/test_road_underpass.py -x` (foreground, generous timeout).** Expected: all green,
  unedited — same 15 kept cuts and the same `DROPPED` set (Lohgerbe stays dropped). If a kept/dropped assertion fails,
  stop and report the changed site; do not touch the test.
- [ ] **Step 6: Commit** — `fix(world): a bank road's far end caps a road cut only within the lowered reach (#1057)`

### Task 3: guard bbox prefilter in `cutFloorMin`

**Files:**
- Modify: `world.js` (new helpers), `game.js:921-927` (`onBank`, `inGuardBleed`), `game.js:997` (guard `ext` creation)
- Test: `tests/world.test.mjs`

**Interfaces:**
- Produces:
  - `export function guardBox(g: {pts, ext, hw}, bleed: number): [x0, z0, x1, z1]` — bbox of `g.ext` padded by `g.hw + Math.max(0.5, bleed)`.
  - `export function onBankRoad(x, z, guards): boolean` — today's `onBank` body, skipping a guard whose `g.box` exists and does not contain (x, z).
  - `export function inGuardBleed(x, z, guards, bleed): boolean` — today's `inGuardBleed` body with the same skip.
- Consumes: nothing from earlier tasks.

- [ ] **Step 1: Write the failing test**

```js
import { guardBox, onBankRoad, inGuardBleed as inGuardBleedW } from '../world.js';
test('guardBox_Prefilter_SameAnswersAsUnfiltered', () => {
  const bleed = Math.SQRT2 * 0.5;
  const mk = (pts) => { const g = { pts, hw: 3, ext: [[pts[0][0] - bleed, pts[0][1]], ...pts] }; return g; };
  const gs = [mk([[0, 0], [30, 0]]), mk([[50, 10], [50, 40]]), mk([[5, 5], [5, 5]])];   // the last: zero length
  const boxed = gs.map((g) => ({ ...g, box: guardBox(g, bleed) }));
  for (let x = -10; x <= 60; x += 0.25) for (let z = -10; z <= 50; z += 0.25) {
    assert.equal(onBankRoad(x, z, boxed), onBankRoad(x, z, gs), `bank ${x},${z}`);
    assert.equal(inGuardBleedW(x, z, boxed, bleed), inGuardBleedW(x, z, gs, bleed), `bleed ${x},${z}`);
  }
  const pad = 3 + Math.max(0.5, bleed);
  assert.deepEqual(guardBox(gs[0], bleed), [-bleed - pad, -pad, 30 + pad, pad]);
});
```

- [ ] **Step 2: Run, expect FAIL** (exports missing).
- [ ] **Step 3: Implement** the three helpers in `world.js`; in `game.js` replace the local `onBank` / `inGuardBleed`
  with them (`inGuardBleed(x, z, guards, PATCH_BLEED)`; keep every call site's meaning), and set
  `g.box = guardBox(g, PATCH_BLEED)` right after `g.ext` is built in `buildCuts`. `__mm.roadCrossings` and the wall code
  that call `onBank` keep working through `onBankRoad`.
- [ ] **Step 4: Run `node --test tests/*.test.mjs`, expect PASS**; push; run `pytest tests/test_road_underpass.py -x` — green, unedited.
- [ ] **Step 5: Commit** — `perf(world): skip bank roads whose box misses the patch vertex (#1057)`

### Task 4: assert no road carries both a rail arm and a road arm

**Files:**
- Modify: `game.js` (next to `__mm.roadArms`, ~line 5976)
- Test: `tests/test_road_underpass.py` (new test at the end)

**Interfaces:**
- Produces: `window.__mm.mixedArmRoads = () => number[]` — sorted, unique `road.id` of roads that carry an arm in
  `ARMS` with `roadCut` **and** one without.

- [ ] **Step 1: Write the failing test**

```python
@needs_world
def test_no_road_carries_rail_and_road_arms(server):
    # #1057: the trough walls' `pass` is per road; it is only right while no road has both kinds of arm
    assert run(server, lambda page: page.evaluate("() => window.__mm.mixedArmRoads()")) == []
```

- [ ] **Step 2: Run, expect FAIL** (`mixedArmRoads` is not a function → pageerror / evaluate error).
- [ ] **Step 3: Add the hook**, with a comment at `roadCutPass` (`game.js:932`) and at the trough walls' `pass`
  (`game.js:2715`) naming this test as the guard of the per-road assumption.
- [ ] **Step 4: Push, run `pytest tests/test_road_underpass.py::test_no_road_carries_rail_and_road_arms`, expect PASS.**
- [ ] **Step 5: Commit** — `test(world): guard the per-road pass assumption of road-cut walls (#1057)`

### Task 5: surface continuity at bank-road ends of road-cut decks

**Files:**
- Modify: `game.js` (next to `__mm.roadArms`)
- Test: `tests/test_road_underpass.py` (new test at the end)

**Interfaces:**
- Produces: `window.__mm.roadCutDeckEnds = () => [{ deckId, roadId, end: [x, z], dir: [ux, uz] }]` — one row per guard of
  every deck in `ROAD_CUT_DECKS` (`game.js:1087`), guards taken from the `ROAD_CUTS` entry of that deck;
  `end = g.pts[0]`, `dir` = unit vector from `g.pts[0]` toward the first `g.pts` point ≥ 1 m away (away from the deck).

- [ ] **Step 1: Write the failing test**

```python
@needs_world
def test_bank_road_meets_its_deck_without_a_step(server):
    # #1057: the junction discs at these deck ends were dropped (#1044, #1327); the surface must still be continuous
    S = [-3, -2, -1, -0.5, 0, 0.5, 1, 2, 3]
    def script(page):
        rows = page.evaluate("() => window.__mm.roadCutDeckEnds()")
        prof = page.evaluate("""([rows, S]) => rows.map((r) => S.map((s) => window.__mm.ground(r.end[0] + r.dir[0] * s, r.end[1] + r.dir[1] * s, 1e4)))""", [rows, S])
        return rows, prof
    rows, prof = run(server, script)
    assert rows, "no bank roads at any road-cut deck"
    bad = [(r["deckId"], r["roadId"], r["end"], round(max(abs(b - a) for a, b in zip(h, h[1:])), 3)) for r, h in zip(rows, prof)
           if max(abs(b - a) for a, b in zip(h, h[1:])) > 0.3]
    assert bad == [], bad
```

- [ ] **Step 2: Run, expect FAIL** (hook missing).
- [ ] **Step 3: Add the hook.**
- [ ] **Step 4: Push, run the new test, expect PASS.** If a real step > 0.3 m shows up, do not loosen the threshold:
  report the rows in the PR and add them to #1614 with a comment; mark the test `xfail(strict=True)` only for those
  listed ids, with the reason pointing at #1614.
- [ ] **Step 5: Run the full suite once more** — `node --test tests/*.test.mjs`, `pytest tests/test_road_underpass.py tests/test_deck_end_discs.py` — all green.
- [ ] **Step 6: Commit** — `test(world): check the surface where bank roads meet road-cut decks (#1057)`
