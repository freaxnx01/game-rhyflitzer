// #1812: the Hochrhein's roads (#1802) -- the broad-phase grid over every road segment, the surface collider grid, and
// the two queries the game asks over them: the segments near a point and the nearest point on a road.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoads } from '../hochrhein-roads.js';

const road = (over = {}) => ({ n: 'Hauptstrasse', w: 6, pts: [[0, 0], [100, 0]], ...over });

test('createRoads: nearestRoadPoint projects onto the nearest segment within reach', () => {
  const roads = createRoads();
  roads.addRoads([road()]);
  assert.deepEqual(roads.nearestRoadPoint(40, 5, undefined, 30), [40, 0]);
  assert.equal(roads.nearestRoadPoint(40, 50, undefined, 30), null);   // 50 m out, reach 30: nothing
});

test('createRoads: a wanted name wins, else any road', () => {
  const roads = createRoads();
  roads.addRoads([road(), road({ n: 'Nebenweg', pts: [[0, 10], [100, 10]] })]);
  assert.deepEqual(roads.nearestRoadPoint(40, 8, undefined, 30), [40, 10]);        // the Nebenweg is 2 m away
  assert.deepEqual(roads.nearestRoadPoint(40, 8, 'Hauptstrasse', 30), [40, 0]);    // the address's own street, 8 m away
  assert.deepEqual(roads.nearestRoadPoint(40, 8, 'Dorfstrasse', 30), [40, 10]);    // no such street here: any road
});

test('createRoads: oldOnly skips modern roads', () => {
  const roads = createRoads();
  roads.addRoads([road({ n: 'Neue Strasse', modern: true }), road({ n: 'Alte Strasse', pts: [[0, 20], [100, 20]] })]);
  assert.deepEqual(roads.nearestRoadPoint(40, 2, undefined, 30), [40, 0]);
  assert.deepEqual(roads.nearestRoadPoint(40, 2, undefined, 30, true), [40, 20]);          // #530: not there in 1952
  assert.deepEqual(roads.nearestRoadPoint(40, 2, 'Neue Strasse', 30, true), [40, 20]);     // the wanted street is modern
});

test('createRoads: roadSegmentsNear returns { r, i } for each segment near the point', () => {
  const roads = createRoads();
  const r = road({ pts: [[0, 0], [50, 0], [100, 0]] });
  roads.addRoads([r]);
  assert.deepEqual([...roads.roadSegmentsNear(10, 0, 1)], [{ r, i: 0 }]);
  assert.deepEqual([...roads.roadSegmentsNear(90, 0, 1)], [{ r, i: 1 }]);
  assert.deepEqual([...roads.roadSegmentsNear(50, 0, 1)].map((s) => s.i), [0, 1]);   // the joint: both
  assert.deepEqual([...roads.roadSegmentsNear(10, 300, 1)], []);
});

test('createRoads: the surface colliders are a grid of their own, empty to start', () => {
  const roads = createRoads();
  assert.equal(roads.surfaceColliders.m.size, 0);
  assert.notEqual(roads.surfaceColliders, roads.roadGrid);
});
