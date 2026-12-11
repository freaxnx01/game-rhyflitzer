# Stream Bank Cap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the road fit (#1152) from raising or sinking the ground under streams beside roads, so a stream ribbon lies on the bare DTM (#1483).

**Architecture:** A pure `streamBankCap` in `world.js` limits a fit change by distance to the nearest stream. It is 0 inside the bed plus a 2 m bank, then grows at 1:2. `game.js` builds a stream centre-line grid before the fit and applies the cap to every `roadFitAt` result in `buildFit` and `fitCutRoads`. Carriageways are exempt.

**Tech Stack:** Vanilla ES modules, `node --test` for unit tests, pytest + Playwright for browser probes.

**Spec:** [docs/superpowers/specs/2026-12-11-stream-bank-cap-design.md](../specs/2026-12-11-stream-bank-cap-design.md)

## Global Constraints

- `STREAM_BANK = { bank: 2, keep: 0.5, reach: 2 * FIT.maxBank }`. The cap slope is `FIT.bank` (2), the same 1:2 as `fitDelta`.
- Apply the cap to `roadFitAt` results only. Never apply it to `underLiftedDeck`, `besideLowerRoads`, `embankFill`, `gradedH` or cut floors.
- Never cap on a non-bridge road's carriageway: `segDist ≤ r.w / 2 + STREAM_BANK.keep`.
- No change to road profiles, `fitDelta`, the pipeline, or `data/`.
- Browser checks go into the existing module fixture `page` of `tests/test_road_scan.py`. Do not add a new world load.
- Run Playwright in the foreground with a generous timeout. Commit and push before verification.
- CHANGELOG entry under `[Unreleased]`, written for the player, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`.

## Review Focus

- A stream crossing under a road (a culvert, cut by the pipeline at the carriageway): the carriageway must keep its fit. Covered by the carriageway guard in Task 2 and by `test_roads_beside_streams_keep_their_fit`.
- Two streams close together, or a stream that bends back near the same road: the tightest cap must win. Exercised by `streamBankCap_twoStreams_tightestWins`.
- A point exactly at the grid padding edge: the cap must not jump there. With `reach = 24` m the capped magnitude at the edge is ≥ 12 m, above any measured fit change. Exercised by `streamBankCap_beyondReach_unchanged`.
- A degenerate stream segment (repeated point, #319): no NaN. Exercised by `streamBankCap_zeroLengthSegment_finite`.
- A road in a cut whose fit change is negative: the cap must shrink the magnitude toward 0, never flip the sign. Exercised by the `-4` case in the first test.

---

### Task 1: `streamBankCap` in world.js

**Files:** `world.js`, `tests/world.test.mjs`

**Interfaces:**
- Consumes: `FIT` (`world.js`, `{ bank: 2, maxBank: 12, … }`).
- Produces:
  - `export const STREAM_BANK = { bank: 2, keep: 0.5, reach: 24 }` (`reach` written as `2 * FIT.maxBank`).
  - `export function streamBankCap(cands, x, z, d) → number`. `cands` is an iterable of `{ s, i }` with `s.pts: [x, z][]` and `s.w: number`. The segment is `s.pts[i]`→`s.pts[i + 1]`.

- [ ] **Step 1: Write the failing tests** in `tests/world.test.mjs`, next to the `#1152 roadFitAt` tests. Add `STREAM_BANK, streamBankCap` to the `world.js` import that holds `FIT`.

```js
const STREAM = { pts: [[0, 0], [100, 0]], w: 3 };
const scands = (s) => s.pts.slice(0, -1).map((_, i) => ({ s, i }));
test('#1483 streamBankCap: 0 in the bed plus bank, then 1:2, sign kept', () => {
  const bed = 1.5 + STREAM_BANK.bank;                                   // 3.5 m from the centre line
  assert.equal(streamBankCap(scands(STREAM), 50, 0, 4), 0);            // centre line: no fill
  assert.equal(streamBankCap(scands(STREAM), 50, bed, 4), 0);          // edge of the bank
  assert.ok(Math.abs(streamBankCap(scands(STREAM), 50, bed + 2, 4) - 1) < 1e-9);    // 1 m back after 2 m
  assert.ok(Math.abs(streamBankCap(scands(STREAM), 50, bed + 2, -4) - -1) < 1e-9);  // a cut keeps its sign
  assert.equal(streamBankCap(scands(STREAM), 50, bed + 20, 4), 4);     // far enough: the full change
});
test('#1483 streamBankCap: d 0 or no candidates leave d unchanged', () => {
  assert.equal(streamBankCap(scands(STREAM), 50, 0, 0), 0);
  assert.equal(streamBankCap([], 50, 0, -3), -3);
});
test('#1483 streamBankCap_twoStreams_tightestWins', () => {
  const near = { pts: [[0, 6], [100, 6]], w: 3 };                     // a second stream 6 m off
  const both = [...scands(STREAM), ...scands(near)];
  assert.equal(streamBankCap(both, 50, 6, 5), 0);                      // on near's centre line
  assert.equal(streamBankCap(both, 50, 9.5, 5), 0);                    // 3.5 m from near: its bed edge
  assert.ok(Math.abs(streamBankCap(both, 50, 11.5, 5) - 1) < 1e-9);    // 2 m past near's bed edge
});
test('#1483 streamBankCap_beyondReach_unchanged', () => {
  const edge = 1.5 + STREAM_BANK.bank + STREAM_BANK.reach;
  assert.ok(streamBankCap(scands(STREAM), 50, edge, 30) >= STREAM_BANK.reach / FIT.bank - 1e-9);
});
test('#1483 streamBankCap_zeroLengthSegment_finite', () => {
  const rep = { pts: [[10, 0], [10, 0], [20, 0]], w: 3 };
  assert.ok(Number.isFinite(streamBankCap(scands(rep), 10, 5, 2)));
});
```

- [ ] **Step 2: Run and see them fail**

Run: `node --test tests/world.test.mjs`
Expected: FAIL with `streamBankCap` / `STREAM_BANK` not exported.

- [ ] **Step 3: Implement** `STREAM_BANK` and `streamBankCap` in `world.js`, right after `roadFitAt`. For each candidate:
  - project onto the segment the way `roadFitAt` does (`u` clamped to 0..1, `u = 0` when `L2` is 0);
  - `over = max(0, dist - s.w / 2 - STREAM_BANK.bank)`;
  - `mag = min(mag, over / FIT.bank)`, starting from `|d|`.

  Return `Math.sign(d) * mag`. Guard `!d` first. Add a `// #1483:` comment saying why.

- [ ] **Step 4: Run and see them pass**

Run: `node --test tests/world.test.mjs`
Expected: PASS, with the earlier `#1152` tests still green.

- [ ] **Step 5: Commit**

```bash
git add world.js tests/world.test.mjs
git commit -m "feat(world): streamBankCap limits a fit change near a stream (#1483)"
```

### Task 2: Apply the cap in the game, probes, changelog

**Files:** `game.js`, `tests/test_road_scan.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `STREAM_BANK`, `streamBankCap(cands, x, z, d)` from Task 1.
- Produces:
  - `game.js` `STREAM_BED_GRID` (a `makeGrid(32)`) and `streamCapped(x, z, d) → number`.
  - `window.__mm.streamClimbs() → Array<{ i: number, name: string, x: number, z: number, drawn: number, bare: number }>`: windows of 50 m (12 resample steps of 4 m) along each `L.streams[i]` where `|terrainH(end) - terrainH(start)| / 48 > 0.30` and the same for `meshH` is ≤ 0.30. `x, z` is the window start; `drawn` and `bare` are the two grades.

- [ ] **Step 1: Write the failing browser tests** in `tests/test_road_scan.py`. They use the existing `page` fixture, so there is no new load.

```python
# #1483: stretch centres from the issue tables (raised and sunk)
STREAM_STRETCHES = [(1535, 1294), (1407, -2292), (1550, 1316), (-1615, 5216), (-2532, 2086), (-371, 4596), (2833, 3073),
    (4191, -383), (4192, -370), (-2012, 5440), (-1942, 5383), (794, -1979), (-1838, 5314), (3323, 5123),
    (-3337, 1083), (2584, -1079), (2581, -1011), (810, -1994), (3628, 3147), (-1258, 3098), (502, -1264), (-1114, 3180),
    (-679, 3659), (-1784, -1138), (-3343, 1076), (2410, -799), (2528, -935), (-286, -2135), (-1080, 3212), (3227, -654),
    (-666, 3673), (-1094, 3192), (-1711, 391), (-917, 5169), (3232, -710), (2586, -1098), (-247, -2157), (1337, 2664),
    (-3123, -1239), (-3356, 547)]
FIT_CELLS_BEFORE = 0   # set in Step 2: __mm.roadFit().cells on main, with the date


def test_stream_beds_lie_on_the_bare_terrain(page):
    bad = []
    for x, z in STREAM_STRETCHES:
        t = page.evaluate("([x, z]) => window.__mm.probe(x, z).terrain", [x, z])
        m = page.evaluate("([x, z]) => window.__mm.gradeAt(x, z).mesh", [x, z])
        if abs(t - m) > 1.0:
            bad.append((x, z, round(t - m, 2)))
    assert bad == [], bad


def test_no_stream_climbs_over_30_percent_unless_the_terrain_does(page):
    assert page.evaluate("() => window.__mm.streamClimbs()") == []


def test_roads_beside_streams_keep_their_fit(page):
    # the cap carves only the stream bed plus bank out of the fit: the fit keeps nearly all its cells
    fit = page.evaluate("() => window.__mm.roadFit()")
    assert fit["cells"] >= FIT_CELLS_BEFORE * 0.98, (fit["cells"], FIT_CELLS_BEFORE)
```

If the 4 m lattice puts a stretch centre on a triangle edge and a probe sits at exactly 1.0 m, sample the centre line ±1 m and take the worst. Do not loosen the 1.0 m tolerance.

- [ ] **Step 2: Run and see them fail**

Run: `python3 -m pytest tests/test_road_scan.py -k "stream" -v` in the foreground, with a timeout of 600 s.
Expected:
  - `test_stream_beds_lie_on_the_bare_terrain` FAILS with the listed offsets;
  - `test_no_stream_climbs_over_30_percent_unless_the_terrain_does` FAILS with `__mm.streamClimbs is not a function`;
  - `test_roads_beside_streams_keep_their_fit` PASSES. Read `__mm.roadFit().cells` here, before any `game.js` change, and set `FIT_CELLS_BEFORE` to it.

- [ ] **Step 3: Build `STREAM_BED_GRID`** in `game.js` before `fitRoads()`: for each `L.streams` entry `s` and each segment `i`, call `gridAddSegment(STREAM_BED_GRID, ...s.pts[i], ...s.pts[i + 1], s.w / 2 + STREAM_BANK.bank + STREAM_BANK.reach, { s, i })`. Only when `L` is set.

- [ ] **Step 4: Add `streamCapped(x, z, d)`** next to `fitCutRoads`, with guard clauses in this order:
  1. `!d` → `d`;
  2. no candidates from `gridQuery(STREAM_BED_GRID, x, z, 0.5)` → `d`;
  3. any non-bridge road from `gridQuery(ROAD_GRID, x, z, 16)` with `segDist ≤ r.w / 2 + STREAM_BANK.keep` → `d`.

  Otherwise return `streamBankCap(cands, x, z, d)`.

- [ ] **Step 5: Apply it to `roadFitAt` results only.**
  - In `buildFit`, wrap the `roadFitAt(cands, x, z, m, FIT_MARGIN)` share: `w * streamCapped(x, z, roadFitAt(...))`.
  - In `fitCutRoads`, wrap both `roadFitAt(...)` calls. Leave the `underLiftedDeck(x, z) - m` and `besideLowerRoads(all, x, z) - m` terms of its `Math.min` untouched.
  - `buildFit` must still skip a cell whose capped vertices all stay within `FIT.eps` (unchanged logic, `moved`).

- [ ] **Step 6: Add `window.__mm.streamClimbs`** next to `window.__mm.probe`, with the contract from Interfaces. Resample each stream's `pts` every 4 m with `pointAtLength` and read `terrainH` and `meshH` at each sample.

- [ ] **Step 7: Run the node suite and the browser tests**

Run: `node --test tests/` and then `python3 -m pytest tests/test_road_scan.py -v` (foreground, timeout 600 s).
Expected: all PASS. A `streamClimbs` window may remain that is caused by the TLM rail fill (#1416, Mumpf or Sisseln). You can tell it apart because its cell is not in `__mm.fitKeys()`. Exempt such a window in the test by its `(i, x, z)` with a `# #1416` comment, and list it in the PR body. Any other remaining window is a failure of this task.

- [ ] **Step 8: Run the existing fit and underpass checks** so the cap broke no road: `python3 -m pytest tests/test_tlm_heights.py tests/test_underpass.py tests/test_water_seams.py -v` (foreground, timeout 900 s).
Expected: the same result as on `main`. If one is red, run it on `main` first: identical numbers mean the failure predates this change.

- [ ] **Step 9: CHANGELOG** under `[Unreleased]` → `### Fixed`, newest first:

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` **Streams** beside a road no longer climb its **embankment** or drop into its **cutting** — they stay in their own bed (the Sissle by Eiken, the Fischingerbach by the Kapfstrasse, …).
```

- [ ] **Step 10: Commit and push**

```bash
git add game.js tests/test_road_scan.py CHANGELOG.md
git commit -m "fix(world): road fit keeps off stream beds (#1483)"
git push
```
