# Flying the Super Cub from Schupfart (#1430): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** E at the Schupfart apron boards a code-built Super Cub; take off from the grass runway, fly the whole world, land; crash = back to the stand.

**Architecture:** Pure `plane.js` (flight model, runway, touchdown, keys, `CUB` sizes), node-tested; `planemesh.js` builds 5 meshes; thin `game.js` glue reusing the heli chase cam, `heliAltitude` and the `'board'` context action.

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-08-super-cub-flight-design.md` (numbers, coordinates, key table, hooks).

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- `grep -n "<name>" game.js` before every new top-level name or import: a new top-level import name that collides with an existing one in game.js kills the module (every browser test then times out at 240 s). Import as `PLANE_CFG`, not `PLANE`, if `PLANE` is the state object.
- A top-level `$(` used before its late `const $` hangs loading; in top-level code use `document.getElementById`. `PLANE_ON` sits beside `DEPOT_ON` (`game.js:1327`), before `free()`.
- No `rr()`/`rnd()` in new code (#439). No logo, name or registration on the model.
- Tests: `node --test tests/plane.test.mjs tests/controls.test.mjs tests/landmarks.test.mjs tests/strings.test.mjs`, then ONLY `tests/test_plane.py` and `tests/test_jump.py -k flugplatz` in the foreground with a generous timeout. Commit and push before the browser run. Never the full suite.
- J-list counts do not change (the airfield row gets `jump`/`look`, no new row), so no `?advent=0`-style caveat is needed; if an implementer adds a row anyway, every count test needs that caveat as in `tests/test_jump.py:50`.
- CHANGELOG by hand, German, `TZ=Europe/Zurich date '+%F %H:%M'`; never `git cliff -o`.

## Review Focus

- Stall always recovers without input; `throttle 0` never lifts off; `v` never negative.
- `touchdown` thresholds and `onStrip` against the measured runway (`a`/`b`, 20 m half width).
- Nothing offered in `NET.session`, delivery or 1952; `R.planed` joins both `clean` tests; no checkpoint from the plane.
- `resetCar`, J and Ctrl+Y end the plane cleanly (car back, plane on stand).

---

### Task 1: flight model (`plane.js`)

**Files:** create `plane.js`, `tests/plane.test.mjs`.
```js
export const PLANE;   // spec table
export const RUNWAY = { a: [-1523.8, 4700.6], b: [-1014.3, 4556.7], width: 30 };
export const STAND = { x: -1112.0, z: 4676.0, th: -1.8464 };
export const BOUNDS = { x0: -4396, x1: 4484, z0: -2116, z1: 5356 };
export function planeInput(keys, touch): { throttle, bank, pitch };   // each clamped to [-1, 1]; {} and {} → zeros
export function planeStart(pose, ground): state;   // { x, z, y, th, v: 0, vy: 0, pitch: groundPitch, roll: 0, throttle: 0, ground: true, stalled: false }
export function stepPlane(s, input, dt, ground, cfg = PLANE): state;
export function boundsTurn(s, bounds = BOUNDS, home = STAND): number | null;   // bank override
export function planeLoad(throttle): number;   // 0.3 + 0.6 · throttle
```
- [ ] Tests: W held 12 s from `planeStart` → `ground` false, distance < 250 m; throttle 0 for 30 s → `ground` true; airborne at v 14 → `stalled`, pitch input +1 ignored, throttle 1 → not stalled within 6 s; v 30, roll 0.5 → `th` changes by `9.81·tan(0.5)/30·dt` (±1e-6); no input → `|roll|` and `|pitch − trim|` shrink; y ≤ ground + 600; S at throttle 0 on the ground: v falls, never < 0; `boundsTurn` null inside, a number outside; `planeInput({ KeyD: true }, { x: 1 }).bank === 1`.
- [ ] Run `node --test tests/plane.test.mjs`: fails (no `plane.js`). Implement per spec "Flight model". Green. Commit `feat(plane): pure Super Cub flight model (#1430)`.

### Task 2: runway, touchdown, keys, sizes, J row

**Files:** `plane.js`, `tests/plane.test.mjs`, `landmarks.js`, `tests/landmarks.test.mjs`.
```js
export function runwayFrame(x, z): { along, cross, len };
export function onStrip(x, z, cfg = PLANE): boolean;
export function inRunwayKeep(x, z, pad = 0): boolean;   // strip + 5 m, and 12 m around STAND
export function touchdown(s, strip, cfg = PLANE): 'landed' | 'hard' | 'crash';
export function planeHits(boxes, x, z, y, cfg = PLANE): boolean;   // skips o.bridge, o.off
export const PLANE_BLOCKED; export function planeKeyAction(code): 'leave' | 'reset' | 'block' | 'pass';
export const CUB = { span: 10.7, len: 6.9, wingY: 1.95, mainX: 0, mainY: 1.2, mainR: 0.4, tailX: -4.8, tailY: 0.28, tailR: 0.1, propX: 2.1, propR: 0.95 };
```
- [ ] Tests: `onStrip` at `a`, `b`, midpoint true; 50 m past `b` and 30 m off-centre false; `touchdown` vy −1.5 → landed, −3.5 → hard, −6 → crash, roll 0.4 → crash, off strip → crash; `inRunwayKeep(STAND.x, STAND.z)` true, 60 m off false; `planeHits` inside a box below its top true, above false; `planeKeyAction`: KeyE leave, KeyR reset, KeyF/KeyC/KeyO/KeyI block, KeyT pass; `atan((CUB.mainY − CUB.tailY) / (CUB.mainX − CUB.tailX))` (fuselage datum height over the main and tail wheels) within 0.01 of `PLANE.groundPitch`. Landmarks: the airfield row now deep-equals `{ n, g, x: -1219.4, z: 4633.6, j: [-1102.4, 4673.3], look: [-1112.0, 4676.0] }` (update `tests/landmarks.test.mjs:308`).
- [ ] Run: fail. Implement; add `jump`/`look` at `landmarks.js:36`. Green. Commit `feat(plane): runway, touchdown rules and key map (#1430)`.

### Task 3: controls, strings, HUD markup

**Files:** `controls.js`, `tests/controls.test.mjs`, `strings.js` (+ parity test), `index.html`.
- [ ] Tests: `CONTEXTS` includes `'plane'`; `entriesFor('plane')` has throttle (W S ↑ ↓, core), bank (A D ← →, core), pullUp Space, pushDown Shift, leavePlane E+Z (core, touch menu), reset R; `conflicts()` empty; de/en parity covers `planePrompt`, `planeIn`, `planeGround`, `planeLanded`, `planeHard`, `planeCrash`, `planeStall`, `planeEdge`, `planeAlt(agl, pct)`, `notCountedPlane`, `barThrottle`, `barBank`, `barPullUp`, `barPushDown`.
- [ ] Run: fail. Add the context, strings (de e.g. "E: ins Flugzeug steigen", "Bruchlandung! Zurück zum Hangar", "↑ {agl} m · Gas {pct} %"), `<div id="altplate" class="plate" hidden>` after `#speedplate` (`index.html:698`) with a `.stall` red style. Green. Commit `feat(plane): plane controls, strings and altitude plate (#1430)`.

### Task 4: model, runway marks, boarding glue

**Files:** create `planemesh.js`; edit `game.js`.
**Interfaces:** `buildCub(): THREE.Group` (5 meshes, `userData.prop`), `buildRunwayMarks(terrainH): THREE.Group` (2 meshes); in game.js `PLANE_ON`, `PLANE = { on, st, car, cam, last, crashes, group }`, `planeNear()`, `boardPlane()`, `endPlane()`, `planeToStand()`.
- [ ] Write `tests/test_plane.py` test 1 first (helpers as `tests/test_heli.py:17`, world loaded): J → "flugplatz" → car within 12 m of `STAND`; `contextAction` gives `'board'`; KeyE → `__mm.plane().on`, `shown`, `drawCalls <= 5`; car position unchanged. Run it in the foreground: fails (`__mm.plane` missing).
- [ ] Glue (grep each anchor first): imports; `PLANE_ON`; `inRunwayKeep(x, z, rad + 3)` in `free()` (`game.js:1337`); build cub + marks into `ERA.group` once; `planeNear` beside `depotNear` (`:7922`) with every exclusion of the spec; `'board'` in `contextAction`/foot `boardPrompt` (`:5192`) and `runContextKey`; `planePrompt` in `stepEnter`; `boardPlane` (car pose, `endFoot`, `R.planed`), `endPlane` in `resetCar` (`:4900`) and `toggleEra` (`:8688`); `pressZ` and keydown `PLANE.on` branch via `planeKeyAction` after the TRAIN clause (`:4572`); hooks `__mm.plane()`. Green. Commit `feat(plane): Super Cub model, runway marks and boarding (#1430)`.

### Task 5: flying, landing, HUD, runs, Playwright, CHANGELOG

**Files:** `game.js`, `tests/test_plane.py`, `tests/test_jump.py`, `CHANGELOG.md`.
- [ ] Add to `tests/test_plane.py`: planeSim taxi + `planeSim(20, ['KeyW'])` → `ground` false, `agl > 5`, `#altplate` visible; `planePose` 2 m over the strip vy −1.5 → `last == 'landed'`; 100 m off → `last == 'crash'`, `crashes` +1, within 2 m of stand, `on`; stopped, KeyE → off, car at its parked pose; in a trial run board → `raceFlags().planed`; Ctrl+Y → `shown` false, `near` null; no page errors. Update `tests/test_jump.py:541` to expect the car within 12 m of the stand. Run: fails.
- [ ] Glue: `stepPlaneMode(dt)` in the main loop after `FLY.on` (`:9153`): `planeInput`, `boundsTurn`, `stepPlane`, `touchdown` on contact, `planeHits` on `gridQuery(OBB_GRID, …)`, crash → `SFX.crash()` + `planeToStand()`; mesh pose, prop spin; `planeCamera` via `heliChaseFrom/heliChaseStep` (`:6177`); `controlContext` → `'plane'`; `#altplate` from `heliAltitude` in `hud`; `engineInput` `off`/`fly`/`load`; `R.planed` in `startRace`, both `clean` tests, `penalties`, `raceFlags` (`:6320`, `:6464`, `:6466`, `:6490`, `:5722`); `&& !PLANE.on` at the checkpoint, hunt and tour gates (`:6328`, `:6329`, `:6434`); hooks `planeSim`, `planePose`.
- [ ] CHANGELOG `[Unreleased]` → `### Added`: ``- `<ts>` Auf dem **Flugplatz Schupfart** wartet ein kleines **Flugzeug**: hinfahren, <kbd>E</kbd> drücken, mit <kbd>W</kbd> Gas geben, über die Graspiste abheben und wieder **landen**. Zu hart aufgesetzt? Dann steht es wieder vor dem Hangar.``
- [ ] Node tests green; commit `feat(plane): fly and land the Super Cub (#1430)`, push, then `python -m pytest tests/test_plane.py "tests/test_jump.py::test_flugplatz_schupfart_is_listed_and_jumpable" -x` in the foreground. Expected: pass, no page errors.
