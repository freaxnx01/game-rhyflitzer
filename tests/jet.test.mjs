// #1946: the Venom J-1648 as a flyable jet -- its numbers, its stand on the strip's east end, the pilot's eye under the
// canopy, the scaled cameras and the flyer table. Pure, so `node --test tests/jet.test.mjs` runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JET, JET_LIFT, JET_STAND, JET_EYE, JET_CAMS, JET_SIDE, FLYERS, standOnRunway, GEAR, gearDown } from '../jet.js';
import { PLANE, STAND, PLANE_CAMS, PLANE_SIDE, RUNWAY, onStrip, runwayFrame, planeStart, stepPlane, touchdown, looping, rolling } from '../plane.js';
import { CUB_EYE, GAUGE } from '../cubshape.js';
import { JET_GAUGE, cockpitAt } from '../jetcockpit.js';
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

// #1939: the jet loops and rolls too, from its own speeds, with a slower, bigger loop
test('JET: loops from 80 m/s at 0.8 rad/s, rolls from its vFull 45 m/s after the 0.6 s hold', () => {
  assert.equal(JET.vLoop, 80);
  assert.equal(JET.loopRate, 0.8);
  assert.equal(JET.vRoll, JET.vFull);
  assert.equal(JET.vRoll, 45);
  assert.ok(JET.vLoop > JET.vFull);
});

test('JET: a held pull at 85 m/s loops and comes out level; a bank key held past the hold rolls, a short one turns', () => {
  const air = (o) => ({ x: 0, z: 0, y: 400, th: 0, v: 85, vy: 0, pitch: JET.trim, roll: 0, throttle: 0.6, ground: false, stalled: false, ...o });
  let s = run(air(), { throttle: 0, bank: 0, pitch: 1 }, 0.5 + JET.loopHoldS + 0.3, JET);   // #2373: the pull held at the stop first
  assert.ok(looping(s, JET), `looping: ${s.pitch}`);
  let minV = Infinity, top = 0;
  for (let i = 0; i < 12 * 60 && (top < 1.5 * Math.PI || looping(s, JET)); i++) { s = stepPlane(s, { throttle: 0, bank: 0, pitch: 1 }, DT, 0, JET); top = Math.max(top, s.pitch); minV = Math.min(minV, s.v); }   // #2374: only while the pull is held
  s = run(s, { throttle: 0, bank: 0, pitch: 0 }, 0.5, JET);
  assert.ok(!looping(s, JET) && minV > JET.vStall, `out level: pitch ${s.pitch}, slowest ${minV}`);
  const R = { throttle: 0, bank: 1, pitch: 0 };
  assert.ok(rolling(run(air({ v: 100 }), R, 2.2, JET), JET), 'held long: rolling');
  assert.ok(!rolling(run(air({ v: 100 }), R, 1.2, JET), JET), 'held short: a turn');
  assert.ok(!rolling(run(air({ v: 40, throttle: 0.3 }), R, 3, JET), JET), 'below vRoll: never');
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
  assert.equal(FLYERS.venom.jet, true);   // #2691: what both jets share is asked of this flag
  assert.equal(FLYERS.cub.jet, undefined);
});

// #2132: each row also carries the dial table its needles are read off and the cabin points cockpitNdc projects
test('FLYERS: the Cub reads its own dials, the Venom the jet scale, and both name the points cockpitNdc probes', () => {
  assert.equal(FLYERS.cub.gauge, GAUGE);
  assert.equal(FLYERS.venom.gauge, JET_GAUGE);
  assert.deepEqual(Object.keys(FLYERS.cub.probe), ['panelTop', 'topRail', 'cowlEnd', 'shieldFront', 'gaugeTop']);
  assert.deepEqual(Object.keys(FLYERS.venom.probe), ['panelTop', 'topRail', 'sight', 'noseEnd']);
  for (const row of Object.values(FLYERS)) for (const [k, p] of Object.entries(row.probe)) {
    assert.equal(p.length, 2, `${k} is an [x, y] pair`);
    assert.ok(p.every(Number.isFinite), `${k} is a pair of numbers`);
  }
  assert.deepEqual(FLYERS.venom.probe, cockpitAt(JET_EYE).probe, 'the jet\'s come from its cockpit numbers, eye and all');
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

test('JET: a bank key released upside down stays inverted, a pull there lowers the nose (#2580)', () => {
  assert.equal(JET.invertedBand, PLANE.invertedBand);
  let s = { x: 0, z: 0, y: 400, th: 0, v: 100, vy: 0, pitch: JET.trim, roll: 0, throttle: 0.6, ground: false, stalled: false };
  const fly = (input, secs) => { for (let i = 0; i < Math.round(secs * 60); i++) s = stepPlane(s, input, DT, 0, JET); };
  fly({ throttle: 0, bank: 1, pitch: 0 }, 2.9);
  fly({ throttle: 0, bank: 0, pitch: 0 }, 6);
  assert.ok(s.inverted && Math.PI - Math.abs(s.roll) < 0.05, `on its back: ${s.roll}`);
  fly({ throttle: 0, bank: 0, pitch: 1 }, 0.5);
  assert.ok(s.inverted && s.pitch < JET.trim - 0.3, `towards the ground: ${s.pitch}`);
});
