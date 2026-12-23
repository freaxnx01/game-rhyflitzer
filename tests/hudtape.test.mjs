// #2133: the pure tape math and layout of the Venom's green cockpit HUD -- the ticks a moving tape shows
// around its current value (with the 0/360 wrap for the heading), and the rectangles the HUD's pieces occupy
// on a screen. Pure module (hudtape.js), so `node --test tests/hudtape.test.mjs` runs it; jethud.js draws
// from these, the node tests pin the wrap and the layout, the browser test the rectangles against cockpitNdc().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tapeTicks, headingTicks, hudLayout } from '../hudtape.js';
import { JET_COCKPIT, CAM_FOV, ndcY } from '../jetcockpit.js';

const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('tapeTicks: every multiple of step within value ± span/2, pos -1..1 interpolated, majors every major', () => {
  const ticks = tapeTicks(1234, { span: 100, step: 10, major: 50 });
  assert.equal(ticks.length, 10, '1190 through 1280');
  assert.deepEqual(ticks.map(t => t.value), [1190, 1200, 1210, 1220, 1230, 1240, 1250, 1260, 1270, 1280]);
  close(ticks[0].pos, -0.88, 1e-9, '1190 interpolates to its place at the low end of the span');
  close(ticks[4].pos, -0.08, 1e-9, '1230 interpolates to its place around 1234');
  close(ticks[9].pos, 0.92, 1e-9, '1280 interpolates to its place at the high end of the span');
  assert.deepEqual(ticks.filter(t => t.major).map(t => t.value), [1200, 1250], 'majors every 50');
  assert.ok(ticks.every(t => t.pos >= -1 && t.pos <= 1), 'pos stays in -1..1');
});

test('tapeTicks: negative values step from and to the right multiples', () => {
  const ticks = tapeTicks(-35, { span: 40, step: 10, major: 50 });
  assert.deepEqual(ticks.map(t => t.value), [-50, -40, -30, -20], 'the multiples of 10 inside -55..-15');
  assert.deepEqual(ticks.filter(t => t.major).map(t => t.value), [-50]);
});

test('headingTicks: wraps 360 to 0, so 355 shows 0 and 5 right of centre', () => {
  const ticks = headingTicks(355, { span: 40, step: 5, major: 10 });
  assert.deepEqual(ticks.map(t => t.value), [335, 340, 345, 350, 355, 0, 5, 10, 15]);
  close(ticks[5].pos, 0.25, 1e-9, 'the 0 (=360) tick sits right of centre');
  close(ticks[6].pos, 0.5, 1e-9, 'and the 5 tick further right');
  assert.deepEqual(ticks.filter(t => t.major).map(t => t.value), [340, 350, 0, 10], 'majors every 10, wrapped');
  const north = headingTicks(2, { span: 40, step: 5, major: 10 });
  assert.deepEqual(north.map(t => t.value), [345, 350, 355, 0, 5, 10, 15, 20], 'across north both ways');
});

test('hudLayout: everything inside y 24%..64% of the height, nothing overlapping, tapes beside the symbol', () => {
  for (const [w, h] of [[1280, 720], [390, 844], [844, 390]]) {
    const L = hudLayout(w, h), names = Object.keys(L);
    assert.equal(names.length, 7, 'speed, alt, heading, symbol, g, vs, thr');
    for (const [k, r] of Object.entries(L)) {
      assert.ok(r.x >= 0 && r.x + r.w <= w && r.y >= 0 && r.y + r.h <= h, `${w}x${h} ${k} stays on the screen`);
      assert.ok(r.y >= 0.24 * h - 1e-9 && r.y + r.h <= 0.64 * h + 1e-9, `${w}x${h} ${k} inside the y band 24%..64%`);
    }
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      assert.ok(!overlap(L[names[i]], L[names[j]]), `${w}x${h} ${names[i]} overlaps ${names[j]}`);
    }
    assert.ok(L.speed.x + L.speed.w < L.symbol.x, `${w}x${h} the speed tape sits left of the symbol`);
    assert.ok(L.alt.x > L.symbol.x + L.symbol.w, `${w}x${h} the altitude tape sits right of the symbol`);
    assert.ok(L.heading.y + L.heading.h <= L.symbol.y, `${w}x${h} the heading tape stays above the symbol`);
  }
});

test('hudLayout: between the windscreen frame and the hood, the heading tape clear of the frame at 16:9', () => {
  const L = hudLayout(1600, 900), y = (px) => 1 - 2 * px / 900;
  const { probe, hood, canopy } = JET_COCKPIT;
  for (const [k, r] of Object.entries(L)) {
    assert.ok(y(r.y) < ndcY(...probe.topRail), `${k} is under the frame's top`);
    assert.ok(y(r.y + r.h) > ndcY(hood.x0, hood.y1), `${k} is over the hood`);
  }
  close(L.heading.y, 0.24 * 900, 1e-9, 'the heading tape uses the sky the bow has left');
  const edge = 2 * (L.heading.x + L.heading.w) / 1600 - 1, tan = Math.tan(CAM_FOV / 2 * Math.PI / 180);
  const beside = canopy.rings[0].filter(([dx, dy, z]) => z > 0 && ndcY(dx, dy) < y(L.heading.y) + 0.1 && ndcY(dx, dy) > y(L.heading.y + L.heading.h) - 0.1);
  assert.ok(beside.length >= 2, 'the frame has points beside the tape');
  for (const [dx, , z] of beside) assert.ok(z / dx / tan / (16 / 9) > edge + 0.03, 'the post passes outside the tape');
});
