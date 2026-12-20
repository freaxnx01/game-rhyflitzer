# Intro harvester field scene (#2317) Implementation Plan

**Goal:** add the tour scene `harvester-field`: the green Rhy Harvester drives straight across a Sisslerfeld cereal field, reel turning.
**Spec:** `docs/superpowers/specs/2026-12-20-intro-harvester-field-design.md`
**Landing order:** after #2305-#2308, and after #2316 (then #2318, #2319 follow). Siblings edit the same lists: append to each list as it stands, never rewrite it from the nine-scene state below. If `harvester-field` is not the last scene when you land, keep list order as it is and append yours.
**Rules:** buildless, no new files except the spec/plan; no new dependency. Run only the targeted tests named below (`node --test tests/attract.test.mjs tests/attract_paint.test.mjs tests/attract-lane.test.mjs`, then `pytest tests/test_attract.py -k harvester` on the GPU browser via PW_CDP_ENDPOINT). Do not run the full suite. Commit with Conventional Commits, one CHANGELOG entry.

### Task 1: scene list, ground snap, node tests
**Files:** `attract.js`, `tests/attract.test.mjs`
1. Write the failing tests first in `tests/attract.test.mjs`:
   - append `'harvester-field'` to the `SCENE_IDS` array (line 6) after whatever the siblings added;
   - `ATTRACT_ON_ROAD_...` test (line ~221): add `'harvester'` to the sorted expected list (it reads `['car', 'duck', 'harvester', 'postauto', 'sportscar']` plus any sibling additions);
   - in `attractTracks_GroundVehicles_KeepAPlausibleSpeed` add `harvester: 11` to the `topSpeed` map (without it the comparison is `undefined` and fails);
   - a new test `ATTRACT_SCENES_HarvesterField_ModernSevenSeconds`: the scene exists with `vehicle 'harvester'`, `layer 'modern'`, `seconds 7`.
2. In `attract.js` append to `ATTRACT_SCENES`: `{ id: 'harvester-field', vehicle: 'harvester', layer: 'modern', seconds: 7 },`
3. In `attract.js` add `'harvester'` to `ATTRACT_ON_ROAD` and extend the comment above it: the set is the vehicle kinds snapped to the ground (roads, and the harvester on its field).
4. Verify: `node --test tests/attract.test.mjs` fails only on the tracks tests until Task 2 (missing track entry), everything else green.

### Task 2: the track entry
**Files:** `data/attract-hochrhein.json`
1. Add to `scenes` the key `"harvester-field"`, same shape as `sportscar-country`:
   ```json
   "harvester-field": {
     "vehicle": { "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 8, "ease": 0.0,
       "points": [
         { "x": 880.0, "y": 20.5, "z": 577.0, "yaw": 180.0, "pitch": 0.0 },
         { "x": 870.0, "y": 20.5, "z": 577.0, "yaw": 180.0, "pitch": 0.0, "dt": 2.0 },
         { "x": 857.0, "y": 20.5, "z": 577.0, "yaw": 180.0, "pitch": 0.0, "dt": 2.5 },
         { "x": 844.0, "y": 20.5, "z": 577.0, "yaw": 180.0, "pitch": 0.0, "dt": 2.5 } ] },
     "camera": { "follow": { "back": -17, "up": 4.5, "side": 9, "look": 2 } }
   }
   ```
   The path is a 36 m straight run towards -x along the furrows of the cereal field at (853, 551); the `y` is only a hint, the game snaps to the ground (Task 3). Keep the file's existing key order and indentation style.
2. Verify: `node --test tests/attract.test.mjs` is fully green (scene ids equal tracks keys, duration 7 s, speed 5.1 m/s < 11).

### Task 3: the tour harvester in game.js
**Files:** `game.js`, `tests/attract_paint.test.mjs`
1. Failing test first, in `tests/attract_paint.test.mjs` (source-level, like the E-Type one): the line containing `ATTRACT_PAINTS` matches `/harvester:\s*VEHICLES\[ATTRACT_CARS\.harvester\]\.defaultPaint/`; `harvester.js` matches `/defaultPaint:\s*'meadow'/`; `PAINTS.some(p => p.id === 'meadow')`; and `GAME` matches `/ATTRACT_CARS\s*=\s*\{[^}]*harvester:\s*'harvester'/`.
2. `game.js` (~line 10463): add `harvester: 'harvester'` to `ATTRACT_CARS`.
3. `game.js` (~line 10464): add `harvester: VEHICLES[ATTRACT_CARS.harvester].defaultPaint` to `ATTRACT_PAINTS` (update its comment: "the tour Mazda, E-Type and harvester").
4. `game.js` `buildTourCar` (~line 10603): after `g.userData.rolls = ...` add the reel plan, stored under `reels` (NOT `spin`, which holds the wheel roll number):
   `g.userData.reels = spinPlan(VEHICLES[id], wheelNames(root)).map((s) => ({ node: root.getObjectByName(s.node), rate: s.rate }));`
   `spinPlan` and `wheelNames` are already imported in game.js (used at line ~3794); check, and add to the import from `./gltfvehicle.js` only if one is missing. Cars without a spin table get an empty array.
5. `game.js` `drawAttractScene` (~line 10695), inside the vehicle loop before the `const rolls` line: `for (const r of v.node.userData.reels ?? []) r.node.rotateX(r.rate * dt);`   (the player's car does the same, line ~6621). `buildTourVehicles` needs no new branch: its last line already builds the car from `ATTRACT_CARS[scene.vehicle]`.
6. `game.js` `window.__mm.attract` (~line 10773): in the `poses` map add `reel: v.node.userData.reels?.[0]?.node.rotation.x ?? null`.
7. Verify: `node --test tests/attract_paint.test.mjs tests/attract.test.mjs tests/attract-lane.test.mjs` green.

### Task 4: browser test, targeted
**Files:** `tests/test_attract.py`
1. Add `"harvester-field"` to `CAR_SCENES` (the ground-contact test, |y - ground| < 0.05). Docstring there says "the road": add a half-sentence "(and the harvester's field)".
2. Add `test_harvester_scene_reel_turns(server)`: boot with `full_world=True` (the field and the model exist only there), `loaded(page)`, `go(page, "harvester-field")`, read `window.__mm.attract().poses[0].reel` twice 1.5 s apart (`page.wait_for_timeout(1500)`), assert `state["vehicles"] == 1`, the two readings differ, and `errors == []`. Mirror `test_postauto_scene_shows_thanks`.
3. Run on the GPU browser: `PW_CDP_ENDPOINT=... pytest tests/test_attract.py -k "harvester or car_scenes" -x`. Never SwiftShader; do not run the whole file.
4. One look: with the same page take one screenshot at `play` phase (GPU browser, 1920x1080) and check the machine is green, in frame with the header, and standing in the field. If the framing is off, adjust only the `follow` numbers in Task 2's entry and re-run the track tests.

### Task 5: changelog and commit
**Files:** `CHANGELOG.md`
1. Under `## [Unreleased]` add one German entry (and an indented `- en:` line) with the timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: the intro now shows the **Mähdrescher** in green driving across a field, the **Haspel** turning. Bold 1-3 keywords, follow the neighbouring entries' format.
2. Commit: `feat(intro): the green combine harvester drives across a field (#2317)`, body `Closes #2317`. Open a PR; do not push to main.
