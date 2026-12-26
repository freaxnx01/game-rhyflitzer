# Zürich trams run on their lines (#2685) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trams drive through Zürich on their real lines, stop at their stops, and are obstacles for the car.

**Architecture:** An offline script turns OSM tram relations into one global `data/tram-lines.json`. Pure modules compute every tram's place from the line and the time; one instanced mesh per module shape draws the near ones; the car simulation asks the world view for their footprints.

**Tech Stack:** Vanilla ES modules, three.js WebGPU/TSL (existing), Python with `pyproj` (existing), `node --test`, pytest.

**Spec:** `docs/superpowers/specs/2026-12-26-zuerich-trams-run-design.md` (delta), `docs/superpowers/specs/2026-12-08-zuerich-tram-design.md` (Stage 2).

## Global Constraints

- **Prerequisite:** `poc/webgpu-zuerich/js/zuerich-tram-model.js` (branch `feat/2685-tram-model`) is on `main`. If it is missing, stop and say so; do not build a replacement model.
- No new packages. `const`/`let` only. Pure modules import neither three.js nor the DOM.
- `th` is the game's heading: forward = (cos th, sin th) in world x/z. A mesh whose front is +x has `rotation.y = -th`.
- Headway 450 s, dwell 20 s, vmax 13.9 m/s, accel 1.0 m/s², brake 1.2 m/s², service 19800-88200 s, draw radius 600 m, at most 32 trams drawn.
- At most 8 vertex buffers per mesh (WebGPU limit). fps within 10 % of main.
- The runner has no GPU browser and no Overpass: write the page test, do not run it; never invent `data/tram-lines.json`.
- Player text in `de` and `en`.

## Review Focus

- A tram shorter than its way into the line (front at `s` < 43 m): the tail continues straight behind the start, no NaN (Task 2).
- Just after midnight: trips that left before 24:00 are still on the road (Task 2).
- A stop at the very start or end of a line: one dwell, no zero-length leg, no division by zero (Task 2).
- A car on a bridge over a tram, or under one: no hit (Task 5).
- A tram pressing a standing car for several seconds: one hit counted, no NaN pose (Task 5).

---

### Task 1: Tram lines from OSM

**Files:** `pipeline/tram_lines_osm.py`, `pipeline/tests/test_tram_lines_osm.py`

**Interfaces:**
- Consumes: `world_frame(meta)` from `tram_osm.py`, `to_world(lon, lat, origin, transformer)` from `stations_osm.py`.
- Produces: `parse_overpass(data, project) -> (relations, ways, nodes)`; `chain_ways(relation, ways) -> [{ "nodes": [id], "kind": None|"bridge"|"tunnel" }]`; `build_lines(relations, ways, nodes, frame) -> [line]`; `main(argv)` with `--meta`, `--out`, and exactly one of `--in FILE` / `--fetch`. Output is `TRL1` as in the spec delta.

- [ ] **Step 1: Write the failing tests** on synthetic Overpass dicts (node positions given directly in metres through an identity `project`; no network):
  - `test_chain_ways_reversed_member_gives_running_direction`: ways `[1,2]`, `[3,2]`, `[3,4]` in member order give nodes `1,2,3,4`; the same with the first way stored as `[2,1]`.
  - `test_chain_ways_platform_and_stop_members_are_ignored`.
  - `test_build_lines_leaving_the_frame_keeps_the_longest_run`.
  - `test_build_lines_under_500_m_in_frame_is_skipped`: 499 m skipped, 501 m kept.
  - `test_build_lines_short_variant_same_direction_is_dropped`, `test_build_lines_opposite_direction_is_kept` (same nodes, reversed order), `test_build_lines_equal_length_keeps_the_longer_relation_then_the_lower_id`.
  - `test_build_lines_stops_are_tram_stop_nodes_on_the_chain`: a stop node on the chain that is no relation member is in, a member off the chain is out; `uic`, `name` and `s` are set, `s` ascends.
  - `test_build_lines_bridge_and_tunnel_ways_become_spans`: `bridge=yes` and `tunnel=yes` give `kind`, `s0`, `s1`; `bridge=no` gives none; adjacent ways of one kind merge into one span; a span outside the kept run is dropped or cut.
  - `test_build_lines_is_rounded_and_sorted`: 0.1 m, no two equal points in a row, sorted by `(ref, to, id)`; `s` is measured on the rounded points.
- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_tram_lines_osm.py -q`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `--fetch` posts this query to `https://overpass-api.de/api/interpreter` with urllib, a generic User-Agent and a 120 s timeout; the bbox is `south,west,north,east` from `meta["bbox"]["lonlat"]` (stored as west, south, east, north):

```text
[out:json][timeout:90];
relation[type=route][route=tram](BBOX)->.r;
(.r; way(r.r); node[railway=tram_stop](BBOX););
out body;
way(r.r); >; out skel qt;
```

  Elements repeat (a node with tags in the first output, without in the second): merge by id, never let a tagless one wipe tags. A chain break (none in today's data) keeps the longest piece. Import `pyproj` only inside `main`. Print to stderr: relations read, lines kept, variants dropped, lines skipped, breaks. Progress messages say what is about to happen and what happened.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `python -m pytest pipeline/tests/test_tram_osm.py -q`: PASS.
- [ ] **Step 5: Commit** `feat(pipeline): tram lines and stops for tram-lines.json (#2685)`

### Task 2: Where every tram is at a given time

**Files:** `poc/webgpu-zuerich/js/zuerich-tram-line.js`, `poc/webgpu-zuerich/js/zuerich-tram-run.js`, `tests/poc-zuerich-tram-run.test.mjs`

**Interfaces:**
- Produces, `zuerich-tram-line.js`: `createLine(line) -> { id, ref, to, length, box: { x0, x1, z0, z1 }, stopS: [s], at(s) -> { x, z }, spanAt(s) -> 'bridge' | 'tunnel' | null }`; `jointsAt(line, s, lengths) -> [{ x, z, s }]` (`lengths.length + 1` joints, front first); `modulePoses(joints) -> [{ x, z, th, s, front, rear }]` (`s` = mean of the joints' `s`).
- Produces, `zuerich-tram-run.js`: `TRAM_CFG` (frozen: `headway: 450, dwell: 20, vmax: 13.9, accel: 1.0, brake: 1.2, serviceFrom: 19800, serviceTo: 88200, radius: 600, maxTrams: 32`); `runTimeline(stopS, length, cfg) -> { legs, duration }`; `sOfRun(timeline, t) -> s`; `tramsAt(line, timeline, seconds, cfg) -> [{ key, s }]`.

- [ ] **Step 1: Write the failing tests**
  - `at_bentLine_interpolatesByArcLength`; `at_beforeStart_continuesStraight`: line (0,0)-(100,0), `at(-10)` is (-10, 0).
  - `spanAt_insideAndOutside_namesTheSpan`.
  - `jointsAt_straightLine_spacesByModuleLength`: lengths `[7.5, 6.8, 3.8, 6.8, 3.8, 6.8, 7.5]`, front at 100: the rear is at 57.
  - `jointsAt_rightAngleBend_keepsStraightLineDistances`: around a 90° corner every neighbouring joint pair is its module length apart within 1e-6, and every joint lies on the line within 1e-6.
  - `jointsAt_frontNearTheStart_isFinite`: `s = 0` gives finite joints, the rear 43 m behind.
  - `modulePoses_neighbours_shareTheirJoint`; `th` points from rear to front.
  - `sOfRun_longLeg_acceleratesCruisesAndBrakes`: 1000 m to the stop: never over 13.9 m/s, `s` monotonic, exactly 1000 at arrival, still 1000 just before 20 s later.
  - `sOfRun_shortLeg_neverReachesVmax`: 50 m leg, no overshoot.
  - `runTimeline_stopAtStartAndEnd_dwellsOnceWithoutZeroLegs`: `stopS = [0, 500]`, length 500: finite, starts with 20 s at 0, `duration` ends after the last dwell. `runTimeline_noStops_runsThrough`.
  - `tramsAt_oneHeadwayLater_isTheSameSet` (at midday): equal `s` lists within 1e-6, keys shifted by one trip; two trams of a run are 450 s apart.
  - `tramsAt_outsideService_isEmpty`: 04:00 and 02:00 empty; `tramsAt_afterMidnight_keepsTheEveningTrips`: 00:10 (600 s) is not empty and equals the state at 87000 s.
  - `tramsAt_sameInput_isIdentical`; two directions of a line do not have the same phase.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tram-run.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** The next joint is the nearest point *behind* the last one whose straight-line distance is the module length: walk the segments backwards and solve the quadratic on the first segment that crosses that distance. Legs: from rest to rest, trapezoid, or triangle when the leg is shorter than `vmax²/(2·accel) + vmax²/(2·brake)`; stops less than 1 m apart or from the start/end merge. Trips depart at `serviceFrom + phase + n · headway`, `phase` = a string hash of `line.id` modulo headway; a trip exists while `0 <= t - departure <= duration` and `serviceFrom <= t <= serviceTo`; evaluate `seconds`, and `seconds + 86400` when `seconds < serviceTo - 86400`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich tram positions from line and time (#2685)`

### Task 3: Clock

**Files:** `poc/webgpu-zuerich/js/zuerich-tram-clock.js`, `tests/poc-zuerich-tram-clock.test.mjs`

**Interfaces:**
- Consumes: `zurichSeconds(date)`, `parsePatime(text)` from `../../../postauto.js`.
- Produces: `createTramClock(search, wallMs) -> { seconds(wallMs) -> number, freeze(seconds | null) }`; `tramsWanted(search) -> boolean` (false only for `trams=0`).

- [ ] **Step 1: Write the failing tests:** `seconds_noOverride_isZurichWallTime` (one winter, one summer date), `seconds_tOverride_startsThereAndRunsOn` (`?t=08:00`: 28800, 5 s later 28805), `seconds_tOverrideOverMidnight_wrapsTo0`, `seconds_badOverride_isWallTime` (`?t=25:99`), `freeze_number_standsStill_null_runsOn` (null returns to the clock as if never frozen), `tramsWanted_onlyTrams0_isFalse`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tram-clock.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** both functions.
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich tram clock with ?t=HH:MM (#2685)`

### Task 4: Draw the trams

**Files:** `poc/webgpu-zuerich/js/zuerich-trams.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-trams.test.mjs`

**Interfaces:**
- Consumes: Tasks 2 and 3; `tramModules(lib) -> { modules: [{ key, length, geometry, … }], … }` (7 modules, 5 distinct `key`s, modules of one key share a geometry) and `tramMaterial(materials)` from `zuerich-tram-model.js`; `ROAD_LIFT` from `zuerich-crossing-mesh.js`, `TRAM.lift` from `zuerich-tram-marks.js`.
- Produces: `railHeight(view, x, z, span) -> y`; `createTrams({ lines, view, materials, scene, lib }) -> { update(focus, seconds), hide(), visible, modules }`. `modules` lists the drawn module poses `{ tram, x, y, z, th, length }` for Task 5; `visible` is the number of drawn trams.

- [ ] **Step 1: Write the failing tests** (fake three.js as in `tests/poc-zuerich-tram-mesh.test.mjs`, a stub view):
  - `railHeight_ground_ignoresAnOverheadDeck`: terrain 10, a deck at 16: 10 + `ROAD_LIFT` + `TRAM.lift`. `railHeight_bridgeSpan_isTheDeck`: 16 + `TRAM.lift`. `railHeight_bridgeSpanWithoutDeck_isTheGround`.
  - `update_farLine_isNotEvaluated` (line box over 600 m from the focus), `update_nearTram_fillsOneSlotPerModule` (7 slots in total over 5 meshes; `long` has 3), `update_moreThan32Trams_drawsTheNearest32`.
  - `update_moduleInTunnelSpan_isNotDrawn` and is not in `modules`.
  - `update_risingGround_pitchesTheModule`: the matrix puts the module's front joint on the front rail height and the rear joint on the rear one within 1 cm.
  - `hide_afterUpdate_drawsNothing`: counts 0, `modules` empty. `createTrams_noLines_addsNothingToTheScene`.
  - `meshes_buffers_atMost8`; every mesh has `frustumCulled === false`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-trams.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `zuerich-trams.js`. One `InstancedMesh` per key with capacity 32 × modules of that key, `castShadow` and `receiveShadow` true, `frustumCulled = false` (the instances move, a stale bounding sphere would cull them). Ground height is `view.tunnels.roadFloorAt(x, z, view.cuttings.groundAt(x, z, view.heightAt) ?? view.heightAt(x, z))`, as `roadGroundOf` in `zuerich-tile-mesh.js`; the deck is `view.bridges.surfaceAt(x, z, Infinity)`. Reuse one scratch matrix; allocate no three.js objects per frame.
- [ ] **Step 4: Wire `main.js`.** `loadFrame` loads `tram-lines.json` with `loadOptionalJson` and returns `tramLines: tramLines.lines ?? []`. After `view` and `materials` exist: create the clock, and the trams with `tramsWanted(location.search) ? tramLines : []`. In the frame loop **before** `car.update`: `hide()` while `patrol.drive ?? driving` is set, else `update(flight.on ? flight.eye : car.root.position, clock.seconds(Date.now()))`.
- [ ] **Step 5: Run** `node --test tests/*.test.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(poc): Zürich trams drive on their lines (#2685)`

### Task 5: The car bounces off

**Files:** `poc/webgpu-zuerich/js/zuerich-tram-footprint.js`, `poc/webgpu-zuerich/js/zuerich-worldview.js`, `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/zuerich-carsim.js`, `poc/webgpu-zuerich/js/zuerich-car.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-tram-collision.test.mjs`

**Interfaces:**
- Consumes: `trams.modules` (Task 4), `pushOutOfRings(P, rings, collision, mass)` (returns nothing).
- Produces: `tramRingsNear(modules, x, z, r, y) -> [ring]` and `tramHitText(lang, count)` in `zuerich-tram-footprint.js`; `view.tramRingsNear(x, z, r, y)`, `() => []` by default in **both** `zuerich-worldview.js` and `zuerich-tiled-world.js` (the page uses the tiled one); `sim.tramHits`, `sim.resetTramHits()`, passed through by `createCar` as `car.tramHits`, `car.resetTramHits()`.

- [ ] **Step 1: Write the failing tests**
  - `tramRingsNear_moduleInReach_isItsBox`: 4 corners, `length` × 2.4 m, turned by `th`; a module out of `r` gives none; one whose `y` is 2.5 m or more from the car's gives none (deck above, street below).
  - `step_carDrivesIntoAStandingTram_endsOutsideAndSlower`, with the real `createCarSim`; the module poses are unchanged afterwards.
  - `step_staysInContactFor5Seconds_countsOneHit`: a module moved into the standing car every step; the pose stays finite. `step_secondContactAfter3Seconds_countsTwo`.
  - `step_insideATunnelTube_noHit`; `step_viewWithoutTrams_drivesAsBefore`.
  - `tramHitText_deAndEn`: `Kollision mit Tram (3)`, `Collision with tram (3)`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tram-collision.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `collide()`, next to the fountain line and under the same `!inTube` guard, push out of `view.tramRingsNear(P.x, P.z, NEAR_RINGS, P.y)`. Contact = `P.x` or `P.z` changed by that push. The sim sums `STEP` as its time; a contact counts as a hit when the last contact is more than 2 s ago, and every contact renews that time.
- [ ] **Step 4: Wire `main.js`.** `view.tramRingsNear = (x, z, r, y) => tramRingsNear(trams.modules, x, z, r, y)`. After `car.update`, when `car.tramHits` grew, call the existing `showSpotLabel(tramHitText(currentLang(), car.tramHits))`: the PoC's toast, no new HUD element.
- [ ] **Step 5: Run** `node --test tests/*.test.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(poc): Zürich car bounces off trams (#2685)`

### Task 6: Test hook, page test, docs

**Files:** `poc/webgpu-zuerich/js/main.js`, `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

**Interfaces:**
- Produces: `__poc.trams = { visible, modules(), hits, freeze(seconds | null) }`.

- [ ] **Step 1: Keep the existing page tests free of trams.** `load_rendered_page` appends `&trams=0` unless `extra` contains `trams=`. Leave `poc_backends.page_url` alone (its strings are pinned). `resetPlainState` in `main.js` calls `clock.freeze(null)` and `car.resetTramHits()`.
- [ ] **Step 2: Write the page test** `test_trams_drive_and_stop_the_car`, `@BOTH_BACKENDS` and `@fresh_page`. It must not skip when the data file is missing: `page.route("**/data/tram-lines.json", …)` answers with a `TRL1` file built in the test from `data/tram.json`: the way passing nearest to `index.json`'s `start` (11 m away, 995 m long), one line, no spans, one stop in its middle. Open with `trams=1&t=08:00`. Assert: over the frozen times 28800 + 0, 15, … 435 s at least one gives `visible > 0`; two times 5 s apart move a tram; `setPose` onto a visible module's place, then a wait, raises `hits` to at least 1; no console errors.
- [ ] **Step 3: Docs.** README: a section *Trams* (what drives, `?t=HH:MM`, `?trams=0`, the `tram_lines_osm.py --fetch` command, what is not in yet) and take "trams or tram tracks" out of *Not in the PoC*. CHANGELOG under `[Unreleased]` / `### Added`: a German entry with **Trams** bold and an indented `- en:` line, time from `TZ=Europe/Zurich date '+%F %H:%M'`.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` and `python -m pytest tests/test_poc_backends.py -q`. Expected: PASS. The page test runs on the PR's GPU runners; say so in the PR body.
- [ ] **Step 5: Commit** `feat(poc): Zürich tram test hook, page test and docs (#2685)`

### Task 7: Hand-off after the merge

**Files:** none (operator steps, not for the pipeline run)

- [ ] Fetch and commit the data: `python pipeline/tram_lines_osm.py --fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/tram-lines.json`. Expected: 42 relations, 30 lines, 0 breaks (counts of 2026-12-26). Until then the page shows no trams.
- [ ] Look check on the GPU browser at Bellevue, Central and Bahnhofquai: trams stand on the rails and on the decks, and enter the tunnel at Milchbuck.
- [ ] fps at 1920 x 1080, standing in the chase view on Bahnhofstrasse and Limmatquai, `?t=08:00` against `?trams=0`: within 10 %.
