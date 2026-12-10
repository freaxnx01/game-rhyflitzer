// #1698: the patrol's query parameters, its ring of stops and the one-leg-at-a-time route to them. Pure, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGraph, snapToGraph } from '../route.js';
import { PATROL_RADIUS, patrolParams, ringRadii, patrolStops, patrolLeg } from '../patrolroute.js';

// A 900 m grid of streets 100 m apart, with a vertex at every crossing so buildGraph joins them into one network
const grid = () => {
  const roads = [], line = (at, vertical) => ({
    n: '', cls: 'residential', w: 6, bridge: false,
    pts: Array.from({ length: 9 }, (_, k) => (vertical ? [at, -400 + k * 100] : [-400 + k * 100, at])),
  });
  for (let i = -4; i <= 4; i++) roads.push(line(i * 100, false), line(i * 100, true));
  return roads;
};

// Two stubs facing each other 20 m apart, joined only by a 400 m spine: the other bank of the Rhine in miniature
const twoBanks = () => [
  { n: '', cls: 'residential', w: 6, bridge: false, pts: [[0, -400], [0, 400]] },
  { n: '', cls: 'residential', w: 6, bridge: false, pts: [[0, -10], [400, -10]] },
  { n: '', cls: 'residential', w: 6, bridge: false, pts: [[0, 10], [400, 10]] },
];

// One spur from the centre to a square ring 380 m out, and nothing in between: a 300 m loop's circle has no road on
// it, so its stops snap outward past the radius -- what a sparse network does to a patrol
const farRing = () => [{
  n: '', cls: 'residential', w: 6, bridge: false,
  pts: [[0, 0], [0, 380], [380, 380], [380, -380], [-380, -380], [-380, 380], [0, 380]],
}];

test('patrolParams_defaultsAndOverrides', () => {
  assert.deepEqual(patrolParams('?patrol=1'), { on: true, cx: null, cz: null, r: PATROL_RADIUS });
  assert.deepEqual(patrolParams('?patrol=1&pcx=10&pcz=-5&pr=300'), { on: true, cx: 10, cz: -5, r: 300 });
  assert.equal(patrolParams('?patrol=1&pr=-3').r, PATROL_RADIUS);
  assert.equal(patrolParams('?patrol=1&pcx=east').cx, null);
  assert.equal(patrolParams('').on, false);
  assert.equal(patrolParams('?patrol=0').on, false);
});

test('ringRadii_everyHundredMetresAndTheRadiusItself', () => {
  assert.deepEqual(ringRadii(300), [100, 200, 300]);
  assert.deepEqual(ringRadii(250), [100, 200, 250]);
  assert.deepEqual(ringRadii(60), [60]);
});

test('patrolStops_ringTheCentreOutwardsDeterministically', () => {
  const g = buildGraph(grid()), a = patrolStops(g, { cx: 0, cz: 0, r: 300 }), b = patrolStops(g, { cx: 0, cz: 0, r: 300 });
  assert.equal(a.rings, 3);
  assert.deepEqual(a.stops.map((s) => [s.x, s.z]), b.stops.map((s) => [s.x, s.z]));
  assert.deepEqual([...new Set(a.stops.map((s) => s.ring))], [0, 1, 2]);
  assert.ok(a.stops.length >= 3 * 6, `${a.stops.length} stops is fewer than six per loop`);
  assert.ok(a.span > 2 * Math.PI * 300, `a span of ${a.span.toFixed(0)} m is shorter than the outer circle`);
  // every stop sits near the circle of its own loop, and so inside the patrol's radius
  for (const s of a.stops) assert.ok(Math.hypot(s.x, s.z) <= 300 * 1.5, `stop at ${s.x},${s.z} is outside the radius`);
  // a stop is a snapToGraph point, so findRoute takes it unchanged
  for (const s of a.stops) assert.ok(Number.isInteger(s.e) && Number.isFinite(s.along));
});

test('patrolStops_outerLoopOnlyWhereThereIsRoad', () => {
  const g = buildGraph(grid()), far = patrolStops(g, { cx: 0, cz: 0, r: 2000 });
  assert.equal(far.rings, 20);
  assert.ok(far.stops.every((s) => Math.hypot(s.x, s.z) < 900), 'no stop is invented where the grid ends');
});

test('patrolStops_reachCoversEveryStopEvenOutsideTheRadius', () => {
  const dense = patrolStops(buildGraph(grid()), { cx: 0, cz: 0, r: 300 });
  const farthest = (plan) => Math.max(...plan.stops.map((s) => Math.hypot(s.x, s.z)));
  assert.ok(Math.abs(dense.reach - farthest(dense)) < 1e-9, `reach ${dense.reach} is not the outermost stop`);

  const sparse = patrolStops(buildGraph(farRing()), { cx: 0, cz: 0, r: 300 });
  assert.ok(sparse.stops.some((s) => Math.hypot(s.x, s.z) > 300), 'no stop snapped outside the radius');
  assert.ok(sparse.reach > 300, `reach ${sparse.reach} does not cover the stops outside the radius`);
  assert.ok(Math.abs(sparse.reach - farthest(sparse)) < 1e-9, `reach ${sparse.reach} is not the outermost stop`);
});

test('patrolStops_noRoadNearCentre_null', () => {
  assert.equal(patrolStops(buildGraph(grid()), { cx: 5000, cz: 5000, r: 300 }), null);
});

test('patrolLeg_reachableStop_routeToIt', () => {
  const g = buildGraph(grid()), from = snapToGraph(g, 0, 0), to = snapToGraph(g, 200, 0);
  const leg = patrolLeg(g, from, to);
  assert.ok(leg.len > 190 && leg.len < 230, `a leg of ${leg.len.toFixed(0)} m is not the 200 m straight run`);
  const last = leg.pts[leg.pts.length - 1];
  assert.ok(Math.hypot(last[0] - to.x, last[1] - to.z) < 1e-6, 'the leg ends at the stop');
});

test('patrolLeg_stopAcrossTheWater_null', () => {
  const g = buildGraph(twoBanks());
  const near = snapToGraph(g, 400, -10), across = snapToGraph(g, 400, 10);
  assert.ok(near && across, 'both stubs are on the network');
  assert.equal(patrolLeg(g, near, across), null);   // 20 m apart, 820 m to drive
  assert.equal(patrolLeg(g, near, near), null);     // the stop the car already stands on
  assert.equal(patrolLeg(g, null, across), null);   // nowhere to start from
});
