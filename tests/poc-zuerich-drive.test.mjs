import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BULLDOG } from '../bulldog.js';
import { rollingDrag } from '../world.js';
import { MAX_DT, ROLL_DECEL, driveInput, stepDrive, pushOutOfRings, meshYaw } from '../poc/webgpu-zuerich/js/zuerich-drive.js';

const D = BULLDOG.drive;
const FLAT = { groundH: () => 0, roadDist: () => -1, inWood: () => false };
const car = (over = {}) => ({ x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, th: 0, ...over });
const NONE = { gas: 0, brake: 0, steer: 0, hb: 0, nitro: 0 };
const run = (P, input, env, seconds, dt = 1 / 60) => { for (let t = 0; t < seconds - 1e-9; t += dt) stepDrive(P, input, env, D, dt); };

test('stepDrive_gas_reachesTopNotBeyond', () => {
  // equilibrium of: accel * (1 - v/top) = v * drag + ROLL_DECEL
  const drag = rollingDrag(false, 0, false, -1, D.drag);
  const expected = (D.accel - ROLL_DECEL) / (D.accel / D.top + drag);
  const P = car();
  let peak = 0;
  for (let i = 0; i < 3600; i++) { stepDrive(P, { ...NONE, gas: 1 }, FLAT, D, 1 / 60); peak = Math.max(peak, Math.hypot(P.vx, P.vz)); }
  assert.ok(Math.abs(Math.hypot(P.vx, P.vz) - expected) / expected < 0.02, `${Math.hypot(P.vx, P.vz)} vs ${expected}`);
  assert.ok(peak <= D.top);
});

test('stepDrive_brake_stopsThenReverses', () => {
  const P = car({ vx: 20 });
  let crossed = false, minVf = 0;
  for (let i = 0; i < 1200; i++) {
    stepDrive(P, { ...NONE, brake: 1 }, FLAT, D, 1 / 60);
    if (P.vx < 0) crossed = true;
    minVf = Math.min(minVf, P.vx);
  }
  assert.ok(crossed);
  assert.ok(minVf < -D.reverseMax + 0.5 && minVf > -D.reverseMax - 0.5, `${minVf}`);
});

test('stepDrive_steerAtStandstill_noTurn', () => {
  const P = car({ th: 0.3 });
  run(P, { ...NONE, steer: 1 }, FLAT, 1);
  assert.equal(P.th, 0.3);
});

test('stepDrive_handbrake_lowersGrip', () => {
  const slide = hb => { const P = car({ vz: 5 }); run(P, { ...NONE, hb }, FLAT, 0.1); return Math.abs(P.vz); };
  assert.ok(slide(1) > slide(0));
});

test('stepDrive_slope_pullsDownhill', () => {
  // rolling (above the 0.3 m/s stop threshold the game uses for a parked car); the pull must beat drag + ROLL_DECEL
  const env = { ...FLAT, groundH: x => -0.3 * x };
  const P = car({ vx: 1 });
  run(P, NONE, env, 0.2);
  assert.ok(P.vx > 1);
});

test('stepDrive_hugeDt_isClamped', () => {
  const a = car({ vx: 10 }), b = car({ vx: 10 });
  stepDrive(a, { ...NONE, gas: 1, steer: 1 }, FLAT, D, 1.0);
  stepDrive(b, { ...NONE, gas: 1, steer: 1 }, FLAT, D, MAX_DT);
  assert.deepEqual(a, b);
});

test('pushOutOfRings_waterRing_pushesCarOut', () => {
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const P = car({ x: 10.5, z: 5, vx: -8 });   // 0.5 m from the edge, radius 1, driving into it
  pushOutOfRings(P, [ring], 1.0, 3.0);
  assert.ok(P.x >= 11 - 1e-9, `${P.x}`);
  assert.ok(P.vx >= 0);
});

test('pushOutOfRings_farAway_untouched', () => {
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const P = car({ x: 30, z: 5, vx: -4 });
  pushOutOfRings(P, [ring], 1.0, 3.0);
  assert.deepEqual([P.x, P.vx], [30, -4]);
});

test('driveInput_gameKeys', () => {
  assert.deepEqual(driveInput(new Set(['Space'])), { ...NONE, gas: 1 });
  assert.deepEqual(driveInput(new Set(['ControlLeft'])), { ...NONE, hb: 1 });
  assert.deepEqual(driveInput(new Set(['KeyN'])), { ...NONE, gas: 1, nitro: 1 });
  assert.equal(driveInput(new Set(['KeyA', 'KeyD'])).steer, 0);
  assert.equal(driveInput(new Set(['ArrowRight'])).steer, 1);
});

test('meshYaw_matchesForward', () => {
  const th = 0.7, y = meshYaw(th);
  assert.ok(Math.abs(Math.sin(y) - Math.cos(th)) < 1e-12);
  assert.ok(Math.abs(Math.cos(y) - Math.sin(th)) < 1e-12);
});
