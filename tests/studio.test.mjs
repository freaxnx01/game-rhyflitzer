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
