// PoC Zürich (#1877): the rule that levels the drawn ground across a street's carriageway (zuerich-road-bed.js), over a
// hand-made slope.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROAD_BED, roadBedPoints, roadBedSkipped } from '../poc/webgpu-zuerich/js/zuerich-road-bed.js';
import { gradedHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';

// a straight residential street along x at z = 0, 5 m wide, on a ground that climbs 0.5 m per m in z
const road = { id: 4310926, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
const slope = (x, z) => 0.5 * z;
const LATTICE = { x0: 0, z0: 0, step: 4 };
const heightOf = (points, x, z) => points.find((p) => p[0] === x && p[1] === z)?.[2] ?? null;

test('roadBedPoints_roadOnASlope_levelsEveryPointInsideHold', () => {
  const points = roadBedPoints([road], slope, LATTICE);
  // hold is half width + one grid step = 6.5 m, so the lattice rows z = -4, 0, 4 lie on the strip
  assert.equal(heightOf(points, 20, -4), 0);
  assert.equal(heightOf(points, 20, 4), 0);
  for (const [x, z, y] of points) {
    if (Math.abs(z) <= 4) assert.equal(y, 0, `the strip at ${x}, ${z} lies at the seat`);
  }
  const graded = gradedHeightAt(slope, LATTICE, points);
  assert.equal(graded(20, 2.5) - graded(20, -2.5), 0, 'the graded ground is level across the carriageway');
});

test('roadBedPoints_beyondHold_followsTheBankAndMovesLessThanReach', () => {
  const points = roadBedPoints([road], slope, LATTICE);
  // past the strip a 1:1 bank runs from the seat until it meets the original ground: high side lowered, low side raised
  assert.equal(heightOf(points, 20, 8), 1.5);
  assert.equal(heightOf(points, 20, 12), 5.5);
  assert.equal(heightOf(points, 20, -8), -1.5);
  assert.equal(heightOf(points, 20, -12), -5.5);
  assert.equal(heightOf(points, 20, 16), null, 'the bank has merged into the hill');
  assert.equal(heightOf(points, 20, -16), null, 'on the low side too');
  for (const [x, z, y] of points) {
    assert.ok(Math.abs(y - slope(x, z)) <= ROAD_BED.maxMove, `the move at ${x}, ${z} is ${Math.abs(y - slope(x, z))} m`);
  }
});

test('roadBedPoints_centreLine_keepsItsHeight', () => {
  const points = roadBedPoints([road], slope, LATTICE);
  assert.equal(heightOf(points, 20, 0), null, 'a point already at the seat is not written');
  const graded = gradedHeightAt(slope, LATTICE, points);
  assert.ok(Math.abs(graded(20, 0) - slope(20, 0)) < 0.05, 'the centre line keeps its height');
});

test('roadBedPoints_bridgeAreaFootwayCuttingRoad_leftAlone', () => {
  assert.deepEqual(roadBedPoints([{ ...road, bridge: true }], slope, LATTICE), []);
  assert.deepEqual(roadBedPoints([{ ...road, area: true }], slope, LATTICE), []);
  assert.deepEqual(roadBedPoints([{ ...road, cls: 'footway' }], slope, LATTICE), []);
  assert.deepEqual(roadBedPoints([road], slope, LATTICE, { cuttingRoads: new Set([road.id]) }), []);
});

test('roadBedPoints_nearSurfaceTube_isLeftAlone', () => {
  // a road tube whose ceiling reaches up to within CUTTING.rise of the road's own floor owns the ground over it
  const shallow = { at: (x, z) => (Math.abs(x - 20) < 4 && Math.abs(z + 4) < 4 ? { tunnel: { kind: 'road' }, floor: -2 } : null), portals: [] };
  const points = roadBedPoints([road], slope, LATTICE, { tunnels: shallow });
  assert.equal(heightOf(points, 20, -4), null, 'the tube owns the ground at 20, -4');
  assert.equal(heightOf(points, 20, 4), 0, 'the far side is still levelled');
});

test('roadBedPoints_pointOwnedByRailBed_isSkipped', () => {
  const points = roadBedPoints([road], slope, LATTICE, { railBed: [[20, -4, -1]] });
  assert.equal(heightOf(points, 20, -4), null, 'the rail bed owns the point');
  assert.equal(heightOf(points, 20, 4), 0, 'the other side is still levelled');
});

test('roadBedPoints_moveOverMaxMove_skipsTheRoadAndNamesIt', () => {
  const steep = (x, z) => 2 * z;   // 2 m per m: the strip would move a lattice point 8 m
  assert.deepEqual(roadBedPoints([road], steep, LATTICE), [], 'the whole road is left alone');
  assert.ok(roadBedSkipped.has(road.id), `the bake names the road (${[...roadBedSkipped].join(', ')})`);
  // the list is per call: a road that fits clears it again
  roadBedPoints([road], slope, LATTICE);
  assert.equal(roadBedSkipped.size, 0);
});

test('roadBedPoints_sortedByZThenX_andRounded', () => {
  const points = roadBedPoints([road], (x, z) => 0.5125 * z, LATTICE);
  assert.deepEqual(points, [...points].sort((a, b) => a[1] - b[1] || a[0] - b[0]));
  for (const [x, z, y] of points) assert.equal(y, Math.round(y * 100) / 100 + 0);
});

test('roadBedPoints_railBedPoint_isNeverReWritten', () => {
  // the bake keeps the two apart: a lattice point the rail bed owns never appears in the road bed's points, so the
  // point takes the rail bed's value at runtime -- the road-bed one is absent
  const points = roadBedPoints([road], slope, LATTICE, { railBed: [[8, 4, 9]] });
  assert.ok(!points.some(([x, z]) => x === 8 && z === 4), 'the rail-bed point is not re-written by the road bed');
});
