// #2445 (part 4/5 of #2439): the ground map's coordinate and weight arithmetic (zuerich-ground-map.js), as pure
// functions. The grid is the real one (23 x 15 tiles of 500 m, the frame 11,500 x 7,500 m), the fixture's 4 x 4 of
// 580 m stands in for a tile that is not the real size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TILE, tileBox, tileCell } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import {
  MAP_PX, TILE_SIZE, BOX_FADE_M, tileUv, boxWeight, coarseUv, coarseWeight
} from '../poc/webgpu-zuerich/js/zuerich-ground-map.js';

// The frame index.json carries (data/index.json): 23 x 15 tiles of 500 m.
const FRAME = { x0: TILE.x0, x1: TILE.x0 + TILE.cols * TILE.size, z0: TILE.z0, z1: TILE.z0 + TILE.rows * TILE.size };

test('tileUv_theBoxEdgesSitOnTheTexelCentres', () => {
  const origin = { x: TILE.x0 + 11 * TILE.size, z: TILE.z0 + 7 * TILE.size };   // tile 11_7's own corner
  // the origin itself: the first texel centre, not 0
  assert.deepEqual(tileUv(origin.x, origin.z, origin), { u: 0.5 / MAP_PX, v: 0.5 / MAP_PX });
  // the far corner: the last texel centre, not 1
  assert.deepEqual(tileUv(origin.x + TILE.size, origin.z + TILE.size, origin),
    { u: (MAP_PX - 0.5) / MAP_PX, v: (MAP_PX - 0.5) / MAP_PX });
  // the centre of the box samples the centre of the map
  assert.deepEqual(tileUv(origin.x + TILE.size / 2, origin.z + TILE.size / 2, origin), { u: 0.5, v: 0.5 });
  // v grows with z (row 0 is the north edge, the smallest z)
  assert.ok(tileUv(origin.x, origin.z + 10, origin).v > tileUv(origin.x, origin.z, origin).v);
});

test('tileUv_aSharedEdgeSamplesOneTexelTwiceNotItsFarSide', () => {
  const a = tileBox(11, 7, TILE), b = tileBox(12, 7, TILE);
  const originA = { x: a.x0, z: a.z0 }, originB = { x: b.x0, z: b.z0 };
  const sharedX = a.x1;
  assert.equal(sharedX, b.x0, 'the tiles meet');
  const uvA = tileUv(sharedX, a.z0 + 100, originA);
  const uvB = tileUv(sharedX, b.z0 + 100, originB);
  // A's east edge texel and B's west edge texel are the same world spot: both sit on their box edge
  assert.equal(uvA.u, (MAP_PX - 0.5) / MAP_PX);
  assert.equal(uvB.u, 0.5 / MAP_PX);
  assert.equal(uvA.v, uvB.v);
  // 202 m past the box (a road running out of its tile, #2445 A4): the clamp holds A's own edge,
  // a fract() would have wrapped around to the far side
  const out = tileUv(a.x1 + 202, a.z0 + 100, originA);
  assert.equal(out.u, (MAP_PX - 0.5) / MAP_PX, 'the far side of the tile must not show');
});

test('tileUv_theFixtureGridKeepsItsOwnSize', () => {
  const size = 580;
  const origin = { x: -1160, z: -1160 };
  const half = tileUv(origin.x + size / 2, origin.z + size / 2, origin, size);
  assert.deepEqual(half, { u: 0.5, v: 0.5 });
});

test('boxWeight_oneInsideZeroPastTheFade', () => {
  const box = tileBox(11, 7, TILE);
  const origin = { x: box.x0, z: box.z0 };
  // inside, corners and edges included (the terrain's skirts hang from the edge)
  for (const [x, z] of [[box.x0, box.z0], [box.x1, box.z1], [box.x0 + 250, box.z0 + 250], [box.x1 - 1, box.z1 - 1]]) {
    assert.equal(boxWeight(x, z, origin), 1, `inside at ${x}, ${z}`);
  }
  // one metre out: a quarter of the fade gone, per axis
  assert.equal(boxWeight(box.x0 - 1, box.z0 + 250, origin), 1 - 1 / BOX_FADE_M);
  assert.equal(boxWeight(box.x0 - 2, box.z0 + 250, origin), 1 - 2 / BOX_FADE_M);
  // a corner outside both axes takes the product
  assert.equal(boxWeight(box.x0 - 2, box.z0 - 2, origin), (1 - 2 / BOX_FADE_M) ** 2);
  // past the fade there is nothing left, close up (4 m) or 202 m out
  assert.equal(boxWeight(box.x0 - BOX_FADE_M, box.z0 + 250, origin), 0);
  assert.equal(boxWeight(box.x0 - 202, box.z0 + 100, origin), 0, 'a road 202 m past its tile');
  assert.equal(boxWeight(box.x0 + 250, box.z1 + 202, origin), 0);
});

test('coarseUv_theFrameEdgesPlainNoHalfTexel', () => {
  // frame 23 x 15: the frame's corners are the map's corners
  assert.deepEqual(coarseUv(FRAME.x0, FRAME.z0, FRAME), { u: 0, v: 0 });
  assert.deepEqual(coarseUv(FRAME.x1, FRAME.z1, FRAME), { u: 1, v: 1 });
  assert.deepEqual(coarseUv((FRAME.x0 + FRAME.x1) / 2, (FRAME.z0 + FRAME.z1) / 2, FRAME), { u: 0.5, v: 0.5 });
  // v grows with z as the tile map's does
  assert.ok(coarseUv(FRAME.x0, FRAME.z0 + 1, FRAME).v > 0);
  // the frame size is the tiles': 23 columns of 500 m
  assert.equal(FRAME.x1 - FRAME.x0, TILE.cols * TILE_SIZE);
  assert.equal(FRAME.z1 - FRAME.z0, TILE.rows * TILE_SIZE);
});

test('coarseWeight_zeroWithoutAGroundMap', () => {
  assert.equal(coarseWeight({ gnd: 1 }), 1);
  assert.equal(coarseWeight({}), 0);
  assert.equal(coarseWeight(undefined), 0);
  assert.equal(coarseWeight(null), 0);
});

test('groundMap_theGridDecodesEveryCell', () => {
  // every cell of the real grid decodes to the box it was stamped from (addTileCell's own decode)
  for (let j = 0; j < TILE.rows; j++) {
    for (let i = 0; i < TILE.cols; i++) {
      const cell = tileCell(i, j, TILE);
      const row = Math.floor((cell + 0.5) / TILE.cols);
      assert.deepEqual({ i: cell - row * TILE.cols, j: row }, { i, j });
    }
  }
});