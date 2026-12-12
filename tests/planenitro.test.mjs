import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANE_NITRO, boostCfg, planeBoost, hudTank } from '../planenitro.js';
import { PLANE, planeStart, stepPlane } from '../plane.js';

const DT = 1 / 60;
const FULL = { throttle: 1, bank: 0, pitch: 0 };
const IDLE = { throttle: 0, bank: 0, pitch: 0 };
const run = (input, cfg, secs) => { let s = planeStart({ x: 0, z: 0, th: 0 }, 0, cfg); for (let i = 0; i < Math.round(secs * 60); i++) s = stepPlane(s, input, DT, 0, cfg); return s; };

test('PLANE_NITRO: the agreed boost strength (#1867 spec)', () => {
  assert.deepEqual(PLANE_NITRO, { thrustMul: 1.5 });
});

test('boostCfg: boosting multiplies the thrust only, at rest it is the config itself (#1867)', () => {
  const on = boostCfg(PLANE, true);
  assert.equal(on.accel, PLANE.accel * PLANE_NITRO.thrustMul);
  for (const k of Object.keys(PLANE)) if (k !== 'accel') assert.equal(on[k], PLANE[k], k);   // drag, lift and the stall speeds are unchanged
  assert.equal(boostCfg(PLANE, false), PLANE);   // the same object, no copy
  assert.equal(PLANE.accel, 5.5, 'the input is never mutated');
});

test('boostCfg: a boosted take-off roll is faster, an idle one is not (#1867 A6)', () => {
  assert.ok(run(FULL, boostCfg(PLANE, true), 3).v > run(FULL, PLANE, 3).v + 1);
  assert.equal(run(IDLE, boostCfg(PLANE, true), 3).v, run(IDLE, PLANE, 3).v);   // 1.5 x 0 is 0
});

test('planeBoost: held is boosting, for as long as it is held (endless) (#1948)', () => {
  assert.equal(planeBoost(true), true);
  assert.equal(planeBoost(false), false);
  // stateless: held for ten straight seconds is still boosting — there is nothing to drain
  for (let i = 0; i < 10 * 60; i++) assert.equal(planeBoost(true), true);
});

test('hudTank: while flying the row is not shown, whatever the tanks say; on the ground the car tank where it applies (#1948)', () => {
  const p = { level: 0.4, locked: true }, c = { level: 0.9, locked: false };
  assert.deepEqual(hudTank(true, p, false, c), { shown: false, level: 0, locked: false });   // also where the car's tank does not apply (Cruise)
  assert.deepEqual(hudTank(true, p, true, c), { shown: false, level: 0, locked: false });
  assert.deepEqual(hudTank(false, p, true, c), { shown: true, level: 0.9, locked: false });
  assert.equal(hudTank(false, p, false, c).shown, false);
});
