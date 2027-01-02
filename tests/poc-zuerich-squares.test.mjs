// #1719: Zürich's squares and pedestrian areas (pipeline/squares_osm.py's build/squares.json) -- parsing the
// sidecar, clipping it into a tile, which ribbons it hides, and tools/tile-squares.mjs's patch of the committed
// tiles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseSquares, cutSquares, hiddenRoads, insideSquare, NON_DRIVABLE,
  SQUARE_LIFT, SQUARE_COLOURS, KERB_WIDTH, latticePieces, squareSurface, kerbBand, drivableNear
} from '../poc/webgpu-zuerich/js/zuerich-squares.js';
import { patchTiles, run } from '../poc/webgpu-zuerich/tools/tile-squares.mjs';
import { ROAD_LIFT } from '../poc/webgpu-zuerich/js/zuerich-roads.js';
import { linearColour } from '../poc/webgpu-zuerich/js/zuerich-ground.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

function sq(x0, z0, size) {
  return [[x0, z0], [x0 + size, z0], [x0 + size, z0 + size], [x0, z0 + size]];
}

function area(ring) {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    twice += ax * bz - bx * az;
  }
  return Math.abs(twice) / 2;
}

function road(origId, cls, pts) {
  return { id: origId, origId, n: '', cls, w: 4, mark: null, bridge: false, layer: 0, pts };
}

function onRing(x, z, ring) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return x === Math.min(...xs) || x === Math.max(...xs) || z === Math.min(...zs) || z === Math.max(...zs);
}

// A fan over the contour, ignoring holes -- enough for the squares these tests touch (none straddle a hole); three's
// ShapeUtils.triangulateShape does the real triangulation in the browser (as tests/poc-zuerich-walks.test.mjs's own
// `fan` fake documents).
function fanTriangulate(contour) {
  return contour.slice(2).map((_, k) => [0, k + 1, k + 2]);
}

function allFaceUp(surface) {
  for (let t = 0; t < surface.indices.length; t += 3) {
    const [a, b, c] = [surface.indices[t], surface.indices[t + 1], surface.indices[t + 2]];
    const ax = surface.positions[a * 3];
    const az = surface.positions[a * 3 + 2];
    const bx = surface.positions[b * 3];
    const bz = surface.positions[b * 3 + 2];
    const cx = surface.positions[c * 3];
    const cz = surface.positions[c * 3 + 2];
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) <= 0) return false;
  }
  return true;
}

test('parseSquares_badDocThrows_badRecordsDropped', () => {
  assert.throws(() => parseSquares({ version: 2, squares: [] }), /version/);
  const { squares } = parseSquares({ version: 1, squares: [
    { id: 'w1', ways: [1], tone: 'slabs', ring: sq(0, 0, 10), holes: [] },
    { id: 'w2', ways: [], tone: 'lava', ring: sq(0, 0, 10), holes: [] },
    { id: 'w3', ways: [], tone: 'sett', ring: [[0, 0], [1, 1]], holes: [] },
    { id: 'w4', ways: [], tone: 'sett', ring: sq(0, 0, 10), holes: 'x' }] });
  assert.deepEqual(squares.map((s) => s.id), ['w1']);
});

test('cutSquares_squareAcrossTheTileEdge_bothHalvesMeetWithoutOverlap', () => {
  const s = { id: 'w1', ways: [], tone: 'slabs', ring: sq(-10, 0, 20), holes: [sq(-2, 5, 4)] };
  const left = cutSquares([s], { x0: -100, x1: 0, z0: -100, z1: 100 });
  const right = cutSquares([s], { x0: 0, x1: 100, z0: -100, z1: 100 });
  assert.equal(area(left[0].ring) + area(right[0].ring), 400);
  assert.equal(left[0].holes.length, 1);
  assert.equal(right[0].holes.length, 1);
});

test('hiddenRoads_outlineRibbonAndInnerFootways_hidden_streetsKept', () => {
  const s = { id: 'w9', ways: [9], tone: 'slabs', ring: sq(0, 0, 50), holes: [sq(20, 20, 10)] };
  const roads = [
    road(9, 'pedestrian', sq(0, 0, 50)),                      // its outline ribbon
    road(10, 'footway', [[5, 5], [15, 5]]),                    // wholly inside
    road(11, 'footway', [[5, 5], [80, 5]]),                    // leaves the square
    road(12, 'residential', [[5, 10], [45, 10]]),              // a street across it
    road(13, 'footway', [[22, 22], [28, 28]]),                 // inside the hole (a courtyard)
    { ...road(14, 'footway', [[5, 30], [15, 30]]), bridge: true }];
  assert.deepEqual(hiddenRoads(roads, [s]), [9, 10]);
});

test('insideSquare_ringYesHoleNo', () => {
  const s = { id: 'w1', ways: [], tone: 'slabs', ring: sq(0, 0, 10), holes: [sq(2, 2, 2)] };
  assert.equal(insideSquare(s, 5, 5), true);
  assert.equal(insideSquare(s, 2.5, 2.5), false);
  assert.equal(insideSquare(s, 20, 20), false);
});

test('nonDrivable_listsThePathLikeClasses', () => {
  for (const cls of ['pedestrian', 'footway', 'path', 'steps', 'cycleway', 'track', 'bridleway', 'corridor', 'platform']) {
    assert.ok(NON_DRIVABLE.has(cls), cls);
  }
  assert.ok(!NON_DRIVABLE.has('residential'));
});

test('tileSquares_isIdempotent_andLeavesSquarelessTilesByteIdentical', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zh-squares-'));
  try {
    const tilesDir = path.join(dir, 'tiles');
    fs.mkdirSync(tilesDir);
    const tileA = path.join(tilesDir, '0_0.json');
    const tileB = path.join(tilesDir, '1_0.json');
    const roadsA = [road(1, 'pedestrian', sq(100, 100, 20))];
    fs.writeFileSync(tileA, JSON.stringify({ id: '0_0', box: { x0: 0, x1: 500, z0: 0, z1: 500 }, roads: roadsA }));
    const bBytes = JSON.stringify({ id: '1_0', box: { x0: 500, x1: 1000, z0: 0, z1: 500 }, roads: [] });
    fs.writeFileSync(tileB, bBytes);
    const squaresFile = path.join(dir, 'squares.json');
    const doc = { version: 1, squares: [{ id: 'w1', ways: [1], tone: 'slabs', ring: sq(100, 100, 20), holes: [] }] };
    fs.writeFileSync(squaresFile, JSON.stringify(doc));

    await run(['--squares', squaresFile, '--tiles', tilesDir]);
    const afterFirst = fs.readFileSync(tileA, 'utf8');
    const bAfterFirst = fs.readFileSync(tileB, 'utf8');
    assert.equal(bAfterFirst, bBytes);
    const patchedA = JSON.parse(afterFirst);
    assert.equal(patchedA.squares.length, 1);
    assert.deepEqual(patchedA.squareRoads, [1]);

    await run(['--squares', squaresFile, '--tiles', tilesDir]);
    assert.equal(fs.readFileSync(tileA, 'utf8'), afterFirst);
    assert.equal(fs.readFileSync(tileB, 'utf8'), bBytes);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('patchTiles_squareCrossingTheTileEdge_hidesItsOutlineWayInBothTiles', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zh-squares-near-'));
  try {
    const tilesDir = path.join(dir, 'tiles');
    fs.mkdirSync(tilesDir);
    const tileB = path.join(tilesDir, '1_0.json');
    // the square (box x 480..520) crosses the tile edge at x = 500: the outline way (origId 7, the same way the
    // square's `ways` names) is cut into tile B's own roads[] too, and its ribbon there must stop being drawn
    const roads = [road(7, 'pedestrian', [[500, 10], [500, 30]])];
    fs.writeFileSync(tileB, JSON.stringify({ id: '1_0', box: { x0: 500, x1: 1000, z0: 0, z1: 500 }, roads }));
    const doc = { version: 1, squares: [{ id: 'w7', ways: [7], tone: 'slabs', ring: sq(480, 0, 40), holes: [] }] };
    const result = patchTiles(tilesDir, doc);
    assert.equal(result.hiddenRoads, 1);
    const patched = JSON.parse(fs.readFileSync(tileB, 'utf8'));
    assert.deepEqual(patched.squareRoads, [7]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('patchTiles_squareThatIsAGrassOrGravelPark_isLeftToThePark', () => {
  // PR#2675 review: Blatterwiese (way 11567023) is a grass park in parks[] and came back as a paved square on top
  // of it; a square whose way a tile already draws as non-paved park ground stays that park (the design's "a
  // gravel/grass square stays the #1555 park ground")
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zh-squares-park-'));
  try {
    const tilesDir = path.join(dir, 'tiles');
    fs.mkdirSync(tilesDir);
    const file = path.join(tilesDir, '0_0.json');
    const parks = [{ id: 11, kind: 'park', ground: 'grass', ring: sq(0, 0, 40), holes: [] },
      { id: 12, kind: 'square', ground: 'paved', ring: sq(100, 0, 40), holes: [] }];
    const roads = [road(11, 'pedestrian', [[0, 10], [0, 30]])];
    fs.writeFileSync(file, JSON.stringify({ id: '0_0', box: { x0: 0, x1: 500, z0: 0, z1: 500 }, roads, parks }));
    const doc = { version: 1, squares: [{ id: 'w11', ways: [11], tone: 'slabs', ring: sq(0, 0, 40), holes: [] },
      { id: 'w12', ways: [12], tone: 'slabs', ring: sq(100, 0, 40), holes: [] }] };
    patchTiles(tilesDir, doc);
    const patched = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(patched.squares.map((square) => square.id), ['w12']);
    assert.equal(patched.squareRoads, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('squareLift_liesUnderTheRoads', () => {
  assert.equal(SQUARE_LIFT, 0.04);
  assert.ok(SQUARE_LIFT < ROAD_LIFT);
});

test('latticePieces_cutAtFourMetreWorldLines_andSkipCellsInsideAHole', () => {
  const pieces = latticePieces({ ring: sq(1, 1, 10), holes: [sq(4, 4, 4)] });
  for (const p of pieces) {
    for (const [x, z] of p.ring) assert.ok(onRing(x, z, sq(1, 1, 10)) || x % 4 === 0 || z % 4 === 0);
  }
  const net = pieces.reduce((s, p) => s + area(p.ring) - p.holes.reduce((h, r) => h + area(r), 0), 0);
  assert.ok(Math.abs(net - 84) < 1e-6);
});

test('squareSurface_followsTheGround_facesUp_andTakesItsToneColour', () => {
  const ground = (x, z) => 400 + 0.1 * x + 0 * z;
  const s = squareSurface({ ring: sq(0, 0, 8), holes: [], tone: 'sett' }, ground, fanTriangulate);
  for (let v = 0; v < s.positions.length / 3; v++) {
    const [x, y, z] = s.positions.slice(v * 3, v * 3 + 3);
    assert.ok(Math.abs(y - (ground(x, z) + SQUARE_LIFT)) < 1e-9);
  }
  assert.ok(allFaceUp(s));
  const expected = linearColour(SQUARE_COLOURS.sett);
  assert.deepEqual(s.colors.slice(0, 3), [expected.r, expected.g, expected.b]);
});

test('squareSurface_onHumpedGround_liesOnTheTerrainsOwnTriangles', () => {
  // the terrain's 4 m cells are split from (1, 0) to (0, 1); a paving split the other way lets the ground through between
  // its corners (blue triangles in front of the opera house)
  const hump = { hdr: { x0: -4, z0: -4, step: 4, w: 7, h: 7 }, data: Array.from({ length: 49 }, (_, k) => ((k * 7919) % 13) / 10) };
  const ground = (x, z) => heightAt(hump, x, z);
  for (const square of [{ ring: sq(0, 0, 12), holes: [], tone: 'slabs' }, { ring: sq(1, 1, 13), holes: [sq(5, 5, 2)], tone: 'slabs' }]) {
    const s = squareSurface(square, ground, fanTriangulate);
    assert.ok(s.indices.length > 0);
    for (let k = 0; k < s.indices.length; k += 3) {
      const [x, y, z] = [0, 1, 2].map((axis) => s.indices.slice(k, k + 3).reduce((sum, v) => sum + s.positions[v * 3 + axis] / 3, 0));
      if (square.holes.length && x > 4 && x < 8 && z > 4 && z < 8) continue;   // the fan does not know holes
      assert.ok(Math.abs(y - ground(x, z) - SQUARE_LIFT) < 1e-9, `triangle at ${x}, ${z}: ${y - ground(x, z)}`);
    }
  }
});

test('squareColours_reds_standFarEnoughApartForTheMaterialToTellThem', () => {
  const reds = [...Object.values(SQUARE_COLOURS), 0xcfcbc2].map((hex) => hex >> 16).sort((a, b) => a - b);
  for (let k = 1; k < reds.length; k++) assert.ok(reds[k] - reds[k - 1] >= 10, `${reds[k - 1]} and ${reds[k]}`);
});

test('kerbBand_edgeOnTheTileBox_noKerb', () => {
  // PR#2675 review: a square clipped at a tile edge drew a kerb stripe along the seam (about 260 m in the frame)
  // where a road ran near it -- the clip edge is not the square's outline
  const s = { ring: sq(0, 0, 20), holes: [], tone: 'slabs' };
  const near = drivableNear([road(1, 'residential', [[-3, -10], [-3, 30]])]);
  const box = { x0: 0, x1: 100, z0: -100, z1: 100 };   // the square's west edge lies on the tile's west edge
  assert.equal(kerbBand(s, () => 0, near, box).positions.length, 0);
  assert.ok(kerbBand(s, () => 0, near).positions.length > 0);
});

test('kerbBand_onlyAlongStretchesBesideADrivableRoad', () => {
  const s = { ring: sq(0, 0, 20), holes: [], tone: 'slabs' };
  const near = drivableNear([road(1, 'residential', [[-3, -10], [-3, 30]]), road(2, 'footway', [[23, -10], [23, 30]])]);
  const band = kerbBand(s, () => 0, near);
  const xs = band.positions.filter((_, i) => i % 3 === 0);
  assert.ok(xs.length > 0 && xs.every((x) => x <= KERB_WIDTH + 1e-9));   // the west edge only, inside the outline
  assert.equal(kerbBand(s, () => 0, () => false).positions.length, 0);
});
