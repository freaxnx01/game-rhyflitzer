import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANE, RUNWAY, STAND, BOUNDS, planeInput, planeStart, stepPlane, boundsTurn, planeLoad } from '../plane.js';

const DT = 1 / 60;
const IDLE = { throttle: 0, bank: 0, pitch: 0 };
const FULL = { throttle: 1, bank: 0, pitch: 0 };
const run = (s, input, secs, ground = 0) => { for (let i = 0; i < Math.round(secs * 60); i++) s = stepPlane(s, input, DT, ground); return s; };
const air = (o) => ({ x: 0, z: 0, y: 300, th: 0, v: 30, vy: 0, pitch: PLANE.trim, roll: 0, throttle: 0.5, ground: false, stalled: false, ...o });
const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);

test('PLANE: the agreed flight constants (#1430 spec)', () => {
  assert.deepEqual(PLANE, { accel: 5.5, drag: 0.11, throttleRate: 0.6, rollDrag: 0.4, brake: 5, vRotate: 18, vLiftAuto: 23,
    vStall: 16, vFull: 24, groundPitch: 0.19, tailUpV: 10, pitchRate: 0.7, pitchMax: 0.35, trim: 0.03, levelRate: 0.4,
    rollMax: 0.6, rollRate: 2, yawMax: 0.55, taxiTurn: 0.6, gravPath: 0.6, stallSink: 7, stallNose: -0.2, maxAgl: 600,
    softSink: 2.5, crashSink: 5, landRoll: 0.3, noseMin: -0.12, landHalfWidth: 20, overrun: 40, hitMargin: 3,
    reachCar: 12, reachFoot: 5 });
  assert.deepEqual(RUNWAY, { a: [-1523.8, 4700.6], b: [-1014.3, 4556.7], width: 30 });
  assert.deepEqual(STAND, { x: -1112.0, z: 4676.0, th: -1.8464 });
  assert.deepEqual(BOUNDS, { x0: -4396, x1: 4484, z0: -2116, z1: 5356 });
});

test('planeInput: W/S throttle, A/D bank, Space/Shift pitch, touch buttons and stick, all clamped to [-1, 1]', () => {
  assert.deepEqual(planeInput({}, {}), IDLE);
  assert.deepEqual(planeInput({ KeyW: true, KeyD: true, Space: true }, {}), { throttle: 1, bank: 1, pitch: 1 });
  assert.deepEqual(planeInput({ ArrowDown: true, ArrowLeft: true, ShiftLeft: true }, {}), { throttle: -1, bank: -1, pitch: -1 });
  assert.deepEqual(planeInput({}, { g: 1, x: -0.5, y: 0.25 }), { throttle: 1, bank: -0.5, pitch: 0.25 });
  assert.deepEqual(planeInput({}, { b: 1, x: 0, y: -1 }), { throttle: -1, bank: 0, pitch: -1 });
  assert.equal(planeInput({ KeyD: true }, { x: 1 }).bank, 1);
  assert.equal(planeInput({ Space: true }, { y: 1 }).pitch, 1);
});

test('planeStart: on the ground, at rest, tail down, throttle 0', () => {
  const s = planeStart(STAND, 260);
  assert.deepEqual(s, { x: STAND.x, z: STAND.z, y: 260, th: STAND.th, v: 0, vy: 0, pitch: PLANE.groundPitch, roll: 0, throttle: 0, ground: true, stalled: false });
});

test('stepPlane: W held lifts off within 12 s and 250 m, at or above vRotate', () => {
  const start = planeStart({ x: 0, z: 0, th: 0 }, 0);
  let s = start, liftV = null;
  for (let i = 0; i < 12 * 60; i++) {
    const was = s.ground; s = stepPlane(s, FULL, DT, 0);
    if (was && !s.ground && liftV === null) liftV = s.v;
  }
  assert.equal(s.ground, false);
  assert.ok(liftV >= PLANE.vRotate, `lift-off at ${liftV}`);
  assert.ok(Math.hypot(s.x - start.x, s.z - start.z) < 250, `distance ${Math.hypot(s.x, s.z)}`);
});

test('stepPlane: throttle 0 never leaves the ground', () => {
  const s = run(planeStart({ x: 0, z: 0, th: 0 }, 0), { ...IDLE, pitch: 1 }, 30);
  assert.equal(s.ground, true);
  assert.equal(s.y, 0);
});

test('stepPlane: below vStall the plane stalls, ignores pull-up, noses down, and recovers with throttle within 6 s', () => {
  let s = stepPlane(air({ v: 14 }), { throttle: 0, bank: 0, pitch: 1 }, DT, 0);
  assert.equal(s.stalled, true);
  assert.ok(s.pitch < PLANE.trim, `pull-up ignored: pitch ${s.pitch}`);
  s = run(air({ v: 14, throttle: 1, stalled: true }), { throttle: 1, bank: 0, pitch: 1 }, 6);
  assert.equal(s.stalled, false);
  const nose = run(air({ v: 10, y: 3000 }), IDLE, 2);
  assert.ok(nose.pitch < 0 && nose.vy < 0, `nose ${nose.pitch} vy ${nose.vy}`);
});

test('stepPlane: bank-to-turn at g·tan(roll)/v', () => {
  const s = stepPlane(air({ v: 30, roll: 0.5 }), { throttle: 0, bank: 1, pitch: 0 }, DT, 0);
  close(s.th, 9.81 * Math.tan(0.5) / 30 * DT, 1e-6);
});

test('stepPlane: with no input, roll and pitch ease back towards level and trim', () => {
  const s0 = air({ roll: 0.5, pitch: 0.3 });
  const s = run(s0, { throttle: 0, bank: 0, pitch: 0 }, 1);
  assert.ok(Math.abs(s.roll) < Math.abs(s0.roll));
  assert.ok(Math.abs(s.pitch - PLANE.trim) < Math.abs(s0.pitch - PLANE.trim));
});

test('stepPlane: the ceiling is ground + maxAgl', () => {
  const s = run(air({ y: 590, v: 45, throttle: 1 }), { throttle: 1, bank: 0, pitch: 1 }, 30, 0);
  assert.ok(s.y <= PLANE.maxAgl + 1e-9, `y ${s.y}`);
});

test('stepPlane: S at throttle 0 on the ground brakes, never below 0', () => {
  const s0 = { ...planeStart({ x: 0, z: 0, th: 0 }, 0), v: 10 };
  let s = stepPlane(s0, { throttle: -1, bank: 0, pitch: 0 }, DT, 0);
  assert.ok(s.v < s0.v);
  s = run(s, { throttle: -1, bank: 0, pitch: 0 }, 10);
  assert.equal(s.v, 0);
});

test('boundsTurn: null inside BOUNDS, a bank towards the stand outside', () => {
  assert.equal(boundsTurn({ x: 0, z: 0, th: 0 }), null);
  const east = boundsTurn({ x: BOUNDS.x1 + 10, z: STAND.z, th: 0 });
  assert.equal(typeof east, 'number');
  assert.notEqual(east, 0);
  assert.equal(boundsTurn({ x: BOUNDS.x1 + 10, z: STAND.z, th: Math.PI }), 0);   // already pointing home: wings level
  // flying north (th = -π/2) at the east edge: home lies west, so turning left (th falling) is the short way
  assert.ok(boundsTurn({ x: BOUNDS.x1 + 10, z: STAND.z, th: -Math.PI / 2 }) < 0);
});

test('planeLoad: 0.3 idle up to 0.9 at full throttle', () => {
  close(planeLoad(0), 0.3, 1e-12);
  close(planeLoad(1), 0.9, 1e-12);
});
