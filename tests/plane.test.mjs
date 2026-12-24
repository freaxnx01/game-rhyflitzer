import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANE, RUNWAY, STAND, BOUNDS, planeInput, planeStart, stepPlane, boundsTurn, planeLoad,
  runwayFrame, onStrip, inRunwayKeep, STRIP, laneShades, touchdown, PLANE_BLOCKED, planeKeyAction, CUB, PLANE_CAM,
  PLANE_VIEWS, PLANE_CAMS, PLANE_SIDE, ROAD_LAND, headTol, onRoad, planeHitBox, hitOutcome, hitDamage,
  BEAM, beamState, beamHeading, ALT_KEYS, planeAltKey, looping, rolling, CAM_LAG, lagClamp } from '../plane.js';
import { JET } from '../jet.js';

const DT = 1 / 60;
const IDLE = { throttle: 0, bank: 0, pitch: 0, rudder: 0 };
const FULL = { throttle: 1, bank: 0, pitch: 0 };
const run = (s, input, secs, ground = 0) => { for (let i = 0; i < Math.round(secs * 60); i++) s = stepPlane(s, input, DT, ground); return s; };
const air = (o) => ({ x: 0, z: 0, y: 300, th: 0, v: 30, vy: 0, pitch: PLANE.trim, roll: 0, throttle: 0.5, ground: false, stalled: false, ...o });
const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);

test('PLANE: the agreed flight constants (#1430 spec)', () => {
  assert.deepEqual(PLANE, { accel: 5.5, drag: 0.11, throttleRate: 0.6, rollDrag: 0.4, brake: 5, vRotate: 18, vLiftAuto: 23,
    vStall: 16, vFull: 24, groundPitch: 0.19, tailUpV: 10, pitchRate: 0.7, pitchMax: 0.35, pitchDownMax: 1.22, trim: 0.03, levelRate: 0.4,
    rollMax: 0.6, rollRate: 2, yawMax: 0.55, taxiTurn: 0.6, gravPath: 0.6, stallSink: 7, stallNose: -0.2, maxAgl: 600,
    softSink: 2.5, crashSink: 5, landRoll: 0.3, noseMin: -0.12, landHalfWidth: 20, overrun: 40, hitMargin: 3,
    reachCar: 12, reachFoot: 5, mass: 1, railTop: 3, topH: 2.7, hitCooldown: 0.5,
    vLoop: 38, loopRate: 1.0, loopHoldS: 1.5, vRoll: 24, rollHoldS: 0.6, rollSpin: 2.2,
    aileronSlew: 4, rollRateMax: 1.4, rollAccel: 5, spinRampS: 1, softBand: 0.3, recoverRate: 1, bankKp: 3,
    rudderYaw: 0.35, invertedBand: 1.0 });   // #2224: rollAccel bounds the roll acceleration, rollSpin is a Cub's roll rate; #2134: rudder yaw rate; #2340: pitchDownMax, the 70° dive floor; #2580: the band around 180° that keeps a released roll on its back
  assert.deepEqual(RUNWAY, { a: [-1523.8, 4700.6], b: [-1014.3, 4556.7], width: 30 });
  assert.deepEqual(STAND, { x: -1112.0, z: 4676.0, th: -1.8464 });
  assert.deepEqual(BOUNDS, { x0: -4396, x1: 4484, z0: -2116, z1: 5356 });
});

const PULL = { ...IDLE, pitch: 1 };   // #1955: ↓ / S held = pitch +1 = nose up

// #1939: a held pull at or above vLoop flies a loop that comes out level on the entry heading; #2374: only while held
const LOOP_IN_S = 0.5 + PLANE.loopHoldS + 0.2;   // #2373: up to pitchMax, the hold at the stop, then past it
test('stepPlane: from vLoop a held pull flies a full loop and comes out level, heading unchanged', () => {
  let s = run(air({ v: 48, throttle: 1 }), PULL, LOOP_IN_S);   // #2373: the held climb at pitchMax costs speed, so a loop wants a fast start
  assert.ok(looping(s), `loop started: pitch ${s.pitch}`);
  let top = 0, minV = Infinity;
  for (let i = 0; i < 7 * 60 && (top < 1.5 * Math.PI || looping(s)); i++) { s = stepPlane(s, PULL, DT, 0); top = Math.max(top, s.pitch); minV = Math.min(minV, s.v); }
  s = run(s, IDLE, 0.5);
  assert.ok(top > 1.5 * Math.PI, `went over the top: ${top}`);
  assert.ok(minV > PLANE.vStall, `never stalled: ${minV}`);
  assert.ok(!looping(s) && Math.abs(s.pitch) <= PLANE.pitchMax, `out of the loop: ${s.pitch}`);
  close(s.th, 0, 1e-9, 'heading');
  assert.equal(s.stalled, false);
});

// #2373: a climb is a climb -- the pull sits at pitchMax for loopHoldS before it becomes a loop
test('stepPlane: a pull shorter than loopHoldS at the stop climbs at pitchMax and does not loop', () => {
  const s = run(air({ v: 45, throttle: 1 }), PULL, 0.5 + PLANE.loopHoldS - 0.3);
  assert.ok(!looping(s) && Math.abs(s.pitch - PLANE.pitchMax) < 1e-9, `climbing, not looping: ${s.pitch}`);
  assert.ok(s.pull > 0 && s.pull < PLANE.loopHoldS, `pull counting: ${s.pull}`);
});

test('stepPlane: easing off the pull resets the hold, so the next climb starts from zero', () => {
  const s = run(run(air({ v: 45, throttle: 1 }), PULL, 1.2), IDLE, 0.1);
  assert.equal(s.pull, 0);
});

// #2374: letting go leaves the loop -- on its back the plane turns round and half-rolls upright, flying on normally
test('stepPlane: letting go on its back leaves the loop and half-rolls upright on the reversed heading', () => {
  const s0 = air({ v: 40, pitch: 2.4 });   // past the top, on its back
  const out = stepPlane(s0, IDLE, DT, 0);
  assert.ok(!looping(out) && out.leaving, `leaving: ${out.pitch}`);
  close(out.th, Math.PI, 1e-9, 'heading turned round');
  assert.ok(Math.abs(out.roll) > 3, `still on its back for now: ${out.roll}`);
  const s = run(out, IDLE, 5);
  assert.ok(Math.abs(s.roll) < 0.05 && s.pitch <= PLANE.pitchMax && !s.leaving, `upright: roll ${s.roll}, pitch ${s.pitch}`);
});

test('stepPlane: a bank key on its back leaves the loop and the key itself rolls it upright, then banks', () => {
  for (const [key, side] of [[ROLL_R, 1], [ROLL_L, -1]]) {
    const out = stepPlane(air({ v: 40, pitch: 2.4 }), key, DT, 0);
    assert.ok(!looping(out), `left the loop: ${out.pitch}`);
    const s = run(out, key, 4);
    assert.ok(!rolling(s) && Math.sign(s.roll) === side && Math.abs(s.roll) <= PLANE.rollMax + 1e-9, `upright and banked to the key's side: ${s.roll}`);
  }
});

test('stepPlane: letting go in the climbing quarter brings the nose down to pitchMax, no snap', () => {
  const s0 = air({ v: 45, pitch: 1.0 });
  const out = stepPlane(s0, IDLE, DT, 0);
  assert.ok(!looping(out) && out.pitch > 0.9, `no snap: ${out.pitch}`);
  const s = run(out, IDLE, 2);
  assert.ok(s.pitch <= PLANE.pitchMax + 1e-9 && !s.leaving, `nose down, normal flight: ${s.pitch}`);
});

test('stepPlane: below vLoop the pull stays clamped at pitchMax, as before', () => {
  const s = run(air({ v: 30, throttle: 0.6 }), PULL, 3);
  assert.ok(s.pitch <= PLANE.pitchMax + 1e-12, `clamped: ${s.pitch}`);
});

const PUSH = { ...IDLE, pitch: -1 };   // #1955: ↑ / W held = pitch -1 = nose down

// #2340: a held push dives the nose down to pitchDownMax (about 70°), not just the old pitchMax (20°)
test('stepPlane: a held push dives the nose down to pitchDownMax, never past it', () => {
  const s = run(air({ v: 30, throttle: 0.5 }), PUSH, 3);
  close(s.pitch, -PLANE.pitchDownMax, 1e-9, 'dived to the floor');
});

// the pull-up side is unchanged -- still clamped at pitchMax below vLoop
test('stepPlane: a held pull below vLoop still clamps at pitchMax, not pitchDownMax', () => {
  const s = run(air({ v: 30, throttle: 0.6 }), PULL, 3);
  close(s.pitch, PLANE.pitchMax, 1e-9, 'clamped at pitchMax');
});

// #2340: letting go of a dive springs the nose back up towards trim, as a released pull-up already does
test('stepPlane: released, a dive springs back towards trim', () => {
  let s = run(air({ v: 30, throttle: 0.5 }), PUSH, 2);
  s = run(s, IDLE, 1);
  assert.ok(s.pitch > -PLANE.pitchDownMax + 0.3, `sprung back towards trim: ${s.pitch}`);
});

// #2340: the dive builds speed and sink rate, as gravPath already does for a shallower dive
test('stepPlane: a held push builds speed in the dive, past level flight', () => {
  const dived = run(air({ v: 30, throttle: 0.5 }), PUSH, 4);
  const level = run(air({ v: 30, throttle: 0.5 }), IDLE, 4);
  assert.ok(dived.v > level.v, `faster in the dive: ${dived.v} vs level ${level.v}`);
  assert.ok(dived.vy < -20, `sinking fast: ${dived.vy}`);
});

// #2340: JET inherits the same 70° floor via ...PLANE
test('stepPlane: the JET dives to its own pitchDownMax too (inherited from PLANE)', () => {
  assert.equal(JET.pitchDownMax, PLANE.pitchDownMax);
  let s = air({ v: 50, throttle: 0.5 });
  for (let i = 0; i < 3 * 60; i++) s = stepPlane(s, PUSH, DT, 0, JET);
  close(s.pitch, -JET.pitchDownMax, 1e-9, 'the jet dived to the floor too');
});

// #2340: outside a loop the path now follows the nose in a dive, as a loop already does -- otherwise a 70°
// nose-down plane would fly far shallower than it points and cover more ground than its airspeed allows
test('stepPlane: outside a loop, a nose-down dive moves horizontally by v*cos(pitch), not flat v', () => {
  let s = run(air({ v: 50, throttle: 0.5 }), PUSH, 3);   // settle held at the floor, pitch pinned there
  close(s.pitch, -PLANE.pitchDownMax, 1e-9, 'pinned at the floor');
  const next = stepPlane(s, PUSH, DT, 0);
  const dx = Math.hypot(next.x - s.x, next.z - s.z);
  close(dx, next.v * Math.cos(next.pitch) * DT, 1e-6, 'horizontal move follows the nose');
  const path3d = Math.hypot(next.x - s.x, next.z - s.z, next.y - s.y) / DT;
  assert.ok(Math.abs(path3d - next.v) / next.v < 0.02, `3-D path speed close to v: ${path3d} vs ${next.v}`);
});

// nose-up (pitch >= 0) is unchanged: still exactly v*dt horizontally, whatever the pitch
test('stepPlane: a nose-up climb still moves exactly v*dt horizontally, unchanged', () => {
  let s = run(air({ v: 30, throttle: 0.6, pitch: 0.2 }), IDLE, 0.05);
  assert.ok(s.pitch > 0, `still nose up: ${s.pitch}`);
  const next = stepPlane(s, IDLE, DT, 0);
  const dx = Math.hypot(next.x - s.x, next.z - s.z);
  close(dx, next.v * DT, 1e-9, 'nose-up horizontal move unchanged');
});

test('stepPlane: in a loop the plane moves back over the top', () => {
  const s0 = air({ v: 38, pitch: Math.PI * 0.9 });
  const s = stepPlane(s0, PULL, DT, 0);
  assert.ok(s.x < s0.x, `backwards over the top: ${s.x}`);
  assert.equal(s.th, s0.th);
});

test('stepPlane: a cfg without vLoop never loops', () => {
  const { vLoop, ...noLoop } = PLANE;
  let s = air({ v: 45, throttle: 1 });
  for (let i = 0; i < 180; i++) s = stepPlane(s, PULL, DT, 0, noLoop);
  assert.ok(s.pitch <= PLANE.pitchMax + 1e-12, `no loop without vLoop: ${s.pitch}`);
});

test('stepPlane: a stall mid-loop falls out -- pitch back under pitchMax, wings level, stalled', () => {
  const heavy = { ...PLANE, gravPath: 3 };
  let s = air({ v: 38, throttle: 0, pitch: 1.2 });
  for (let i = 0; i < 600 && !s.stalled; i++) s = stepPlane(s, PULL, DT, 0, heavy);   // #2374: the pull held, so the loop runs
  assert.equal(s.stalled, true);
  assert.ok(s.pitch <= PLANE.pitchMax && s.pitch >= -Math.PI / 2, `fell out: ${s.pitch}`);
  assert.equal(s.roll, 0);
});

test('stepPlane: a stall while inverted mid-loop falls out -- heading flips by π too', () => {
  const heavy = { ...PLANE, gravPath: 5 };
  let s = air({ v: 30, throttle: 0, pitch: 2.0 });   // > π/2: already past the top, on its back
  for (let i = 0; i < 600 && !s.stalled; i++) s = stepPlane(s, PULL, DT, 0, heavy);
  assert.equal(s.stalled, true);
  assert.ok(s.pitch <= PLANE.pitchMax && s.pitch >= -Math.PI / 2, `fell out: ${s.pitch}`);
  close(s.th, Math.PI, 1e-9, 'heading flipped');
  assert.equal(s.roll, 0);
});

// #2339: the pitch >= 1.5π branch of fallOut (the heading-flip branch at pitch 2.0 is tested above) -- past 1.5π the
// attitude folds back without flipping the heading.
test('stepPlane: a stall past 1.5π mid-loop falls out via the pitch - TAU branch, heading unchanged', () => {
  const heavy = { ...PLANE, gravPath: 5 };
  let s = air({ v: 15, throttle: 0, pitch: 5.5 });   // already below vStall, past 1.5π: the pitch - TAU branch
  for (let i = 0; i < 600 && !s.stalled; i++) s = stepPlane(s, IDLE, DT, 0, heavy);
  assert.equal(s.stalled, true);
  assert.ok(s.pitch <= PLANE.pitchMax && s.pitch >= -Math.PI / 2, `fell out: ${s.pitch}`);
  close(s.th, 0, 1e-9, 'heading unchanged');
  assert.equal(s.roll, 0);
});

// #2340: fallOut's fold used to have no lower bound (only Math.min(pitch, pitchMax)) -- deep in the back of a loop,
// close to 1.5π, the fold comes out close to -π/2, well past the new 70° dive floor. It now floors there too.
test('stepPlane: a stall deep in the back of a loop falls out no steeper than pitchDownMax', () => {
  const s0 = air({ v: 10, pitch: 4.6 });   // v below vStall: an immediate stall; the back branch, close to 1.5π
  const s = stepPlane(s0, IDLE, DT, 0);
  assert.equal(s.stalled, true);
  assert.ok(s.pitch >= -PLANE.pitchDownMax - 1e-9, `fell out no steeper than the floor: ${s.pitch}`);
});

// #2340: the Venom inherits the same floor (JET.pitchDownMax via ...PLANE)
test('stepPlane: the JET falls out no steeper than its own pitchDownMax too', () => {
  const s0 = air({ v: 20, pitch: 4.6 });   // below JET.vStall (32): an immediate stall
  const s = stepPlane(s0, IDLE, DT, 0, JET);
  assert.equal(s.stalled, true);
  assert.ok(s.pitch >= -JET.pitchDownMax - 1e-9, `fell out no steeper than the floor: ${s.pitch}`);
});

// #2340: a dive into the ground is still the existing crash -- no new exploit from the deeper dive
test('stepPlane: a steep dive into the ground is still the existing crash', () => {
  let s = air({ v: 30, throttle: 0.5, y: 100 });
  let landed = null;
  for (let i = 0; i < 20 * 60 && !landed; i++) {
    const was = s.ground;
    s = stepPlane(s, PUSH, DT, 0);
    if (!was && s.ground) landed = s;
  }
  assert.ok(landed, 'reached the ground');
  assert.equal(touchdown(landed, true), 'crash');
});

// #2340: a dive recovered in time pulls back above noseMin before any ground contact -- nothing new here, the
// existing pitchRate just needed enough held pull-up time to climb out of the deeper dive
test('stepPlane: a dive recovered in time pulls back above noseMin, never touching down', () => {
  let s = run(air({ v: 30, throttle: 0.5, y: 300 }), PUSH, 1);
  s = run(s, PULL, 2);
  assert.equal(s.ground, false, 'never touched down');
  assert.ok(s.pitch > PLANE.noseMin, `recovered above noseMin: ${s.pitch}`);
});

// a stall in a rolled loop still falls out wings level -- fallOut zeroes the roll
test('stepPlane: a stall on its back in a rolled loop falls out wings level, heading flipped', () => {
  const heavy = { ...PLANE, gravPath: 5 };
  let s = air({ v: 30, throttle: 0, pitch: 2.0, roll: 2 });   // on its back, rolled, the pull held
  for (let i = 0; i < 600 && !s.stalled; i++) s = stepPlane(s, PULL, DT, 0, heavy);
  assert.equal(s.stalled, true);
  close(s.th, Math.PI, 1e-6, 'heading flipped');
  assert.ok(Math.abs(s.roll) < 0.05, `wings levelled by fallOut: ${s.roll}`);
});

const ROLL_R = { ...IDLE, bank: 1 };   // #1939: → / D held at full bank for rollHoldS rolls through
const ROLL_L = { ...IDLE, bank: -1 };
const FULL_BANK_S = 0.5 + PLANE.rollHoldS;   // #2174: the roll-rate model reaches 0.9·rollMax faster than the old bankSet ramp; the hold then counts rollHoldS before the break-through
const ROLL_THROUGH_S = FULL_BANK_S + 0.5;   // #2224: the break-through blends in over spinRampS, so the bank needs about half of it on top to pass rollMax

test('stepPlane: a held → rolls right through after the hold and wraps the roll to (-π, π]', () => {
  let s = air({ v: 35, throttle: 0.7 }), turned = 0, last = 0, rolledAt = null;
  for (let i = 0; i < 5 * 60; i++) {   // #2224: 5 s, the roll rate builds up over a second and rollSpin is 2.2 rad/s now
    s = stepPlane(s, ROLL_R, DT, 0);
    let d = s.roll - last; if (d < -Math.PI) d += 2 * Math.PI; if (d > Math.PI) d -= 2 * Math.PI; turned += d; last = s.roll;
    assert.ok(Math.abs(s.roll) <= Math.PI + 1e-9, `wrapped: ${s.roll}`);
    if (rolledAt === null && rolling(s)) rolledAt = (i + 1) / 60;
  }
  assert.ok(rolledAt !== null && rolledAt > FULL_BANK_S - 0.2, `starts only after the hold: ${rolledAt}`);
  assert.ok(turned > 1.8 * Math.PI, `all the way round: ${turned}`);
});

test('stepPlane: a held ← rolls the other way', () => {
  const s = run(air({ v: 35, throttle: 0.7 }), ROLL_L, ROLL_THROUGH_S + 0.4);
  assert.ok(rolling(s) && s.roll < 0, `rolling left: ${s.roll}`);
});

test('stepPlane: a bank key held less than rollHoldS at full bank stays a turn, at any speed', () => {
  for (const v of [30, 60]) {
    const s = run(air({ v }), ROLL_R, FULL_BANK_S - 0.35);   // #2174: FULL_BANK_S replaces the old 1.15 + rollHoldS ramp time
    assert.ok(!rolling(s) && s.roll <= PLANE.rollMax + 1e-9, `v ${v}: a turn, roll ${s.roll}`);
  }
});

test('stepPlane: below vRoll a held bank key never rolls', () => {
  const s = run(air({ v: 22, throttle: 0.5 }), ROLL_R, 3);
  assert.ok(!rolling(s), `no roll: ${s.roll}`);
});

test('stepPlane: letting go mid-roll levels the wings by the shortest way', () => {
  for (const extra of [0.2, 0.4, 0.8, 2.0]) {   // #2164: past the break-through; a release inside the free zone keeps the bank, it does not level; #2580: 1.2 released at about 160°, now inverted flight
    const s = run(run(air({ v: 40 }), ROLL_R, ROLL_THROUGH_S + extra), IDLE, 5);
    assert.ok(Math.abs(s.roll) < 0.05, `level after +${extra} s: ${s.roll}`);
  }
});

test('stepPlane: no turn while rolling', () => {
  const s0 = air({ v: 45, roll: 1.4, hold: 2 });
  assert.equal(stepPlane(s0, ROLL_R, DT, 0).th, s0.th);
});

test('stepPlane: releasing the key resets the hold, so a second press starts a fresh turn', () => {
  const s = run(run(air({ v: 40 }), ROLL_R, 1.5), IDLE, 0.1);
  assert.equal(s.hold, 0);
});

// a pull or a push ends a roll, the way a bank key ends a loop -- the wings level, the nose follows the key at once
test('stepPlane: a push mid-roll ends the roll, the nose goes down while the wings level, the bank key still held', () => {
  const s0 = run(air({ v: 40, throttle: 0.7 }), ROLL_R, ROLL_THROUGH_S + 0.4);
  assert.ok(rolling(s0), `rolling: ${s0.roll}`);
  const s1 = run(s0, { ...ROLL_R, pitch: -1 }, 0.3);
  assert.ok(s1.pitch < s0.pitch - 0.1, `nose down at once: ${s0.pitch} -> ${s1.pitch}`);
  assert.equal(s1.hold, 0);
  const s2 = run(s1, { ...ROLL_R, pitch: -1 }, 4);
  assert.ok(!rolling(s2) && !s2.rollOut, `upright: ${s2.roll}`);
});

test('stepPlane: a pull mid-roll raises the nose while the wings level, and is no loop', () => {
  const s0 = run(air({ v: 45, throttle: 0.7 }), ROLL_L, ROLL_THROUGH_S + 0.4);
  const s1 = run(s0, { ...ROLL_L, ...PULL }, 0.3);
  assert.ok(s1.pitch > s0.pitch + 0.1 && !looping(s1), `nose up, no loop: ${s0.pitch} -> ${s1.pitch}`);
  const s2 = run(s1, IDLE, 4);
  assert.ok(Math.abs(s2.roll) < 0.05, `level: ${s2.roll}`);
});

test('stepPlane: after a broken roll the held bank key only turns; let go and held again, it rolls again', () => {
  const broken = run(run(air({ v: 40, throttle: 0.7 }), ROLL_R, ROLL_THROUGH_S + 0.4), { ...ROLL_R, pitch: -1 }, 0.2);
  const held = run(broken, ROLL_R, 5);
  assert.ok(!rolling(held), `the same press only banks: ${held.roll}`);
  const again = run(run(held, IDLE, 0.1), ROLL_R, ROLL_THROUGH_S + 0.4);
  assert.ok(rolling(again), `a fresh press rolls: ${again.roll}`);
});

test('stepPlane: the JET breaks its roll on a pitch key too', () => {
  const air = { x: 0, z: 0, y: 400, th: 0, v: 100, vy: 0, pitch: JET.trim, roll: 0, throttle: 0.6, ground: false, stalled: false };
  let s = air; for (let i = 0; i < 2.2 * 60; i++) s = stepPlane(s, ROLL_R, DT, 0, JET);
  assert.ok(rolling(s, JET), `rolling: ${s.roll}`);
  let late = false;
  for (let i = 0; i < 6 * 60; i++) { s = stepPlane(s, { ...ROLL_R, pitch: -1 }, DT, 0, JET); if (i >= 4 * 60 && rolling(s, JET)) late = true; }
  assert.ok(!late, `upright and staying so with the bank key still held: ${s.roll}`);
});

test('stepPlane: a pull while rolling is ignored (no loop out of a roll)', () => {
  const s = run(air({ v: 45, roll: 2, hold: 2 }), { ...PULL, bank: 1 }, 0.2);
  assert.ok(!looping(s), `pitch ${s.pitch}`);
});

// #2374 (replaces #2339's roll inside the loop): left/right leaves the loop -- in the climbing quarter the plane banks
// on the way out, and the JET does the same
test('stepPlane: a bank key in the climbing quarter leaves the loop and banks that way', () => {
  const s = run(air({ v: 45, pitch: 1.0 }), ROLL_R, 1);
  assert.ok(!looping(s) && s.roll > 0.3, `left the loop, banked right: pitch ${s.pitch}, roll ${s.roll}`);
});

test('stepPlane: in a loop bankTo (the edge turn) does not roll the plane or end the loop', () => {
  const s = run(air({ v: 40, pitch: 1, roll: 0 }), { ...PULL, bankTo: 1 }, 1);
  assert.ok(looping(s) && Math.abs(s.roll) < 0.05, `bankTo ignored in a loop: ${s.roll}`);
});

test('stepPlane: the JET leaves a loop on a bank key too', () => {
  const s = run(air({ v: 80, pitch: 1 }), ROLL_R, 1, 0);
  let j = air({ v: 80, pitch: 1 });
  for (let i = 0; i < 60; i++) j = stepPlane(j, ROLL_R, DT, 0, JET);
  assert.ok(!looping(j, JET) && j.roll > 0.3, `the jet left the loop, banked: ${j.roll}`);
  assert.ok(!looping(s));
});

test('planeInput (#1955): Space/Alt throttle, ↓/S nose up, ↑/W nose down, A/D bank, touch unchanged, all clamped', () => {
  assert.deepEqual(planeInput({}, {}), IDLE);
  assert.deepEqual(planeInput({ Space: true, KeyD: true, ArrowDown: true }, {}), { throttle: 1, bank: 1, pitch: 1, rudder: 0 });
  assert.deepEqual(planeInput({ AltLeft: true, ArrowLeft: true, ArrowUp: true }, {}), { throttle: -1, bank: -1, pitch: -1, rudder: 0 });
  assert.equal(planeInput({ AltRight: true }, {}).throttle, -1);
  assert.equal(planeInput({ KeyS: true }, {}).pitch, 1);
  assert.equal(planeInput({ KeyW: true }, {}).pitch, -1);
  assert.equal(planeInput({ KeyW: true, KeyS: true }, {}).throttle, 0);   // W/S no longer touch the throttle
  assert.equal(planeInput({ ShiftLeft: true }, {}).pitch, 0);              // Shift is no plane key any more
  assert.equal(planeInput({ Space: true, AltLeft: true }, {}).throttle, 0);
  assert.deepEqual(planeInput({}, { g: 1, x: -0.5, y: 0.25 }), { throttle: 1, bank: -0.5, pitch: 0.25, rudder: 0 });
  assert.deepEqual(planeInput({}, { b: 1, x: 0, y: -1 }), { throttle: -1, bank: 0, pitch: -1, rudder: 0 });
  assert.equal(planeInput({ KeyD: true }, { x: 1 }).bank, 1);
  assert.equal(planeInput({ ArrowDown: true }, { y: 1 }).pitch, 1);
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

// #1946: the jet turns as tightly as it would at yawV, so a 175 m/s fighter does not need half the world for a circle
test('stepPlane: a cfg with yawV clamps the turn speed, a cfg without it turns at true physics', () => {
  const fast = stepPlane(air({ v: 150, roll: 0.6 }), { throttle: 0, bank: 1, pitch: 0 }, DT, 0, { ...PLANE, yawV: 60 });
  close(fast.th, 9.81 * Math.tan(0.6) / 60 * DT, 1e-9);
  const cub = stepPlane(air({ v: 150, roll: 0.6 }), { throttle: 0, bank: 1, pitch: 0 }, DT, 0);
  close(cub.th, 9.81 * Math.tan(0.6) / 150 * DT, 1e-9);
  // below vStall both clamp to vStall, whatever yawV says
  const slow = stepPlane(air({ v: 5, roll: 0.3 }), { throttle: 0, bank: 1, pitch: 0 }, DT, 0, { ...PLANE, yawV: 60 });
  close(slow.th, 9.81 * Math.tan(0.3) / PLANE.vStall * DT, 1e-9);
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

const [AX, AZ] = RUNWAY.a, [BX, BZ] = RUNWAY.b;
const LEN = Math.hypot(BX - AX, BZ - AZ), UX = (BX - AX) / LEN, UZ = (BZ - AZ) / LEN;   // along a → b
const strip = (along, cross = 0) => [AX + UX * along - UZ * cross, AZ + UZ * along + UX * cross];

test('runwayFrame: along from threshold 07, cross off the centreline, the measured length', () => {
  const f = runwayFrame(...strip(100, 7));
  close(f.along, 100, 1e-9); close(f.cross, 7, 1e-9); close(f.len, 529.4, 0.1);
});

test('onStrip: both thresholds and the middle count; 50 m past b and 30 m off the centreline do not', () => {
  assert.equal(onStrip(AX, AZ), true);
  assert.equal(onStrip(BX, BZ), true);
  assert.equal(onStrip((AX + BX) / 2, (AZ + BZ) / 2), true);
  assert.equal(onStrip(...strip(LEN + 50)), false);
  assert.equal(onStrip(...strip(LEN / 2, 30)), false);
});

test('touchdown: soft lands, firm is hard, steep, banked or off the strip crashes', () => {
  const down = (o) => ({ ...air({ y: 0, ground: true, pitch: 0.05 }), ...o });
  assert.equal(touchdown(down({ vy: -1.5 }), true), 'landed');
  assert.equal(touchdown(down({ vy: -3.5 }), true), 'hard');
  assert.equal(touchdown(down({ vy: -6 }), true), 'crash');
  assert.equal(touchdown(down({ vy: -1.5, roll: 0.4 }), true), 'crash');
  assert.equal(touchdown(down({ vy: -1.5, pitch: -0.2 }), true), 'crash');
  assert.equal(touchdown(down({ vy: -1.5 }), false), 'crash');
  assert.equal(touchdown(down({ vy: -1, pitch: 2 }), true), 'crash');   // #1939: touching down inside a loop
  assert.equal(touchdown(down({ vy: -1, pitch: -1.2 }), true), 'crash');   // #2340: a steep dive is still a crash
});

// #1868: every road is a strip -- a 100 m segment of width w along +x from the origin
const seg = (w, layer = 0) => ({ r: { pts: [[0, 0], [100, 0]], w, layer }, i: 0 });

test('headTol grows with the road width and is clamped', () => {
  close(headTol(4), 0.11, 1e-9);
  close(headTol(14), 0.26, 1e-9);
  assert.equal(headTol(0.3), ROAD_LAND.headMin);
  assert.equal(headTol(40), ROAD_LAND.headMax);
});

test('onRoad: on the pavement and aligned either way counts', () => {
  assert.ok(onRoad([seg(14)], 50, 6, 0.2));
  assert.ok(onRoad([seg(14)], 50, -6, Math.PI - 0.2));
  assert.equal(onRoad([seg(14)], 50, 8, 0), null);        // off the pavement
  assert.equal(onRoad([seg(14)], 50, 0, 0.4), null);      // too far off its direction
  assert.equal(onRoad([seg(5.5)], 50, 0, 0.2), null);     // a narrow road needs precision
  assert.ok(onRoad([seg(5.5)], 50, 2.5, 0.1));
  assert.equal(onRoad([seg(14, -1)], 50, 0, 0), null);    // a tunnel road never counts
  assert.equal(onRoad([], 50, 0, 0), null);
  assert.equal(onRoad([seg(14)], 120, 0, 0), null);       // past the segment's end
});

test('inRunwayKeep: the strip plus 5 m and the stand keep props off; 60 m off is free', () => {
  assert.equal(inRunwayKeep(STAND.x, STAND.z), true);
  assert.equal(inRunwayKeep(...strip(200)), true);
  assert.equal(inRunwayKeep(...strip(200, RUNWAY.width / 2 + 4)), true);
  assert.equal(inRunwayKeep(...strip(200, 60)), false);
  assert.equal(inRunwayKeep(...strip(200, 60), 50), true);   // a big prop's radius reaches in
});

test('laneShades: 12 lanes over the 30 m, a lighter strip with alternating mowing stripes', () => {
  const s = laneShades(30);
  assert.equal(s.length, 12);
  assert.ok(s.every(v => v >= 1 && v <= 1.2), 'lighter than the meadow, never glowing');
  for (let i = 2; i < s.length; i++) assert.equal(s[i], s[i - 2], 'period 2');
  assert.ok(s[0] > s[1], 'even lanes brighter');
  assert.ok(Math.abs(s.reduce((a, b) => a + b) / s.length - STRIP.lighten) < 1e-9);
  assert.equal(laneShades(31).length, 13);   // a last, narrower lane
});

test('planeHitBox: inside a box footprint below its top hits; above it and switched-off boxes do not', () => {
  const box = { x: 0, z: 0, hw: 5, hd: 5, c: 1, s: 0, h: 30 };
  assert.equal(planeHitBox([box], 6, 0, 10), box);   // within hitMargin of the wall
  assert.equal(planeHitBox([box], 0, 0, 31), null);
  assert.equal(planeHitBox([box], 20, 0, 10), null);
  assert.equal(planeHitBox([{ ...box, off: true }], 0, 0, 10), null);
});

test('planeHitBox: returns the box; bridge parapets are solid from y0 to y0 + railTop (#1868)', () => {
  const box = { x: 0, z: 0, hw: 2, hd: 2, c: 1, s: 0, h: 30 };
  assert.equal(planeHitBox([box], 0, 0, 10), box);
  assert.equal(planeHitBox([box], 0, 0, 31), null);
  const rail = { ...box, h: 2, bridge: true, y0: 20 };
  assert.equal(planeHitBox([rail], 0, 0, 21), rail);
  assert.equal(planeHitBox([rail], 0, 0, 20 - PLANE.topH - 1), null);       // clear under the deck (#2140: its top strikes it from topH below)
  assert.equal(planeHitBox([rail], 0, 0, 20 + PLANE.railTop + 0.1), null);  // over the rail
  assert.equal(planeHitBox([{ ...box, bridge: true }], 0, 0, 10), null);    // no y0: ignored as before
  // #2140: the plane's top (cfg.topH) strikes the deck's underside, a clear pass underneath does not
  const deck = { ...box, h: 2, bridge: true, y0: 12 };
  assert.equal(planeHitBox([deck], 0, 0, 12 - PLANE.topH + 0.5), deck);     // the fin cuts the deck
  assert.equal(planeHitBox([deck], 0, 0, 12 - PLANE.topH - 0.5), null);     // clear underneath
  assert.equal(planeHitBox([deck], 0, 0, 12.5), deck);                      // the parapet still hits
  assert.ok(JET.topH > 0 && PLANE.topH > 0);
});

test('hitOutcome: on the ground everything damages, in the air only the road obstacles (#1868)', () => {
  assert.equal(hitOutcome({}, true), 'damage');
  assert.equal(hitOutcome({ postauto: true }, false), 'damage');
  assert.equal(hitOutcome({ bridge: true }, false), 'damage');
  assert.equal(hitOutcome({ prop: true }, false), 'damage');
  assert.equal(hitOutcome({}, false), 'crash');
});

test('hitDamage: the car formula -- nothing at a walk, perHit at 25 m/s (#1868)', () => {
  assert.equal(hitDamage(2), 0);
  close(hitDamage(25), 0.3, 1e-9);
});

test('planeInput: E is rudder right, Q rudder left', () => {
  assert.equal(planeInput({ KeyE: true }, {}).rudder, 1);
  assert.equal(planeInput({ KeyQ: true }, {}).rudder, -1);
  assert.equal(planeInput({}, {}).rudder, 0);
});

test('stepPlane: the rudder turns the nose with the wings level, and springs back (no latch)', () => {
  const r = run(air({ v: 35 }), { ...IDLE, rudder: 1 }, 1);
  close(r.th, PLANE.rudderYaw, 0.02, 'yawed right');
  assert.equal(r.roll, 0);
  const after = run(r, IDLE, 1);
  close(after.th, r.th, 1e-9, 'no yaw after release');
});

test('stepPlane: no rudder below stall speed, in a loop or in a roll, nor on the ground', () => {
  assert.equal(run(air({ v: 10 }), { ...IDLE, rudder: 1 }, 0.5).th, 0);
  assert.equal(run(air({ v: 45, roll: 2, hold: 2 }), { ...IDLE, rudder: 1 }, 0.2).th, 0);
  assert.equal(stepPlane(planeStart(STAND, 0), { ...IDLE, rudder: 1 }, DT, 0).th, STAND.th);
});

test('planeKeyAction: E gets out on the ground and is silent in the air, Q stays blocked', () => {
  assert.equal(planeKeyAction('KeyE', true), 'leave');
  assert.equal(planeKeyAction('KeyE', false), 'block');
  assert.equal(planeKeyAction('KeyQ', false), 'block');
});

test('planeKeyAction: E leaves, R resets, car-only keys are blocked, the rest passes', () => {
  assert.equal(planeKeyAction('KeyE'), 'leave');
  assert.equal(planeKeyAction('KeyR'), 'reset');
  for (const k of ['KeyF', 'KeyO', 'KeyI']) assert.equal(planeKeyAction(k), 'block', k);
  assert.equal(planeKeyAction('KeyT'), 'pass');
  assert.equal(planeKeyAction('KeyB'), 'pass');
  assert.equal(planeKeyAction('KeyC'), 'pass');   // #1676: C cycles the plane's own camera views
  assert.ok(!PLANE_BLOCKED.includes('KeyC'));
  assert.equal(planeKeyAction('KeyN'), 'pass');   // #1867: N is the plane's nitro, it reaches stepPlaneMode
  assert.ok(!PLANE_BLOCKED.includes('KeyN'));
  assert.ok(PLANE_BLOCKED.includes('KeyH') && PLANE_BLOCKED.includes('KeyL'), 'the other car-only keys stay blocked');
  assert.ok(PLANE_BLOCKED.includes('Enter') && !PLANE_BLOCKED.includes('KeyJ') && !PLANE_BLOCKED.includes('KeyM'));
  assert.ok(!PLANE_BLOCKED.includes('KeyB'));
});

test('planeAltKey (#1955): in the plane Alt and every Alt combo are swallowed, outside it nothing', () => {
  const ev = (code, altKey = false) => ({ code, altKey });
  assert.deepEqual(ALT_KEYS, ['AltLeft', 'AltRight']);
  assert.equal(planeAltKey(ev('AltLeft'), true), true);          // keyup of a lone Alt: altKey is false there
  assert.equal(planeAltKey(ev('AltRight', true), true), true);
  assert.equal(planeAltKey(ev('ArrowLeft', true), true), true);  // Alt+← would be history back
  assert.equal(planeAltKey(ev('KeyD', true), true), true);       // Alt+D would focus the address bar
  assert.equal(planeAltKey(ev('ArrowLeft'), true), false);
  assert.equal(planeAltKey(ev('Space'), true), false);
  assert.equal(planeAltKey(ev('AltLeft', true), false), false);  // on foot / in the car Alt stays the browser's
  assert.equal(planeAltKey(ev('ArrowLeft', true), false), false);
});

test('PLANE_VIEWS: the car names without the bumper, cockpit is the only eye view (#1676)', () => {
  assert.deepEqual(PLANE_VIEWS.map(v => v.k), ['chase', 'near', 'cockpit', 'drone', 'side']);
  assert.deepEqual(PLANE_VIEWS.map(v => v.nameKey), ['camChase', 'camNear', 'camCockpit', 'camDrone', 'camSide']);
  assert.deepEqual(PLANE_VIEWS.filter(v => v.eye).map(v => v.k), ['cockpit']);
});

test('PLANE_CAMS: chase is PLANE_CAM, near is closer, drone is higher and further (#1676)', () => {
  assert.equal(PLANE_CAMS.chase, PLANE_CAM);
  assert.ok(PLANE_CAMS.near.camDist < PLANE_CAM.camDist, 'near is closer');
  assert.ok(PLANE_CAMS.drone.camDist > PLANE_CAM.camDist && PLANE_CAMS.drone.camH > PLANE_CAM.camH, 'the drone hangs back and high');
  for (const k of ['chase', 'near', 'drone']) for (const f of ['camDist', 'camH', 'camAhead', 'camUp', 'camRate', 'camSpeedRate'])
    assert.equal(typeof PLANE_CAMS[k][f], 'number', `${k}.${f}`);
  assert.ok(PLANE_SIDE.off > 0 && PLANE_SIDE.up > 0 && PLANE_SIDE.rate > 0);
});

test('CUB: the model rests on both wheels at groundPitch', () => {
  close(Math.atan((CUB.mainY - CUB.tailY) / (CUB.mainX - CUB.tailX)), PLANE.groundPitch, 0.01);
  assert.equal(CUB.span, 10.7);
});

test('index.html: a hidden #planeplate after #speedplate, its flight cells, red while stalled (#1430, #2133)', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="speedplate"[^\n]*\n\s*<div id="planeplate"[^>]*\bhidden\b/);
  for (const id of ['fl-nav', 'fl-hdg', 'fl-wind', 'fl-alt', 'fl-agl', 'fl-vs', 'fl-eng', 'fl-g', 'fl-thr']) {
    assert.ok(html.includes(`id="${id}"`), `the flight cell #${id} exists`);
  }
  assert.match(html, /#planeplate\.stall[^{]*\{[^}]*color:/, 'a stall turns the cells red');
  assert.doesNotMatch(html, /#planeplate\.cockpit/, '#2133: the glareshield plate positions are gone');
  // the green cockpit HUD's own rules, so a lost edit fails here and not only in a browser
  assert.match(html, /#jethud\{position:fixed;inset:0;width:100%;height:100%;pointer-events:none\}/, 'the HUD canvas covers the screen, sized in CSS (a scaled screen would stretch it past the edge otherwise), click-through');
  assert.match(html, /body\.jethud :is\(#speedo,#speedplate,#altplate,#fl-alt,#fl-eng,#fl-hdg\)\{display:none\}/, 'the cockpit view hides the doubled readouts');
  assert.match(html, /#planeplate #fl-alt,#planeplate #fl-eng\{position:absolute/, 'the side cells are absolutely placed (two ids, past the .plate rule)');
});

test('stepPlane: a throttle-0 glide 2 m over the ground sinks onto it (partial lift below vFull) and lands softly', () => {
  let s = air({ y: 2, v: 25, vy: -1.5, pitch: Math.asin(-1.5 / 25), throttle: 0 }), touched = null;
  for (let i = 0; i < 4 * 60 && !touched; i++) { const was = s.ground; s = stepPlane(s, IDLE, DT, 0); if (!was && s.ground) touched = s; }
  assert.ok(touched, `still airborne at y ${s.y}`);
  assert.equal(touchdown(touched, true), 'landed');
});

test('stepPlane: below vFull without enough pitch the plane sinks, at vFull and above it does not', () => {
  assert.ok(stepPlane(air({ v: 18, pitch: 0, throttle: 0.5 }), { ...IDLE, throttle: 0 }, DT, 0).vy < 0);
  assert.ok(stepPlane(air({ v: 30, pitch: 0.05, throttle: 0.5 }), IDLE, DT, 0).vy > 0);
});

test('game.js: in the plane no context action, the mirror stays off and the pontoon prompt is not offered (#1430 review)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
  assert.match(src, /function contextAction\(\) \{\n\s*if \(PLANE\.on\) return null;/);
  assert.match(src, /flying: FLY\.on \|\| FOOT\.on \|\| PLANE\.on/);
  assert.equal((src.match(/!FLY\.on && !PLANE\.on && atRhineBank\(pontoonEnv\(\)/g) || []).length, 3);
});

test('strings: the plane hint names Space and ↓, with the lift-off speed, in both languages (#1955)', async () => {
  const { STRINGS } = await import('../strings.js');
  assert.match(STRINGS.en.planeIn, /Space.*↓.*65 km\/h/);
  assert.match(STRINGS.de.planeIn, /Leertaste.*↓.*65 km\/h/);
});

test('BEAM: the agreed constants (#1945)', () => {
  assert.deepEqual(BEAM, { agl: 150, v: 28, throttle: 0.6, minRun: 20 });
});

test('beamState: 150 m above the ground, airborne, level, at cruise (#1945)', () => {
  assert.deepEqual(beamState(10, 20, 1.2, 300), { x: 10, z: 20, y: 450, th: 1.2, v: 28, vy: 0, pitch: PLANE.trim, roll: 0, throttle: 0.6, ground: false, stalled: false });
});

test('beamState: flies on by itself for 10 s (#1945)', () => {
  const s = run(beamState(10, 20, 1.2, 300), IDLE, 10, 300);
  assert.equal(s.ground, false);
  assert.equal(s.stalled, false);
  assert.ok(s.v > PLANE.vFull, `v ${s.v}`);
  assert.ok(s.y - 300 > 100, `agl ${s.y - 300}`);
});

test('beamHeading: the bearing from the plane to the target (#1945)', () => {
  close(beamHeading({ x: 0, z: 0, th: 3 }, 100, 0), 0, 1e-9);
  close(beamHeading({ x: 0, z: 0, th: 3 }, 0, 100), Math.PI / 2, 1e-9);
});

test('beamHeading: closer than minRun keeps the heading (#1945)', () => {
  assert.equal(beamHeading({ x: 0, z: 0, th: 3 }, 5, 5), 3);
});

// #2174: one continuous roll-rate model -- a trace of one step each, no step in the roll rate whatever the key does
function trace(s, schedule) {   // schedule: [[seconds, input], ...]
  const rolls = [s.roll];
  for (const [secs, input] of schedule) for (let i = 0; i < Math.round(secs * 60); i++) { s = stepPlane(s, input, DT, 0); rolls.push(s.roll); }
  return { s, rolls };
}
const dAng = (a, b) => { let d = b - a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };
// #2224: the roll rate each step reads back out of the trace -- roll[i] - roll[i-1] over dt
const rateSteps = (rolls) => { const r = []; for (let i = 1; i < rolls.length; i++) r.push(dAng(rolls[i - 1], rolls[i]) / DT); return r; };

test('stepPlane: tap ×3, hold, release has a bounded roll acceleration and rate (#2224)', () => {
  const { rolls } = trace(air({ v: 50, throttle: 0.7 }),
    [[0.12, ROLL_R], [0.3, IDLE], [0.12, ROLL_R], [0.3, IDLE], [0.12, ROLL_R], [0.5, IDLE], [2.5, ROLL_R], [3, IDLE]]);
  const rates = rateSteps(rolls);
  let worst = 0; for (let i = 1; i < rates.length; i++) worst = Math.max(worst, Math.abs(rates[i] - rates[i - 1]));
  assert.ok(worst <= 0.1 + 1e-9, `rate change per step ${worst} rad/s`);
  assert.ok(Math.max(...rates.map(Math.abs)) <= 2.4 + 1e-9, 'rate cap');
});

test('stepPlane: the break-through builds the rate up, it does not jump (#2224)', () => {
  const { rolls } = trace(air({ v: 50 }), [[3, ROLL_R]]);
  const rates = rateSteps(rolls);
  assert.ok(rates.some((r) => r > 1.8), 'it does roll');
  for (let i = 1; i < rates.length; i++) assert.ok(Math.abs(rates[i] - rates[i - 1]) <= 0.1 + 1e-9, `jump at step ${i}`);
});

test('stepPlane: released mid-roll the rate dies away before the wings level back (#2224)', () => {
  const rolling3 = run(air({ v: 50 }), ROLL_R, 2.2);
  const { rolls } = trace(rolling3, [[3, IDLE]]);
  const rates = rateSteps(rolls);
  const sign = Math.sign(rates[0]);
  const zero = rates.findIndex((r) => Math.sign(r) !== sign);
  assert.ok(zero === -1 || zero > 0.2 * 60, `reversal only after ${zero / 60} s`);
  assert.ok(Math.abs(run(rolling3, IDLE, 8).roll) < 0.05, 'ends level');
});

test('stepPlane: a 0.12 s tap tilts 2–8° and stays (#2224)', () => {
  const s = run(run(air({ v: 50 }), ROLL_R, 0.12), IDLE, 3);
  assert.ok(s.roll > 0.035 && s.roll < 0.14, `tap: ${s.roll}`);
  assert.ok(Math.abs(s.rollRate) < 1e-3, `rate ran out: ${s.rollRate}`);
});

test('stepPlane: three taps add up and stay under the soft limit (#2174)', () => {
  let s = air({ v: 35 });
  const one = run(run(s, ROLL_R, 0.12), IDLE, 0.4).roll;   // #2224: taps are the 0.12 s ones of the tilt test above
  for (let i = 0; i < 3; i++) s = run(run(s, ROLL_R, 0.12), IDLE, 0.4);
  assert.ok(s.roll > 2 * one && s.roll < PLANE.rollMax, `three taps: ${s.roll} vs one ${one}`);
});

test('stepPlane: the opposite key tilts back through level (#2174)', () => {
  const right = run(run(air({ v: 35 }), ROLL_R, 0.3), IDLE, 1);
  const left = run(right, { ...IDLE, bank: -1 }, 1.5);
  assert.ok(right.roll > 0.15 && left.roll < -0.1, `right ${right.roll} → left ${left.roll}`);
});

test('stepPlane: the soft limit holds the bank at ~rollMax until the hold breaks through (#2174)', () => {
  const s = run(air({ v: 40 }), ROLL_R, 1.0);
  assert.ok(s.roll > 0.45 && s.roll <= PLANE.rollMax + 0.05 && !rolling(s), `limit: ${s.roll}`);
});

test('stepPlane: a held key rolls through from vRoll and wraps (#1939)', () => {
  let s = air({ v: 40 }), turned = 0;
  for (let i = 0; i < 5 * 60; i++) { const n = stepPlane(s, ROLL_R, DT, 0); turned += dAng(s.roll, n.roll); s = n; }
  assert.ok(turned > 2 * Math.PI, `a full turn: ${turned}`);
});

test('stepPlane: below vRoll a held key never rolls (#1939)', () => {
  assert.ok(!rolling(run(air({ v: PLANE.vRoll - 3 }), ROLL_R, 5)));
});

test('stepPlane: released mid-roll the wings level by the shortest way, no latch left (#2174)', () => {
  // all past the break-through (~1.3 s); a release inside the free zone latches
  // #2580: 2.5-3.4 s releases on its back and stays there
  for (const hold of [2.0, 2.4, 3.5, 3.7]) {
    const s = run(run(air({ v: 40 }), ROLL_R, hold), IDLE, 6);
    assert.ok(Math.abs(s.roll) < 0.05, `level after ${hold}s: ${s.roll}`);
  }
});

test('stepPlane: bankTo (edge turn) steers the roll to the target, 0 levels the wings (#2174)', () => {
  const tilted = run(air({ v: 35 }), ROLL_R, 0.5);
  assert.ok(Math.abs(run(tilted, { ...IDLE, bankTo: 0 }, 3).roll) < 0.05);
  const toward = run(air({ v: 35 }), { ...IDLE, bankTo: 1 }, 3).roll;
  assert.ok(toward > 0.45 && toward < PLANE.rollMax + 0.05, `towards the limit: ${toward}`);
});

test('stepPlane: ground states carry no aileron or roll rate (#2174)', () => {
  const g = stepPlane(planeStart(STAND, 0), { ...IDLE, bank: 1 }, DT, 0);
  assert.equal(g.aileron, undefined); assert.equal(g.rollRate, undefined);
});

test('stepPlane: pitch still springs back to trim, throttle stays latched (#2164)', () => {
  const s = run(air({ pitch: 0.3, roll: 0.5, bankSet: 0.8 }), IDLE, 8);
  assert.ok(Math.abs(s.pitch - PLANE.trim) < 0.05);
});

test('stepPlane: the ground never carries a latched bank (#2164)', () => {
  const g = stepPlane(planeStart(STAND, 0), { ...IDLE, bank: 1 }, DT, 0);
  assert.equal(g.bankSet, undefined);
});

test('PLANE_CAM: a closer chase than the heli, settling 10 m behind and 3 m over the plane (#1629)', async () => {
  const { HELI, heliChaseFrom, heliChaseStep } = await import('../heli.js');
  assert.deepEqual(PLANE_CAM, { camDist: 10, camH: 3, camAhead: 4, camUp: 2.2, camRate: 8.5, camSpeedRate: 3 });
  assert.ok(PLANE_CAM.camDist < HELI.camDist && PLANE_CAM.camH < HELI.camH, 'closer and lower than the heli cam');
  const p = { x: 0, y: 0, z: 0 }, th = 0.7;
  const settled = (v) => { let c = heliChaseFrom({ x: 20, y: 10, z: 20 }, p, th, PLANE_CAM);
    for (let i = 0; i < 600; i++) c = heliChaseStep(c, p, th, v, DT, PLANE_CAM); return c; };
  const c = settled(0);
  close(c.pos.x, -10 * Math.cos(th), 0.05, 'pos.x'); close(c.pos.y, 3, 0.05, 'pos.y'); close(c.pos.z, -10 * Math.sin(th), 0.05, 'pos.z');
  close(c.look.x, 4 * Math.cos(th), 0.05, 'look.x'); close(c.look.y, 2.2, 0.05, 'look.y'); close(c.look.z, 4 * Math.sin(th), 0.05, 'look.z');
  close(Math.hypot(settled(50).pos.x, settled(50).pos.z), 17.5, 0.1, 'the distance grows with speed');
});

// #2340: in a steep dive the eased chase cam lags the plane's height more than before -- CAM_LAG bounds how far
// game.js may let the camera (or its look point) trail the goal height before it snaps closer
test('CAM_LAG / lagClamp: clamps a value to within max of the target, otherwise unchanged (#2340)', () => {
  assert.equal(CAM_LAG, 4);
  assert.equal(lagClamp(10, 0, 4), 4);
  assert.equal(lagClamp(-10, 0, 4), -4);
  assert.equal(lagClamp(2, 0, 4), 2);
});

// #2140: K on the carrier deck is the catapult -- a plane action, no longer one of the car-only blocked keys
test('planeKeyAction_kOnTheGround_isTheCatapult', () => {
  assert.equal(planeKeyAction('KeyK', true), 'catapult');
  assert.equal(planeKeyAction('KeyK', false), 'catapult');
  assert.ok(!PLANE_BLOCKED.includes('KeyK'));
});

// #2580: a bank key let go upside down keeps the plane on its back
const offBack = (s) => Math.abs(Math.PI - Math.abs(s.roll));   // rad away from exactly inverted
const onBack = (o) => air({ v: 40, throttle: 0.8, roll: Math.PI - 0.02, inverted: true, ...o });

test('stepPlane: a bank key released upside down stays inverted, both ways and on both sides of 180° (#2580)', () => {
  for (const key of [ROLL_R, ROLL_L]) for (const hold of [2.6, 2.9, 3.2]) {
    const s = run(run(air({ v: 40, throttle: 0.8 }), key, hold), IDLE, 10);
    assert.ok(s.inverted && offBack(s) < 0.05, `bank ${key.bank}, ${hold} s: ${s.roll}`);
    assert.ok(Math.abs(s.pitch - PLANE.trim) < 0.05 && Math.abs(s.y - 300) < 30, `holds its height: ${s.y}`);
  }
});

test('stepPlane: an early release that coasts towards 180° still levels (#2580)', () => {
  const s = run(run(air({ v: 40 }), ROLL_R, 2.4), IDLE, 6);
  assert.ok(!s.inverted && Math.abs(s.roll) < 0.05, `level: ${s.roll}`);
});

test('stepPlane: a touch stick springing back through half way is a release too (#2580)', () => {
  const half = run(run(air({ v: 40, throttle: 0.8 }), ROLL_R, 2.8), { ...IDLE, bank: 0.5 }, 0.05);
  const s = run(half, IDLE, 6);
  assert.ok(s.inverted && offBack(s) < 0.05, `on its back: ${s.roll}`);
});

test('stepPlane: settling on its back keeps the roll acceleration bounded (#2580)', () => {
  const rates = rateSteps(trace(air({ v: 50, throttle: 0.7 }), [[3.2, ROLL_R], [5, IDLE]]).rolls);
  for (let i = 1; i < rates.length; i++) assert.ok(Math.abs(rates[i] - rates[i - 1]) <= 0.1 + 1e-9, `jump at step ${i}`);
});

test('stepPlane: inverted, a pull lowers the nose and a push raises it, within the usual limits (#2580)', () => {
  const pulled = run(onBack(), PULL, 0.5), pushed = run(onBack(), PUSH, 0.3);
  assert.ok(pulled.inverted && pulled.pitch < PLANE.trim - 0.3, `towards the ground: ${pulled.pitch}`);
  assert.ok(pushed.inverted && pushed.pitch > PLANE.trim + 0.15, `towards the sky: ${pushed.pitch}`);
  assert.ok(run(onBack({ y: 550 }), PULL, 3).pitch >= -PLANE.pitchDownMax - 1e-9);
  const climb = run(onBack({ v: 60, throttle: 1 }), PUSH, 3);   // longer than loopHoldS, above vLoop
  assert.ok(climb.inverted && climb.pitch <= PLANE.pitchMax + 1e-9 && !looping(climb), `no loop: ${climb.pitch}`);
});

test('stepPlane: from its back either bank key rolls at once, from both sides of 180° (#2580)', () => {
  for (const roll of [Math.PI - 0.02, -Math.PI + 0.02]) for (const key of [ROLL_R, ROLL_L]) {
    const rates = rateSteps(trace(onBack({ roll }), [[0.4, key]]).rolls);
    assert.ok(rates.at(-1) * key.bank > 0.8, `roll ${roll}, bank ${key.bank}: ${rates.at(-1)} rad/s`);
    const s = run(run(onBack({ roll }), key, 1.3), IDLE, 6);
    assert.ok(!s.inverted && Math.abs(s.roll) < 0.05, `upright: ${s.roll}`);
  }
});

test('stepPlane: a short tap on its back settles there again (#2580)', () => {
  const s = run(run(onBack(), ROLL_R, 0.15), IDLE, 6);
  assert.ok(s.inverted && offBack(s) < 0.05, `on its back: ${s.roll}`);
});

test('stepPlane: rolling out with the pull held ends upright (#2580)', () => {
  const s = run(run(onBack({ v: 45 }), { ...PULL, bank: 1 }, 1.4), IDLE, 6);
  assert.ok(!s.inverted && Math.abs(s.roll) < 0.05, `upright: ${s.roll}`);
});

test('stepPlane: a stall ends inverted flight, and it does not come back with the speed (#2580)', () => {
  const s0 = onBack({ v: PLANE.vStall - 1, throttle: 1, y: 500 });
  assert.equal(stepPlane(s0, IDLE, DT, 0).inverted, undefined);
  const s = run(s0, IDLE, 8);
  assert.ok(s.v > PLANE.vStall && !s.inverted && Math.abs(s.roll) < 0.05, `recovered: v ${s.v}, roll ${s.roll}`);
});

test('stepPlane: the edge turn rolls an inverted plane upright and turns it (#2580)', () => {
  const turned = run(onBack(), { ...IDLE, bank: 1, bankTo: 1 }, 5);
  assert.ok(!turned.inverted && turned.roll > 0.4 && turned.roll < PLANE.rollMax + 0.05 && turned.th > 0.1, `roll ${turned.roll}, th ${turned.th}`);
  const level = run(onBack(), { ...IDLE, bankTo: 0 }, 6);   // the nose already points home: bank 0 is no release
  assert.ok(!level.inverted && Math.abs(level.roll) < 0.05, `level: ${level.roll}`);
});

test('stepPlane: no turn and no rudder on its back; touching down there is a crash (#2580)', () => {
  const s = run(onBack(), { ...IDLE, rudder: 1 }, 1);
  assert.equal(s.th, 0);
  assert.equal(touchdown({ ...s, vy: -1 }, true), 'crash');
});

// #2140: the carrier's boxes (island, parked jets) crash a plane even on the ground; every other box only damages there
test('hitOutcome: a carrier box crashes on the ground too (#2140)', () => {
  assert.equal(hitOutcome({ carrier: true }, true), 'crash');
  assert.equal(hitOutcome({ carrier: true }, false), 'crash');
  assert.equal(hitOutcome({}, true), 'damage');
});
