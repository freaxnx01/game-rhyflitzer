import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRoadGrid, nearestRoad, keepInBox } from '../poc/webgpu-zuerich/js/zuerich-driveworld.js';

const roads = [
  { pts: [[0, 0], [100, 0]], w: 6, bridge: false },
  { pts: [[200, 0], [260, 0]], w: 8, bridge: true },
];

test('nearestRoad_onTheCarriageway_gapIsNegative', () => {
  const grid = buildRoadGrid(roads);
  const hit = nearestRoad(grid, 50, 1);
  assert.ok(hit.gap < 0);
  assert.equal(hit.bridge, false);
});

test('nearestRoad_besideTheRoad_gapIsTheDistanceToTheEdge', () => {
  const hit = nearestRoad(buildRoadGrid(roads), 50, 13);
  assert.ok(Math.abs(hit.gap - 10) < 1e-9);
});

test('nearestRoad_onABridge_flagsBridge', () => {
  const hit = nearestRoad(buildRoadGrid(roads), 230, 0);
  assert.equal(hit.bridge, true);
  assert.ok(hit.gap < 0);
});

test('nearestRoad_noRoadNear_isFarAndNotBridge', () => {
  const hit = nearestRoad(buildRoadGrid(roads), 0, 900);
  assert.ok(hit.gap > 100);
  assert.equal(hit.bridge, false);
});

test('nearestRoad_noRoadsAtAll_isFar', () => {
  assert.ok(nearestRoad(buildRoadGrid([]), 0, 0).gap > 100);
});

test('keepInBox_outside_clampsAndKillsOutwardSpeed', () => {
  const P = { x: 12, z: 0, vx: 5, vz: 3 };
  keepInBox(P, { x0: -10, x1: 10, z0: -10, z1: 10 });
  assert.equal(P.x, 10);
  assert.equal(P.vx, 0);
  assert.equal(P.vz, 3);
});

test('keepInBox_inside_leavesTheCarAlone', () => {
  const P = { x: 1, z: -2, vx: 5, vz: 3 };
  keepInBox(P, { x0: -10, x1: 10, z0: -10, z1: 10 });
  assert.deepEqual(P, { x: 1, z: -2, vx: 5, vz: 3 });
});
