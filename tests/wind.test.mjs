import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWind, windTowards, intoWindEnd, endPose, sockPose, windText, SOCK } from '../wind.js';
import { RUNWAY } from '../plane.js';

const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
const dist = (x0, z0, x1, z1) => Math.hypot(x0 - x1, z0 - z1);

test('parseWind: the Open-Meteo `current` block', () => {
  assert.deepEqual(parseWind({ current: { wind_speed_10m: 3.4, wind_direction_10m: 239.6, wind_gusts_10m: 5.1 } }),
    { speed: 3.4, from: 239.6, gust: 5.1 });
  assert.deepEqual(parseWind({ current: { wind_speed_10m: 0, wind_direction_10m: 0 } }), { speed: 0, from: 0, gust: 0 },
    'no gust field: falls back to speed');
});

test('parseWind: rejects anything malformed, never throws', () => {
  assert.equal(parseWind(null), null);
  assert.equal(parseWind({}), null, 'no current block');
  assert.equal(parseWind({ current: {} }), null, 'missing speed/direction');
  assert.equal(parseWind({ current: { wind_speed_10m: NaN, wind_direction_10m: 10 } }), null);
  assert.equal(parseWind({ current: { wind_speed_10m: 3, wind_direction_10m: 'north' } }), null);
  assert.equal(parseWind({ current: { wind_speed_10m: -1, wind_direction_10m: 10 } }), null, 'negative speed');
});

test('windTowards: the unit vector the wind blows towards, from where it blows FROM', () => {
  const n = windTowards(0); close(n.x, 0, 1e-9); close(n.z, 1, 1e-9, 'from the north: blows south (+z)');
  const e = windTowards(90); close(e.x, -1, 1e-9, 'from the east: blows west (-x)'); close(e.z, 0, 1e-9);
  const s = windTowards(180); close(s.x, 0, 1e-9); close(s.z, -1, 1e-9, 'from the south: blows north (-z)');
  const w = windTowards(270); close(w.x, 1, 1e-9, 'from the west: blows east (+x)'); close(w.z, 0, 1e-9);
});

// RUNWAY a->b (the '07' roll direction) bears about 074 deg; b->a (the '25' roll direction) about 254 deg.
// Real-world convention picks the runway number nearest the wind's FROM bearing / 10, so wind from ~070 flies '07'
// and wind from ~250 flies '25' -- the plane rolls facing the direction the wind is coming from, a headwind.
test('intoWindEnd: calm or a crosswind tie keeps 07', () => {
  assert.equal(intoWindEnd(RUNWAY, null), '07');
  assert.equal(intoWindEnd(RUNWAY, { speed: 0, from: 250, gust: 0 }), '07');
});

test('intoWindEnd: wind from ~070 (down the 07 heading) flies 07, from ~250 flies 25', () => {
  assert.equal(intoWindEnd(RUNWAY, { speed: 4, from: 70, gust: 4 }), '07');
  assert.equal(intoWindEnd(RUNWAY, { speed: 4, from: 250, gust: 4 }), '25');
});

test('endPose: 07 sits within 30 m of threshold a, heading a->b; 25 within 30 m of b, heading b->a', () => {
  const p07 = endPose(RUNWAY, '07'), p25 = endPose(RUNWAY, '25');
  assert.ok(dist(p07.x, p07.z, ...RUNWAY.a) < 30, p07);
  assert.ok(dist(p25.x, p25.z, ...RUNWAY.b) < 30, p25);
  close(Math.abs(p07.th - p25.th), Math.PI, 1e-6, 'opposite headings');
  const [ax, az] = RUNWAY.a, [bx, bz] = RUNWAY.b;
  close(p07.th, Math.atan2(bz - az, bx - ax), 1e-9, '07 heads along a->b');
});

test('sockPose: droop is 1 (limp) at 0 m/s, 0 (horizontal) from droopMinV m/s', () => {
  const calm = sockPose(null, undefined, 1 / 60);
  close(calm.droop, 1, 1e-9, calm);
  const blowing = sockPose({ speed: SOCK.droopMinV, from: 90, gust: SOCK.droopMinV }, undefined, 1 / 60);
  close(blowing.droop, 0, 1e-9, blowing);
  const half = sockPose({ speed: SOCK.droopMinV / 2, from: 90, gust: SOCK.droopMinV / 2 }, undefined, 1 / 60);
  close(half.droop, 0.5, 1e-9, half);
});

test('sockPose: the yaw eases towards the target and never overshoots it, however large the step', () => {
  const target = Math.atan2(windTowards(90).z, windTowards(90).x);
  const wind = { speed: 5, from: 90, gust: 5 };
  const soon = sockPose(wind, { yaw: 0, droop: 1, flutter: 0, t: 0 }, 1 / 60);
  assert.ok(Math.abs(soon.yaw) > 0 && Math.abs(soon.yaw) < Math.abs(target) + 1e-9, soon);
  const settled = sockPose(wind, { yaw: 0, droop: 1, flutter: 0, t: 0 }, 100);
  close(settled.yaw, target, 1e-9, 'a huge dt lands exactly on target, never past it');
});
