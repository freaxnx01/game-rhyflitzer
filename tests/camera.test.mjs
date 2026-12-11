import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRONE, droneSway, PULL, clearFraction, aheadHeadings, pullStep, SIDE, sideOffsets, sideTarget, nextView, TRAIN_VIEWS, trainViewIndex, trainViewTarget } from '../camera.js';

test('DRONE: the agreed camera constants (#93)', () => {
  assert.deepEqual(DRONE, { rate: 2.5, aimRate: 4, aimAhead: 4, aimUp: 1, swaySide: 0.5, swayUp: 0.3, swaySideHz: 0.33, swayUpHz: 0.21 });
});

test('DRONE: lazier than the chase cam (6) and the heli cam (3)', () => {
  assert.ok(DRONE.rate < 3 && DRONE.rate > 0);
  assert.ok(DRONE.aimRate > DRONE.rate);
});

test('droneSway: zero at t = 0, bounded by the amplitudes, not constant', () => {
  assert.deepEqual(droneSway(0), { side: 0, up: 0 });
  let maxSide = 0, maxUp = 0, moved = false, prev = droneSway(0);
  for (let t = 0; t < 20; t += 1 / 60) {
    const s = droneSway(t);
    maxSide = Math.max(maxSide, Math.abs(s.side)); maxUp = Math.max(maxUp, Math.abs(s.up));
    if (Math.abs(s.side - prev.side) > 1e-6) moved = true;
    prev = s;
  }
  assert.ok(maxSide <= DRONE.swaySide + 1e-9 && maxSide > DRONE.swaySide * 0.95, `side ${maxSide}`);
  assert.ok(maxUp <= DRONE.swayUp + 1e-9 && maxUp > DRONE.swayUp * 0.95, `up ${maxUp}`);
  assert.ok(moved);
});

test('droneSway: periodic in each axis', () => {
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  const a = droneSway(1.234), b = droneSway(1.234 + 1 / DRONE.swaySideHz), c = droneSway(1.234 + 1 / DRONE.swayUpHz);
  assert.ok(close(a.side, b.side));
  assert.ok(close(a.up, c.up));
});

test('droneSway: a config overrides the amplitudes', () => {
  const s = droneSway(0.25 / 0.33, { ...DRONE, swaySide: 2, swayUp: 0 });
  assert.ok(Math.abs(s.side - 2) < 1e-6 && s.up === 0);
});

test('PULL: the agreed pull-in constants (#777)', () => {
  assert.deepEqual(PULL, { min: 0.2, inRate: 1.0, outRate: 0.4, hold: 1.5, rise: 2.5, lookAhead: 0.6, samples: 4, maxYawRate: 12, still: 0.05 });
});

test('clearFraction: 1 when the ideal spot is free', () => {
  assert.equal(clearFraction(() => false), 1);
});

test('clearFraction: finds the wall to within 2 cm, approaching from outside', () => {
  const wall = 0.537;   // points farther out than this are inside the solid
  const t = clearFraction((x) => x > wall);
  assert.ok(t <= wall && wall - t < 0.02, `t ${t}`);
});

test('clearFraction: the floor when nothing is free', () => {
  assert.equal(clearFraction(() => true), PULL.min);
});

test('clearFraction: continuous -- a wall moving 1 cm moves the result less than 3 cm', () => {
  for (let w = 0.25; w < 0.99; w += 0.01) {
    const a = clearFraction((x) => x > w), b = clearFraction((x) => x > w + 0.01);
    assert.ok(Math.abs(b - a) < 0.03, `w ${w}: ${a} -> ${b}`);
  }
});

test('aheadHeadings: one heading when the car is not turning', () => {
  assert.deepEqual(aheadHeadings(1.2, 0), [1.2]);
  assert.deepEqual(aheadHeadings(1.2, PULL.still / 2), [1.2]);
});

test('aheadHeadings: spinning, samples from now to lookAhead seconds ahead, yaw rate clamped', () => {
  const h = aheadHeadings(0, 2);
  assert.equal(h.length, PULL.samples + 1);
  assert.equal(h[0], 0);
  assert.ok(Math.abs(h[h.length - 1] - 2 * PULL.lookAhead) < 1e-12);
  const fast = aheadHeadings(0, -100);
  assert.ok(Math.abs(fast[fast.length - 1] + PULL.maxYawRate * PULL.lookAhead) < 1e-12);
});

test('pullStep: pulls in at most inRate per second, and re-arms the hold', () => {
  const s = pullStep({ pull: 1, hold: 0 }, 0.3, 0.05);
  assert.ok(Math.abs(s.pull - (1 - PULL.inRate * 0.05)) < 1e-12);
  assert.equal(s.hold, PULL.hold);
  assert.equal(pullStep({ pull: 0.32, hold: 0 }, 0.3, 0.05).pull, 0.3);   // never past the need
});

test('pullStep: holds while the hold runs, then eases out at outRate, never past the need', () => {
  let s = { pull: 0.4, hold: PULL.hold };
  for (let t = 0; t < PULL.hold - 0.1; t += 0.05) s = pullStep(s, 1, 0.05);
  assert.equal(s.pull, 0.4);
  for (let i = 0; i < 4; i++) s = pullStep(s, 1, 0.05);
  assert.ok(s.pull > 0.4 && s.pull <= 0.4 + PULL.outRate * 0.05 * 3 + 1e-12, `pull ${s.pull}`);   // 2 or 3 steps out, by float rounding of the hold
  for (let i = 0; i < 200; i++) s = pullStep(s, 0.9, 0.05);
  assert.equal(s.pull, 0.9);
});

test('pullStep: per-step change bounded at any dt up to the loop clamp', () => {
  for (const dt of [1 / 60, 1 / 30, 0.05]) {
    let s = { pull: 1, hold: 0 }, prev = 1;
    for (let i = 0; i < 400; i++) { s = pullStep(s, i % 40 < 20 ? 0.2 : 1, dt); assert.ok(Math.abs(s.pull - prev) <= PULL.inRate * dt + 1e-12); prev = s.pull; }
  }
});

// #1106: the side camera
const near = (a, b) => Math.abs(a - b) < 1e-9;
const nearAll = (a, b) => a.length === b.length && a.every((v, i) => near(v, b[i]));

test('sideOffsets derives from the chase numbers', () => {
  const o = sideOffsets({ chase: { dist: 6.9, h: 2.6 } });
  assert.ok(near(o.dist, 6.9) && near(o.h, 4.16) && near(o.back, 2.07) && o.aimBack === 0, JSON.stringify(o));
});

test('a camera.side override wins', () => {
  const o = sideOffsets({ chase: { dist: 6.9, h: 2.6 }, side: { dist: 9, h: 5, back: 1 } });
  assert.deepEqual(o, { dist: 9, h: 5, back: 1, aimBack: 0 });
});

test('a trailer moves the view back', () => {
  const o = sideOffsets({ chase: { dist: 20, h: 6.5 } }, { hitch: 5.2, length: 3.85 });
  assert.ok(near(o.aimBack, 4.525) && near(o.back, 6), JSON.stringify(o));
});

test('sideTarget sits on the left at th 0', () => {
  const t = sideTarget({ x: 0, y: 0, z: 0, th: 0 }, { dist: 5, h: 3, back: 2, aimBack: 0 }, 1);
  assert.ok(nearAll(t.eye, [-2, 3, -5]) && nearAll(t.at, [0, 1.2, 0]), JSON.stringify(t));
});

test('s = -1 mirrors to the right', () => {
  const t = sideTarget({ x: 0, y: 0, z: 0, th: 0 }, { dist: 5, h: 3, back: 2, aimBack: 0 }, -1);
  assert.ok(nearAll(t.eye, [-2, 3, 5]), JSON.stringify(t));
});

test('at th = PI the left is +z', () => {
  const t = sideTarget({ x: 0, y: 0, z: 0, th: Math.PI }, { dist: 5, h: 3, back: 2, aimBack: 0 }, 1);
  assert.ok(nearAll(t.eye, [2, 3, 5]), JSON.stringify(t));
});

test('the trailer shifts eye and look back', () => {
  const t = sideTarget({ x: 0, y: 0, z: 0, th: 0 }, { dist: 5, h: 3, back: 2, aimBack: 4 }, 1);
  assert.ok(near(t.at[0], -4) && near(t.eye[0], -6), JSON.stringify(t));
});

test('nextView_ForwardAndBack_WrapsAtBothEnds', () => {
  assert.equal(nextView(0, 1, 6), 1);
  assert.equal(nextView(5, 1, 6), 0, 'forward wraps last -> first');
  assert.equal(nextView(3, -1, 6), 2);
  assert.equal(nextView(0, -1, 6), 5, 'backward wraps first -> last');
});

test('nextView_SixForwardOrBackSteps_ReturnsToStart', () => {
  let f = 2, b = 2;
  for (let i = 0; i < 6; i++) { f = nextView(f, 1, 6); b = nextView(b, -1, 6); }
  assert.equal(f, 2);
  assert.equal(b, 2);
});

test('TRAIN_VIEWS: chase, cab, near, high, drone in that order (#501)', () => {
  assert.deepEqual(TRAIN_VIEWS.map(v => v.k), ['chase', 'cab', 'near', 'high', 'drone']);
  assert.ok(TRAIN_VIEWS[1].eye && TRAIN_VIEWS[4].drone);
  assert.equal(TRAIN_VIEWS[4].rate, DRONE.rate);
});

test('TRAIN_VIEWS: chase keeps the old numbers (#462)', () => {
  const c = TRAIN_VIEWS[0];
  assert.deepEqual([c.back, c.up, c.ahead, c.aimUp, c.rate], [14, 5, 8, 2, 4]);
});

test('TRAIN_VIEWS: high and drone sit higher than chase', () => {
  const [chase, , , high, drone] = TRAIN_VIEWS;
  assert.ok(high.up > 10 && high.up > chase.up && drone.up >= high.up);
});

test('trainViewIndex: finds a key, unknown is 0', () => {
  assert.equal(trainViewIndex('high'), 3);
  assert.equal(trainViewIndex('nope'), 0);
});

test('trainViewTarget: th = 0 puts the eye behind and the aim ahead', () => {
  const t = trainViewTarget({ x: 10, y: 1, z: 5, th: 0 }, TRAIN_VIEWS[3], 1);
  assert.ok(nearAll(t.eye, [-14, 17, 5]), JSON.stringify(t));
  assert.ok(nearAll(t.at, [14, 2, 5]), JSON.stringify(t));
});

test('trainViewTarget: th = pi/2 follows the heading', () => {
  const t = trainViewTarget({ x: 0, y: 0, z: 0, th: Math.PI / 2 }, TRAIN_VIEWS[0], 1);
  assert.ok(nearAll(t.eye, [0, 5, -14]), JSON.stringify(t));
  assert.ok(nearAll(t.at, [0, 2, 8]), JSON.stringify(t));
});

test('trainViewTarget: B (s = -1) swings the eye in front, the aim behind', () => {
  const t = trainViewTarget({ x: 0, y: 0, z: 0, th: 0 }, TRAIN_VIEWS[4], -1);
  assert.ok(t.eye[0] > 0 && t.at[0] < 0, JSON.stringify(t));
});

test('trainViewTarget: sway moves along the right vector, the same with B', () => {
  const p = { x: 0, y: 0, z: 0, th: 0 }, sw = { side: 0.5, up: 0.3 };
  const a = trainViewTarget(p, TRAIN_VIEWS[4], 1, sw), b = trainViewTarget(p, TRAIN_VIEWS[4], -1, sw);
  assert.ok(Math.abs(a.eye[2] - 0.5) < 1e-9 && Math.abs(b.eye[2] - 0.5) < 1e-9, JSON.stringify([a, b]));
  assert.ok(Math.abs(a.eye[1] - 20.3) < 1e-9, JSON.stringify(a));
});
