// #2074: the video studio's script player -- pure rules, so node --test can import them without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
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

// --- Task 2: place names and the key rule ---
import { resolvePlaces, studioKeyAction } from '../studio.js';

const E = [{ n: 'Bahnhof Sisseln', x: 1940.5, z: 539 }, { n: 'Plattform Sisslerfeld', x: 304.8, z: 427.1, j: [330, 418.6] }];
test('resolvePlaces_names_filled', () => { const s = parseScript(ok([{ type: 'start', at: 'Bahnhof Sisseln' }, { type: 'driveTo', to: 'Plattform Sisslerfeld' }]), CTX).script, r = resolvePlaces(s, E);
  assert.equal(r.ok, true); assert.deepEqual([r.script.steps[0].x, r.script.steps[0].z], [1940.5, 539]); assert.deepEqual([r.script.steps[1].x, r.script.steps[1].z], [330, 418.6]); });
test('resolvePlaces_unknown_errorNamesStep', () => { const s = parseScript(ok([{ type: 'start', at: 'Nowhere' }]), CTX).script; assert.match(resolvePlaces(s, E).errors[0], /step 0 \(start\): no place "Nowhere"/); });
test('resolvePlaces_doesNotMutateInput', () => { const s = parseScript(ok([{ type: 'start', at: 'Bahnhof Sisseln' }]), CTX).script; resolvePlaces(s, E); assert.equal(s.steps[0].x, undefined); });
test('studioKeyAction_rules', () => { assert.equal(studioKeyAction('Escape'), 'abort'); assert.equal(studioKeyAction('KeyC'), 'pass'); assert.equal(studioKeyAction('KeyB'), 'pass');
  for (const k of ['KeyW', 'Space', 'KeyO', 'KeyJ', 'KeyZ', 'KeyF', 'Backquote', 'KeyP']) assert.equal(studioKeyAction(k), 'swallow'); });

// --- Task 3: the step machine, car-side steps ---
import { newRun, studioNext, HOLD, holdInput } from '../studio.js';

const W = (o = {}) => ({ inCar: true, onFoot: false, hover: false, speed: 0, vf: 0, x: 0, z: 0, th: 0, agl: 0, auto: { on: false, last: null }, car: null, reach: 2.5, ...o });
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
  let o = studioNext(r, W({ speed: 3, vf: 3 }), 0.1); assert.deepEqual(o.actions, []); assert.deepEqual(o.car, { gas: 0, brake: 1, steer: 0, blinker: null });   // rolling forward: the brake
  o = studioNext(o.run, W({ speed: 0.2, vf: 0.2 }), 0.1); assert.deepEqual(o.actions, [{ type: 'exit' }]); assert.deepEqual(o.car, HOLD);   // at rest: no pedal at all
  o = studioNext(o.run, W({ inCar: false, onFoot: true }), 0.1); assert.equal(o.run.phase, 'done'); });

// --- Task 4: the step machine, foot-side steps ---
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

// --- Task 5: the shipped scenes ---
import { readFileSync } from 'node:fs';

test('exampleScene_parsesAndIsListed', () => { const idx = JSON.parse(readFileSync(new URL('../scenes/index.json', import.meta.url)));
  for (const e of idx) { const r = parseScript(readFileSync(new URL(`../scenes/${e.file}`, import.meta.url), 'utf8'), CTX); assert.equal(r.ok, true, r.errors?.join('\n')); assert.equal(r.script.id, e.id); } });

// #1391's rule: under walking pace the brake is reverse, so a car rolling backwards after an arrival gets gas
test('studioNext_wait_rollingBackwards_givesGasNotBrake', () => {
  let r = run([S0, { type: 'wait', secs: 5 }]); r = studioNext(r, W(), 0.1).run; r = studioNext(r, W(), 0.1).run;
  assert.deepEqual(studioNext(r, W({ speed: 14, vf: -14 }), 0.1).car, { gas: 1, brake: 0, steer: 0, blinker: null });
  assert.deepEqual(holdInput(0), HOLD);
});
