# Video studio flight and train steps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Script steps that board and fly the Super Cub, the Venom and the helicopter, and ride the steam loco, by injecting inputs at the existing seams (#2080).

**Architecture:** New pure `studiofly.js` (controllers, tested closed-loop against the real `stepPlane`/`stepHeli`/`stepTrain`). `studio.js` (from #2074) gains step types and the contexts `plane`, `heli`, `train`. `game.js` adds three input seams, the `board`/`land`/`exit` actions and the world snapshot.

**Tech Stack:** Vanilla ES modules, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-14-video-studio-flight-steps-design.md`

## Global Constraints

- **Depends on #2074.** Before Task 1: `studio.js` and `tests/studio.test.mjs` must exist on `main` (PR #2091). If they do not, stop and say so; do not recreate them.
- Buildless, no new dependency, no `package.json` change. `studiofly.js` imports only `plane.js`, `heli.js`, `train.js`, `jet.js`. No DOM, no three.js, no wall clock.
- Controllers return inputs only. They never set craft state. Step time comes only from `dt`.
- Unknown fields and step types stay errors (#2074's rule). Camera cuts are #2081: not built.
- Strings in `strings.js` `en` and `de`, Swiss spelling ("ss").
- Line numbers in the spec are from `7115fedf`; re-grep before editing.
- Tuning the controller gains until the closed-loop tests pass is the job. Changing a test's thresholds is not.
- Playwright: only `tests/test_studio_flight.py`, foreground, never `run_in_background`; GPU browser via `PW_CDP_ENDPOINT`; heavy runs under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`. Commit and push the branch before running it.

## Review Focus

- The seams return null unless a scene plays *and* the step wants that craft, so the keyboard is untouched otherwise.
- Every end path (done, abort, error, crash) leaves the craft with the keyboard in charge and runs #2074's cleanup.
- `rideTo` preflight rejects an unreachable target before the scene starts.

---

### Task 1: Plane controller

**Files:** `studiofly.js`, `tests/studiofly.test.mjs`

**Interfaces:**

```js
import { stepPlane, planeStart, PLANE, STAND, RUNWAY, touchdown, onStrip } from './plane.js';
import { JET, JET_STAND } from './jet.js';
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// st: plane state; wp: { x, z, agl }; ground: ground height at st; cfg: PLANE or JET; mem: {} (start with {})
export function planeSteer(st, wp, ground, cfg, mem = {});   // -> { input: { throttle, bank, pitch }, mem, arrived: bool(r given in wp.r) }
export function planeLand(st, ground, cfg, mem = {});         // -> { input, mem, done }  approach, flare, brake on the RUNWAY strip
```

- [ ] **Step 1: Write failing closed-loop tests** in `tests/studiofly.test.mjs`:

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { planeStart, stepPlane, PLANE, STAND, touchdown, onStrip } from '../plane.js';
import { JET, JET_STAND } from '../jet.js';
import { planeSteer, planeLand, wrap } from '../studiofly.js';
const GROUND = 400;  // flat ground for the loop; the real game passes planeGround(x, z)
function fly(cfg, stand, wps, maxSecs = 240) {
  let st = planeStart(stand, GROUND, cfg), mem = {}, i = 0, t = 0, maxRoll = 0, maxVy = 0, minV = 1e9, stalledSecs = 0, prevTh = st.th, maxYaw = 0;
  const dt = 1 / 60;
  while (t < maxSecs && i < wps.length) {
    const r = planeSteer(st, wps[i], GROUND, cfg, mem); mem = r.mem;
    st = stepPlane(st, r.input, dt, GROUND, cfg); t += dt;
    if (!st.ground) { maxRoll = Math.max(maxRoll, Math.abs(st.roll)); maxVy = Math.max(maxVy, Math.abs(st.vy)); minV = Math.min(minV, st.v); stalledSecs = st.stalled ? stalledSecs + dt : 0; maxYaw = Math.max(maxYaw, Math.abs(wrap(st.th - prevTh)) / dt); }
    prevTh = st.th; if (r.arrived) i++;
  }
  return { st, t, i, maxRoll, maxVy, minV, stalledSecs, maxYaw };
}
const ahead = (stand, d, agl = 150, r = 60) => ({ x: stand.x + Math.cos(stand.th) * d, z: stand.z + Math.sin(stand.th) * d, agl, r });
test('planeSteer_cub_takesOffAndArrives', () => { const o = fly(PLANE, STAND, [ahead(STAND, 2000)]);
  assert.equal(o.i, 1, 'arrived'); assert.ok(o.maxRoll <= 0.35, `roll ${o.maxRoll}`); assert.ok(o.maxVy <= 8, `vy ${o.maxVy}`); assert.equal(o.stalledSecs, 0); assert.ok(o.minV >= PLANE.vStall + 3, `v ${o.minV}`); });
test('planeSteer_venom_takesOffAndArrives', () => { const o = fly(JET, JET_STAND, [ahead(JET_STAND, 5000, 200, 100)]);
  assert.equal(o.i, 1); assert.ok(o.maxRoll <= 0.6); assert.equal(o.stalledSecs, 0); });
test('planeSteer_viaChainWithBigTurn_isGentle', () => { const a = ahead(STAND, 1500), b = { x: a.x + 800, z: a.z + 1200, agl: 180, r: 60 }, c = { x: a.x - 900, z: a.z + 400, agl: 120, r: 60 };
  const o = fly(PLANE, STAND, [a, b, c], 400); assert.equal(o.i, 3); assert.ok(o.maxYaw <= 0.6, `yaw rate ${o.maxYaw}`); assert.ok(o.maxRoll <= 0.35); });
test('planeLand_cubFrom600m_softOnStrip', () => { /* start airborne 600 m out on the final, 60 m up, 28 m/s; loop planeLand until done */
  const out = { x: STAND.x, z: STAND.z }; let st = { ...planeStart(STAND, GROUND, PLANE), y: GROUND + 60, v: 28, ground: false, throttle: 0.5, pitch: PLANE.trim }, mem = {}, done = false, last = null;
  for (let t = 0; t < 120 && !done; t += 1 / 60) { const r = planeLand(st, GROUND, PLANE, mem); mem = r.mem; const prev = st; st = stepPlane(st, r.input, 1 / 60, GROUND, PLANE);
    if (!prev.ground && st.ground) last = touchdown(st, onStrip(st.x, st.z, PLANE), PLANE); done = r.done; }
  assert.equal(last, 'soft'); assert.ok(st.v < 0.5); });
```

  (The landing test starts on the extended centreline of the strip: set `st.x/z/th` from `RUNWAY` and `runwayFrame` inside the test so that the plane is 600 m out, lined up. Write that setup explicitly; do not rely on `STAND`.)

- [ ] **Step 2:** `node --test tests/studiofly.test.mjs` → FAIL (module missing).
- [ ] **Step 3:** Implement `studiofly.js` as in the spec "Controllers": ground roll (throttle +1, pitch +1 from `vRotate + 2`, bank holds the strip heading `RUNWAY`), air heading (bank = clamp(1.5 × wrap(error), ±0.5), shorter way), climb rate (`clamp(0.15 × (agl target − agl), −4, 6)`, pitch input = clamp(0.3 × (wanted − vy), −1, 1)), speed hold (cruise `1.25 × cfg.vFull`, throttle +1 below, −1 above +4, else 0), stall guard (below `vStall + 3` → pitch ≤ 0, throttle +1). `arrived` when horizontal distance ≤ `wp.r`. `planeLand`: line-up from the strip frame, 4° path, throttle −1 at 15 m, flare at 3 m, brake on the ground, `done` when `ground && v < 0.5`.
- [ ] **Step 4:** Run → pass. If a bar is missed, tune the gains (A7). Do not change the bars.
- [ ] **Step 5: Commit** `feat(studio): plane flight controller with take-off, waypoints and landing (#2080)`.

### Task 2: Helicopter and train controllers

**Files:** `studiofly.js`, `tests/studiofly.test.mjs`

**Interfaces:**

```js
import { stepHeli, heliStart, HELI } from './heli.js';
import { stepTrain, buildTrackGraph, poseAt, TRAIN_CFG, nextSwitch } from './train.js';
export function heliSteer(st, wp, cfg = HELI, mem = {});      // wp: { x, z, agl, r } agl = metres over `ground`, passed as wp.ground -> { input: { fwd, yaw, lift, side: 0, nitro: 0 }, mem, arrived }
export function heliTurn(st, deg, secs, t, mem = {});          // sine-eased yaw profile -> { input, mem, done }
export function trainDrive(st, g, target, cfg = TRAIN_CFG);    // target: { edge, s } -> { input: { throttle, brake, nitro: false }, done, dist }
export function trainPlan(g, st, target, choices = [], maxSecs = 400, cfg = TRAIN_CFG);   // dry run -> { ok, secs, why }
```

- [ ] **Step 1: Failing tests** (closed loop, real physics):

```js
import { stepHeli, heliStart, HELI } from '../heli.js';
import { buildTrackGraph, stepTrain, TRAIN_CFG } from '../train.js';
import { heliSteer, heliTurn, trainDrive, trainPlan } from '../studiofly.js';
test('heliSteer_500mAway_hoversOnTarget', () => { const G = 400; let st = { ...heliStart(0, 0, G + 3, 0, G), assist: null }, mem = {}; const wp = { x: 500, z: 120, agl: 60, r: 8, ground: G };
  let maxX = 0, t = 0; for (; t < 180; t += 1 / 60) { const r = heliSteer(st, wp, HELI, mem); mem = r.mem; st = stepHeli(st, r.input, 1 / 60, G, G + HELI.clearance); maxX = Math.max(maxX, st.x); if (r.arrived && Math.hypot(st.v, st.u) < 1) break; }
  assert.ok(t < 180, 'settled'); assert.ok(Math.hypot(st.x - wp.x, st.z - wp.z) <= wp.r); assert.ok(Math.abs(st.y - (G + 60)) <= 2); assert.ok(maxX - wp.x <= 15, `overshoot ${maxX - wp.x}`); });
test('heliTurn_360in14s_endsOnHeading', () => { let st = { ...heliStart(0, 0, 460, 0.3, 400), assist: null }, mem = {}; let t = 0, r;
  do { r = heliTurn(st, 360, 14, t, mem); mem = r.mem; st = stepHeli(st, r.input, 1 / 60, 400, 403); t += 1 / 60; } while (!r.done && t < 20);
  assert.ok(Math.abs(Math.atan2(Math.sin(st.th - 0.3 - 2 * Math.PI), Math.cos(st.th - 0.3 - 2 * Math.PI))) < 0.1 || Math.abs(Math.sin(st.th - 0.3)) < 0.1); });
const STRAIGHT = buildTrackGraph([[[0, 0], [3000, 0]]]);
test('trainDrive_stopsWithin15mOfTarget', () => { let st = { edge: 0, s: 100, dir: 1, v: 0, choice: 0, atEnd: false }; const target = { edge: 0, s: 1600 }; let top = 0, t = 0, d;
  for (; t < 400; t += 1 / 60) { d = trainDrive(st, STRAIGHT, target); st = stepTrain(st, d.input, STRAIGHT, 1 / 60).state; top = Math.max(top, st.v); if (d.done) break; }
  assert.ok(d.done); assert.ok(Math.abs(st.s - 1600) <= 15, `s ${st.s}`); assert.ok(top <= TRAIN_CFG.top + 0.01); });
test('trainPlan_unreachable_saysWhy', () => { const st = { edge: 0, s: 100, dir: 1, v: 0, choice: 0, atEnd: false }; const r = trainPlan(STRAIGHT, st, { edge: 0, s: 50 }, [], 60); assert.equal(r.ok, false); assert.match(r.why, /behind|unreachable|timeout/); });
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement per the spec (`heliSteer` yaw 0.6 of full toward the target, `fwd` full beyond 80 m easing to 0 at `r`, `lift` proportional with 0.3 m dead band, early easing from 80 m; `heliTurn` sine-eased yaw like #2074's `lookAround`; `trainDrive` throttle while `v²/(2·brake) + 10 m` < rail distance, brake after, never nitro; `trainPlan` dry-runs `stepTrain`, applying `choices` at successive switches via `nextSwitch`). **Step 4:** Run → pass (tune gains, A7/A8, never the bars).
- [ ] **Step 5: Commit** `feat(studio): helicopter and train controllers (#2080)`.

### Task 3: Parse the new steps

**Files:** `studio.js`, `tests/studio.test.mjs`

Add the rows to `STEPS` (`board`, `flyTo`, `land`, `heliTo`, `rideTo`) and the contexts `plane`, `heli`, `train` with the transitions in the spec table. Extend `wait`, `lookAround`, `camera`, `exit` contexts as listed. `parseScript`'s `ctx` gains `planeViews` and `trainViews` (arrays of keys). `STEP_TYPES` grows to 15. `resolvePlaces` also fills `x`,`z` for `flyTo.to`, `heliTo.to`, `rideTo.to` and every `via` entry that has a `to` is NOT allowed (via is coordinates only).

- [ ] **Step 1: Failing tests** (append to `tests/studio.test.mjs`; the `CTX` gets `planeViews: ['chase','near','cockpit','drone','side']`, `trainViews: ['chase','cab','near','high','drone']`; update `STEP_TYPES_listsTen` to 15):

```js
const CTX2 = { ...CTX, planeViews: ['chase', 'near', 'cockpit', 'drone', 'side'], trainViews: ['chase', 'cab', 'near', 'high', 'drone'] };
const okc = (steps) => parseScript({ id: 'f', title: { de: 'D', en: 'E' }, steps }, CTX2);
const ON_FOOT = [S0, { type: 'exit' }];
test('parseScript_flightScene_ok', () => { const r = okc([...ON_FOOT, { type: 'board', craft: 'cub' }, { type: 'flyTo', x: 100, z: 100, agl: 150 }, { type: 'camera', view: 'drone' }, { type: 'wait', secs: 2 }, { type: 'land' }, { type: 'exit' }]); assert.deepEqual(r.errors, undefined); assert.equal(r.ok, true); });
test('parseScript_heliScene_ok', () => { assert.equal(okc([S0, { type: 'board', craft: 'heli' }, { type: 'heliTo', x: 10, z: 10, agl: 40 }, { type: 'lookAround', deg: 180, secs: 8 }, { type: 'land' }]).ok, true); });
test('parseScript_trainScene_ok', () => { assert.equal(okc([...ON_FOOT, { type: 'board', craft: 'train' }, { type: 'rideTo', x: 500, z: 0, choices: [0, 1] }, { type: 'camera', view: 'cab' }, { type: 'exit' }]).ok, true); });
const BADF = [
  [[S0, { type: 'flyTo', x: 1, z: 1 }], /step 1 \(flyTo\): needs a plane/], [[...ON_FOOT, { type: 'board', craft: 'heli' }], /step 2 \(board\): heli boards from the car/],
  [[S0, { type: 'board', craft: 'cub' }], /step 1 \(board\): cub boards on foot/], [[...ON_FOOT, { type: 'board', craft: 'cub' }, { type: 'flyTo', x: 1, z: 1, agl: 700 }], /agl/],
  [[...ON_FOOT, { type: 'board', craft: 'cub' }, { type: 'flyTo', x: 1, z: 1, via: Array(9).fill({ x: 1, z: 1 }) }], /via/], [[...ON_FOOT, { type: 'board', craft: 'cub' }, { type: 'flyTo', x: 1, z: 1, via: [{ to: 'X' }] }], /via/],
  [[S0, { type: 'board', craft: 'heli' }, { type: 'camera', view: 'drone' }], /step 2 \(camera\): needs the car or a plane or a train/], [[...ON_FOOT, { type: 'board', craft: 'train' }, { type: 'camera', view: 'crane' }], /view/],
  [[...ON_FOOT, { type: 'board', craft: 'train' }, { type: 'rideTo', x: 1, z: 1, choices: Array(17).fill(0) }], /choices/], [[...ON_FOOT, { type: 'board', craft: 'train' }, { type: 'rideTo', x: 1, z: 1, choices: [2] }], /choices/],
  [[...ON_FOOT, { type: 'board', craft: 'venom' }, { type: 'exit' }], /step 3 \(exit\): needs the car or on foot after a landing|exit/], [[S0, { type: 'board', craft: 'tank' }], /craft/],
];
test('parseScript_flightInvalid_namedError', () => { for (const [steps, re] of BADF) { const r = okc(steps); assert.equal(r.ok, false); assert.ok(r.errors.some((e) => re.test(e)), `${re} in ${r.errors}`); } });
test('resolvePlaces_flightTargets_filled', () => { const s = okc([...ON_FOOT, { type: 'board', craft: 'train' }, { type: 'rideTo', to: 'Bahnhof Sisseln' }]).script; const r = resolvePlaces(s, E); assert.equal(r.ok, true); assert.deepEqual([r.script.steps[3].x, r.script.steps[3].z], [1940.5, 539]); });
```

- [ ] **Step 2:** `node --test tests/studio.test.mjs` → new tests FAIL. **Step 3:** Implement the `STEPS` rows and the context walk. The parser still collects all errors. **Step 4:** Run the whole file → pass (the #2074 tests unchanged).
- [ ] **Step 5: Commit** `feat(studio): parse board, flyTo, land, heliTo and rideTo steps (#2080)`.

### Task 4: Step machine for the new steps

**Files:** `studio.js`, `tests/studio.test.mjs`

The world snapshot (#2074's `W`) gains `craft`: `{ kind: 'cub'|'venom'|'heli'|'train'|null, st, ground, last, near, view }`, where `st` is the craft state, `ground` the ground height under it, `last` is `PLANE.last`, `near` is whether boarding reach is met, and `view` is the current view key. `studioNext` returns a new field `craftIn`: `{ plane: input|null, heli: input|null, train: input|null }`, and new actions `board {craft}`, `land` (heli only), `exit` (from craft). It calls `planeSteer` / `planeLand` / `heliSteer` / `heliTurn` / `trainDrive` from `studiofly.js`. Per-step memory goes in `run.my`.

Rules: `board` on foot walks to the craft position (`world.craft.at`) with #2074's walker inputs, sends the `board` action when `near`, done when `world.craft.kind` equals the wanted one. `flyTo` flies the `via` list first, then the target, and ends `arrived`. The step errors (`error: flyTo crashed`, `flyTo stalled` after 3 s of `stalled`, `heliTo stuck` after 20 s without 5 m of progress, `rideTo blocked`) are as in the spec. A `wait` in a craft sends neutral inputs (`planeSteer` towards a point ahead for the plane, all zero for the heli, `brake` for the train).

- [ ] **Step 1: Failing tests** with a fake world (`WF(o)` builds a world with `craft`): `studioNext_board_cubWalksThenBoards`, `studioNext_flyTo_emitsPlaneInputOnly`, `studioNext_flyTo_viaFlownInOrder`, `studioNext_flyTo_crashErrors`, `studioNext_flyTo_stallErrors`, `studioNext_land_planeDoneOnSoftStop`, `studioNext_heliTo_hoverDone`, `studioNext_heliTo_stuckErrors`, `studioNext_rideTo_brakesAtTarget`, `studioNext_rideTo_blockedErrors`, `studioNext_exit_fromTrainWaitsForStop`, `studioNext_timeout_inFlight`. Each asserts the action list, which of `craftIn.plane|heli|train` is set (only the active craft's), and the end `phase`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** `node --test tests/*.test.mjs` → all pass.
- [ ] **Step 5: Commit** `feat(studio): step machine for flying and riding steps (#2080)`.

### Task 5: Wire it into game.js

**Files:** `game.js`, `strings.js`

- [ ] **Step 1:** Re-grep: `planeInput(keys, touch)` in `stepPlaneMode`, `heliInput(keys, touch)` in `stepFly`, `trainInput(keys)` in `stepTrainMode`, `studioFootInput`/`autoInputs` (from #2074).
- [ ] **Step 2:** Add the seams: `studioPlaneInput()`, `studioHeliInput()`, `studioTrainInput()` (null unless a scene plays and the run's last `studioNext` returned that craft's input), and use them as `studioX() || normal(...)` at the three call sites. The `boundsTurn` override stays applied on top in `stepPlaneMode`.
- [ ] **Step 3:** Extend the world snapshot with `craft` (plane: `PLANE.st`, `planeGround`, `PLANE.last`, `planeNear()`/`jetNear()`; heli: `FLY` as `stepFly` builds it, `WV.heliGroundAt`; train: `TRAIN.st`, `TRAIN.graph`; the craft position for walking: `PLANE_STAND`, `FLYERS.venom.board`, `poseAt(TRAIN.graph, TRAIN.st)`, and `nearLoco()`).
- [ ] **Step 4:** Extend the action executor: `board` → `boardPlane('cub'|'venom')`, `boardTrain()`, or `takeOff()` (heli, from the car); `exit` → `leaveTrain()` / `leavePlane()`; `land` for the heli → place on the ground via `heliStart`'s ground and `land()`; `camera` → `studioCamera(view)` extended to set `PLANE.view` (index in `PLANE_VIEWS`) and `TRAIN.cam`. Refuse Venom steps when `ERA.on`.
- [ ] **Step 5:** Preflight in the load path next to `resolvePlaces`: for each `rideTo`, `nearestOnGraph` ≤ 60 m and `trainPlan(...).ok`; the failing step's message goes to the toast and to `__mm.studio.load`'s errors. Strings `studioNoRail`, `studioNoReach` (en + de).
- [ ] **Step 6:** `__mm.studio` exposes the craft inputs of the last frame (`craftIn`) for tests. Run `node --test tests/*.test.mjs` → pass; page loads with an empty console under `python3 -m http.server`.
- [ ] **Step 7: Commit** `feat(studio): fly and ride steps wired into the game (#2080)`.

### Task 6: Example scene and Playwright

**Files:** `scenes/schupfart-rundflug.json`, `scenes/index.json`, `tests/test_studio_flight.py`

- [ ] **Step 1:** Write `scenes/schupfart-rundflug.json`: `start` at "Flugplatz Schupfart" on foot (`x`,`z` near the stand, `vehicle` default), `record on`, `board cub`, `flyTo` a point about 1.5 km along the strip's heading at agl 150, a `via` turn, `camera drone`, `wait 2`, `land`, `exit`, `record off`. Add it to `scenes/index.json` (created by #2074). German and English titles. It must parse with the real view lists (add the check to `tests/studio.test.mjs`: the shipped scenes all parse).
- [ ] **Step 2:** Commit and push the branch **before** Playwright.
- [ ] **Step 3:** `tests/test_studio_flight.py` (stepped mode, foreground): load the scene in Preview via `__mm.studio`, tick until `PLANE.on`, assert the Cub leaves the runway (`__mm.plane().ground === false`), press `C` and assert the view changed and `__mm.studio` still runs, then `__mm.studio.sim` to the end and assert `last === 'done'`.
- [ ] **Step 4:** Run it under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0` with `PW_CDP_ENDPOINT` set. Expected: pass, empty console.
- [ ] **Step 5: Commit** `feat(studio): example flight scene and its browser test (#2080)`.

### Task 7: Changelog and docs

**Files:** `CHANGELOG.md`, `README.md` (only if #2074 added a Video studio section there)

- [ ] **Step 1:** `TZ=Europe/Zurich date '+%F %H:%M'`; add one entry under `[Unreleased]`, newest first: ``- `<stamp>` Video studio scenes can now **fly** the Cub, the Venom and the helicopter and **ride the train** by themselves; <kbd>C</kbd> still changes the view.`` Never regenerate with `git cliff -o`.
- [ ] **Step 2:** If #2074 documented the step list, add the five new steps there.
- [ ] **Step 3: Commit** `docs(studio): changelog for the flight and train steps (#2080)`.
