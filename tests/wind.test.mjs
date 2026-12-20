import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWind, windTowards, intoWindEnd, endPose, sockPose, sockLift, sockSpine, sockPlacement, boardPlacement,
  windBoardLines, windText, STALE_MS, SOCK } from '../wind.js';
import { RUNWAY, STAND } from '../plane.js';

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

// #2330: sockLift replaces the old linear droop -- clearly lifted from about 1 m/s, fully horizontal from droopMinV (4)
test('sockLift: 0 at 0 m/s, about 0.44 at 1, 0.75 at 2, 1 at 4 and past it', () => {
  close(sockLift(0), 0, 1e-9);
  close(sockLift(1), 0.4375, 1e-9);
  close(sockLift(2), 0.75, 1e-9);
  close(sockLift(4), 1, 1e-9);
  close(sockLift(8), 1, 1e-9);
});

test('sockPose: droop is 1 - sockLift, 1 (limp) at 0 m/s, 0 (horizontal) from droopMinV m/s', () => {
  const calm = sockPose(null, undefined, 1 / 60);
  close(calm.droop, 1, 1e-9, calm);
  const blowing = sockPose({ speed: SOCK.droopMinV, from: 90, gust: SOCK.droopMinV }, undefined, 1 / 60);
  close(blowing.droop, 0, 1e-9, blowing);
  const light = sockPose({ speed: 1, from: 90, gust: 1 }, undefined, 1 / 60);
  close(light.droop, 1 - 0.4375, 1e-9, light);
});

test('sockPose: the yaw eases towards the target and never overshoots it, however large the step', () => {
  const target = Math.atan2(windTowards(90).z, windTowards(90).x);
  const wind = { speed: 5, from: 90, gust: 5 };
  const soon = sockPose(wind, { yaw: 0, droop: 1, flutter: 0, t: 0 }, 1 / 60);
  assert.ok(Math.abs(soon.yaw) > 0 && Math.abs(soon.yaw) < Math.abs(target) + 1e-9, soon);
  const settled = sockPose(wind, { yaw: 0, droop: 1, flutter: 0, t: 0 }, 100);
  close(settled.yaw, target, 1e-9, 'a huge dt lands exactly on target, never past it');
});

test('sockSpine: droop 0 is straight (no sag), point count matches the segments asked for', () => {
  const straight = sockSpine(0, 0, 20, 3.5);
  assert.equal(straight.length, 21);
  for (const p of straight) close(p.y, 0, 1e-9, p);
  close(straight[0].x, 0, 1e-9);
  close(straight[straight.length - 1].x, 3.5, 1e-6);
});

test('sockSpine: limp (droop 1) sags more near the tip than near the mouth', () => {
  const limp = sockSpine(1, 0, 20, 3.5);
  const early = limp[0].y - limp[5].y;    // first quarter's drop (y decreases downward)
  const late = limp[15].y - limp[20].y;   // last quarter's drop
  assert.ok(late > early, { early, late });
  // y never rises back up along the length
  for (let i = 1; i < limp.length; i++) assert.ok(limp[i].y <= limp[i - 1].y, limp);
});

test('sockPlacement: 07 sits left of the strip (north) near threshold a, 25 left of its own roll (south) near b', () => {
  const s07 = sockPlacement(RUNWAY, '07'), s25 = sockPlacement(RUNWAY, '25');
  assert.ok(dist(s07.x, s07.z, ...RUNWAY.a) < 80, s07);
  assert.ok(s07.z < RUNWAY.a[1], 'north of threshold a (smaller z)');
  assert.ok(dist(s25.x, s25.z, ...RUNWAY.b) < 80, s25);
  assert.ok(s25.z > RUNWAY.b[1], 'south of threshold b (larger z)');
});

test('boardPlacement: sits on the stand\'s side of the centreline, near the stand\'s along-track position', () => {
  const board = boardPlacement(RUNWAY, STAND);
  const [ax, az] = RUNWAY.a, [bx, bz] = RUNWAY.b, len = dist(ax, az, bx, bz);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const standCross = -(STAND.x - ax) * uz + (STAND.z - az) * ux;
  const boardCross = -(board.x - ax) * uz + (board.z - az) * ux;
  assert.equal(Math.sign(standCross), Math.sign(boardCross), 'same side as the stand');
  close(boardCross, 28 * Math.sign(standCross), 1e-6);
  // yaw faces the stand
  const toStand = Math.atan2(STAND.z - board.z, STAND.x - board.x);
  close(board.th, toStand, 1e-6);
});

test('windBoardLines: a real reading shows speed, direction and the take-off direction, de and en', () => {
  const wind = { speed: 2, from: 112, gust: 2 };
  const de = windBoardLines(wind, 'de', 0, RUNWAY);
  assert.ok(de.wind.includes('2 m/s') && de.wind.includes('OSO'), de);
  assert.equal(intoWindEnd(RUNWAY, wind), '07');
  assert.equal(de.takeoff, 'Start nach Osten');   // wind from the east-south-east: roll east, into it
  assert.equal(windBoardLines({ speed: 4, from: 250, gust: 4 }, 'en', 0, RUNWAY).takeoff, 'Take off to the west');
  const en = windBoardLines(wind, 'en', 0, RUNWAY);
  assert.ok(en.wind.includes('2 m/s') && en.wind.includes('ESE'), en);
});

test('windBoardLines: calm (under 0.5 m/s) says so, no number', () => {
  const lines = windBoardLines({ speed: 0.2, from: 10, gust: 0.2 }, 'de', 0, RUNWAY);
  assert.ok(!/\d+ m\/s/.test(lines.wind), lines);
});

test('windBoardLines: no reading (null) says so, no number', () => {
  const lines = windBoardLines(null, 'en', 0, RUNWAY);
  assert.ok(!/\d+ m\/s/.test(lines.wind), lines);
  assert.ok(lines.wind.length > 0 && lines.takeoff === '', lines);
});

test('windBoardLines: a reading older than STALE_MS reads as no reading', () => {
  const wind = { speed: 3, from: 200, gust: 3 };
  const fresh = windBoardLines(wind, 'de', STALE_MS - 1, RUNWAY);
  assert.ok(fresh.wind.includes('m/s'), fresh);
  const stale = windBoardLines(wind, 'de', STALE_MS + 1, RUNWAY);
  assert.ok(!/\d+ m\/s/.test(stale.wind), stale);
});

test('windText: the HUD line, or empty with no reading', () => {
  assert.equal(windText(null, 'en'), '');
  assert.equal(windText({ speed: 4.2, from: 249.6, gust: 5 }, 'en'), 'Wind 4 m/s from 250°');
  assert.equal(windText({ speed: 4.2, from: 249.6, gust: 5 }, 'de'), 'Wind 4 m/s aus 250°');
});
