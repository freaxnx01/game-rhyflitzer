# Intro scene: half orbit around the Plattform Sisslerfeld (#2316) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-20-intro-plattform-orbit-design.md`. Buildless vanilla JS, TDD with node for the pure and data parts.

**Process rules for the implementer**
- Lands after #2305 to #2308 and before #2317/#2318/#2319. Rebase onto `main` first; `attract.js` and the ATTRACT block of `game.js` may have moved.
- Commit and push the branch and open the draft PR BEFORE any Playwright run.
- Playwright: foreground, targeted: only `tests/test_attract.py`, never the full suite. Use the GPU browser via `PW_CDP_ENDPOINT`.
- CHANGELOG: add one entry under `[Unreleased]`, local time (`TZ=Europe/Zurich date '+%F %H:%M'`), written for the player, bold 1 to 3 keywords.

### Task 1: Scene list and the vehicle kind `none` (TDD)

**Files:** `attract.js`, `tests/attract.test.mjs`

- [ ] In `tests/attract.test.mjs` add `'plattform-orbit'` to `SCENE_IDS` (line 6, at the end) and add a test `ATTRACT_SCENES_PlattformOrbit_NoVehicleModernEightSeconds`: the scene exists with `vehicle === 'none'`, `layer === 'modern'`, `seconds === 8`, no `hook`. Run `node --test tests/attract.test.mjs`: red.
- [ ] In `attract.js` append `{ id: 'plattform-orbit', vehicle: 'none', layer: 'modern', seconds: 8 },` to `ATTRACT_SCENES` after `sportscar-country`. Update the comment above the list: vehicle `'none'` = a scene with no vehicle, camera path only.
- [ ] Run `node --test tests/attract.test.mjs`. Only the tracks-file tests may still fail (Task 2 fixes them). Do not touch other tests to make them green.
- [ ] Commit `feat(intro): add the plattform-orbit scene to the tour list (#2316)`.

### Task 2: The orbit track (TDD)

**Files:** `data/attract-hochrhein.json`, `tests/attract.test.mjs`

- [ ] Measure the ground once: in the GPU browser (see the process rules) open the game, wait for the world, evaluate `window.__mm.ground(304.8, 427.1)` -> `G`. Write the number down in the commit body.
- [ ] Add a test `attractTracks_PlattformOrbit_HalfOrbitAroundTheTowerWithoutVehicle` in `tests/attract.test.mjs`: the entry `TRACKS.scenes['plattform-orbit']` has a `camera` campath and no `vehicle`; parse and build the camera track; every waypoint lies 16 m (+-0.5) from (304.8, 427.1); the eye height is within 3 to 9 m above `G` (hard-code `G` from the measurement as a named const); the swept angle between first and last waypoint is 180 degrees (+-5); at each waypoint the yaw looks at the tower (+-3 degrees). Run: red.
- [ ] Generate the points with a throwaway script in your own `mktemp -d` (do not commit it):
  for k = 0..6: `theta = -47 + 30*k` degrees; `x = 304.8 + 16*cos(theta)`, `z = 427.1 + 16*sin(theta)`, `y = G + 6`, `yaw = theta + 180` (unwrapped, no modulo), `pitch = -7.1`, `dt = 1.3333` for k >= 1 (none on k = 0). Round x, y, z to 0.1.
- [ ] Add to `scenes` in `data/attract-hochrhein.json`, matching the neighbours' shape:
  `"plattform-orbit": { "camera": { "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 8, "ease": 0.0, "points": [ ...the 7 points... ] } }`. No `vehicle` key, no `follow`, no `aim`.
- [ ] Run `node --test tests/attract.test.mjs tests/attract-lane.test.mjs`. The generic checks must pass: duration 8 s (+-0.01), file ids equal `SCENE_IDS`, path parses, speed test skips this scene. Everything green except possibly the code paths of Task 3 (none are node tests).
- [ ] Commit `feat(intro): orbit track around the Plattform Sisslerfeld (#2316)`.

### Task 3: `none` in the game

**Files:** `game.js`

- [ ] `buildTourVehicles` (about line 10597): first line `if (scene.vehicle === 'none') return [];` (same style as the cablecar line).
- [ ] `attractEntryOk` (about line 10563): the vehicle track is required unless the kind is `cablecar` or `none`:
  `(scene.vehicle === 'cablecar' || scene.vehicle === 'none' ? true : !!entry.vehicle?.points?.length)`; update the comment above it.
- [ ] Check by reading, no new code expected: `placeAttractScene` (`trackOf(undefined)` is null, fine), `drawAttractScene` (lead null, loop over no vehicles), `aimAttractCamera` (the `camTrack` branch with `ATTRACT.aim` false uses `c.look`). If one of them throws on a missing track or vehicle, fix that line only.
- [ ] Commit `feat(intro): attract scenes may run without a vehicle (#2316)`. Push now and open the draft PR (title `feat(intro): a scene orbiting the Plattform Sisslerfeld`, body `Closes #2316`).

### Task 4: Browser check, one targeted test

**Files:** `tests/test_attract.py`

- [ ] Read how `tests/test_attract.py` steps a scene (via `window.__mm.attract()` and the attract hooks) and add one test `test_plattform_orbit_scene_runs`: force the scene `plattform-orbit` (use the same helper the other scene tests use), assert the scene id, `vehicles == 0`, no entry in `failed`, and that the camera position at t = 0 and t = 7 s differs by more than 20 m while both stay within 20 m of (304.8, 427.1) in x/z.
- [ ] Run only that test in the foreground against the GPU browser: `pytest tests/test_attract.py -k plattform_orbit`. Green. Take one still at t = 0 and t = 6 s on the GPU browser and look at them: the tower must be in the frame centre, stair and deck visible, roof not cut off at t = 0. If it is cut off, raise `y` or the radius in the JSON and update the test constants.
- [ ] Add the CHANGELOG entry (see process rules), commit `test(intro): plattform-orbit scene runs without a vehicle (#2316)`, push.

### Task 5: Hand-off

**Files:** none (verification only)

- [ ] Run `node --test tests/attract.test.mjs tests/attract-lane.test.mjs tests/attract_paint.test.mjs` once more, green.
- [ ] Mark the PR ready. Note in the PR body: lands after #2305 to #2308; #2317 to #2319 follow in that order and reuse `vehicle: 'none'` if they need it.
