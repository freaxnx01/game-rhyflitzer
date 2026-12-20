# Intro scene: Tanker on the Südspange (#2318) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-20-intro-tanker-suedspange-design.md`. Buildless vanilla JS, TDD with node for the pure parts.

**Process rules for the implementer**
- Land after #2305 to #2308 and after the sibling scene issues #2316 and #2317 (and before #2319). Rebase on `main` before starting; the new scene entry goes at the end of the modern group.
- Commit and push the branch and open the draft PR BEFORE any Playwright run.
- Playwright: foreground, targeted: only `tests/test_attract.py` for the new scene. Not the full suite.
- The only game.js edit is `ATTRACT_CARS` (about line 10463). The vehicle build, model load and skip logic already work for any glTF car id.

### Task 1: Scene list and on-road set (TDD)

**Files:** `attract.js`, `tests/attract.test.mjs`

- [ ] In `tests/attract.test.mjs` add `'tanker-suedspange'` to `SCENE_IDS` (after the last modern scene present on `main`, order matters in the first test), and assert `ATTRACT_ON_ROAD.has('tanker')`. Run `node --test tests/attract.test.mjs`: red.
- [ ] In `attract.js` append `{ id: 'tanker-suedspange', vehicle: 'tanker', layer: 'modern', seconds: 7 }` to `ATTRACT_SCENES` (end of the modern entries) and add `'tanker'` to `ATTRACT_ON_ROAD`.
- [ ] Run `node --test tests/attract.test.mjs`: green. Commit `feat(intro): tanker scene in the scene list (#2318)`.

### Task 2: Track data and lane tests (TDD)

**Files:** `data/attract-hochrhein.json`, `tests/attract-lane.test.mjs`

- [ ] In `tests/attract-lane.test.mjs` add `'tanker-suedspange'` to `CAR_SCENES`. Run `node --test tests/attract-lane.test.mjs`: red (no entry).
- [ ] In `data/attract-hochrhein.json` add the scene `tanker-suedspange` in the same shape as `sportscar-country`: `vehicle` = `{ "format": "rhyflitzer-campath", "version": 1, "region": "hochrhein", "speed": 8, "ease": 0.0, "points": [...] }` with points (x, y, z, yaw in degrees, pitch 0): first `556 / 20.3 / 508.1 / -1.2`, then `598 / 20.3 / 507.2`, `640 / 20.3 / 506.3`, `682 / 20.3 / 505.4`, each with yaw -1.2, pitch 0 and `"dt": 2.3` (not on the first point). `camera` = `{ "follow": { "back": 2, "up": 4.5, "side": 17, "look": 1.8 } }`.
- [ ] Run `node --test tests/attract-lane.test.mjs`: lane share and height hint green. If the lane share fails, move z by tenths of a metre, not the x range.
- [ ] Commit `feat(intro): tanker track on the Südspange (#2318)`.

### Task 3: Vehicle mapping

**Files:** `game.js`

- [ ] In the `ATTRACT_CARS` line add `tanker: 'tanker'`. Nothing else in game.js changes (no `ATTRACT_PAINTS` entry: fixed livery).
- [ ] Run `node --test tests/` for the attract and lane files, green. Commit `feat(intro): tanker tour vehicle (#2318)`.

### Task 3b: Trailer wheels roll (TDD where possible)

**Files:** `game.js`

- [ ] [confirmed 2026-12-20: "Include trailer wheels"] In `buildTourCar(id, paintId)`, when `VEHICLES[id].trailer` is set, store `g.userData.trailer = rigTrailer(root, VEHICLES[id])` (`game.js:3852`, the same rig the player's tanker uses).
- [ ] Where the tour vehicle's truck wheels are spun each frame (the code that reads `userData.rolls` / `userData.spin`), also call `swingTrailer(g.userData.trailer, v, 0, dt)` when the rig exists (`game.js:3853`; yawRate 0 on the straight, so the trailer stays in line and only its `trailer_wheel_*` nodes spin). Do not touch the player's globals.
- [ ] Commit `feat(intro): the tanker's trailer wheels roll in the tour (#2318)`.

### Task 4: Browser check (targeted)

**Files:** `tests/test_attract.py`

- [ ] In `tests/test_attract.py` add `'tanker-suedspange'` to `CAR_SCENES` (the on-road check at line 107 and its `go()` helper force a scene).
- [ ] Push the branch and open the draft PR first. Then run only `tests/test_attract.py` against the GPU browser (`PW_CDP_ENDPOINT`), in the foreground. Green means the tanker stands on the road for the whole scene.
- [ ] Take one still mid-scene with the GPU browser: truck and trailer fully in view from the side, slightly high. If cut off, adjust only `back`, `side` or `up` in the JSON. Check in two stills 0.5 s apart that the trailer wheels have turned (Task 3b).
- [ ] Commit any camera adjustment `fix(intro): tanker camera framing (#2318)`.

### Task 5: Changelog

**Files:** `CHANGELOG.md`

- [ ] Under `[Unreleased]`, newest first, add a German entry with `TZ=Europe/Zurich date '+%F %H:%M'` and an indented `- en:` line, bold 1 to 3 keywords: the **Intro** has a new scene, the **Rhy Tanker** with its trailer drives along the **Südspange**.
- [ ] Commit `docs(changelog): tanker intro scene (#2318)`. Mark the PR ready.
