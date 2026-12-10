/* #1536: F flies as in the game (heli.js); the pure parts: keys, take-off, step, bounds. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELI } from '../heli.js';
import { SLICE } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { flyInput, takeOff, flyStep, FLY_INSET } from '../poc/webgpu-zuerich/js/zuerich-fly.js';

const flat = () => 10;

test('flyInput_spaceAndShift_climbAndSink', () => {
  assert.equal(flyInput(new Set(['Space'])).lift, 1);
  assert.equal(flyInput(new Set(['ShiftLeft'])).lift, -1);
  assert.equal(flyInput(new Set(['KeyW'])).fwd, 1);
  assert.equal(flyInput(new Set(['KeyA'])).yaw, -1);
  assert.equal(flyInput(new Set()).fwd, 0);
});

test('takeOff_armsTheGamesAssistClimbFromTheCar', () => {
  const s = takeOff({ x: 5, z: 6, y: 12, th: 1 }, flat);
  assert.deepEqual([s.x, s.z, s.y, s.th, s.v], [5, 6, 12, 1, 0]);
  assert.equal(s.assist, 10 + HELI.takeoffAgl);
});

test('flyStep_assistClimbs_untilTheGoalIsNear', () => {
  let s = takeOff({ x: 0, z: 0, y: 10, th: 0 }, flat);
  for (let i = 0; i < 20 * 20; i++) s = flyStep(s, new Set(), 0.05, flat);
  assert.ok(s.y > 10 + HELI.takeoffAgl - 20, `climbed to ${s.y}`);
  assert.equal(s.assist, null);
});

test('flyStep_climbKey_raisesAndShiftSinks', () => {
  let s = { ...takeOff({ x: 0, z: 0, y: 60, th: 0 }, flat), assist: null };
  for (let i = 0; i < 20; i++) s = flyStep(s, new Set(['Space']), 0.05, flat);
  assert.ok(s.y > 62);
  const up = s.y;
  for (let i = 0; i < 80; i++) s = flyStep(s, new Set(['ShiftLeft']), 0.05, flat);
  assert.ok(s.y < up);
});

test('flyStep_neverBelowTheTerrain', () => {
  let s = { ...takeOff({ x: 0, z: 0, y: 20, th: 0 }, flat), assist: null };
  for (let i = 0; i < 200; i++) s = flyStep(s, new Set(['ShiftLeft']), 0.05, flat);
  assert.ok(s.y >= 10 + HELI.clearance - 1e-9);
});

test('flyStep_risingGround_liftsTheMachine', () => {
  const slope = (x) => 10 + x * 0.5;
  let s = { ...takeOff({ x: 0, z: 0, y: 14, th: 0 }, slope), assist: null };
  for (let i = 0; i < 100; i++) s = flyStep(s, new Set(['KeyW']), 0.05, slope);
  assert.ok(s.y >= slope(s.x) + HELI.clearance - 1e-9);
});

test('flyStep_staysInsideTheSlice', () => {
  let s = { ...takeOff({ x: SLICE.x1 - 20, z: 0, y: 80, th: 0 }, flat), assist: null };
  for (let i = 0; i < 400; i++) s = flyStep(s, new Set(['KeyW']), 0.05, flat);
  assert.ok(s.x <= SLICE.x1 - FLY_INSET + 1e-9, `x ${s.x}`);
  let w = { ...takeOff({ x: 0, z: SLICE.z0 + 20, y: 80, th: -Math.PI / 2 }, flat), assist: null };
  for (let i = 0; i < 400; i++) w = flyStep(w, new Set(['KeyW']), 0.05, flat);
  assert.ok(w.z >= SLICE.z0 + FLY_INSET - 1e-9, `z ${w.z}`);
});

test('flyStep_atTheCeiling_staysUnderMaxAgl', () => {
  let s = { ...takeOff({ x: 0, z: 0, y: 300, th: 0 }, flat), assist: null };
  for (let i = 0; i < 400; i++) s = flyStep(s, new Set(['Space']), 0.05, flat);
  assert.ok(s.y <= 10 + HELI.maxAgl + 1e-9);
});

// #1781: J while flying
import { flyTo } from '../poc/webgpu-zuerich/js/zuerich-fly.js';

test('flyTo_pose_startsTheTakeOffClimbOnTheGroundThere', () => {
  const ground = (x) => 100 + x / 10;
  const s = flyTo({ x: 50, z: 20, th: 2 }, ground, { x0: -1000, x1: 1000, z0: -1000, z1: 1000 });
  assert.deepEqual([s.x, s.z, s.y, s.th, s.v], [50, 20, 105, 2, 0]);
  assert.equal(s.assist, 105 + HELI.takeoffAgl);
});

test('flyTo_poseWithoutHeading_keepsTheGivenHeading', () => {
  assert.equal(flyTo({ x: 0, z: 0 }, flat, undefined, 1.25).th, 1.25);
});

test('flyTo_poseOutsideTheFrame_isKeptInsideTheFlightBounds', () => {
  const box = { x0: -100, x1: 100, z0: -100, z1: 100 };
  const s = flyTo({ x: 500, z: -500, th: 0 }, flat, box);
  assert.deepEqual([s.x, s.z], [100 - FLY_INSET, -100 + FLY_INSET]);
});
