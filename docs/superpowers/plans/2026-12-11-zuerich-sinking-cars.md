# Zürich sinking cars (#1864) Implementation Plan

**Goal:** the body the patrol checks is the body that is drawn: it stands at `P.y + RIDE_HEIGHT` and rolls with the ground's cross slope. `THRESHOLDS.sinking` stays 0.25 m.
Spec: `docs/superpowers/specs/2026-12-11-zuerich-sinking-cars-design.md` (measurements, assumptions).

**Global constraints:** buildless, ES modules, node tests (`node --test tests/<file>`), TDD (failing test first), never edit a test to turn it green, never change `THRESHOLDS.sinking` or `PITCH_GAIN`.
Run only the affected tests (`tests/poc-zuerich-body.test.mjs`, `tests/poc-zuerich-patrol-checks.test.mjs`, `tests/patrolchecks.test.mjs`), not the full browser suite.

### Task 1: ground roll in `bodyAngles`

**Files:** `poc/webgpu-zuerich/js/zuerich-body.js`, `tests/poc-zuerich-body.test.mjs`

- [ ] Write the failing tests in `tests/poc-zuerich-body.test.mjs` (existing `LEVEL` fixture):

```js
import { bodyAngles, CROSS_REACH, RIDE_HEIGHT } from '../poc/webgpu-zuerich/js/zuerich-body.js';

test('bodyAngles_groundFallsToTheRight_rollsRightSideDownBySlope', () => {
  // left 0.2 m higher than right over 2 * CROSS_REACH: slope 0.1, right side down = positive roll
  const { roll } = bodyAngles({ ...LEVEL, left: LEVEL.centre + 0.1, right: LEVEL.centre - 0.1 });
  assert.ok(Math.abs(roll - Math.atan(0.1 / CROSS_REACH)) < 1e-12, `${roll}`);
});
test('bodyAngles_groundRisesToTheRight_rollsLeftSideDown', () => {
  assert.ok(bodyAngles({ ...LEVEL, left: LEVEL.centre - 0.1, right: LEVEL.centre + 0.1 }).roll < 0);
});
test('bodyAngles_sideSampleOverOneMetreOff_isLeftOut_likeAKerb', () => {
  // right sample 1.5 m lower: a kerb/deck edge, one-sided slope from the centre to the left sample only
  const { roll } = bodyAngles({ ...LEVEL, left: LEVEL.centre + 0.2, right: LEVEL.centre - 1.5 });
  assert.ok(Math.abs(roll - Math.atan(0.2 / CROSS_REACH)) < 1e-12, `${roll}`);
});
test('bodyAngles_inTheAir_ignoresTheGroundRoll', () => {
  assert.equal(bodyAngles({ ...LEVEL, air: true, left: 11, right: 9 }).roll, 0);
});
test('bodyAngles_withoutSideSamples_isTheOldRoll', () => {
  assert.equal(bodyAngles({ ...LEVEL, vs: 5 }).roll, -5 * ROLL_PER_SLIP);
});
test('rideHeight_isTheDrawnLift', () => assert.equal(RIDE_HEIGHT, 0.06));
```

Verify: `node --test tests/poc-zuerich-body.test.mjs` fails (no export `CROSS_REACH`).

- [ ] Implement in `zuerich-body.js`: `export const CROSS_REACH = 1;   // m: the car's half width (the capsule radius, zuerich-patrol-checks.js CAR_HALF_WIDTH)`, `export const RIDE_HEIGHT = 0.06;   // m the body is drawn over the ground (was zuerich-car.js DRIVE.rideHeight)`. Import `bodySlope` is already there. Extend `bodyAngles({ air, centre, fore, aft, left = centre, right = centre, vs, vy })`:

```js
const slope = air ? 0 : bodySlope(centre, fore, aft, PITCH_REACH);
const side = air ? 0 : Math.atan(bodySlope(centre, left, right, CROSS_REACH));   // + = right side down
return { pitch: ..., roll: side - vs * ROLL_PER_SLIP };
```

Keep `0 - vs * ...` -0 care: `bodyAngles(LEVEL)` must still `deepEqual({ pitch: 0, roll: 0 })` (use `side + (0 - vs * ROLL_PER_SLIP)`; `0 + 0` is `0`). Update the file's top comment (roll now also follows the cross slope).
Verify: the whole body test file passes.

### Task 2: the car draws what `bodyAngles` returns

**Files:** `poc/webgpu-zuerich/js/zuerich-car.js`

- [ ] In `settleBody` pass `left`/`right`: with the car's right vector `(-fz, fx)`:
  `left: bridges.groundAt(P.x + fz * CROSS_REACH, P.z - fx * CROSS_REACH, P.y)`, `right: bridges.groundAt(P.x - fz * CROSS_REACH, P.z + fx * CROSS_REACH, P.y)`.
- [ ] Replace `const DRIVE = { rideHeight: 0.06 }` by the import of `RIDE_HEIGHT` and use it at `root.position.set(P.x, P.y + RIDE_HEIGHT, P.z)`. Add `rideHeight: RIDE_HEIGHT` nowhere else; no duplicate constant.
Verify: `node --test tests/poc-zuerich-drive.test.mjs tests/poc-zuerich-body.test.mjs` pass (car.js is three.js-bound; the page test below covers it).

### Task 3: the patrol checks the body at its drawn height

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol.js`, `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- [ ] Failing tests in `tests/poc-zuerich-patrol-checks.test.mjs` (pure, no browser):
  - `checkCarBody_sideSlope_levelBodyIsFlagged_rolledBodyIsNot`: ground `(x, z) => 0.4 * z` (a 40 % cross slope for heading `th = 0`; the right side is +z), `car = { x: 0, z: 0, y: 0, th: 0, pitch: 0 }`: roll 0 gives a finding (`kind 'sinking'`, value 0.4); `roll = bodyAngles({ air: false, centre: 0, fore: 0, aft: 0, left: -0.4, right: 0.4, vs: 0, vy: 0 }).roll` gives `null`. This proves the check is still live.
  - `thresholds_sinking_isStillAQuarterMetre`: `assert.equal(THRESHOLDS.sinking, 0.25)`.
  - Extend the `standing()` helper (line ~300) to pass `left`/`right` samples (`CROSS_REACH` aside the heading, same pattern as `fore`/`aft`) and keep `checkCarBody_limmatquai_isClean` and the Tunnelstrasse test green (it must stay flagged, value > 3).
  - `checkCarBody_drawnLift_isCountedByTheCaller`: documented contract: `checkCarBody` takes the body's own `y`; test passes `y: ground + RIDE_HEIGHT` and finds a 0.2 m bank `RIDE_HEIGHT` less deep than with `y: ground`.
- [ ] `zuerich-patrol.js` observe(): `checkCarBody({ x, z, y: y + RIDE_HEIGHT, th: car.P.th, ...car.tilt }, mesh)` (import `RIDE_HEIGHT`). `checkCarInGround` keeps `y` (its 1 m is for the hill, not the body). Update the `checkCarBody` doc comment: `y` is the height the body is drawn at (wheel contact plus ride height).
Verify: `node --test tests/poc-zuerich-patrol-checks.test.mjs tests/patrolchecks.test.mjs` pass.

### Task 4: README, then measure on the real cells

**Files:** `poc/webgpu-zuerich/README.md`

- [ ] README line "Auto versinkt" (about 198): the body is pitched and rolled as drawn, including the roll to the ground's cross slope, at its drawn height (ride height 0.06 m). Line about 484 (body tilt): add "rolls to the cross slope of the ground (`CROSS_REACH` 1 m aside; a kerb sample is left out like the pitch's), 0 in the air".
- [ ] Re-measure on the GPU browser (`PW_CDP_ENDPOINT`, WebGL2 path, foreground, `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`): `tools/patrol_shots.py --out <mktemp -d> --r 600 --cx 16.0 --cz -125.5 --modes derived` (the run that found the 15), or if too slow, for each cell of the issue table `__poc.patrol.showAt({kind:'sinking', id:'0,0', x, z})`, sample the real body (`__poc.tilt()`, `heightAt`) with `checkCarBody` along +-12 m of its heading.
  Expected from the spec's replay: sinking findings drop from 15 to about 6; the rest are a bank at the road edge. Put the before/after table (cell, deepest depth) in the PR description. If a cell still shows more than 0.25 m, **it stays a finding**; list it in a follow-up issue (`fix(poc): terrain bank clips the car at <cells>`), do not change the threshold.
  Delete the output directory afterwards.

### Task 5: hand-off

**Files:** none (verification only)

- [ ] `git status` shows only the files above; PR title `fix(poc): the Zürich car's body rolls to the ground and the patrol checks it as drawn (#1864)`, body ends with `Closes #1864` and the measurement table.

## Acceptance (also in the issue)

Pure tests of Tasks 1 and 3 pass; `THRESHOLDS.sinking` and `PITCH_GAIN` unchanged; the real-cell table is in the PR and the findings that remain are real banks, listed for a follow-up.
