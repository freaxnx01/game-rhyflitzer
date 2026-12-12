import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANE_NITRO, boostCfg, stepPlaneTank, hudTank } from '../planenitro.js';
import { NITRO, fullTank } from '../nitro.js';
import { PLANE, planeStart, stepPlane } from '../plane.js';

const DT = 1 / 60;
const FULL = { throttle: 1, bank: 0, pitch: 0 };
const IDLE = { throttle: 0, bank: 0, pitch: 0 };
const run = (input, cfg, secs) => { let s = planeStart({ x: 0, z: 0, th: 0 }, 0, cfg); for (let i = 0; i < Math.round(secs * 60); i++) s = stepPlane(s, input, DT, 0, cfg); return s; };
const steps = (tank, held, secs) => { let r = { tank, boost: false }; for (let i = 0; i < Math.round(secs * 60); i++) r = stepPlaneTank(r.tank, held, DT); return r; };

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

test('stepPlaneTank: holding drains by the car rate and boosts, letting go refills (#1867 A7)', () => {
  const tank = fullTank();
  const held = stepPlaneTank(tank, true, 1);
  assert.equal(held.boost, true);
  assert.equal(held.tank.level, 1 - NITRO.drain);
  assert.deepEqual(tank, { level: 1, locked: false }, 'the input tank is never mutated');
  const free = stepPlaneTank({ level: 0.5, locked: false }, false, 1);
  assert.equal(free.boost, false);
  assert.equal(free.tank.level, 0.5 + NITRO.refill);
});

test('stepPlaneTank: a full tank runs 4 s, then locks until it has refilled to rearm (#1867 A7)', () => {
  const empty = steps(fullTank(), true, 5);   // 4 s of boost, then the lock holds and the held key refills instead
  assert.ok(empty.tank.level < NITRO.rearm, empty.tank.level);
  assert.equal(empty.tank.locked, true);
  assert.equal(empty.boost, false);
  assert.equal(steps(empty.tank, true, 1).boost, false, 'an empty tank gives nothing');
  const refilled = steps(empty.tank, false, NITRO.rearm / NITRO.refill + 0.1);
  assert.ok(refilled.tank.level >= NITRO.rearm);
  assert.equal(refilled.tank.locked, false);
  assert.equal(stepPlaneTank(refilled.tank, true, DT).boost, true);
});

test('hudTank: the plane tank while flying, the car tank on the ground, nothing where none applies (#1867)', () => {
  const p = { level: 0.4, locked: true }, c = { level: 0.9, locked: false };
  assert.deepEqual(hudTank(true, p, false, c), { shown: true, level: 0.4, locked: true });   // also where the car's tank does not apply (Cruise)
  assert.deepEqual(hudTank(true, p, true, c), { shown: true, level: 0.4, locked: true });
  assert.deepEqual(hudTank(false, p, true, c), { shown: true, level: 0.9, locked: false });
  assert.equal(hudTank(false, p, false, c).shown, false);
});
