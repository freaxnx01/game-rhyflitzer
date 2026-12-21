// #2133: the pure flight values the flight HUD reads -- heading, g-force, vertical speed, their formatting.
// Pure module (flighthud.js), so `node --test tests/flighthud.test.mjs` runs it. The g numbers come from
// stepPlane itself (plane.js): steady level flight 1, a 45° bank about 1.41, a pull-up above 1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANE, stepPlane } from '../plane.js';
import { JET } from '../jet.js';
import { headingDeg, loadFactor, smoothG, verticalSpeed, formatG, formatSigned } from '../flighthud.js';

const DT = 1 / 60;
const IDLE = { throttle: 0, bank: 0, pitch: 0, rudder: 0 };
const PULL = { ...IDLE, pitch: 1 };
const PUSH = { ...IDLE, pitch: -1 };
const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);

// a level flight state at the given speed and throttle, pitch at trim, over flat ground 0
const air = (v, throttle, cfg = PLANE) => ({
  x: 0, z: 0, y: 500, th: 0, v, vy: v * Math.sin(cfg.trim), pitch: cfg.trim, roll: 0, throttle, ground: false, stalled: false,
});
const step = (s, input, cfg = PLANE) => stepPlane(s, input, DT, 0, cfg);

test('headingDeg: N 000, E 090, S 180, W 270, wrapping 360 to 0 (bearing() math)', () => {
  assert.equal(headingDeg(-Math.PI / 2), 0, 'nose north (-z) reads 000');
  assert.equal(headingDeg(0), 90, 'nose east (+x) reads 090');
  assert.equal(headingDeg(Math.PI / 2), 180, 'nose south (+z) reads 180');
  assert.equal(headingDeg(Math.PI), 270, 'nose west (-x) reads 270');
  assert.equal(headingDeg(3 * Math.PI / 2), 0, 'th wraps like -pi/2');
  assert.equal(headingDeg(-Math.PI / 2 + 0.004), 0, 'just east of north rounds into 000');
  assert.equal(headingDeg(-Math.PI / 2 - 0.004), 0, '#2133: 359.77 rounds to 360, which folds to 000');
  assert.equal(headingDeg(-Math.PI / 2 - 0.01), 359, 'just west of north reads 359');
});

test('loadFactor: steady level flight reads 1', () => {
  const vEq = (0.6 * PLANE.accel - PLANE.gravPath * 9.81 * Math.sin(PLANE.trim)) / PLANE.drag;
  let s = air(vEq, 0.6);
  for (let i = 0; i < 60; i++) s = step(s, IDLE);   // a second to settle pitch and speed
  const cur = step(s, IDLE);
  close(loadFactor(s, cur, DT), 1, 0.01, 'level flight');
});

test('loadFactor: a steady 45° bank reads about 1.41', () => {
  // the edge turn's own way onto a bank: bankTo eases the roll onto its target with no rate left to overshoot
  const BANK45 = Math.PI / 4 / JET.rollMax;
  let s = air(50, 0.3, JET);
  for (let i = 0; i < 600 && Math.abs(Math.abs(s.roll) - Math.PI / 4) > 0.01; i++) s = step(s, { ...IDLE, bankTo: BANK45 }, JET);
  for (let i = 0; i < 240; i++) s = step(s, { ...IDLE, bankTo: BANK45 }, JET);   // the bank holds; the turn settles
  assert.ok(Math.abs(Math.abs(s.roll) - Math.PI / 4) < 0.05, `bank at 45°: ${s.roll}`);
  const cur = step(s, { ...IDLE, bankTo: BANK45 }, JET);
  close(loadFactor(s, cur, DT), Math.SQRT2, 0.1, 'a 45° bank');
});

test('loadFactor: a pull-up reads above 1, a gentle push-over below 1, on the ground exactly 1', () => {
  let s = air(28.4, 0.6);
  for (let i = 0; i < 30; i++) s = step(s, IDLE);
  let top = 0, pull = s;
  for (let i = 0; i < 20; i++) { const cur = step(pull, PULL); top = Math.max(top, loadFactor(pull, cur, DT)); pull = cur; }
  assert.ok(top > 1.2, `pull-up g: ${top}`);
  let gliding = air(20, 0.43);
  for (let i = 0; i < 30; i++) gliding = step(gliding, IDLE);
  let bottom = 1, push = gliding;
  for (let i = 0; i < 30; i++) { const cur = step(push, PUSH); bottom = Math.min(bottom, loadFactor(push, cur, DT)); push = cur; }
  assert.ok(bottom < 0.95, `push-over g: ${bottom}`);
  const rolling = { ...air(10, 0.5), y: 0, ground: true };
  assert.equal(loadFactor(rolling, step(rolling, { ...IDLE, throttle: 1 }), DT), 1, 'on the ground');
  assert.equal(loadFactor(null, { ground: true }, DT), 1, 'ground is 1 whatever came before');
});

test('loadFactor: clamped to 12 on a wild step, never below 0 from the magnitude', () => {
  const cur = { ...air(0, 0), vy: 300 };   // an impossible vertical lurch in one step
  assert.equal(loadFactor(air(0, 0), cur, DT), 12, 'clamped at 12');
});

test('smoothG: eases towards the target without overshooting, snapping on a big step', () => {
  assert.equal(smoothG(1, 1, DT), 1, 'already there');
  let g = 1;
  for (let i = 0; i < 600; i++) g = smoothG(g, 12, DT);
  close(g, 12, 1e-6, 'converges');
  let overshoot = false, prev = 1;
  for (let i = 0, gg = 1; i < 120; i++) { prev = gg; gg = smoothG(gg, 3, DT); if (gg > 3) overshoot = true; }
  assert.ok(!overshoot, 'never above the target');
  assert.ok(smoothG(1, 3, DT) > 1 && smoothG(1, 3, DT) < 3, 'a step eases part of the way');
  assert.equal(smoothG(5, 2, 10), 2, 'a huge dt snaps exactly');
  assert.equal(smoothG(5, 2, -1), 5, 'a negative dt moves nothing');
});

test('verticalSpeed: whole m/s, -0.4 stays 0 and -0 is folded to 0', () => {
  assert.equal(verticalSpeed(3.6), 4);
  assert.equal(verticalSpeed(-4.2), -4);
  assert.equal(verticalSpeed(-0.4), 0);
  assert.ok(!Object.is(verticalSpeed(-0.4), -0), 'no minus zero on the plate');
  assert.ok(!Object.is(verticalSpeed(-0.0001), -0), 'Math.round(-0.0001) is -0, folded');
});

test('formatG: one decimal, the OS region\'s mark (de-CH point, de-DE comma)', () => {
  assert.equal(formatG(1, 'de', 'de-CH'), '1.0');
  assert.equal(formatG(1, 'de', 'de-DE'), '1,0');
  assert.equal(formatG(1, 'de'), '1.0', 'de without a region counts the Swiss way');
  assert.equal(formatG(1.44, 'en', 'en-US'), '1.4');
  assert.equal(formatG(-2.5, 'en'), '-2.5');
});

test('formatSigned: whole numbers with a plus for climbs, a minus for sinks, bare 0', () => {
  assert.equal(formatSigned(4), '+4');
  assert.equal(formatSigned(-4), '-4');
  assert.equal(formatSigned(0), '0');
});
