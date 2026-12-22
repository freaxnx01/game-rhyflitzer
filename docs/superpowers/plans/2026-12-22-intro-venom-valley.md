# Intro Venom valley low pass Implementation Plan (#2399)

**Goal:** a tour scene `venom-valley`: the Venom low along the Eikerstrasse, 3 hard-cut shots in 10 s, shot 2 from the cockpit with the green HUD.
**Spec:** `docs/superpowers/specs/2026-12-22-intro-venom-valley-design.md`. TDD: failing node test first. Do not touch `.github/workflows/`.
**Entry data (scouted, take as given):** `docs/superpowers/plans/2026-12-22-intro-venom-valley-entry.json`. Frames: `docs/ai-notes/2026-12-22-venom-valley-scout.webp`.

## Global Constraints

- Buildless vanilla JS. New files: none but tests. CHANGELOG by hand, never by cliff. `venom-action` stays untouched.
- **Append, never reorder:** #2429 and #2440 add scenes to the same files. Put this scene after the last entry of `ATTRACT_SCENES`, `SCENE_IDS` and `scenes` as they are when you start; rebase onto what landed.
- **Browser tests:** no GPU browser in the pipeline. Write the `tests/test_attract.py` test but do NOT run it and do not set `PW_ALLOW_SOFTWARE_GL` (AGENT-NOTES.md "No SwiftShader"). Run `node --test tests/*.test.mjs`. The PR's `Tests` run covers the browser test; say so in the PR body. Do not re-tune the framing.
- Test names `Unit_State_Expected`, as in `tests/attract.test.mjs`.

### Task 1: The scene in attract.js

**Files:** `attract.js`, `tests/attract.test.mjs`

- [ ] Failing tests first: `ATTRACT_SCENES_VenomValley_ModernTenSecondsAfterHarvester` (`{ vehicle: 'venom', layer: 'modern', seconds: 10 }`, index after `harvester-field` and after `venom-action`); append `'venom-valley'` to `SCENE_IDS` (line 7); the aircraft count in `attractTracks_EveryScene_ShowsOneAircraftAtMost` goes from 3 to 4.
- [ ] Append `{ id: 'venom-valley', vehicle: 'venom', layer: 'modern', seconds: 10 }` to `ATTRACT_SCENES` with a `// #2399` comment. `ATTRACT_ON_ROAD` is unchanged (the jet is not snapped).

### Task 2: Pure flight values for the tour HUD

**Files:** `flighthud.js`, `tests/flighthud.test.mjs`

- [ ] Tests first: `tourFlightValues_StraightLevelPass_SpeedHeadingAndOneG` (62 m/s along yaw 0 gives speed 223 km/h +-1, vs 0, hdg 90, g 1.00 +-0.02); `..._LevelTurn_GIsRootOfOnePlusCentripetalSquared` (62 m/s, R 300 m: g 1.5 +-0.05); `..._Descent_VerticalSpeedIsNegative` (-4 m/s gives vs -4); heading wraps (yaw -95 deg gives 355).
- [ ] Export `tourFlightValues(sample, t, h = 0.1)` in `flighthud.js`: `sample(t)` returns `{ x, y, z, yaw }` (yaw in radians, game convention). Central differences of the pose at `t - h`, `t`, `t + h` give velocity and acceleration; `speed` km/h (3D), `vs` m/s (`verticalSpeed`), `hdg` = `headingDeg(yaw)`, `g` = `|a + (0, G, 0)| / G` clamped to -5..12 (the formula of `loadFactor`, line 24). No DOM, no three.js.

### Task 3: Track data

**Files:** `data/attract-hochrhein.json`, `tests/attract.test.mjs`

- [ ] Tests first: `pathsOf` (line 329) also skips a camera with `cockpit`; `attractTracks_VenomValley_ThreeShotsSummingToTheScene` (seconds `[3, 4, 3]`, sum 10, shot 2's camera is `{ cockpit: true }`, shot 3's has `follow`); each shot's jet track lasts its seconds +-0.01 and keeps 40-120 m/s (the file's slices run 57-62); `..._JetIsContinuousAcrossTheCuts` (the end pose of shot k and the start of k+1 within 3 m, roll keys at the cut within 6 degrees); roll keys never beyond +-65 degrees.
- [ ] Add the entry file's object as `scenes["venom-valley"]` after the last entry with a throwaway script (load the file, set the key, `json.dump(..., indent=1)` plus a newline as the file has it); `git diff --stat` must show additions only, no other scene touched. Add one line to the file's `note`: a shot's `camera` may be `{ "cockpit": true }`, the view from the jet's eye with its green HUD.

### Task 4: Cockpit shot and HUD in game.js

**Files:** `game.js`, `index.html`

- [ ] `index.html`: `#overlay.cockpit .start { opacity: .15; transition: opacity .25s }` (ghosted menu, buttons stay clickable, spec "The menu"); `setTourCockpit(on)` below toggles the class `cockpit` on `#overlay`.
- [ ] `placeAttractScene` (`game.js:11394`): a shot with `camera.cockpit` gets `camTrack: null`, `follow: null`, `cockpit: true` (do not call `trackOf` on it); other shots `cockpit: false`. `ATTRACT` gets `cockpit: false`.
- [ ] `drawAttractScene`: set `ATTRACT.cockpit` from the shot; when it changes call `setTourCockpit(on)`: `showCockpit(node, on)` on the lead jet, `setCameraNear(on ? CAM_NEAR.cockpit : CAM_NEAR.out)`, and off: `camera.up.set(0, 1, 0)`. While on, `tickCockpit(node, gaugeAngles({ v, altitude, throttle: 1, th: yaw }, FLYERS.venom.gauge))` with the values of `tourFlightValues`.
- [ ] `aimAttractCamera`: with `ATTRACT.cockpit` put the camera on `FLYERS.venom.eye` (`JET_EYE`) of the jet node as `planeEyeCamera` does (`game.js:7256`: `updateMatrixWorld`, `localToWorld(eye)`, `camera.up` from the node's matrix, `lookAt` of `eye.x + 40`), and return; `placeAttractCamera` is not used (it resets the near plane).
- [ ] `stepAttractScene`: with `ATTRACT.cockpit` call `clearAttractBand()` instead of `applyAttractBand` (cabin and HUD stay registered).
- [ ] `jetHudState()` (`game.js:9836`): first line `if (ATTRACT.on && ATTRACT.cockpit) return tourHudState();`. `tourHudState()` samples `poseAlong(ATTRACT.track, local t)` into `tourFlightValues`; `alt: altitudeAsl(y, REAL?.hdr.base) ?? agl`, `agl` from `heliAltitude(y, planeGround(x, z)).agl`, `thr: 100`, `g`, `vs`, `hdg`, `speed`, `lang`, `navLang` as the player's state. Ignores `hud-off`.
- [ ] `hideAttractVehicles` (`game.js:11364`): before dropping the vehicles call `setTourCockpit(false)` and set `ATTRACT.cockpit = false`, so a stopped tour leaves no cabin, no HUD, a level `camera.up` and the normal near plane.
- [ ] `window.__mm.attract()`: add `cockpit: ATTRACT.cockpit` and `hud: ATTRACT.cockpit ? tourHudState() : null`.
- [ ] Run `node --test tests/*.test.mjs`.

### Task 5: Browser test and changelog

**Files:** `tests/test_attract.py`, `CHANGELOG.md`

- [ ] `test_venom_valley_cuts_to_the_cockpit_with_the_hud` (write, do not run, see Global Constraints): `go(page, "venom-valley")`; `attractDraw` at t = 1.5 (cockpit false, `__mm.jetHud().drawn` false), 4 and 6 (cockpit true, `drawn` true, green pixels on `#jethud` as `GREEN_PIXELS` in `tests/test_venom_hud.py`, `hud.speed` 190-250, the heading differs by more than 30 degrees between the two, `#overlay` has class `cockpit`), 8.5 (cockpit false again, class off); the jet stays 20 m and the camera 1 m over `terrainAt` at every 0.25 s; `#cruisebtn` clicked during t = 5 leaves `jetHud().drawn` false, the cabin off and the class off; no page errors.
- [ ] `CHANGELOG.md` `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: `- `<ts>` The **Intro** has a new scene: the **Venom** flies low through the Eikerstrasse valley from Schupfart to Eiken, and cuts to its **cockpit** with the green HUD.`
- [ ] Commit, push, open the draft PR with `Closes #2399`; the body says browser tests run in the PR's GPU `Tests` run and the framing was approved from the scout sheet (B1 in the spec: confirmed "Abnehmen + dispatchen").

### Task 6: Hand-off (verification only)

**Files:** none (verification only)

- [ ] `node --test tests/*.test.mjs` green; the PR's GPU `Tests` run is the evidence for `tests/test_attract.py`; a red shard there is fixed in the PR.
