# Zürich road bed treats a cutting road outside its runs: implementation plan (#2684)

**Goal:** a road that owns a cutting gets the road bed on the stretches its cutting runs do not cover, so its
neighbours' strips and fades stop taking over its carriageway. The bed-made `sinking` cells -4,-10 and -4,-12 below the
Urania helix go, and no #1877/#2656/#2657 gate regresses.

**Spec:** `docs/superpowers/specs/2026-12-26-zuerich-road-bed-cutting-road-open-stretch-design.md` (root cause, measured
table, stated residue).

## Global constraints

- **Fix the rule, not the spot.** No coordinates or road ids in `js/` or `tools/`; they appear only in tests as gates.
- **Do not modify any existing test.** If the gates cannot all be met after 3 attempts, stop and report the measured
  table.
- Zürich PoC only. Hochrhein untouched.
- Bakes and frame tests under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` where available; plainly
  in CI. The full two-pass bake takes 3-8 min; give foreground calls a generous timeout.
- Ship the re-baked `data/road-bed.json` in the same commit as the rule (`roadBedJson_isTheRebuildFromTheCommittedTiles`).
- Commit and push after every task.

## Interfaces

- `ROAD_BED` gains `cutHold: 3` (m from a sample of the road's own cutting run within which a segment stays held;
  measured in the prototype).
- `roadBedPoints(roads, heightAt, lattice, options)`: signature and return unchanged. `bedRoad` no longer drops a road
  in `cuttingRoads` when `cuttings` holds at least one run of it.

### Task 1: failing unit tests

**Files:** `tests/poc-zuerich-road-bed.test.mjs`

Add, reusing `LATTICE`, `heightOf`, `gradedHeightAt`:

```js
// #2684: a cutting road keeps its ground along its run, and gets the bed of its own beyond it -- Oetenbachgasse's
// lower 40 m below the Urania helix had no claim, so the neighbours' strips and fades banked it (sinking 0.44-0.62 m)
test('roadBedPoints_cuttingRoadPastItsRun_levelsItsOwnStrip', () => {
  const cuttingRoad = { id: 1, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
  const across = (x, z) => 0.5 * z;   // the ground banks across the whole road
  // the run covers x -40 ... 0, sampled every 2 m like the bake's runs
  const cutting = { road: 1, hw: 2.5, side: 1, pts: Array.from({ length: 21 }, (_, k) => [-40 + 2 * k, 0, 0, 6]) };
  const points = roadBedPoints([cuttingRoad], across, LATTICE, { cuttingRoads: new Set([1]), cuttings: [cutting] });
  const graded = gradedHeightAt(across, LATTICE, points);
  assert.ok(Math.abs(graded(24, 2.5) - graded(24, -2.5)) < 0.1 * 5, 'past the run the carriageway is level across');
  assert.equal(heightOf(points, 24, 4), heightOf(points, 24, -4), 'the open stretch takes its own seat');
});

test('roadBedPoints_cuttingRoadWithoutItsRuns_isLeftAloneAsBefore', () => {
  const cuttingRoad = { id: 1, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
  assert.deepEqual(roadBedPoints([cuttingRoad], (x, z) => 0.5 * z, LATTICE, { cuttingRoads: new Set([1]) }), []);
});
```

Run `node --test tests/poc-zuerich-road-bed.test.mjs`: the first test fails (no points past the run: checked against the
prototype, crossfall 0.50 at x 24 today, 0.00 with the rule), the second passes.

### Task 2: the rule

**Files:** `poc/webgpu-zuerich/js/zuerich-road-bed.js`

1. Add `cutHold: 3` to `ROAD_BED` with a comment (#2684, measured).
2. `roadBedPoints`: build `runsOf = Map(road id -> cutting runs)` from `cuttings`. Pass it in `context`.
3. `bedRoad(cuttingRoads, runsOf)`: a road in `cuttingRoads` is considered only when `runsOf.has(road.id)`.
4. `roadClaims`: after `treatedSegments`, clear every segment `k` where `line[k - 1]` or `line[k]` lies within
   `ROAD_BED.cutHold` of a sample of one of the road's runs. Extract this as a small helper
   `heldByOwnRuns(line, runs)` → `boolean[]` (pure; one level of abstraction).
5. Update the module header comment: cutting roads keep their ground along their runs only (#2684).

Run `node --test tests/poc-zuerich-road-bed.test.mjs`: all green, unchanged tests included.

### Task 3: re-bake

**Files:** `poc/webgpu-zuerich/data/road-bed.json`

`systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node poc/webgpu-zuerich/tools/road-bed.mjs`

### Task 4: frame gates

**Files:** `tests/poc-zuerich-road-bed-data.test.mjs`

1. Run `node --test tests/poc-zuerich-road-bed-data.test.mjs` unchanged: all green (ten cells, -3,-23 residue, water,
   deck ends, level lanes, crossfall ≤ 972, made-by-bed ≤ 61).
   The prototype bake passed all of them, with 431 crossfall findings frame-wide (580 before) and 50 bed-made (60).
   Lower `MADE_BY_BED_MAX` to the measured bed-made count in this PR (a ratchet only tightens) and update its comment.
2. Add one gate at the end of the file, reusing `frameWith`, `readRoadBed`, `bodyAngles` and `checkCarBody` as
   `deepest` does, but sweeping along the road's own segments (both headings, 0.5 m steps) instead of a cell's nearest
   road:

```js
// #2684: the Oetenbachgasse below the Urania helix and its mouth into Uraniastrasse: the car stays out of the ground
// the bed used to bank there (measured 2026-12-26: 0.44 m at -4,-10, 0.44 m at -4,-12; 0.00 without the bed).
// -4,-11 and -5,-10 keep a residue beside the garage access 58658650 (0.8 m between the carriageways, a wall's job).
const HELIX_FOOT = [{ road: 25614745, cell: '-4,-10' }, { road: 332455393, cell: '-4,-12' }];
test('helixFoot_cuttingRoadsOpenStretch_carStaysOutOfTheGround', () => { /* sweep each road, keep findings whose
  cellId is the listed cell, assert value <= THRESHOLDS.sinking */ });
```

Write the sweep body in full (no placeholder): for each listed road, take every loaded fragment
(`allGroundRoads`-style, all fragments of that id), step 0.5 m along each segment, both headings, compute the body as
`deepest` does, and collect `checkCarBody` findings whose `id` equals the listed cell.

### Task 5: measure the residue

**Files:** none (verification only)

In a scratch script, report `checkRoadCrossfall` for 25614745 and the sweep depth at -4,-11 and -5,-10 with the new
bake. Expected (prototype): 0.40, ≤ 0.54 m, ≤ 0.40 m. Put the numbers in the PR body. Worse than the committed bed
(0.41 / 0.62 / 0.45) is a failure.

### Task 6: full suite, docs

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`, `poc/webgpu-zuerich/README.md`

1. `node --test tests/poc-zuerich-*.test.mjs` green.
2. CHANGELOG `[Unreleased]` (timestamp `TZ=Europe/Zurich date '+%F %H:%M'`): the lower **Oetenbachgasse** below the
   Urania garage no longer swallows the car's wheels; streets with a retaining wall get a level road bed past the wall.
3. README Patrol *Planned kinds*: add **Einschnittstrasse ohne Bett** (`cuttingRoadUnbedded`, proposed): a
   `roadCrossfall` or `sinking` finding on a road listed in `data/cuttings.json` farther than `ROAD_BED.cutHold` from
   all of its runs | any | #2684.

Then re-run the control patrol at centre -95, -200, r 90 on the GPU browser (`tools/patrol_shots.py`) and list the
remaining fingerprints of this area in the PR body.
