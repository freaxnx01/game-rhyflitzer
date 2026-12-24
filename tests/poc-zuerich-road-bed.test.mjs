// PoC Zürich (#1877): the rule that levels the ground across a street's carriageway (zuerich-road-bed.js), over a
// hand-made slope, the way tests/poc-zuerich-rail-bed.test.mjs tests the rail bed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROAD_BED, roadBedPoints, roadBedSkipped } from '../poc/webgpu-zuerich/js/zuerich-road-bed.js';
import { gradedHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';

// a straight residential street (w 5) along x at z = 0, from x 0 to 40
const road = (over = {}) => ({ id: 4391793, cls: 'residential', w: 5, pts: [[0, 0], [40, 0]], ...over });
const slope = (x, z) => 0.5 * z;   // the hillside: half a metre per metre across the street
const LATTICE = { x0: 0, z0: 0, step: 4 };
const HOLD = 2.5 + ROAD_BED.hold;  // the half width plus one grid step
const heightOf = (points, x, z) => points.find((p) => p[0] === x && p[1] === z)?.[2] ?? null;

test('roadBedPoints_roadOnASlope_levelsEveryPointInsideHold', () => {
  const points = roadBedPoints([road()], slope, LATTICE);
  assert.ok(points.length > 0, 'no points');
  for (const [x, z, y] of points) {
    if (Math.hypot(x - Math.max(0, Math.min(40, x)), z) <= HOLD) continue;   // within hold of the centre line
    if (Math.abs(z) <= HOLD) assert.equal(y, 0, `point ${x}, ${z} inside the strip`);
  }
  const graded = gradedHeightAt(slope, LATTICE, points);
  const across = (graded(20, 2.5) - graded(20, -2.5)) / 5;
  assert.ok(Math.abs(across) < 1e-9, `cross slope ${across}`);
});

test('roadBedPoints_beyondHold_followsTheBankAndMovesLessThanReach', () => {
  const points = roadBedPoints([road()], slope, LATTICE);
  assert.equal(heightOf(points, 20, 8), ROAD_BED.slope * (8 - HOLD), 'the high side is cut down to the bank');
  assert.equal(heightOf(points, 20, -8), -ROAD_BED.slope * (8 - HOLD), 'the low side is filled up to it');
  assert.equal(heightOf(points, 20, 12), ROAD_BED.slope * (12 - HOLD));
  assert.equal(heightOf(points, 20, 16), null, 'beyond the reach the ground stays');
  for (const [x, z] of points) {
    const toLine = Math.hypot(x - Math.max(0, Math.min(40, x)), z);
    assert.ok(toLine <= ROAD_BED.reach, `point ${x}, ${z} is ${toLine} m from the centre line`);
  }
});

test('roadBedPoints_centreLine_keepsItsHeight', () => {
  const points = roadBedPoints([road()], slope, LATTICE);
  const graded = gradedHeightAt(slope, LATTICE, points);
  assert.ok(Math.abs(graded(20, 0) - slope(20, 0)) < 0.05, `centre line moved by ${graded(20, 0) - slope(20, 0)}`);
});

test('roadBedPoints_bridgeAreaFootwayCuttingRoad_leftAlone', () => {
  assert.deepEqual(roadBedPoints([road({ bridge: true })], slope, LATTICE), []);
  assert.deepEqual(roadBedPoints([road({ area: true })], slope, LATTICE), []);
  assert.deepEqual(roadBedPoints([road({ cls: 'footway' })], slope, LATTICE), []);
  assert.deepEqual(roadBedPoints([road()], slope, LATTICE, { cuttingRoads: new Set([4391793]) }), []);
});

test('roadBedPoints_pointOwnedByRailBed_isSkipped', () => {
  const points = roadBedPoints([road()], slope, LATTICE, { railBed: [[20, 4, -1]] });
  assert.equal(heightOf(points, 20, 4), null, 'the rail bed owns this point');
  assert.notEqual(heightOf(points, 24, 4), null, 'the others are still levelled');
});

test('roadBedPoints_moveOverMaxMove_skipsTheRoadAndNamesIt', () => {
  // a metre per metre: the strip edge would move 4 m, more than maxMove -- a wall is a cutting's job, not the bed's
  const steep = (x, z) => z;
  assert.deepEqual(roadBedPoints([road()], steep, LATTICE), []);
  assert.deepEqual(roadBedSkipped, [4391793]);
});
