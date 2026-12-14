# Video studio script player Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A "Video studio" in the pause menu plays a JSON scene step by step (start, drive by autopilot, camera, wait, exit/enter, walk, hover, look around, record on/off) and records it with the game sound; camera keys stay live, Esc aborts (#2074).

**Architecture:** New pure module `studio.js` (parse/validate, place resolution, key rule, step machine `studioNext`). `game.js` wires it in: one frame hook, the car seam in `autoInputs`, the foot seam in `stepOnFoot`, an action executor, the dialog, `__mm.studio`. Scenes in `scenes/` with `scenes/index.json`.

**Tech Stack:** Vanilla ES modules, three.js (unchanged), `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-14-video-studio-script-player-design.md`

## Global Constraints

- Buildless, no new dependency, no `package.json` change. `studio.js` imports nothing from `game.js`, no DOM, no three.js.
- Step time comes only from `dt` (works under `__mm.stepped`). No wall clock in `studio.js`.
- Only the `start` step teleports. Flying/train steps (#2080) and camera cuts (#2081) are NOT built; unknown fields/types are errors.
- Strings in `strings.js` `en` and `de`, Swiss spelling ("ss"). Toasts via `tr()`.
- Line numbers below are from `dd41157b`; re-grep before editing.
- Playwright: only `tests/test_studio.py`, foreground, GPU browser via `PW_CDP_ENDPOINT`; heavy runs under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`.
- Commit and push the branch before running Playwright.

## Review Focus

- Camera keys (`KeyC`, `KeyB`) must pass through and must not stop the autopilot; every other key is swallowed while a scene plays; Esc aborts.
- Every exit path (done, abort, error, timeout) stops a recording the studio started, restores the HUD class state, hides `#studiostop`, and calls `stopAuto('reset')`.
- A stuck or failed step must end the scene (timeouts), never hang.

---

### Task 1: Parse and validate scripts

**Files:** create `studio.js`, `tests/studio.test.mjs`

**Interfaces:**

```js
export const STEP_TYPES = ['start', 'driveTo', 'camera', 'wait', 'lookAround', 'exit', 'enter', 'walkTo', 'hover', 'record'];
export const STUDIO_LIMITS = { steps: 200, coord: 20000, wait: 120, agl: 100, timeout: [1, 600], lookDeg: 720, lookSecs: [1, 120], maxDegPerSec: 80, radius: [0.5, 10] };
// STEPS[type] = { fields: {name: kind}, required: [...], from: ['car'|'foot'|'hover'...], to: ctx => ctx, timeout: secs|null }
export const STEPS;
// input: object or JSON string; ctx: { views: string[], vehicles: string[] }
export function parseScript(input, ctx); // -> { ok: true, script } | { ok: false, errors: string[] }
```

Errors are strings that start with `step <i> (<type>): ` for step errors (with i counting from 0) or `script: ` for top-level errors. Context: it starts as `none`, `start` → `car`, `exit` → `foot`, `enter` → `car`, `hover` agl>0 → `hover`, agl 0 → `foot`.

- [ ] **Step 1: Write failing tests** in `tests/studio.test.mjs`:

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { parseScript, STEP_TYPES } from '../studio.js';
const CTX = { views: ['chase', 'near', 'cockpit', 'bumper', 'drone', 'side'], vehicles: ['compact'] };
const ok = (steps) => ({ id: 'demo', title: { de: 'D', en: 'E' }, steps });
const S0 = { type: 'start', x: 0, z: 0 };
test('parseScript_validMinimal_ok', () => { const r = parseScript(ok([S0, { type: 'wait', secs: 1 }]), CTX); assert.equal(r.ok, true); assert.equal(r.script.steps.length, 2); });
test('parseScript_badJson_error', () => assert.match(parseScript('{', CTX).errors[0], /^script: /));
test('parseScript_unknownType_error', () => assert.match(parseScript(ok([S0, { type: 'fly' }]), CTX).errors[0], /step 1 \(fly\): unknown step type/));
test('parseScript_unknownField_error', () => assert.match(parseScript(ok([S0, { type: 'wait', secs: 1, sec: 2 }]), CTX).errors[0], /step 1 \(wait\): unknown field "sec"/));
test('parseScript_unknownTopField_error', () => assert.match(parseScript({ ...ok([S0]), time: '18:00' }, CTX).errors[0], /script: unknown field "time"/));
const X = { type: 'exit' };
const BAD = [   // [steps or whole script, error regex]
  [[S0, X, { type: 'wait', secs: 121 }], /step 2 \(wait\): secs/], [[S0, X, { type: 'hover', agl: -1 }], /agl/], [[S0, { type: 'wait', secs: 1, timeout: 0 }], /timeout/],
  [[S0, X, { type: 'lookAround', deg: 360, secs: 2 }], /too fast/], [[{ type: 'wait', secs: 1 }, S0], /step 0 \(wait\): needs a start step first/],
  [[{ type: 'start' }], /step 0 \(start\): needs at or x,z/], [[{ type: 'start', at: 'A', x: 0, z: 0 }], /at or x,z/],
  [[S0, { type: 'camera', view: 'crane' }], /view/], [[{ ...S0, vehicle: 'tank' }], /vehicle/],
  [[S0, { type: 'walkTo', x: 1, z: 1 }], /step 1 \(walkTo\): needs on foot/], [[S0, X, X], /step 2 \(exit\): needs the car/],
  [[S0, X, { type: 'hover', agl: 3 }, { type: 'enter' }], /step 3 \(enter\): needs on foot/], [[S0, X, { type: 'camera', view: 'drone' }], /step 2 \(camera\): needs the car/],
  [{ ...ok([S0]), id: 'Bad Id' }, /script: id/], [{ ...ok([S0]), title: { de: 'D' } }, /script: title/],
];
test('parseScript_invalid_namedError', () => { for (const [x, re] of BAD) { const r = parseScript(Array.isArray(x) ? ok(x) : x, CTX); assert.equal(r.ok, false); assert.ok(r.errors.some((e) => re.test(e)), `${re} in ${r.errors}`); } });
test('parseScript_tooManySteps_error', () => assert.equal(parseScript(ok([S0, ...Array(200).fill({ type: 'wait', secs: 0 })]), CTX).ok, false));
test('STEP_TYPES_listsTen', () => assert.equal(STEP_TYPES.length, 10));
```

- [ ] **Step 2:** `node --test tests/studio.test.mjs` → FAIL (module missing).
- [ ] **Step 3:** Implement `parseScript` with the `STEPS` table (fields and ranges as in the spec table). It collects all errors, and the context walk continues after an error.
- [ ] **Step 4:** `node --test tests/studio.test.mjs` → all pass.
- [ ] **Step 5: Commit** `feat(studio): parse and validate video studio scripts (#2074)`.

### Task 2: Place names and the key rule

**Files:** `studio.js`, `tests/studio.test.mjs`

```js
// entries: [{ n, x, z, j? }]; fills x, z from j || [x, z] for every `at` / `to`, n kept for the toast
export function resolvePlaces(script, entries, driveEntries = entries); // -> { ok, script, errors }
export const STUDIO_LIVE_KEYS = ['KeyC', 'KeyB'];
export function studioKeyAction(code); // 'abort' | 'pass' | 'swallow'
```

- [ ] **Step 1: Failing tests:**

```js
import { resolvePlaces, studioKeyAction } from '../studio.js';
const E = [{ n: 'Bahnhof Sisseln', x: 1940.5, z: 539 }, { n: 'Plattform Sisslerfeld', x: 304.8, z: 427.1, j: [330, 418.6] }];
test('resolvePlaces_names_filled', () => { const s = parseScript(ok([{ type: 'start', at: 'Bahnhof Sisseln' }, { type: 'driveTo', to: 'Plattform Sisslerfeld' }]), CTX).script, r = resolvePlaces(s, E);
  assert.equal(r.ok, true); assert.deepEqual([r.script.steps[0].x, r.script.steps[0].z], [1940.5, 539]); assert.deepEqual([r.script.steps[1].x, r.script.steps[1].z], [330, 418.6]); });
test('resolvePlaces_unknown_errorNamesStep', () => { const s = parseScript(ok([{ type: 'start', at: 'Nowhere' }]), CTX).script; assert.match(resolvePlaces(s, E).errors[0], /step 0 \(start\): no place "Nowhere"/); });
test('resolvePlaces_doesNotMutateInput', () => { const s = parseScript(ok([{ type: 'start', at: 'Bahnhof Sisseln' }]), CTX).script; resolvePlaces(s, E); assert.equal(s.steps[0].x, undefined); });
test('studioKeyAction_rules', () => { assert.equal(studioKeyAction('Escape'), 'abort'); assert.equal(studioKeyAction('KeyC'), 'pass'); assert.equal(studioKeyAction('KeyB'), 'pass');
  for (const k of ['KeyW', 'Space', 'KeyO', 'KeyJ', 'KeyZ', 'KeyF', 'Backquote', 'KeyP']) assert.equal(studioKeyAction(k), 'swallow'); });
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → pass.
- [ ] **Step 5: Commit** `feat(studio): resolve scene place names and the playback key rule (#2074)`.

### Task 3: Step machine, car-side steps

**Files:** `studio.js`, `tests/studio.test.mjs`

```js
export function newRun(script, { record }); // { steps, i: 0, t: 0, total: 0, record, phase: 'run', error: null, log: [], my: {} }
// world: { inCar, onFoot, hover, speed, x, z, th, agl, auto: { on, last }, car: { x, z } | null, reach }
export function studioNext(run, world, dt);
// -> { run, actions: [{ type: 'place'|'camera'|'auto'|'exit'|'enter'|'hover'|'record', ... }], car: inputs|null, foot: inputs|null }
export const HOLD = { gas: 0, brake: 1, steer: 0, blinker: null };
```

Rules: entry actions are sent in the first frame of a step (`run.t === 0`). When a step finishes, `log.push({ i, type, t, end: 'done' })`, `i++`, `t = 0`, and the next step starts in the next frame. After the last step, `phase: 'done'`. `t > timeout` → `phase: 'error'`, `error: '<type> timeout'`. Car inputs are `HOLD` in the car unless the step is `driveTo`, in which case `car: null` and the autopilot drives. `record` actions are dropped when `run.record` is false.

- [ ] **Step 1: Failing tests:**

```js
import { newRun, studioNext, HOLD } from '../studio.js';
const W = (o = {}) => ({ inCar: true, onFoot: false, hover: false, speed: 0, x: 0, z: 0, th: 0, agl: 0, auto: { on: false, last: null }, car: null, reach: 2.5, ...o });
const run = (steps, record = true) => newRun(parseScript(ok(steps), CTX).script, { record });
test('studioNext_start_emitsPlaceThenAdvances', () => { let r = run([{ ...S0, camera: 'drone' }]); let o = studioNext(r, W(), 1 / 60);
  assert.deepEqual(o.actions.map(a => a.type), ['place']); assert.equal(o.actions[0].camera, 'drone'); o = studioNext(o.run, W(), 1 / 60); assert.equal(o.run.phase, 'done'); });
test('studioNext_wait_holdsBrakeUntilSecs', () => { let r = run([S0, { type: 'wait', secs: 1 }]); r = studioNext(r, W(), 0.1).run; r = studioNext(r, W(), 0.1).run;
  let o; for (let k = 0; k < 9; k++) { o = studioNext(r, W(), 0.1); r = o.run; assert.deepEqual(o.car, HOLD); } assert.equal(r.i, 1); o = studioNext(r, W(), 0.11); assert.equal(o.run.phase, 'done'); });
test('studioNext_record_droppedInPreview', () => { let r = studioNext(run([S0, { type: 'record', on: true }], false), W(), 0.1).run; r = studioNext(r, W(), 0.1).run; assert.deepEqual(studioNext(r, W(), 0.1).actions, []); });
test('studioNext_driveTo_arrivedDone', () => { let r = studioNext(run([S0, { type: 'driveTo', x: 5, z: 5 }]), W(), 0.1).run; r = studioNext(r, W(), 0.1).run;
  let o = studioNext(r, W(), 0.1); assert.equal(o.actions[0].type, 'auto'); assert.equal(o.car, null);
  o = studioNext(o.run, W({ auto: { on: true, last: null } }), 0.1); assert.equal(o.run.i, 1);
  o = studioNext(o.run, W({ auto: { on: false, last: 'arrived' } }), 0.1); assert.equal(o.run.phase, 'done'); });
test('studioNext_driveTo_stuckError', () => { let r = studioNext(run([S0, { type: 'driveTo', x: 5, z: 5 }]), W(), 0.1).run; r = studioNext(r, W(), 0.1).run; r = studioNext(r, W(), 0.1).run;
  const o = studioNext(r, W({ auto: { on: false, last: 'stuck' } }), 0.1); assert.equal(o.run.phase, 'error'); assert.match(o.run.error, /driveTo stuck/); });
test('studioNext_timeout_error', () => { let r = studioNext(run([S0, { type: 'driveTo', x: 5, z: 5, timeout: 1 }]), W(), 0.1).run; r = studioNext(r, W(), 0.1).run;
  for (let k = 0; k < 12; k++) r = studioNext(r, W({ auto: { on: true, last: null } }), 0.1).run; assert.equal(r.phase, 'error'); assert.match(r.error, /driveTo timeout/); });
test('studioNext_exit_waitsForStop', () => { let r = studioNext(run([S0, { type: 'exit' }]), W(), 0.1).run; r = studioNext(r, W(), 0.1).run;
  let o = studioNext(r, W({ speed: 3 }), 0.1); assert.deepEqual(o.actions, []); assert.deepEqual(o.car, HOLD);
  o = studioNext(o.run, W({ speed: 0.2 }), 0.1); assert.deepEqual(o.actions, [{ type: 'exit' }]);
  o = studioNext(o.run, W({ inCar: false, onFoot: true }), 0.1); assert.equal(o.run.phase, 'done'); });
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement `newRun`, `studioNext` dispatch through `STEPS[type].next(my, world, step, t)`, plus `start`, `wait`, `camera`, `record`, `driveTo`, `exit`. `exit` sends its action again every 1 s while still in the car, because `getOut` can refuse. **Step 4:** Run → pass.
- [ ] **Step 5: Commit** `feat(studio): step machine with start, wait, camera, record, driveTo, exit (#2074)`.

### Task 4: Step machine, foot-side steps

**Files:** `studio.js`, `tests/studio.test.mjs`

```js
export function lookRate(deg, secs, t);   // rad/s, sine-eased: (deg*PI/180) * PI/(2*secs) * sin(PI*t/secs), 0 outside [0, secs]
```

`studio.js` imports `WALKER` from `./foot.js` (pure). Foot inputs are `{ fwd, side: 0, turn, lift, nitro: 0 }`; heading error = wrap(atan2(dz, dx) − th), turn > 0 raises th. `walkTo`: turn = clamp(2*headingError, -1, 1), fwd = headingError < 60° ? clamp(dist/3, 0.2, 1) : 0, done at dist ≤ r. `hover` agl>0: action `{type:'hover', on:true}` once if `!world.hover`, lift = sign(err)*max(0.15, min(1, |err|/1.5)), done at |err| ≤ 0.1 (then lift 0). agl 0: lift −1 until `world.agl ≤ 0.05`, then action `{type:'hover', on:false}`, done when `!world.hover`. `lookAround`: turn = lookRate(...)/WALKER.turnRate. `enter`: walk to `world.car` like `walkTo` with r = `world.reach − 0.3`, then action `{type:'enter'}` (resent every 1 s), done when `world.inCar`.

- [ ] **Step 1: Failing tests:**

```js
import { lookRate } from '../studio.js';
const F = (o = {}) => W({ inCar: false, onFoot: true, ...o });
const into = (steps, k, w = F()) => { let r = run(steps), n = 0; while (r.i < k && n++ < 50) r = studioNext(r, r.i === 0 ? W() : w, 0.05).run; return r; };   // advance to step k
test('studioNext_walkTo_steersAndArrives', () => { let r = into([S0, { type: 'exit' }, { type: 'walkTo', x: 10, z: 0 }], 2);
  let o = studioNext(r, F({ x: 0, z: 0, th: 0 }), 0.05); assert.ok(o.foot.fwd > 0.5); assert.ok(Math.abs(o.foot.turn) < 0.01);
  o = studioNext(o.run, F({ x: 0, z: 0, th: Math.PI / 2 }), 0.05); assert.equal(o.foot.fwd, 0); assert.ok(o.foot.turn < 0);
  o = studioNext(o.run, F({ x: 9, z: 0 }), 0.05); assert.equal(o.run.phase, 'done'); });
test('studioNext_hoverUp_easesAndStops', () => { let r = into([S0, { type: 'exit' }, { type: 'hover', agl: 6 }], 2);
  let o = studioNext(r, F({ agl: 0 }), 0.05); assert.deepEqual(o.actions, [{ type: 'hover', on: true }]);
  o = studioNext(o.run, F({ hover: true, agl: 1 }), 0.05); assert.equal(o.foot.lift, 1);
  o = studioNext(o.run, F({ hover: true, agl: 5.8 }), 0.05); assert.ok(o.foot.lift >= 0.15 && o.foot.lift < 0.2);
  o = studioNext(o.run, F({ hover: true, agl: 5.95 }), 0.05); assert.equal(o.run.phase, 'done'); });
test('studioNext_hoverZero_landsThenOff', () => { let r = into([S0, { type: 'exit' }, { type: 'hover', agl: 3 }, { type: 'hover', agl: 0 }], 3, F({ hover: true, agl: 3 }));
  let o = studioNext(r, F({ hover: true, agl: 3 }), 0.05); assert.equal(o.foot.lift, -1);
  o = studioNext(o.run, F({ hover: true, agl: 0 }), 0.05); assert.deepEqual(o.actions, [{ type: 'hover', on: false }]);
  o = studioNext(o.run, F({ hover: false, agl: 0 }), 0.05); assert.equal(o.run.phase, 'done'); });
test('lookRate_easedAndIntegratesToDeg', () => { assert.equal(lookRate(360, 10, 0), 0); assert.ok(lookRate(360, 10, 5) > lookRate(360, 10, 1));
  let sum = 0; for (let t = 0; t < 10; t += 0.001) sum += lookRate(360, 10, t) * 0.001; assert.ok(Math.abs(sum - 2 * Math.PI) < 0.01); });
test('studioNext_enter_walksToCarThenEnters', () => { let r = into([S0, { type: 'exit' }, { type: 'enter' }], 2);
  let o = studioNext(r, F({ car: { x: 10, z: 0 } }), 0.05); assert.ok(o.foot.fwd > 0); assert.deepEqual(o.actions, []);
  o = studioNext(o.run, F({ x: 8, car: { x: 10, z: 0 } }), 0.05); assert.deepEqual(o.actions, [{ type: 'enter' }]);
  o = studioNext(o.run, W(), 0.05); assert.equal(o.run.phase, 'done'); });
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → pass.
- [ ] **Step 5: Commit** `feat(studio): walkTo, hover, lookAround and enter steps (#2074)`.

### Task 5: Scene registry and the example scene

**Files:** create `scenes/index.json`, `scenes/sisseln-plattform.json`; `tests/studio.test.mjs`

`scenes/index.json`: `[{ "id": "sisseln-plattform", "file": "sisseln-plattform.json", "title": { "de": "Vom Bahnhof Sisseln zur Plattform", "en": "From Bahnhof Sisseln to the Plattform" } }]`. The scene file holds exactly the example in the spec ("Script format"; hover point x 314.3, z 423.9, `hover` agl 6, `lookAround` 360°/14 s).

- [ ] **Step 1: Failing test:**

```js
import { readFileSync } from 'node:fs';
test('exampleScene_parsesAndIsListed', () => { const idx = JSON.parse(readFileSync(new URL('../scenes/index.json', import.meta.url)));
  for (const e of idx) { const r = parseScript(readFileSync(new URL(`../scenes/${e.file}`, import.meta.url), 'utf8'), CTX); assert.equal(r.ok, true, r.errors?.join('\n')); assert.equal(r.script.id, e.id); } });
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Add the two files. **Step 4:** Run → pass.
- [ ] **Step 5: Commit** `feat(studio): scene registry and the Sisseln-Plattform example scene (#2074)`.

### Task 6: Wire the player into game.js

**Files:** `game.js`

- [ ] **Step 1:** Import from `./studio.js`. State `const STUDIO = { run: null, mode: null, rec: false, hud: false, car: null, foot: null, last: null, scenes: null, open: false };`.
- [ ] **Step 2: World snapshot** `studioWorld()` → the `world` shape (Task 3). `agl = P.y - footFloorAt(P.x, P.z, P.y)` on foot. `car = FOOT.car`. `reach = WALKER.enterReach`. `auto = { on: AUTOP.on, last: AUTOP.last }`.
- [ ] **Step 3: Actions** `studioAct(a)`:
  - `place`: `endFoot()`, `stopAuto('reset')`, optional `setVehicle(VEHICLES[a.vehicle])`, then `placeOnRoad(nearest.x, nearest.z, a.th ?? nearest.th, a.n || '')` using `nearestJumpable(a.x, a.z)`. If the step was given by name, use `jumpTo(entry)` instead. Then `studioCamera(a.camera)` if set.
  - `camera`: `studioCamera(view)` sets `camView` to the index of `k`, `lookReset()`, `window.__mm.camView = camView`. This is the #2081 hook.
  - `auto`: `startAuto({ n, x, z })`.
  - `exit`: `getOut()`. `enter`: `getIn()`.
  - `hover`: `toggleHover()` only if `FOOT.hover !== a.on`.
  - `record`: `startRecord()` / `stopRecord()`. Set `STUDIO.rec = true` on start.
- [ ] **Step 4: Frame** `studioFrame(dt)`: if no run, return. Otherwise `const o = studioNext(STUDIO.run, studioWorld(), dt)`, run every action, store `STUDIO.car = o.car`, `STUDIO.foot = o.foot`, and call `endStudio(o.run.phase === 'done' ? 'done' : 'error: ' + o.run.error)` when the phase is not `run`. In `frame(dt)` (`game.js:10463`), call `studioFrame(dt)` inside the `R.state !== 'ready' && !CAMPATH.play` branch, before the player step.
- [ ] **Step 5: Seams.**
  - `autoInputs` (`game.js:5394`): after the PATROL line, `if (!AUTOP.on && STUDIO.run) return STUDIO.car;`. When this returns null, the player's keys apply, and those keys are swallowed during playback.
  - `stepOnFoot` (`game.js:6120`): `STUDIO.run && STUDIO.foot ? STUDIO.foot : footInput(keys, touch)`.
- [ ] **Step 6: Start/end.**
  - `playStudio(script, { record })`:
    - Refuse with toast `studioBusy` if `NET.session || PLANE.on || FLY.on || TRAIN.on || deliveryActive() || CAMPATH.play || STUDIO.run`.
    - `resolvePlaces(script, eraJumpEntries(JUMP_ENTRIES), destEntries())`. On an error, toast `studioBadScript` with the first error and return it.
    - Remember `hud = body.classList.contains('hud-off')`, add `hud-off` and `campath-play`, show `#studiostop`, set `STUDIO.run = newRun(...)`.
  - `endStudio(last)`:
    - If `STUDIO.rec` and `REC.state` is `recording` or `paused`, call `stopRecord()`.
    - `stopAuto('reset')`, then clear `run`, `car` and `foot`.
    - Remove `campath-play`, and remove `hud-off` unless it was on before. Hide `#studiostop`. Set `STUDIO.last = last`.
    - Toast `studioDone`, or `studioFailed` with the message.
- [ ] **Step 7: Test hook.**

```js
window.__mm.studio = {
  scenes: async () => (await loadStudioScenes()).map((s) => s.id),
  load: async (id) => /* fetch + parseScript */ ({ ok, errors }),
  play: async (idOrScript, opts = {}) => /* playStudio(..., { record: !!opts.record }) */ ({ ok, errors }),
  stop: () => endStudio('aborted'),
  state: () => ({ on: !!STUDIO.run, i: STUDIO.run?.i ?? -1, type: STUDIO.run?.steps[STUDIO.run.i]?.type ?? null, t: STUDIO.run?.t ?? 0, mode: STUDIO.mode, last: STUDIO.last, log: STUDIO.run ? [...STUDIO.run.log] : STUDIO.lastLog }),
  sim: (secs) => { for (let n = 0; n < secs * 60 && STUDIO.run; n++) { studioFrame(1 / 60); if (FOOT.on) stepOnFoot(1 / 60); else stepCar(1 / 60); stepRace(1 / 60); } stepCamera(1 / 60); return window.__mm.studio.state(); },
};
```

(`endStudio` copies the log to `STUDIO.lastLog` before it clears the run.)

- [ ] **Step 8:** `node --test tests/` → all pass. Load the page once with `python3 -m http.server`; the console must be empty.
- [ ] **Step 9: Commit** `feat(studio): play scenes in the game with autopilot and foot input seams (#2074)`.

### Task 7: Pause button, dialog, stop button, keys, strings

**Files:** `pause.js`, `tests/pause.test.mjs`, `index.html`, `game.js`, `strings.js`

- [ ] **Step 1: Failing test:** in `tests/pause.test.mjs:67`, expect `'pausestudio'` right after `'pausesettings'` in `PAUSE_BUTTONS`. Run `node --test tests/pause.test.mjs` → FAIL.
- [ ] **Step 2:** Add `'pausestudio'` to `PAUSE_BUTTONS` (pause.js:5). Run → pass. Fix other assertions in that file that list the cruise/net buttons, if any.
- [ ] **Step 3: Markup.**
  - `index.html`, in `#pause` after `#pausesettings`: `<button id="pausestudio" class="btn" type="button" data-i18n="studioBtn">Video studio</button>`.
  - A new dialog after `#abandon`: `<div id="studio" hidden role="dialog" aria-modal="true" aria-labelledby="studiotitle"><div class="panel"><h1 id="studiotitle" data-i18n="studioTitle">Video studio</h1><div id="studiolist" role="radiogroup"></div><div class="col"><button id="studiorecord" class="btn primary" type="button" data-i18n="studioRecord">Record</button><button id="studiopreview" class="btn" type="button" data-i18n="studioPreview">Preview</button><button id="studioback" class="btn" type="button" data-i18n="studioBack">Back</button></div></div></div>`.
  - Next to `#rec`: `<button id="studiostop" hidden type="button" data-i18n="studioStop">Stop</button>`. Its CSS puts it top right, fixed. Do NOT hide it under `body.hud-off`.
- [ ] **Step 4: Pause.**
  - `pauseIds()` drops `pausestudio` when `NET.session`.
  - `$('pausestudio').onclick = openStudio`.
  - `openStudio()`: `STUDIO.open = true; $('pause').hidden = true; $('studio').hidden = false`. Fill `#studiolist` from `loadStudioScenes()`: one radio button per scene, `title[GG_LANG]`, the first one checked. If there are none, show `studioNone`. Focus `#studiorecord`.
  - `closeStudio(back)`: `back` re-shows the pause and focuses `#pausestudio`.
  - Record/Preview: `closeStudio(false); closePause();` then `playStudio(<checked scene>, { record })`.
- [ ] **Step 5: Keys** in the keydown chain (`game.js:4844`):
  - Right after `if (SETTINGS.on) {…}`, add `if (STUDIO.open) { studioDialogKey(e); return; }`. Esc means back; ArrowUp/Down move the focus over the radio buttons and the dialog buttons (use `nextFocus`).
  - Before `if (pauseKey(e)) return;`, add `if (STUDIO.run) { const a = studioKeyAction(e.code); if (a === 'abort') { e.preventDefault(); endStudio('aborted'); return; } if (a === 'swallow') { e.preventDefault(); return; } }`.
  - `$('studiostop').onclick = () => endStudio('aborted')`.
- [ ] **Step 6: Strings** (`strings.js` `en` / `de`, the file's placeholder style): `studioBtn`/`studioTitle` Video studio / Videostudio · `studioRecord` Record / Aufnehmen · `studioPreview` Preview / Vorschau · `studioBack` Back / Zurück · `studioStop` Stop / Stopp · `studioNone` No scenes found / Keine Szenen gefunden · `studioBusy` The video studio cannot start here / Das Videostudio kann hier nicht starten · `studioBadScript` Scene error: {0} / Fehler in der Szene: {0} · `studioDone` Scene finished / Szene fertig · `studioFailed` Scene stopped: {0} / Szene abgebrochen: {0}.
- [ ] **Step 7:** `node --test tests/` → all pass. **Commit** `feat(ui): video studio in the pause menu with scene dialog and stop button (#2074)`.

### Task 8: Playwright integration test

**Files:** create `tests/test_studio.py`

Copy `open_page` / `ARGS` / `MMH_ROUTE` / `needs_world` from `tests/test_autopilot.py` (world loaded, `#startbtn` clicked). Use a context with `accept_downloads=True`. Run in the foreground; do NOT use `run_in_background`.

- [ ] **Step 1: Write the tests:**
  - `test_example_scene_preview_plays_to_the_end` (`@needs_world`):
    - `__mm.stepped(true)`, then `r = await __mm.studio.play('sisseln-plattform', {record:false})`. Assert `r.ok`.
    - Run 5× `__mm.tick(1/30)`. Assert `state().on` and that `state().i >= 1` (the start step finished inside `frame`).
    - `s = __mm.studio.sim(420)`, then assert:
      - `s.on is False` and `s.last == 'done'`.
      - `[e['type'] for e in s['log']]` equals the example's 14 step types in order.
      - `f = __mm.foot()`: `f.on` is true, `f.hover` is false, `f.y - f.ground < 0.1`, and `hypot(f.x - 314.3, f.z - 423.9) < 3`.
      - `__mm.recordState().state == 'idle'`, because Preview never records.
  - `test_camera_key_does_not_abort_and_esc_does` (`@needs_world`):
    - Play the example in Preview. `__mm.studio.sim(10)` (now inside `driveTo`).
    - `cv = __mm.camView`. Press `KeyC` and hold `KeyB` for 200 ms.
    - Assert `state().on`, `state().type == 'driveTo'`, `__mm.auto().on`, and `__mm.camView != cv`.
    - Press `KeyW`; assert `__mm.auto().on` is still true (swallowed).
    - Press `Escape`. Assert `state().on is False`, `state().last == 'aborted'`, `#pause` is hidden, and `document.body.classList.contains('hud-off')` is False.
  - `test_record_mode_starts_and_stops_the_recorder` (hand layout like `tests/test_record.py`, world blocked, script object):
    - Read `f = __mm.foot()` (the car's x, z), then `play({id:'t', title:{de:'t',en:'t'}, steps:[{type:'start',x:f.x,z:f.z},{type:'record',on:true},{type:'wait',secs:1},{type:'record',on:false}]}, {record:true})`.
    - Call `sim(0.05)` until `state().type == 'wait'`. Assert `recordState().state == 'recording'`.
    - `page.wait_for_timeout(1500)` (real time, so the recorder gets frames; see `tests/test_record.py`). Then use `page.expect_download` around `sim(3)`. Assert `state().last == 'done'` and `recordState().state == 'idle'`.
  - `test_pause_menu_opens_the_studio_dialog`:
    - Press `Escape`, click `#pausestudio`. Assert `#studio` is visible, `#pause` is hidden, and `#studiolist input` count ≥ 1.
    - Press `Escape`. Assert `#studio` is hidden and `#pause` is visible.
- [ ] **Step 2:** Commit and push the branch first. Then run: `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 python3 -m pytest tests/test_studio.py -x -q` → 4 passed. If a test is still red after 3 tries, stop and report. Never weaken a test.
  - Known risk: the hover point (314.3, 423.9) is blocked by the KSL yard or a fence. Report it with `__mm.foot()` and the log. Do not move the point silently.
- [ ] **Step 3: Commit** `test(studio): play, abort and record the example scene (#2074)`.

### Task 9: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Get the timestamp with `TZ=Europe/Zurich date '+%F %H:%M'`. Add this under `## [Unreleased]` → `### Added` (create the heading if it is missing), as the first entry:

```markdown
- `<YYYY-MM-DD HH:MM>` Neu im Pausenmenü: das **Videostudio**. Es spielt eine vorbereitete **Szene** von selbst ab (fahren mit dem Autopiloten, aussteigen, schweben, umschauen) und **nimmt sie mit Ton auf**. Mit <kbd>C</kbd> und <kbd>B</kbd> wechselst Du dabei die Kamera, <kbd>Esc</kbd> bricht ab. Erste Szene: vom Bahnhof Sisseln zur Plattform Sisslerfeld.
  - en: New in the pause menu: the **video studio**. It plays a prepared **scene** by itself (driving on autopilot, getting out, hovering, looking around) and **records it with sound**. <kbd>C</kbd> and <kbd>B</kbd> still switch the camera, <kbd>Esc</kbd> stops it. First scene: from Bahnhof Sisseln to the Plattform Sisslerfeld.
```

- [ ] **Step 2: Commit** `docs(changelog): video studio (#2074)`.
