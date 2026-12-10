// #1698: the patrol's query parameters and its loop route over the game's own road graph. Pure module, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGraph } from '../route.js';
import { PATROL_RADIUS, patrolParams, ringRadii, patrolRoute } from '../patrolroute.js';

// A 900 m grid of streets 100 m apart, with a vertex at every crossing so buildGraph joins them into one network
const grid = () => {
  const roads = [], line = (at, vertical) => ({
    n: '', cls: 'residential', w: 6, bridge: false,
    pts: Array.from({ length: 9 }, (_, k) => (vertical ? [at, -400 + k * 100] : [-400 + k * 100, at])),
  });
  for (let i = -4; i <= 4; i++) roads.push(line(i * 100, false), line(i * 100, true));
  return roads;
};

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

test('patrolRoute_gridLoops_coversRingsDeterministically', () => {
  const g = buildGraph(grid()), a = patrolRoute(g, { cx: 0, cz: 0, r: 300 }), b = patrolRoute(g, { cx: 0, cz: 0, r: 300 });
  assert.equal(a.rings, 3);
  assert.deepEqual(a.pts, b.pts);
  assert.equal(a.cum.length, a.pts.length);
  assert.equal(a.road.length, a.pts.length - 1);
  assert.equal(a.ring.length, a.pts.length);
  assert.deepEqual([...new Set(a.ring)].sort((p, q) => p - q), [0, 1, 2]);
  assert.ok(a.len > 2 * Math.PI * 300, `route of ${a.len.toFixed(0)} m is shorter than the outer circle`);
  assert.ok(Math.max(...a.pts.map(([x, z]) => Math.hypot(x, z))) <= 300 * 1.5);
  assert.ok(a.joints.every((j) => j.s >= 0 && j.s <= a.len && j.deg >= 1));
});

// One straight road through the centre: every waypoint of a loop that snaps to it lies either due east or due west,
// so chaining them unchecked turns the car back the way it came -- and autoStep's trackRoute cannot tell the two
// directions of one stretch apart, so the car circles on the spot instead of driving on.
const straight = () => [{ n: '', cls: 'residential', w: 6, bridge: false, pts: [[-300, 0], [300, 0]] }];

test('patrolRoute_neverTurnsTheCarBackTheWayItCame', () => {
  for (const [what, roads] of [['one straight road', straight()], ['a grid', grid()]]) {
    const route = patrolRoute(buildGraph(roads), { cx: 0, cz: 0, r: 200 });
    assert.ok(route, `${what} through the centre gives a route`);
    for (let i = 1; i < route.pts.length - 1; i++) {
      const [ax, az] = route.pts[i - 1], [bx, bz] = route.pts[i], [cx, cz] = route.pts[i + 1];
      const d1x = bx - ax, d1z = bz - az, d2x = cx - bx, d2z = cz - bz;
      const angle = Math.abs(Math.atan2(d1x * d2z - d1z * d2x, d1x * d2x + d1z * d2z));
      assert.ok(angle < (Math.PI * 5) / 6, `${what}: the route reverses at point ${i} (${((angle * 180) / Math.PI).toFixed(0)}°)`);
    }
  }
});

test('patrolRoute_noRoadNearCentre_null', () => {
  assert.equal(patrolRoute(buildGraph(grid()), { cx: 5000, cz: 5000, r: 300 }), null);
});
