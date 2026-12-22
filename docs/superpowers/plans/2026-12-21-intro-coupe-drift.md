# Intro coupé drift opener Implementation Plan (#2393)

**Goal:** a first tour scene `coupe-drift`: orange Rhy Coupé, 4 hard-cut shots in 15 s, handbrake turn with tyre smoke.
**Spec:** `docs/superpowers/specs/2026-12-21-intro-coupe-drift-design.md`. TDD: failing node test first. Do not touch `.github/workflows/`.

## Global Constraints

- Buildless vanilla JS, no new files except tests. Never edit the CHANGELOG by cliff; write the entry by hand.
- **Browser tests:** this pipeline run has no GPU browser. Write the Playwright tests the plan asks for (`tests/test_attract.py`)
  but do NOT run them and do not set `PW_ALLOW_SOFTWARE_GL` (AGENT-NOTES.md "No SwiftShader"). Run `node --test tests/attract*.test.mjs`
  and the other node tests. The PR's `Tests` workflow runs the browser tests on the GPU runners; say so in the PR body.
- Verify camera framing only on a GPU browser (`PW_CDP_ENDPOINT`), never SwiftShader. In the pipeline: skip it, the maintainer looks at the PR.
- Test names `Unit_State_Expected` as in `tests/attract.test.mjs`.

### Task 1: Scene, timing and pure helpers in attract.js

**Files:** `attract.js`, `tests/attract.test.mjs`

- [ ] Failing tests first in `tests/attract.test.mjs`:
  - `ATTRACT_SCENES_CoupeDrift_FirstModernFifteenSeconds`: `ATTRACT_SCENES[0]` is `{ id: 'coupe-drift', vehicle: 'coupe', layer: 'modern', seconds: 15 }`; `attractOrder(ATTRACT_SCENES)[0].id` is `coupe-drift`; `ATTRACT_TIMING.sceneMax >= 15`.
  - Update `SCENE_IDS` (coupe-drift first), `ATTRACT_ON_ROAD_ExactlyTheFiveCarKinds` (now includes `coupe`; rename to six).
  - `shotAt_Boundaries_PicksTheShotAndLocalTime`: `shotAt([{seconds:3.5},{seconds:3.5},{seconds:5},{seconds:3}], t)` gives index 0 at 0 and 3.49, index 1 at 3.5 with local 0, index 3 at 14.9 (local 2.9), the last shot held past 15.
  - `slipSmokeRate_BelowTenDegrees_IsZero`, `..._AtFortyDegrees_IsTheMaximum` (24 puffs/s), monotone in between; sign of the slip does not matter.
- [ ] Implement in `attract.js`: add the scene first in `ATTRACT_SCENES`; `sceneMax: 15`; add `'coupe'` to `ATTRACT_ON_ROAD`;
  export `shotAt(shots, t)` -> `{ index, local }` (cumulative `seconds`, last shot held) and `slipSmokeRate(slipRad)`.
- [ ] Run `node --test tests/attract.test.mjs` until green (the data tests of Task 2 stay red until Task 2).

### Task 2: Track data for the four shots

**Files:** `data/attract-hochrhein.json`, `tests/attract.test.mjs`, `tests/attract-lane.test.mjs`

- [ ] Tests first in `tests/attract.test.mjs`: extend `pathsOf` and the track tests so an entry with `shots` is read per shot:
  every shot's vehicle and camera path parses (region `hochrhein`), each shot's vehicle track lasts the shot's `seconds` (+-0.01),
  the shot seconds sum to 15, there are 4 shots, the speed per shot stays under 35 m/s and over 5 m/s, and shot 3 has `slip` keys
  reaching at least 150 degrees with a smoke window. `attractTracks_File_...` expects the new id.
- [ ] In `tests/attract-lane.test.mjs` add a `SHOT_LANE` test for shots 1, 2 and 4 of `coupe-drift` using the same `roadUnder` /
  `lateral` helpers (right lane, 0.18-0.35 of the road width). Shot 3 is exempt (the 25 degree heading rule fails in the spin).
- [ ] Add the `coupe-drift` entry, `shots: [{ seconds, vehicle, camera, roll?, slip? }]`, no entry-level vehicle/camera. Take the
  points from `pts` of road 374737894 (shots 1-2, around apex (1174, 3382), downhill) and 30804169 (shots 3-4, apex (-927, 5157),
  approach heading about 49 deg, exit about 135 deg) in `data/world_hochrhein.json`, in the right lane (width / 4), `y` as the ground hint.
  **Framing is scouted and approved (A12, GPU browser, 2026-12-21) -- use these points, don't re-tune them.** Game coords, yaw deg.
  Shot 1 (3.5 s): static camera path at (1157.5, y 151.05, 3413.1), 1.5 m up on the right verge 3.5 m off the centreline (5 m
  shows a road-mesh corner), `aim: "vehicle"`. Car right lane, passes (1141.7, 3426.0) -> (1150.9, 3418.2) -> (1158.4, 3409.9),
  yaw about -40 to -48. Shot 2 (3.5 s): `follow` `{ back: 7, up: 2.2, side: 0, look: 1 }`, car (1141.7, 3426.0) -> (1176.1, 3382.8)
  -> (1196.4, 3326.1). Shot 3 (5 s): car brakes into the hairpin, `slip` `[[0,0],[1.2,0],[2.4,70],[3.6,180],[5,180]]`; static
  drone camera at (-920.6, y 254.16, 5165.4), 11 m up (not 18: the car was too small), `aim: "vehicle"`; car (-930.6, 5154.5) travel
  yaw 56 -> (-926.5, 5157.8) -> (-924.3, 5163.3) travel yaw about 78. Shot 4 (3 s): car accelerates (speed rises along the exit),
  car (-945.4, 5180.3) -> (-959.7, 5180.3) -> (-974.8, 5187.7), `follow` `{ back: 3, up: 1.8, side: 8, look: 0.9 }` on the valley
  side (the car's left). Reference frames: `docs/ai-notes/2026-12-21-coupe-drift-scout.webp`. Add a one-line mention of `shots` and `slip` to the file's `note`.
- [ ] Run `node --test tests/attract*.test.mjs` until green.

### Task 3: Shot playback, slip and the coupé in game.js

**Files:** `game.js`, `tests/attract_paint.test.mjs`

- [ ] Test first in `tests/attract_paint.test.mjs` (source-level, like its siblings): `ATTRACT_CARS` has `coupe: 'coupe'`; the
  `ATTRACT_PAINTS` line has `coupe: VEHICLES[ATTRACT_CARS.coupe].defaultPaint`; `coupe.js` has `defaultPaint: 'signal'`; the
  `signal` paint is `#ff7a1a`.
- [ ] `game.js` (`ATTRACT_CARS` line 10909, `attractEntryOk` 11025, `placeAttractScene` 11123, `drawAttractScene` 11158):
  - `ATTRACT_CARS.coupe = 'coupe'`, `ATTRACT_PAINTS.coupe` as above.
  - `attractEntryOk`: an entry with `shots` is ok when it has at least one shot and every shot has a camera and `vehicle.points`.
  - `placeAttractScene`: for `entry.shots` build `ATTRACT.shots = shots.map((s) => ({ seconds, track: trackOf(s.vehicle), camTrack, follow, roll, aim, slip }))`; entries without shots work as before. Clear `ATTRACT.shots` in `hideAttractVehicles`.
  - `drawAttractScene(t)`: with `ATTRACT.shots`, `shotAt` picks the shot, sets `ATTRACT.track / camTrack / follow / roll / aim / slip` from it and draws with the local time (reduced motion: shot 0 at 0, as `aimAttractCamera` already holds the first pose). Hard cut: nothing else changes.
  - Body yaw = `-(pose.yaw + slipAt)` with `slipAt = rollAt(ATTRACT.slip, local)` (radians); pitch and ground snap stay on the travel pose.
  - Extend `window.__mm.attract()` with `shot` (index) and `slip` (radians) so tests read them.
- [ ] Run `node --test tests/*.test.mjs`.

### Task 4: Tyre smoke while the car slips

**Files:** `game.js`

- [ ] A pool `TOUR_SMOKE` of about 40 white-grey sprites next to `TRAIN_SMOKE` (`game.js:5329`), same shared texture and `smokeAt`
  stepping. While `slipSmokeRate(slip) > 0` and the scene is playing, emit puffs from both rear wheels (model x -1.33, z +-0.746,
  from the car node's world matrix, drifting a little away from the heading). Step the pool every frame (also after the scene ends so
  puffs fade); `hideAttractVehicles` and `stopAttract` clear it. Expose `smoke` (visible puffs) in `window.__mm.attract()`.
- [ ] No node test is possible; Task 5's browser test covers it. Run `node --test tests/*.test.mjs` for regressions.

### Task 5: Browser test, first-scene updates, changelog

**Files:** `tests/test_attract.py`, `CHANGELOG.md`

- [ ] `tests/test_attract.py` (write, do not run here, see Global Constraints): add `"coupe-drift": "coupe"` to `SCENE_MODEL`; change the two
  `"sisseln-car"` expectations at lines 577 and 593 (tour restarts at scene 1) to `coupe-drift`;
  `test_coupe_scene_cuts_slips_and_smokes`: `go(page, "coupe-drift")`, then `attractDraw` at t = 1, 5, 9, 13 and check the shot index
  reads 0, 1, 2, 3 (shots start at 0 / 3.5 / 7 / 12), the car's position jumps by more than 100 m between shot 2 and 3, and
  during shot 3 `slip` reaches above 2.0 rad and `smoke > 0`; no page errors; the car stands on the ground (`ON_ROAD`-style sample, within 0.05 m).
- [ ] `CHANGELOG.md` `[Unreleased]`, newest first, local timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, written for players:
  `- `<ts>` The **Intro** now opens with an orange **Rhy Coupé** on the Eikerstrasse and the Lampet hairpin: four camera cuts and a **handbrake turn** with tyre smoke.`
- [ ] Commit, push the branch, open the draft PR with `Closes #2393`. State in the body: browser tests run in the PR's GPU `Tests` run, not locally; camera framing is for the maintainer to judge.

### Task 6: Hand-off (verification only)

**Files:** none (verification only)

- [ ] Confirm `node --test tests/*.test.mjs` is green and the PR's GPU `Tests` run is the evidence for `tests/test_attract.py`. A red shard there is fixed in the PR (self-fix).
