# Intro take-over (#2499) - Implementation Plan

**Goal:** A double-click or double-tap on the Intro behind the menu starts Cruise with the scene's vehicle at its pose, or on foot (hover) at the camera, in the scene's time layer.
**Architecture:** Pure rules in `attract.js` (table, tap counter, phase rule, speed). `game.js` takes a snapshot of the tour, calls `startRace('cruise')`, then applies it. `index.html` gets `touch-action`.
**Spec:** `docs/superpowers/specs/2026-12-22-intro-takeover-design.md` (approved, do not reopen).

## Global Constraints
- Start from `main`; line numbers are from 2026-12-22, re-grep if they drifted. One PR.
- TDD: node test first for the pure rules. Browser tests: only `tests/test_attract_takeover.py`, foreground, GPU browser via `PW_CDP_ENDPOINT`, never SwiftShader. No dry runs of the plan's code.
- Buildless game: no new package, no `eval`; no new strings (reuse `footHover`, `footWalk`).
- Do not touch `ATTRACT_SCENES`, the tracks JSON or the menu layout (#2492 rebuilds the menu: re-check the free-area test against `main` first).
- CHANGELOG entry under `[Unreleased]`: German, indented `- en:` line, Swiss local time (`TZ=Europe/Zurich date '+%F %H:%M'`).

## Review Focus
- After the gesture there is no beam (`dblclick` on `#gl`, `game.js:10728`) and no pointer-lock click on foot.
- `startRace('cruise')` runs after the snapshot, never before (it destroys the tour).
- The saved car choice (`mm.car`) is never written.

### Task 1: Pure rules
**Files:** `attract.js`, `tests/attract-takeover.test.mjs`

Test first (`node --test`), then export from `attract.js`:
```js
export const TAKEOVER = { car: ['car','hatchback'], sportscar: ['car','etype'], coupe: ['car','coupe'], boxer: ['car','boxer'],
  tanker: ['car','tanker'], harvester: ['car','harvester'], postauto: ['car','bus'], duck: ['era'], planes: ['plane','cub'],
  venom: ['plane','venom'], heli: ['heli'], train: ['foot'], cablecar: ['foot'], none: ['foot'] };
export const TAKEOVER_TAP = { seconds: 0.35, radius: 40 };
export function takeoverFor(scene)              // -> { kind, id? }; throws on an unknown vehicle
export function takeoverPhase(phase, placed)    // 'play'|'out' -> 'now'; 'dip' && placed -> 'first'; else null
export function tapStep(prev, tap)              // tap {t, x, y, free} -> { prev, fired }; prev null or {t,x,y}
export function speedAt(sample, t, dt = 0.1)    // distance sample(t)..sample(t+dt) / dt; at the end uses t-dt; sample(t) -> {x,y,z}
```
Tests: every `ATTRACT_SCENES` vehicle has an entry (a new scene fails the test until it has a rule); the car ids equal `ATTRACT_CARS` in `game.js` (read the line with a regex); the two scenes `duck-1952` and `cablecar-future` carry era/future; `tapStep` fires on two free taps <0.35 s and <40 px, not on a non-free tap, a slow second tap or two far taps, and resets after firing; `takeoverPhase('dip', false)` is null; `speedAt` of a 10 m/s straight line is 10 and is not NaN at the track end.

### Task 2: Snapshot and apply
**Files:** `game.js`

Next to the tour code (after `placeAttractScene`): `tourSnapshot()` returns null unless `takeoverPhase(ATTRACT.state.phase, ATTRACT.state.placed && !!ATTRACT.scene)` and `!stillsCover()` and `!$('cruisebtn').disabled`. It reads scene, `takeoverFor`, the lead node pose (`x`, `y`, `z`, yaw = `-rotation.y - ATTRACT.slipAt`, pitch = `rotation.z`, roll = `rotation.x`), speed = `reducedMotion() ? 0 : speedAt((t) => poseAlong(ATTRACT.track, t), ATTRACT.drawnT)`, the camera position and direction (`camera.getWorldDirection`), layer from `scene.layer`. Phase `first` (dip): use `drawAttractScene(0)`'s pose, i.e. the node as placed.

`takeOverTour()`: `const snap = tourSnapshot(); if (!snap) return; SFX.start(); startRace('cruise');` then the layer (`snap.layer === '1952'` -> `toggleEra()`; `'future'` -> `setFuture(true)`), then by kind:
- `car`: remember `TAKE.carBefore = { id: CHOICE.id, paint: CHOICE.paint }` (only if not already set), `pickVehicle(id)`, `applyPaint(ATTRACT_PAINTS[vehicle])` when `paintable(VEHICLES[id])` and a paint is listed, `swapInVehicle(id)` when `gltfState(id) === 'ready' && car.userData.gltfId !== id`; then `P.x/z/th`, `P.y = WV.groundAt(x, z, snap.y)`, `P.vx/vz = cos/sin(th) * min(speed, VEH.drive.top)`, `car.position`/`rotation` as `resetCar` sets them (do not call `resetCar`, it uses `P.safe`).
- `era`: nothing more (the layer step did it); pose as `car` with the Ente.
- `plane`: `seatInPlane(id)`, then `PLANE.st = {...}` per spec item 7 (`FLYERS[id].cfg`, clamps) and `syncPlaneP()`. Pick the top speed from `stepPlane` terminal speed at throttle 0.6: measure once in a node test, no browser probe.
- `heli`: if `flyAllowed(WV.levels.id, flyZone())` set `FLY` per spec item 8 and `P`, else fall through to `foot`.
- `foot`: `FOOT` as `getOut` (`car` = `{x,y,z,th}` of the Cruise start before `P` is overwritten), `P` from the camera, `FOOT.pitch` clamped to `WALKER.pitchMax`, hover when `P.y - WV.groundAt(...) > 3`; `R.walked = true`; `toast(tr(FOOT.hover ? 'footHover' : 'footWalk'))`.

Last: `BEAM.t = performance.now(); clearTimeout(footLockTimer);`.

`resetMode()` (game.js:10179): `restoreTakenCar()` calls `pickVehicle(TAKE.carBefore.id)` + `applyPaint` + `swapInVehicle` only if `CHOICE.id` is still the taken id, then clears `TAKE.carBefore`. Never `saveChoice()`. Expose `window.__mm.takeover = () => ({ carBefore: TAKE.carBefore })` for the tests.

### Task 3: The gesture and the mobile zoom
**Files:** `game.js`, `index.html`

`index.html`: add `touch-action:manipulation` to the `#overlay{...}` rule (line 219).
`game.js`, after `syncAttract`: one `click` listener on `$('overlay')`:
```js
let tapPrev = null;
$('overlay').addEventListener('click', (e) => {
  const free = ['overlay', 'start', 'mid'].some((c) => e.target.id === c || e.target.classList.contains(c));
  const r = tapStep(tapPrev, { t: performance.now() / 1000, x: e.clientX, y: e.clientY, free });
  tapPrev = r.prev; if (r.fired) takeOverTour();
});
```
(constants read from `TAKEOVER_TAP`). It does nothing while `!ATTRACT.on`.

### Task 4: Browser test
**Files:** `tests/test_attract_takeover.py`

Boot as `tests/test_attract.py` does (reuse its `boot`, `go`, `loaded`; full world for the 1952 and cable-car scenes). Tests, each: `go(scene)`, double-click in the free band (rect between `.logo` and `.bar`), then assert:
- `sisseln-car`: `#overlay` hidden, `__mm.car()` within 15 m of the tour pose and speed > 3, `__mm.vehicle()` is the hatchback, no beam (position keeps moving along the heading), `localStorage['mm.car']` unchanged.
- `duck-1952`: `__mm.attract` layer gone, ERA on, Ente driven; back to the menu: the saved car is back.
- `planes-rhine` / `venom-action`: `__mm.plane().on`, not ground, `__mm.planeSim(3)` not stalled.
- `heli-holzbruecke`: `__mm.fly().on`.
- `plattform-orbit`: `__mm.foot().on` and hover; `cablecar-future`: future layer on.
- A double-click on `#cruisebtn`-bar buttons or the logo starts nothing; a dip double-click (`attractGo` then immediately) does not throw.
- Touch: a context with `has_touch=True`, `page.touchscreen.tap` twice in the band starts the run; `visualViewport.scale` stays 1.

### Task 5: Changelog
**Files:** `CHANGELOG.md`

One entry under `[Unreleased]` (German, `- en:` line, bold 1-3 keywords, keys in `<kbd>`): double-click or double-tap the Intro to **drive on** from that scene.
