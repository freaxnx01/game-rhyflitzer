# Attract Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Game scenes behind the main menu: stills during loading, then a looping live tour of 8 scripted vehicle scenes until a mode starts (#2071).

**Architecture:**
- A pure module `attract.js` holds the scene list, the playback order and the scheduler state machine; `node --test` covers it.
- `game.js` owns the side effects: tour vehicles, camera, layer switches and the hooks into loading, menu and start.
- The stills are pure DOM/CSS in the overlay, so they animate while the synchronous world build blocks the main thread.

**Tech Stack:** vanilla JS ES modules, three.js (vendored), `node --test`, Playwright (Python) for page tests.

**Spec:** `docs/superpowers/specs/2026-12-15-attract-mode-design.md`. Read it first; it holds the facts with `file:line` and the edge-case decisions.

## Global Constraints

- Buildless, no framework, no new dependency, no `package.json` change.
- Download budget: stills about 100–200 KB each, about 1 MB in total; no video.
- Scene length 6–8 s; the dip to black is at least 0.5 s and **ready-gated** (it stays black until the next scene is placed).
- Tour only for the Hochrhein world. Stills only when Hochrhein is the world being loaded.
- No new on-screen text. The Postauto rear display uses the existing `tr('paThanks')` ("Vielen Dank!" / "Thank you!").
- `prefers-reduced-motion`: no Ken Burns and no camera flight. Stills crossfade calmly, and live scenes use a fixed camera per scene.
- Logging per house rule: a `console.info` before and after each start, stop, scene change and skip.
- CHANGELOG entry under `[Unreleased]`, timestamped (`TZ=Europe/Zurich date '+%F %H:%M'`), written for the player.

## Review Focus

1. Mode start right after load, before scene 1 is placed: no tour vehicle and no tour layer may leak into the run. Pinned in Task 5.
2. Opening car select, settings, worlds, about, gallery or multiplayer while a 1952 or future scene runs: the layers are restored. Pinned in Task 5.
3. A missing vehicle glTF (`gltfState` not `'ready'`): the scene is skipped and the loop goes on. Pinned in Task 1 (logic) and Task 4.
4. A non-Hochrhein world (`?region=`): no stills, no tour, no page errors. Pinned in Task 2 and Task 5.
5. A hidden tab: the tour pauses and resumes where it was. Pinned in Task 5.

---

### Task 1: Scene list and scheduler (pure)

**Files:** `attract.js`, `tests/attract.test.mjs`

**Interfaces:**
- Produces:
  - `ATTRACT_SCENES`, an array of `{ id, vehicle, layer, seconds, hook? }`:
    - `vehicle` is one of `'car' | 'postauto' | 'planes' | 'heli' | 'train' | 'cablecar' | 'duck' | 'sportscar'`.
    - `layer` is one of `'modern' | 'future' | '1952'`.
    - `hook` is `'thanks'` on the Postauto scene.
    - The ids are `'sisseln-car'`, `'postauto-thanks'`, `'planes-rhine'`, `'heli-holzbruecke'`, `'train'`, `'cablecar-future'`, `'duck-1952'` and `'sportscar-country'`.
  - `ATTRACT_TIMING = { minDip: 0.5, sceneMin: 6, sceneMax: 8, thanksSeconds: 4 }`.
  - `attractOrder(scenes)` → `scene[]`: grouped modern, then future, then 1952, keeping the list order within each group.
  - `attractInit(scenes)` → `state` `{ order, index, phase: 'dip'|'play', t, skipped:Set }`.
  - `attractStep(state, dt, ctx)` → `{ state, action }`:
    - `ctx = { ready: boolean, runnable: (scene) => boolean }`.
    - `action` is one of `null | { type: 'place', scene } | { type: 'play', scene } | { type: 'skip', scene }`.

- [ ] **Step 1: Write the failing tests** in `tests/attract.test.mjs`:
  - `test('ATTRACT_SCENES has the 8 scenes of the spec')`:
    - the ids match the list above;
    - every `seconds` is between 6 and 8;
    - `postauto-thanks` has `hook: 'thanks'` and `seconds >= ATTRACT_TIMING.thanksSeconds + 1`.
  - `test('attractOrder groups modern, future, 1952 with three layer changes per loop')`: count the layer changes around the loop, including the wrap back to the start. Expected: 3 (modern→future, future→1952, 1952→modern).
  - `test('attractStep places the next scene at the start of a dip and plays only when ctx.ready and minDip passed')`:
    - after 0.4 s with `ready: true`, the action is not `play`;
    - after 0.6 s with `ready: false`, the action is not `play`;
    - with `ready: true` and 0.6 s, the action is `play`.
  - `test('attractStep skips a scene that is not runnable and moves on in the same dip')`: `runnable` returns false for `planes-rhine`, so the next action is `{ type: 'skip' }`, then `place` of the next id.
  - `test('a skipped scene is tried again in the next loop')`.
  - `test('a scene ends after its seconds and the loop wraps to the first scene')`.

- [ ] **Step 2:** Run `node --test tests/attract.test.mjs`. Expected: FAIL, because the module is missing.

- [ ] **Step 3:** Implement `attract.js`. Pure: no DOM and no three.js.

- [ ] **Step 4:** Run `node --test tests/attract.test.mjs`. Expected: PASS.

- [ ] **Step 5:** Commit `feat(ui): attract tour scene list and scheduler (#2071)`.

### Task 2: Loading stills

**Files:** `assets/attract/*.webp` (6 files), `attractstills.js`, `tests/attractstills.test.mjs`, `index.html`, `game.js`, `tests/test_attract.py`

**Interfaces:**
- Produces:
  - `ATTRACT_STILLS`: 6 entries `{ src, from: {x,y,scale}, to: {x,y,scale} }` for the pan/zoom.
  - `stillsShown(regionId)` → boolean, true only for `'hochrhein'`.
  - `stillAt(t, count, seconds = 4)` → `{ index, next, fade }`, where `fade` is 0..1 in the last 1 s.

- [ ] **Step 1: Capture the stills.** Take 6 screenshots from the current game:
  - plane over the Rhine;
  - helicopter at the Holzbrücke;
  - train;
  - Postauto in Sisseln;
  - Ente in 1952;
  - cable car with the Rhine crossings in the future layer.

  Use the GPU browser (`PW_CDP_ENDPOINT`) when it is set; otherwise SwiftShader, and say so in the PR so the operator can re-capture. Save each as WebP at 1280 px wide, ≤ 200 KB, under `assets/attract/`. The total must be ≤ 1.2 MB: check with `du -ch assets/attract/*.webp`.

- [ ] **Step 2: Write the failing node tests:**
  - `stillsShown('hochrhein') === true`, and false for `'zuerich'` and `'ehrendingen'`.
  - `stillAt(0, 6)` → `{ index: 0, next: 1, fade: 0 }`.
  - `stillAt(3.5, 6).fade === 0.5`.
  - `stillAt(24, 6).index === 0`.

- [ ] **Step 3:** Run `node --test tests/attractstills.test.mjs`. Expected: FAIL.

- [ ] **Step 4: Implement.**
  - In `attractstills.js`, the helpers above.
  - In `index.html`:
    - add `<div id="attractstills" aria-hidden="true">` with two `<img>` layers, behind `#loadbox` inside `#overlay`;
    - the Ken Burns movement is a CSS `transform` animation, crossfaded with `opacity`;
    - under `@media (prefers-reduced-motion: reduce)` there is no transform animation, only the crossfade.
  - In `game.js`, before the world file is awaited (`game.js:536`):
    - if `stillsShown(REGION.id)`, start the stills with a `setInterval` that only swaps `src` and classes;
    - the stills hide in `endLoading()` with a 1 s crossfade.
  - The images must not be awaited, so they never delay the world fetch.

- [ ] **Step 5:** Run `node --test tests/attractstills.test.mjs`. Expected: PASS.

- [ ] **Step 6: Write the Playwright tests** in `tests/test_attract.py`:
  - `test_stills_show_while_hochrhein_loads`: an `#attractstills img` is visible before `endLoading`, and it is hidden after the overlay loses `loading`.
  - `test_no_stills_for_other_worlds`: with `?region=ehrendingen`, `#attractstills` is never visible, and no page errors occur.

  Run only this file: `pytest tests/test_attract.py -k stills -v` in the foreground. Expected: PASS.

- [ ] **Step 7:** Commit `feat(ui): game stills while the world loads (#2071)`.

### Task 3: Tour scene tracks

**Files:** `data/attract-hochrhein.json`, `tests/attract.test.mjs`

**Interfaces:**
- Consumes: `parseCamPath` from `campath.js`.
- Produces: a JSON object `{ format: 'rhyflitzer-attract', version: 1, region: 'hochrhein', scenes: { <id>: { vehicle: campath, camera: campath | { follow: { back, up, side } } } } }`.
  - Every campath is a `rhyflitzer-campath` v1 object (`campath.js:6`), so `parseCamPath` accepts it.
  - `planes-rhine` has `vehicle2` for the second plane.

- [ ] **Step 1: Write the failing test** `test('every scene in attract-hochrhein.json parses and lasts between 6 and 8 s')`. Read the file with `fs`, run `parseCamPath` on every vehicle and camera path, then `buildTrack`; the `duration` must be within `ATTRACT_TIMING`. Add a test that every id in `ATTRACT_SCENES` has an entry.

- [ ] **Step 2:** Run `node --test tests/attract.test.mjs`. Expected: FAIL, because the file is missing.

- [ ] **Step 3: Author the tracks.** Use world metres taken from:
  - the anchors and landmarks: the Smile-Kreisel tour start in `future.js` `TOUR_DEFS.hochrhein`, the Holzbrücke in `landmarks.yaml`;
  - the railway line (`TRAIN` route);
  - a Postauto stop from `buildBusStops()`.

  Vehicle tracks follow roads (`snapRoad`) or fly 40–80 m above the Rhine. Check each scene with a screenshot on the GPU browser through the debug campath playback (`playCamPath`).

- [ ] **Step 4:** Run `node --test tests/attract.test.mjs`. Expected: PASS.

- [ ] **Step 5:** Commit `feat(ui): attract tour tracks for the Hochrhein (#2071)`.

### Task 4: Tour playback in the game

**Files:** `game.js`, `index.html`, `tests/test_attract.py`

**Interfaces:**
- Consumes:
  - from Task 1: `ATTRACT_SCENES`, `attractOrder`, `attractInit`, `attractStep`;
  - from Task 3: the JSON;
  - from `campath.js`: `buildTrack` and `sampleTrack`;
  - existing builders: `buildCub()` (`planemesh.js:203`), `buildVenom()` (`venommesh.js:272`), `buildLoco()` (`locomesh.js:21`), `buildPostautoMesh(trip)` with `repaintBusLed(g, trip, tr('paThanks'))` (`game.js:5322`, `:5339`), and glTF cars via `loadVehicleModel(id)` / `buildGltfVehicle` (`game.js:3934`, `:3977`);
  - the helicopter and the sports car: use the vehicle catalog entries the car select uses.
- Produces, in `game.js`:
  - `ATTRACT = { on, state, group, track, camTrack, t }`;
  - `startAttract()`, `stopAttract()` and `stepAttract(dt)`;
  - `setTourLayer(layer)`;
  - a debug hook `window.__mm.attract()` → `{ on, scene, phase, vehicles }`, where `vehicles` is the child count of `ATTRACT.group`.

- [ ] **Step 1: Write the failing Playwright tests:**
  - `test_tour_runs_after_load`: after load, `__mm.attract().on` is true, and within 20 s at least 2 different `scene` ids are seen.
  - `test_postauto_scene_shows_thanks`: force `postauto-thanks` through a debug `__mm.attractGo('postauto-thanks')`. The tour bus's rear LED state then has `thanks` set to `tr('paThanks')` for ≥ 4 s.
  - `test_missing_gltf_skips_scene`: block the sports car's `.glb` with `page.route`. The loop passes `sportscar-country` with a `skip` log and keeps running.

- [ ] **Step 2:** Run `pytest tests/test_attract.py -k "tour or thanks or gltf" -v`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - **Tour vehicles** live in `ATTRACT.group`, separate from `P` and the player car.
  - **Placing a scene** (`action.type === 'place'`):
    - call `setTourLayer(scene.layer)`;
    - build or reuse the vehicles;
    - build the tracks;
    - set `ctx.ready` once the vehicles exist and the layer is applied.
  - **`runnable(scene)`** is false when a needed glTF is not `'ready'`. Request the load then, so the next loop has it.
  - **The dip** is a full-screen `#attractdip` div inside `#overlay` with an opacity transition.
  - **`setTourLayer(layer)`** switches the 1952 and future layers without touching the player car, delivery or cable ride.
    - It must hold the spec's anti-goals: it must not swap the player car to the Ente or start a run.
    - Choose either a guard on `R.state` around the existing `toggleEra` / `setFuture`, or a small tour-only path; note the choice in the PR.
  - **Each frame** while on, `stepAttract` samples the vehicle track (pose, with heading from the track tangent) and the camera track or follow rule. It sets `camera.position` and `lookAt`.
  - **Reduced motion:** with `reducedMotion()`, the camera stays fixed at the first camera waypoint of each scene.

- [ ] **Step 4:** Run `pytest tests/test_attract.py -k "tour or thanks or gltf" -v`. Expected: PASS.

- [ ] **Step 5:** Commit `feat(ui): live attract tour behind the main menu (#2071)`.

### Task 5: Hooks into loading, menu and start

**Files:** `game.js`, `index.html`, `tests/test_attract.py`

**Interfaces:**
- Consumes from Task 4: `startAttract`, `stopAttract` and `__mm.attract()`.

- [ ] **Step 1: Write the failing Playwright tests:**
  - `test_mode_start_leaves_nothing_behind`: click `#cruisebtn` while each layer scene runs (force `cablecar-future`, then `duck-1952` via `__mm.attractGo`). Then:
    - `attract().on === false` and `vehicles === 0`;
    - `ERA.on` and `FUTURE.on` are false (read them through existing debug hooks, or add read-only ones);
    - the player car is the chosen car, not the Ente.
  - `test_start_right_after_load`: click Start in the first frame after `endLoading`. Same assertions.
  - `test_subpanel_stops_and_restarts_tour`: open car select during `duck-1952`. The tour is off and the layers are back to modern. Closing car select restarts the tour at scene 1.
  - `test_back_to_menu_restarts_tour`: start cruise, then `toMainMenu`. The tour is on again, with no stills.
  - `test_hidden_tab_pauses_tour`: set `document.visibilityState` to hidden. The scene time stays the same.
  - `test_no_tour_for_other_worlds`: with `?region=ehrendingen`, `attract().on` stays false.

- [ ] **Step 2:** Run `pytest tests/test_attract.py -v`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.**
  - `endLoading()` (`game.js:237`) calls `startAttract()` when the region is Hochrhein.
  - `startRace(mode)` (`game.js:7031`) calls `stopAttract()` first.
  - Every sub-panel open (car select, settings, worlds, about, gallery, multiplayer/join) calls `stopAttract()`; every return to the main menu panel calls `startAttract()`.
  - `toMainMenu()` (`game.js:9443`) calls `startAttract()`.
  - The race result screen does not start the tour.
  - `stopAttract()` removes the tour vehicles, restores the modern layer and hands the camera back.
  - The tour pauses with the existing `visibilitychange` handling.
  - Lighten the overlay gradient (`index.html:211`) so the scene shows behind the menu; the buttons must stay readable.

- [ ] **Step 4:** Run `pytest tests/test_attract.py -v` and `node --test tests/attract.test.mjs tests/attractstills.test.mjs tests/startscreen.test.mjs`. Expected: all PASS.

- [ ] **Step 5:** Commit `feat(ui): attract tour starts and stops with the main menu (#2071)`.

### Task 6: Changelog and visual check

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Add under `[Unreleased]`: ``- `<TZ=Europe/Zurich date '+%F %H:%M'>` The **main menu** comes alive: **game pictures** while the world loads, then a **live tour** with cars, both planes, helicopter, train, Postauto, cable car and the Ente of 1952.``

- [ ] **Step 2:** On the GPU browser, capture one screenshot per scene behind the menu and attach them to the PR. Verify that the menu buttons are readable over every scene and that the Postauto scene shows "Vielen Dank!".

- [ ] **Step 3:** Commit `docs(changelog): attract mode (#2071)`.
