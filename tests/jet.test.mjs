// #1946: the Venom J-1648 as a flyable jet -- its numbers, its stand on the strip's east end, the pilot's eye under the
// canopy, the scaled cameras and the flyer table. Pure, so `node --test tests/jet.test.mjs` runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JET, JET_LIFT, JET_STAND, JET_EYE, JET_CAMS, JET_SIDE, FLYERS, standOnRunway, GEAR, gearDown } from '../jet.js';
import { PLANE, STAND, PLANE_CAMS, PLANE_SIDE, RUNWAY, onStrip, runwayFrame, planeStart, stepPlane, touchdown } from '../plane.js';
import { CUB_EYE } from '../cubshape.js';
import { VENOM } from '../venom.js';

const DT = 1 / 60;
const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
const run = (s, input, secs, cfg) => { for (let i = 0; i < Math.round(secs * 60); i++) s = stepPlane(s, input, DT, 0, cfg); return s; };

test('JET: three to four times the Cub, with the jet\'s own stall, roll and landing numbers', () => {
  const top = JET.accel / JET.drag, cubTop = PLANE.accel / PLANE.drag;
  assert.ok(top / cubTop >= 3 && top / cubTop <= 4, `top ${top} vs the Cub's ${cubTop}`);
  assert.ok(JET.vStall > PLANE.vStall && JET.vFull > PLANE.vFull, 'it stalls and flies faster');
  assert.ok(JET.softSink > PLANE.softSink && JET.crashSink > PLANE.crashSink, 'it may come down harder');
  assert.equal(JET.groundPitch, 0, 'a nose-wheel jet sits level');
  assert.equal(JET.yawV, 60);
  assert.equal(JET.maxAgl, PLANE.maxAgl, 'the same ceiling as the Cub');
  assert.ok(JET.reachCar > PLANE.reachCar && JET.reachFoot > PLANE.reachFoot, 'a bigger aircraft is boarded from further out');
});

test('JET_STAND: 30 m in from threshold 25 on the centreline, nose towards 07', () => {
  assert.ok(onStrip(JET_STAND.x, JET_STAND.z, JET), 'the stand is on the strip');
  const f = runwayFrame(JET_STAND.x, JET_STAND.z);
  close(f.along, f.len - 30, 0.5, 'along');
  close(f.cross, 0, 1e-9, 'cross');
  const toA = Math.atan2(RUNWAY.a[1] - RUNWAY.b[1], RUNWAY.a[0] - RUNWAY.b[0]);
  close(JET_STAND.th, toA, 1e-6, 'heading');
  assert.ok(Math.hypot(JET_STAND.x - STAND.x, JET_STAND.z - STAND.z) > 50, 'well away from the Cub\'s own stand');
});

test('standOnRunway: the inset is metres back from threshold 25', () => {
  const f = runwayFrame(standOnRunway(100).x, standOnRunway(100).z);
  close(f.along, f.len - 100, 0.5, 'along');
});

test('JET: ten seconds of full throttle from the stand has it off the ground', () => {
  const s = run(planeStart(JET_STAND, 0, JET), { throttle: 1, bank: 0, pitch: 1 }, 10, JET);
  assert.equal(s.ground, false, `still rolling at ${s.v} m/s`);
});

test('JET: full throttle in level flight runs past 150 m/s', () => {
  const air = { x: 0, z: 0, y: 300, th: 0, v: 100, vy: 0, pitch: JET.trim, roll: 0, throttle: 1, ground: false, stalled: false };
  const s = run(air, { throttle: 1, bank: 0, pitch: 0 }, 40, JET);
  assert.ok(s.v > 150, `only ${s.v} m/s`);
});

test('JET: it may come down twice as hard as the Cub before it is a crash', () => {
  const down = (vy) => ({ vy, roll: 0, pitch: 0 });
  assert.equal(touchdown(down(-3), true, JET), 'landed');
  assert.equal(touchdown(down(-6), true, JET), 'hard');
  assert.equal(touchdown(down(-6), true), 'crash', "the Cub's own tolerances are untouched");
  assert.equal(touchdown(down(-9), true, JET), 'crash');
  assert.equal(touchdown(down(-3), false, JET), 'crash', 'off the strip and off a road it is a crash whatever the sink rate');
});

test('JET_LIFT and JET_EYE: the wheels touch the group\'s origin and the eye sits under the canopy', () => {
  close(JET_LIFT, VENOM.gear.wheelY - VENOM.gear.main.r, 1e-9, 'the display gear stands this high over the grass');
  assert.ok(JET_EYE.y > 1.5, `the eye ${JET_EYE.y} is a seated pilot's height over the wheels`);
  assert.ok(JET_EYE.x > 0 && JET_EYE.x < VENOM.pod.x1, 'the eye is in the pod, ahead of its middle');
  assert.equal(JET_EYE.z, 0, 'on the centre line');
  assert.ok(Math.abs(JET_EYE.x - VENOM.canopy.x) < VENOM.canopy.len, 'under the canopy');
});

test('JET_CAMS and JET_SIDE: the Cub\'s views, every distance 1.4x', () => {
  assert.deepEqual(Object.keys(JET_CAMS), Object.keys(PLANE_CAMS));
  for (const [k, cam] of Object.entries(JET_CAMS)) {
    const cub = PLANE_CAMS[k];
    for (const f of ['camDist', 'camH', 'camAhead', 'camUp']) close(cam[f], cub[f] * 1.4, 1e-9, `${k}.${f}`);
    assert.equal(cam.camRate, cub.camRate, `${k}.camRate`);
  }
  for (const f of ['off', 'up', 'aimUp']) close(JET_SIDE[f], PLANE_SIDE[f] * 1.4, 1e-9, `side.${f}`);
  assert.equal(JET_SIDE.rate, PLANE_SIDE.rate);
});

test('JET_CAMS: a smaller camSpeedDist (#2015) than the Cub\'s default keeps the jet in frame at speed', () => {
  for (const cam of Object.values(JET_CAMS)) close(cam.camSpeedDist, 0.03, 1e-9);
  for (const cam of Object.values(PLANE_CAMS)) assert.equal(cam.camSpeedDist, undefined, 'the Cub keeps the old default');
});

test('FLYERS: the Cub row is the Cub\'s own constants, the Venom row is boarded at the display mount', () => {
  assert.deepEqual(Object.keys(FLYERS), ['cub', 'venom']);
  assert.equal(FLYERS.cub.cfg, PLANE);
  assert.equal(FLYERS.cub.stand, STAND);
  assert.equal(FLYERS.cub.cams, PLANE_CAMS);
  assert.equal(FLYERS.cub.side, PLANE_SIDE);
  assert.equal(FLYERS.cub.eye, CUB_EYE);
  assert.equal(FLYERS.cub.board, undefined, 'the Cub is boarded at its own stand');
  assert.equal(FLYERS.venom.cfg, JET);
  assert.equal(FLYERS.venom.stand, JET_STAND);
  assert.equal(FLYERS.venom.cams, JET_CAMS);
  assert.equal(FLYERS.venom.side, JET_SIDE);
  assert.equal(FLYERS.venom.eye, JET_EYE);
  assert.deepEqual(FLYERS.venom.board, { x: VENOM.at[0], z: VENOM.at[1] });
});

test('gearDown_OnTheGround_AlwaysDown', () => {
  assert.equal(gearDown(false, true, 0), true);
  assert.equal(gearDown(true, true, 0), true);
});
test('gearDown_ClimbingOut_RetractsAboveUp', () => {
  assert.equal(gearDown(true, false, GEAR.up), true, 'still down at exactly 15 m');
  assert.equal(gearDown(true, false, GEAR.up + 0.1), false);
});
test('gearDown_Descending_ExtendsBelowDown', () => {
  assert.equal(gearDown(false, false, GEAR.down), false, 'still up at exactly 10 m');
  assert.equal(gearDown(false, false, GEAR.down - 0.1), true);
});
test('gearDown_BetweenDownAndUp_KeepsItsState', () => {
  assert.equal(gearDown(true, false, 12), true);
  assert.equal(gearDown(false, false, 12), false);
});
test('GEAR_Hysteresis_15Up10Down', () => { assert.deepEqual(GEAR, { up: 15, down: 10 }); });
