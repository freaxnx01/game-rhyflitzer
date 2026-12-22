# Intro landmark orbits Implementation Plan (#2429)

**Goal:** Three new tour scenes, each a camera glide around 2-3 buildings with hard cuts. Spec: `docs/superpowers/specs/2026-12-22-intro-landmark-orbits-design.md`. No `game.js` change. Tests first; never edit a test to turn it green.

**Global constraints**
- Append the scenes after `harvester-field` in `attract.js` and `SCENE_IDS`, in this order: `landmarks-sisseln`, `landmarks-industrie`, `landmarks-stein`. Never reorder other scenes. If #2399 or #2440 landed first, append after their entries and keep list and `SCENE_IDS` in the same order.
- The framing in Task 2 is scouted and approved by the maintainer (spec A8). Use the points as given, do not re-tune them.
- World coordinates (x east, z south, y up), yaw and pitch in degrees (pitch positive = up). Browser tests run on the GPU browser via `PW_CDP_ENDPOINT`, never SwiftShader; run only `tests/test_attract.py -k landmarks` and `node --test tests/attract*.test.mjs`.

### Task 1: The three scenes in the list

**Files:** `attract.js`, `tests/attract.test.mjs`

- [ ] Test first: append the three ids to `SCENE_IDS` (`tests/attract.test.mjs:7`, after `'harvester-field'`) and add `ATTRACT_SCENES_LandmarkScenes_NoVehicleModernWithTheirSeconds`: for `landmarks-sisseln`, `landmarks-industrie`, `landmarks-stein` assert `{ vehicle: 'none', layer: 'modern', seconds }` equals 9, 13.5, 14.5, no `hook`, and that the three come right after `harvester-field`. Run it: red.
- [ ] In `attract.js` add after the `harvester-field` line (comment `// #2429: ...`):
  `{ id: 'landmarks-sisseln', vehicle: 'none', layer: 'modern', seconds: 9 },` and the same with `'landmarks-industrie'` / `13.5` and `'landmarks-stein'` / `14.5`.

### Task 2: The orbits in the tracks file

**Files:** `data/attract-hochrhein.json`, `tests/attract.test.mjs`

Orbit table (centre = building, ground measured with `window.__mm.ground`, for the Holzbrücke the deck, the river bed there is -7.49; eye and look are metres over the ground; every orbit 4.5 s; the Holzbrücke flight below is a third shot of `landmarks-stein`, 5.5 s):

| Orbit | Centre x,z | Ground | R | Eye | Look | Start angle | Sweep |
|---|---|---|---|---|---|---|---|
| chapel | 1744, -425 | 19.75 | 28 | 7 | 9 | 225 | 90 |
| holz (Winkelacker 10) | 1965, -323 | 20.53 | 24 | 5 | 5 | 60 | 90 |
| landi | 1833, 628 | 21.36 | 80 | 8 | 24 | 300 | 60 |
| kamin | 1065, 345 | 20.49 | 135 | 15 | 65 | 315 | 60 |
| wasser | 1126, -94 | 20.81 | 75 | 10 | 28 | 90 | 60 |
| reform | -1178, 796 | 15.47 | 42 | 7 | 9 | 135 | 90 |
| holzbruecke | -1182.4, -83.4 | 3.27 (deck) | 60 | 12.7 (y 16) | 1.7 (y 5) | 105 | 60 |

- [ ] Tests first in `tests/attract.test.mjs`, next to the Plattform orbit test (`:503`): (a) `attractTracks_LandmarkScenes_ShotsAreCameraOnlyAndSumToTheScene`: per scene `shots.length` 2, 3, 3, shot `seconds` 4.5 each except the third shot of `landmarks-stein` (5.5), no `vehicle`, sum equals the scene's seconds. (b) `attractTracks_LandmarkOrbits_SitOnTheirCircleAndLookAtTheBuilding`: a `LANDMARKS` table of the seven rows above (`x`, `z`, `ground`, `R`, `eye`), shot order sisseln [chapel, holz], industrie [landi, kamin, wasser], stein [reform, holzbruecke]; for each point assert distance to the centre within 0.5 m of R, `|shortTurn(yaw - yawToCentre)| <= 1`, eye over ground between 2 and 20 m, consecutive points at most 31 deg apart as seen from the centre, and the sweep (last angle minus first) within 1 deg of the table (the first two shots of `landmarks-stein` only; the third is the flight). (c) adapt `attractTracks_EveryTrack_LastsTheScenesOwnSeconds` (`:370`): read `shot.vehicle ?? shot.camera`. (d) `attractTracks_LandmarkScenes_BridgeFlightStaysOnTheDeckCentreline`: with `BRIDGE = [[-1079.9, -75], [-1111.5, -79.5], [-1135.8, -81.8], [-1161.9, -81.5], [-1220.4, -86.8], [-1284.7, -94.2]]`, every point of the third shot of `landmarks-stein` is within 1.5 m of that polyline, its `y` is between 4.8 and 6.0, `|pitch| <= 3`, the yaw is within 8 deg of the polyline's heading there, and x falls from point to point (towards Säckingen). Run: red.
- [ ] Add the three entries to `data/attract-hochrhein.json` after `harvester-field`, each `{ "shots": [{ "seconds": 4.5, "camera": { "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 8, "ease": 0.0, "points": [...] } }, ...] }`, one shot per orbit (and the flight shot last in `landmarks-stein`), `dt` on every point but the first. Points `[x, y, z, yaw, pitch]`, `dt` = 1.5 for 4-point orbits, 2.25 for 3-point orbits unless noted:
  - chapel: [1724.2, 25.42, -444.8, 45, 6.8], [1736.8, 23.6, -452, 75, 10.4], [1751.2, 24.28, -452, 105, 9.1], [1763.8, 26.76, -444.8, 135, 4.1]
  - holz: [1977, 27.14, -302.2, -120, -3.8], [1965, 27, -299, -90, -3.5], [1953, 26.68, -302.2, -60, -2.7], [1944.2, 26.58, -311, -30, -2.5]
  - landi: [1873, 29.6, 558.7, 120, 11.1], [1902.3, 30.48, 588, 150, 10.5], [1913, 31.1, 628, 180, 10.1]
  - kamin: [1160.5, 35.22, 249.5, 135, 20.4], [1195.4, 34.59, 310.1, 165, 20.7], [1195.4, 34.86, 379.9, -165, 20.6]
  - wasser: [1126, 30.42, -19, -90, 13.8], [1088.5, 30.47, -29, -60, 13.7], [1061, 30.37, -56.5, -30, 13.8]
  - reform: [-1207.7, 22.54, 825.7, -45, 2.6], [-1218.6, 22.52, 806.9, -15, 2.7], [-1218.6, 22.43, 785.1, 15, 2.8], [-1207.7, 22.39, 766.3, 45, 2.8]
  - holzbruecke orbit (second shot of `landmarks-stein`, `dt` 2.25): [-1197.9, 16, -25.4, -75, -10.4], [-1224.8, 16, -41, -45, -10.4], [-1240.4, 16, -67.9, -15, -10.4]
  - holzbruecke flight (third shot, 5.5 s, `dt` 1.375): [-1145.5, 5.3, -81.7, 179.3, -1], [-1160.5, 5.3, -81.5, 179.3, -1], [-1175.4, 5.3, -82.7, -174.8, -1], [-1190.4, 5.3, -84.1, -174.8, -1], [-1205.3, 5.3, -85.4, -174.8, -1]
  Add one line to the file's `note`: `#2429: landmarks-* scenes are camera-only shots, one orbit per building.`
- [ ] `node --test tests/attract*.test.mjs` until green (all of it, not only the new tests).

### Task 3: The scenes in the running game

**Files:** `tests/test_attract.py`

- [ ] After `test_plattform_orbit_scene_runs` add `test_landmark_scenes_run_with_no_vehicle` parametrised over the three scenes with their buildings (centre and R as in Task 2): `boot(p, server, full_world=True)`, `loaded(page)`, `go(page, scene)`; assert `attract()["vehicles"] == 0`, `failed == []`, no page errors; then for shot k at the scene second `start of shot k + 0.1` (shots start at 0, 4.5, 9) call `attractDraw(t)` and read `attract()["shot"]` equals k and the camera `cam` is within 3 m of R, measured horizontally from the building centre (not for the third shot of `landmarks-stein`: there `cam[1]` is between 4.8 and 6.0 and `cam[0]` is between -1210 and -1140). Run on the GPU browser only: `python3 -m pytest tests/test_attract.py -k landmarks -x`. If a camera sits wrong, report it, do not move the points.

### Task 4: Changelog

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` / `### Added`, newest first, one German entry with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: the **Intro** gets three new **Landmark**-Szenen, the camera glides around the **Fridolinskapelle**, **Winkelacker 10**, the **LANDI-Turm**, the **DSM-Kamin** and **Wasserturm**, the **Reformierte Kirche** and the **Holzbrücke**, and **fliegt durch die Holzbrücke**. Bold 1-3 keywords, German with real umlauts.
- [ ] Final check: `node --test tests/attract*.test.mjs` green; the browser test from Task 3 green.
