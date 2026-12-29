// #1535: the patrol's route -- the road graph of the slice and a spiral of loops around a centre. Pure, deterministic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { startPose } from '../poc/webgpu-zuerich/js/zuerich-start.js';
import { patrolParams, roadGraph, patrolRoute, PATROL_RADIUS } from '../poc/webgpu-zuerich/js/zuerich-patrol-route.js';

const world = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url)));
const slice = sliceWorld(world);

// A 9 x 9 street grid, 50 m apart, centred on the origin: rows and columns as separate roads, cut at every crossing.
function gridRoads() {
  const roads = [];
  let id = 1;
  for (let a = -200; a <= 200; a += 50) {
    for (let b = -200; b < 200; b += 50) {
      roads.push({ id: id++, cls: 'residential', w: 6, pts: [[b, a], [b + 50, a]] });
      roads.push({ id: id++, cls: 'residential', w: 6, pts: [[a, b], [a, b + 50]] });
    }
  }
  return roads;
}

// Every step of the route runs along one segment of a drivable road (in either direction).
function onRoads(route, roads) {
  const key = (p) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
  const segments = new Set();
  for (const road of roads) {
    for (let i = 1; i < road.pts.length; i++) {
      segments.add(`${key(road.pts[i - 1])}>${key(road.pts[i])}`);
      segments.add(`${key(road.pts[i])}>${key(road.pts[i - 1])}`);
    }
  }
  return route.pts.every((p, i) => i === 0 || segments.has(`${key(route.pts[i - 1])}>${key(p)}`));
}

const sectorsOut = (route, cx, cz, from) => new Set(route.pts
  .filter(([x, z]) => Math.hypot(x - cx, z - cz) >= from)
  .map(([x, z]) => Math.floor(((Math.atan2(z - cz, x - cx) + Math.PI) / (2 * Math.PI)) * 12) % 12)).size;

test('patrolParams_patrolOn_readsCentreAndRadius', () => {
  assert.deepEqual(patrolParams('?patrol=1&cx=10.5&cz=-20&r=300'), { on: true, cx: 10.5, cz: -20, r: 300, warp: 1 });
});

test('patrolParams_warp_isAWholeFactorFrom1To8', () => {
  assert.equal(patrolParams('?patrol=1&warp=4').warp, 4);
  assert.equal(patrolParams('?patrol=1&warp=20').warp, 8);
  assert.equal(patrolParams('?patrol=1&warp=0').warp, 1);
  assert.equal(patrolParams('?patrol=1&warp=2.6').warp, 3);
});

test('patrolParams_noPatrol_isOffWithDefaults', () => {
  assert.deepEqual(patrolParams('?webgl=1'), { on: false, cx: null, cz: null, r: PATROL_RADIUS, warp: 1 });
  assert.equal(PATROL_RADIUS, 600);
});

test('patrolParams_badNumbers_fallBackToDefaults', () => {
  assert.deepEqual(patrolParams('?patrol=1&cx=abc&r=-5'), { on: true, cx: null, cz: null, r: PATROL_RADIUS, warp: 1 });
});

test('roadGraph_sharedEndpoints_joinTwoRoads_footwaysAndNarrowLanesLeftOut', () => {
  const graph = roadGraph([
    { id: 1, cls: 'residential', pts: [[0, 0], [10, 0]] },
    { id: 2, cls: 'residential', pts: [[10, 0], [10, 10]] },
    { id: 3, cls: 'footway', pts: [[10, 10], [20, 10]] },
    { id: 4, cls: 'pedestrian', w: 1.5, pts: [[0, 0], [0, -10]] }   // an Altstadt lane the car does not fit through
  ]);
  assert.equal(graph.nodes.length, 3);
  const corner = graph.nodes.find((n) => n.x === 10 && n.z === 0);
  assert.equal(corner.edges.length, 2);
});

test('patrolRoute_grid_isDeterministic_staysInTheRadius_andReachesTheOutermostLoop', () => {
  const roads = gridRoads();
  const a = patrolRoute(roads, { cx: 0, cz: 0, r: 180 });
  const b = patrolRoute(roads, { cx: 0, cz: 0, r: 180 });
  assert.deepEqual(a.pts, b.pts);
  assert.ok(a.pts.every(([x, z]) => Math.hypot(x, z) <= 180 + 60), 'left the radius');
  assert.ok(Math.max(...a.pts.map(([x, z]) => Math.hypot(x, z))) >= 150);
  assert.equal(sectorsOut(a, 0, 0, 110), 12, 'the outer loop goes all the way round');
  assert.ok(onRoads(a, roads), 'a step leaves the roads');
  assert.equal(a.rings, 2);
  assert.equal(a.ring.length, a.pts.length);
  assert.ok(a.length > 2 * Math.PI * 100, a.length);
});

test('patrolRoute_limmatquai_r400_followsTheRoadsInLoopsOutTo400m', () => {
  const start = startPose(slice.roads, 'Limmatquai');
  const route = patrolRoute(slice.roads, { cx: start.x, cz: start.z, r: 400 });
  const far = Math.max(...route.pts.map(([x, z]) => Math.hypot(x - start.x, z - start.z)));
  assert.ok(far >= 300, far);
  // a shortest path may cut through a street just outside the circle (the Limmat leaves few ways round), but not far or often
  const outside = route.pts.filter(([x, z]) => Math.hypot(x - start.x, z - start.z) > 400 + 60).length;
  assert.ok(route.pts.every(([x, z]) => Math.hypot(x - start.x, z - start.z) <= 400 + 120), 'left the radius');
  assert.ok(outside / route.pts.length < 0.02, `${outside} of ${route.pts.length} points well outside`);
  assert.ok(sectorsOut(route, start.x, start.z, 240) >= 9, 'the outer loops cover too few directions');
  assert.ok(onRoads(route, slice.roads), 'a step leaves the roads');
  assert.ok(route.length > 4000 && route.length < 30000, route.length);
  assert.deepEqual(patrolRoute(slice.roads, { cx: start.x, cz: start.z, r: 400 }).pts, route.pts);
  assert.ok(Math.hypot(route.pts[0][0] - start.x, route.pts[0][1] - start.z) < 30, 'starts at the centre');
});

test('patrolParams_capsRadius', () => {
  assert.equal(patrolParams('?patrol=1&r=3000').r, 1200);
  assert.equal(patrolParams('?patrol=1&r=3000', 1000).r, 800);
  assert.equal(patrolParams('?patrol=1&r=300', 1000).r, 300);
  assert.equal(patrolParams('?patrol=1', 600).r, 400, 'the default radius is capped too');
});

// 2026-12-29: the nightly patrol's area 314,-891 lay on a corner of the Haldenbachplatz, a closed pedestrian ring joined to no
// street. The route started on it and came out 0 m long, so the area failed every night.
test('patrolRoute_centreOnACutOffPlaza_startsOnTheStreetNetworkInstead', () => {
  const plaza = { id: 999, cls: 'pedestrian', w: 5, pts: [[12, 12], [38, 12], [38, 38], [12, 38], [12, 12]] };
  const roads = [...gridRoads(), plaza];
  const route = patrolRoute(roads, { cx: 12, cz: 12, r: 200 });
  assert.ok(route.length > 1000, `route ${route.length} m`);
  assert.ok(onRoads(route, gridRoads()), 'the route keeps to the street grid');
});
