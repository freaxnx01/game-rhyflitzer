# Zürich road bed: the own carriageway limits the blend: implementation plan (#2708)

**Goal:** a grid point on a road's carriageway is no longer pulled metres up or down by a second, far road's seat
through the 30 m blend. `roadCrossfall:1098508350` (Urania helix foot) and `sinking:-5,-11` go; no gate regresses.

**Spec:** `docs/superpowers/specs/2026-12-26-zuerich-road-bed-own-carriageway-blend-design.md` (root cause table,
prototype variant B and its regressions). Read the prototype table before tuning.

**Blocked by:** #2684 (cutting roads' open stretches, same function, same bake). Start from main after it merged.

## Global constraints

- **Fix the rule, not the spot.** No coordinates or road ids in `js/` or `tools/`.
- **Do not modify any existing test.** At most 3 tuning attempts (spec's design step 2, in order); then stop and report
  the measured table.
- Zürich PoC only. Hochrhein untouched.
- Bakes and frame tests under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` where available; plainly
  in CI. Ship the re-baked `data/road-bed.json` with the rule.
- Commit and push after every task.

## Interfaces

- `pointsOf({ claim, keep }, heightAt)` keeps its signature. A new pure helper
  `blendShare(near, far)` → number in [0, 1] (the nearest claim's weight) is exported for the unit test.

### Task 1: failing unit test

**Files:** `tests/poc-zuerich-road-bed.test.mjs`

```js
import { blendShare } from '../poc/webgpu-zuerich/js/zuerich-road-bed.js';

// split from #2684: under 1098508350 at the Urania helix foot the nearest claim (a level street 4 m away) shared the
// point 0.69 / 0.31 with the helix top road 15.7 m away and 6 m higher: 2 m of bank on a lane that lies level
test('blendShare_pointOnTheNearestCarriageway_farClaimDoesNotCount', () => {
  const near = { distance: 4.2, half: 2 };   // within half + ROAD_BED.guard
  const far = { distance: 15.7, half: 2 };
  assert.equal(blendShare(near, far), 1);
});

test('blendShare_twoCarriagewaysMeet_blendsAsBefore', () => {
  const near = { distance: 1, half: 2.5 };
  const far = { distance: 3, half: 2.5 };
  assert.equal(blendShare(near, far), 0.5 + (3 - 1) / (2 * ROAD_BED.blend));
});

test('blendShare_pointBetweenTwoRoads_blendsAsBefore', () => {
  const near = { distance: 12, half: 2 };
  const far = { distance: 20, half: 2 };
  assert.equal(blendShare(near, far), 0.5 + (20 - 12) / (2 * ROAD_BED.blend));
});

test('roadBedPoints_levelStreetBesideAFarHighRoad_staysLevel', () => {
  const street = { id: 1, cls: 'residential', w: 4, pts: [[-40, 0], [40, 0]] };
  const high = { id: 2, cls: 'service', w: 4, pts: [[-40, 16], [40, 16]] };
  const ground = (x, z) => (z <= 2 ? 0.3 * z : z >= 14 ? 6 + 0.3 * (z - 14) : 0.6 + (z - 2) * 0.45);   // both banked
  const points = roadBedPoints([street, high], ground, LATTICE);
  const graded = gradedHeightAt(ground, LATTICE, points);
  for (const x of [-20, 0, 20]) {
    assert.ok(Math.abs(graded(x, 2) - graded(x, -2)) / 4 <= 0.1, `the street at x ${x} is level across`);
  }
});
```

Run `node --test tests/poc-zuerich-road-bed.test.mjs`: the new tests fail (no `blendShare`).

### Task 2: the rule

**Files:** `poc/webgpu-zuerich/js/zuerich-road-bed.js`

1. Extract today's share formula from `pointsOf` into `blendShare(near, far)`.
2. Return 1 when `near.distance <= near.half + ROAD_BED.guard` and `!(far.distance <= far.half + ROAD_BED.guard)`.
   Floor claims carry `half: Infinity` already and keep counting as carriageways.
3. Comment the rule with this issue and the measured case.

Run the unit file: green.

### Task 3: re-bake and measure the gates

**Files:** `poc/webgpu-zuerich/data/road-bed.json`

1. `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node poc/webgpu-zuerich/tools/road-bed.mjs`
2. `node --test tests/poc-zuerich-road-bed-data.test.mjs` unchanged: green.
3. Scratch measurement (not committed), as the spec's prototype table: frame-wide `roadCrossfall` count and bed-made
   count (`allGroundRoads`), 1098508350, the sinking sweep at -5,-11, -4,-12, -7,-7 and the #2684 cells. A cell deeper
   than with the #2684 bake is a failure.
4. On a failure, apply the spec's tuning steps (a), (b), (c) in order, one per attempt, re-bake, re-measure. After the
   third failed attempt stop and report the table.

### Task 4: frame gate

**Files:** `tests/poc-zuerich-road-bed-data.test.mjs`

Add `1098508350` to the gates as its own test (do not edit `LEVEL_LANES`):

```js
// split from #2684: the helix-foot service road lies level on the raw ground (0.00-0.07); the blend with the helix top
// road banked it 0.34 (measured 2026-12-26)
test('roadCrossfall_helixFootServiceRoad_noFindingWithTheCommittedBed', async () => {
  const { checkRoadCrossfall } = await import('../poc/webgpu-zuerich/js/zuerich-patrol-checks.js');
  const view = frameWith(railBed.points, readRoadBed());
  const road = allGroundRoads(view).find((r) => r.id === 1098508350);
  assert.ok(road, 'road 1098508350 is in the frame');
  assert.equal(checkRoadCrossfall(road, view.heightAt), null);
});
```

If the bed-made count dropped, lower `MADE_BY_BED_MAX` to the new count in this PR (a ratchet may only tighten).

### Task 5: full suite, docs

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`, `poc/webgpu-zuerich/README.md`

1. `node --test tests/poc-zuerich-*.test.mjs` green.
2. CHANGELOG `[Unreleased]` (timestamp `TZ=Europe/Zurich date '+%F %H:%M'`): the service road at the foot of the
   **Urania garage helix** lies level again instead of leaning towards the ramp.
3. README Patrol *Planned kinds*, row **Bett kippt Gasse**: add "(proposed: name the second claim's road when the
   blend, not a fade, made the bank)".
