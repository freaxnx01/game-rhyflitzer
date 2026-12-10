/* #1555: OSM parks and squares of the Zürich PoC (data/parks.json) -- parsing, the ground under a point, the slice cut. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseParks, buildParkIndex, parkGroundAt, parksInBox, parkTreeShape } from '../poc/webgpu-zuerich/js/zuerich-parks.js';

const square = (x0, z0, size) => [[x0, z0], [x0 + size, z0], [x0 + size, z0 + size], [x0, z0 + size]];

test('parseParks_missingOrBadDocument_isEmpty', () => {
  assert.deepEqual(parseParks(undefined), { parks: [], trees: [] });
  assert.deepEqual(parseParks({}), { parks: [], trees: [] });
  assert.deepEqual(parseParks({ parks: 'x', trees: null }), { parks: [], trees: [] });
});

test('parseParks_dropsBrokenEntries_andDefaultsTheGround', () => {
  const doc = {
    parks: [
      { id: 1, kind: 'park', ground: 'gravel', ring: square(0, 0, 10) },
      { id: 2, kind: 'park', ground: 'lava', ring: square(0, 0, 10) },
      { id: 3, kind: 'park', ground: 'grass', ring: [[0, 0], [1, 1]] },
      { id: 4, kind: 'park', ground: 'grass', ring: [[0, 0], [1, 'a'], [2, 2]] }
    ],
    trees: [{ x: 1, z: 2, osm: true }, { x: 'a', z: 2 }, { x: 3, z: 4 }]
  };
  const { parks, trees } = parseParks(doc);
  assert.deepEqual(parks.map((p) => [p.id, p.ground]), [[1, 'gravel'], [2, 'grass']]);
  assert.deepEqual(trees, [{ x: 1, z: 2, osm: true }, { x: 3, z: 4, osm: false }]);
});

test('parkGroundAt_insideOutsideAndInAHole', () => {
  const index = buildParkIndex([
    { id: 1, ground: 'grass', ring: square(0, 0, 100), holes: [square(40, 40, 20)] }
  ]);
  assert.equal(parkGroundAt(index, 10, 10), 'grass');
  assert.equal(parkGroundAt(index, 50, 50), null);
  assert.equal(parkGroundAt(index, 150, 50), null);
});

test('parkGroundAt_overlappingAreas_theSmallerOneWins', () => {
  const index = buildParkIndex([
    { id: 1, ground: 'grass', ring: square(0, 0, 200) },
    { id: 2, ground: 'gravel', ring: square(50, 50, 30) }
  ]);
  assert.equal(parkGroundAt(index, 60, 60), 'gravel');
  assert.equal(parkGroundAt(index, 10, 10), 'grass');
});

test('parksInBox_keepsWhatTouchesTheBox', () => {
  const parsed = parseParks({
    parks: [{ id: 1, ground: 'grass', ring: square(0, 0, 10) }, { id: 2, ground: 'grass', ring: square(500, 500, 10) }],
    trees: [{ x: 5, z: 5 }, { x: 505, z: 505 }]
  });
  const cut = parksInBox(parsed, { x0: -100, x1: 100, z0: -100, z1: 100 });
  assert.deepEqual(cut.parks.map((p) => p.id), [1]);
  assert.deepEqual(cut.trees, [{ x: 5, z: 5, osm: false }]);
});

test('parkTreeShape_isDeterministic_andTheBlobCoversTheCrown', () => {
  for (const [x, z] of [[0, 0], [-133.4, -114.2], [512.7, 88.1]]) {
    const shape = parkTreeShape(x, z);
    assert.deepEqual(shape, parkTreeShape(x, z));
    assert.ok(shape.height >= 9 && shape.height <= 16, JSON.stringify(shape));
    assert.ok(shape.crownBase > 0 && shape.crownBase + shape.crownHeight <= shape.height + 1e-9, JSON.stringify(shape));
    assert.ok(shape.blobRadius >= shape.crownRadius, JSON.stringify(shape));
  }
  assert.notDeepEqual(parkTreeShape(0, 0), parkTreeShape(5, 7));
});

test('gridCellItems_equalsGridQueryOfRadiusZero', async () => {
  const { makeGrid, gridAdd, gridQuery } = await import('../world.js');
  const { gridCellItems } = await import('../poc/webgpu-zuerich/js/zuerich-geom.js');
  const grid = makeGrid(64);
  for (let k = 0; k < 40; k++) gridAdd(grid, k * 23 - 300, k * 17 - 200, k * 23 - 240 + (k % 5) * 90, k * 17 - 150 + (k % 7) * 60, { k });
  for (let x = -400; x < 700; x += 37) {
    for (let z = -300; z < 600; z += 41) {
      assert.deepEqual([...gridCellItems(grid, x, z)], [...gridQuery(grid, x, z, 0)], `at ${x}, ${z}`);
    }
  }
  assert.deepEqual([...gridCellItems(grid, 1e6, 1e6)], [], 'off every item');
});
