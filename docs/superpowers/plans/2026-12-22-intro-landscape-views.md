# Intro landscape views Implementation Plan (#2440)

**Goal:** a vehicle-less tour scene `landscape-views`: 3 hard-cut drone shots of 5 s (15 s) over two hills and a valley.
**Spec:** `docs/superpowers/specs/2026-12-22-intro-landscape-views-design.md`. Reference frames: `docs/ai-notes/2026-12-22-landscape-scout.webp`.
TDD: failing node test first. Do not touch `.github/workflows/`. **No `game.js` change** (spec A4, A5).

## Global Constraints

- The maintainer approved the viewpoints (spec A10: Hotzenwald dropped, 3 points). The coordinates below are the scouted ones: take them as given, don't re-tune.
- Buildless vanilla JS, no new files except tests. CHANGELOG entry by hand, never `git cliff -o`.
- **Append, never reorder:** other open Intro issues (#2399, #2429) append scenes to the same lists. Add this scene and its id at the **end of the list you find**; if a conflict shows up, keep both and append yours last.
- **Browser tests:** this pipeline run has no GPU browser. Write the Playwright test but do NOT run it and do not set `PW_ALLOW_SOFTWARE_GL` (AGENT-NOTES.md "No SwiftShader"). Run `node --test tests/*.test.mjs`. The PR's `Tests` workflow runs the browser tests on the GPU runners; say so in the PR body.
- Test names `Unit_State_Expected` as in `tests/attract.test.mjs`.

### Task 1: The scene and the test edits for a vehicle-less shots entry

**Files:** `attract.js`, `tests/attract.test.mjs`

- [ ] Failing tests first in `tests/attract.test.mjs`:
  - Append `'landscape-views'` to `SCENE_IDS` (line 7), after the last id there.
  - `ATTRACT_SCENES_LandscapeViews_ModernFifteenSecondsNoVehicle`: scene found, `vehicle` is `'none'`, `layer` is `'modern'`, `seconds` is 15, `hook` undefined, and it is the last entry of `ATTRACT_SCENES.filter((s) => s.layer === 'modern')` unless another scene was appended after it by a parallel issue (then only assert it is in the modern group).
  - Edit `attractTracks_EveryTrack_LastsTheScenesOwnSeconds` (lines 364-374): in the `entry.shots` branch read `shot.vehicle ?? shot.camera`, so a shot without a car is measured by its camera path. Keep every other line.
- [ ] Implement: append `{ id: 'landscape-views', vehicle: 'none', layer: 'modern', seconds: 15 },` to `ATTRACT_SCENES` in `attract.js` with a one-line comment (`#2440: the country the tour drives through, three hard-cut drone shots`). No other change in `attract.js`.
- [ ] Run `node --test tests/attract.test.mjs` (the data tests of Task 2 stay red until Task 2).

### Task 2: The three shots in data/attract-hochrhein.json, with node tests

**Files:** `data/attract-hochrhein.json`, `tests/attract.test.mjs`

- [ ] Tests first in `tests/attract.test.mjs`, after the plattform-orbit block, reading `TRACKS.scenes['landscape-views']`:
  - `attractTracks_LandscapeViews_ThreeCameraOnlyShotsSummingToTheScene`: `shots.length` is 3, every `seconds` is 5, the sum equals the scene's `seconds`, no shot and no entry has a `vehicle`, every shot's `camera` parses with `parseCamPath` (region `hochrhein`, no `follow`, no `aim`) and `buildTrack(...).duration` is within 0.01 of the shot's `seconds`.
  - `attractTracks_LandscapeViews_EveryShotStaysHighAboveTheTerrain`: decode `data/terrain_hochrhein.mmh` with `decodeMmh2` from `../mmh2.js` (`hdr.x0`, `hdr.z0`, `hdr.step`, `hdr.w`, row-major `data`; sample bilinearly). For 21 samples per shot from `sampleTrack(track, t)` assert `y - terrain(x, z) >= 25`, and that no sample leaves the terrain grid.
  - `attractTracks_LandscapeViews_EveryShotLooksDownAndMovesSlowly`: pitch between -20 and -5 degrees at both points; the drift (metres between the two points / `seconds`) between 3 and 15 m/s.
- [ ] Add the `landscape-views` entry at the end of `scenes` (after the last entry): `{ "shots": [ { "seconds": 5, "camera": <path> }, ... ] }`, each path `{ "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 8, "ease": 0.0, "points": [ start, { end..., "dt": 5 } ] }`. Points, game coordinates, yaw/pitch in degrees (scouted and approved, spec table):
  1. Jura ridge: `{x:280, y:469.4, z:5500, yaw:262, pitch:-16}` -> `{x:328, y:466.6, z:5486.7, yaw:272.7, pitch:-16, dt:5}`
  2. Sisslerfeld knoll: `{x:200, y:283.1, z:2740, yaw:112, pitch:-15}` -> `{x:184, y:286.5, z:2782.7, yaw:112, pitch:-15, dt:5}`
  3. Meadow valley: `{x:320, y:121.2, z:1840, yaw:315, pitch:-10}` -> `{x:357.3, y:112.1, z:1802.7, yaw:315, pitch:-10, dt:5}`
- [ ] Add one sentence to the file's `note`: a vehicle-less `shots` entry is a set of camera-only hard cuts (`landscape-views`, #2440), each shot a two-point drone drift whose `y` is absolute (ground + clearance).
- [ ] Run `node --test tests/attract*.test.mjs` until green.

### Task 3: Browser test (written, not run)

**Files:** `tests/test_attract.py`

- [ ] Add `test_landscape_views_scene_cuts_between_three_views` after `test_plattform_orbit_scene_runs`, same shape as `test_coupe_scene_cuts_slips_and_smokes` (`boot(p, server, full_world=True)`, `loaded`, `go(page, "landscape-views")`):
  - `state["vehicles"] == 0` and `state["failed"] == []`.
  - `window.__mm.attractDraw(t)` at t = 1, 6, 12 gives `attract().shot` 0, 1, 2 (shots start at 0 / 5 / 10 s).
  - The hard cut: the camera jumps more than 500 m between t = 4.99 and 5.01 (shots 1 and 2 are 3 km apart).
  - Over t = 0 .. 15 step 0.5 the camera is at least 25 m above `window.__mm.ground(x, z, y)` and never below 0.
  - `errors == []`.
- [ ] Do not run it (Global Constraints).

### Task 4: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] Under `[Unreleased]` / `### Added`, newest first, one entry in German with the indented `- en:` line, time from `TZ=Europe/Zurich date '+%F %H:%M'`: the **Intro** gets a new scene that shows the **Landschaft** from three points (two hills with wide views and a valley), about 15 seconds. Bold 1-3 keywords.
- [ ] Final check: `node --test tests/*.test.mjs` green; PR body states the browser test is left to the GPU runners and that the viewpoints were approved from `docs/ai-notes/2026-12-22-landscape-scout.webp`.
