// #1634: the AV sidewalks (Trottoir) and traffic islands (Verkehrsinsel) of the Zürich PoC -- parsing the sidecar,
// clipping it into a tile, raising the ground and the car onto it, and drawing the slab and kerb.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseWalks, cutWalks, walkIndex, WALK_TOP } from '../poc/webgpu-zuerich/js/zuerich-walks.js';
import { patchTiles, SOURCE_LINE } from '../poc/webgpu-zuerich/tools/tile-walks.mjs';
import { encodeZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { createCarSim, STEP } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { WALK_CELL, PAVING, KERB_STONE, walkSlab, kerbFaces } from '../poc/webgpu-zuerich/js/zuerich-walk-mesh.js';
import { ROAD_LIFT } from '../poc/webgpu-zuerich/js/zuerich-roads.js';

const SQUARE = { id: 'a', kind: 'trottoir', ring: [[0, 0], [10, 0], [10, 10], [0, 10]], holes: [[[2, 2], [4, 2], [4, 4], [2, 4]]] };
const SQUARE_NO_HOLE = { id: 's', kind: 'trottoir', ring: [[0, 0], [10, 0], [10, 10], [0, 10]], holes: [] };
const HOLE_SQUARE = { id: 'h', kind: 'trottoir', ring: [[0, 0], [12, 0], [12, 12], [0, 12]], holes: [[[4, 4], [8, 4], [8, 8], [4, 8]]] };
const slope = (x, z) => 0.1 * x + 0 * z;

// A fan over the contour, ignoring holes -- enough for the cells these tests touch (none straddle a hole); three's
// ShapeUtils.triangulateShape does the real triangulation in the browser.
const fan = (contour) => contour.slice(2).map((_, k) => [0, k + 1, k + 2]);

// A single 100 x 100 m tile over flat terrain at 0, for the groundAt and car-sim checks below: real enough to drive a
// car across without a real tile's bulk.
const TILE_BOX = { x0: -50, x1: 50, z0: -50, z1: 50 };
const GRID = { x0: -50, z0: -50, size: 100, cols: 1, rows: 1 };

function flatHeights(value) {
  const hdr = { w: 26, h: 26, step: 4, x0: -50, z0: -50 };
  return encodeZth(hdr, new Float32Array(hdr.w * hdr.h).fill(value));
}

function oneTileWorld({ walks = [], bridges = { pieces: [], areas: [] }, cuttings = [] } = {}) {
  const index = { frame: TILE_BOX, tile: GRID };
  const view = createTiledWorld({ index, coarse: flatHeights(0), global: {}, grid: GRID, cuttings });
  const data = { id: '0_0', box: TILE_BOX, content: TILE_BOX, buildings: [], roads: [], bridges, walks };
  view.addTile('0_0', { json: data, zth: flatHeights(0) });
  return view;
}

const GAS = { gas: 1, brake: 0, steer: 0, hb: 0, nitro: 0 };

test('groundAt_onAWalk_isTerrainPlusWalkTop', () => {
  const world = oneTileWorld({ walks: [SQUARE] });
  assert.ok(Math.abs(world.bridges.groundAt(8, 8, Infinity) - 0.18) < 1e-6);
  assert.equal(world.bridges.groundAt(3, 3, Infinity), 0);
  assert.equal(world.bridges.groundAt(20, 5, Infinity), 0);
});

test('groundAt_onAWalkInACutting_isTheFloorPlusWalkTop', () => {
  // PR#2671 review: a street cutting's floor came before the walk raise, so a sidewalk in a cutting (866 pieces in the
  // frame) left the car 0.18 m under the slab the tile draws there
  const cut = { id: '1:1:0', road: 1, hw: 4, side: 1, free: [true, true], pts: [[-20, 8, -3, 0], [0, 8, -3, 0], [20, 8, -3, 0]] };
  const world = oneTileWorld({ walks: [SQUARE_NO_HOLE], cuttings: [cut] });
  assert.ok(Math.abs(world.bridges.groundAt(5, 8, Infinity) - (-3 + WALK_TOP)) < 1e-6);
  assert.ok(Math.abs(world.bridges.groundAt(20, 8, Infinity) - -3) < 1e-6);
});

test('groundAt_onADeckOverAWalk_isTheDeck', () => {
  const area = { road: { id: 99, n: null, cls: 'footway' }, ring: [[1, 1], [9, 1], [9, 9], [1, 9]], banks: [], plane: { a: 5, b: 0, c: 0 }, parapets: [], walls: [] };
  const world = oneTileWorld({ walks: [SQUARE], bridges: { pieces: [], areas: [area] } });
  assert.equal(world.bridges.groundAt(8, 8, 6), 5);
});

test('carSim_drivingOntoAWalk_stepsUpWithoutLaunch', () => {
  const view = oneTileWorld({ walks: [SQUARE] });
  const sim = createCarSim(view);
  sim.setPose({ x: -10, z: 5, th: 0 });
  sim.P.vx = 10;
  sim.P.vz = 0;
  let maxVy = -Infinity;
  let airTime = 0;
  for (let i = 0; i < Math.round(2 / STEP); i++) {
    sim.step(GAS);
    maxVy = Math.max(maxVy, sim.P.vy);
    const ground = view.bridges.groundAt(sim.P.x, sim.P.z, sim.P.y);
    if (sim.P.y > ground + 0.05) airTime += STEP;
    if (sim.P.x > 1 && sim.P.x < 9) assert.ok(Math.abs(sim.P.y - WALK_TOP) < 0.05, `x=${sim.P.x} y=${sim.P.y}`);
  }
  assert.ok(maxVy <= 0.5, `maxVy ${maxVy}`);
  assert.ok(airTime < 0.1, `airTime ${airTime}`);
});

test('carSim_drivingOffAWalk_landsWithoutBump', () => {
  const view = oneTileWorld({ walks: [SQUARE] });
  const sim = createCarSim(view);
  sim.setPose({ x: 8, z: 8, th: 0 });
  sim.P.vx = 10;
  sim.P.vz = 0;
  let maxVy = -Infinity;
  for (let i = 0; i < Math.round(2 / STEP); i++) {
    sim.step(GAS);
    maxVy = Math.max(maxVy, sim.P.vy);
  }
  assert.ok(sim.P.x > 11, `x only reached ${sim.P.x}`);
  assert.equal(sim.P.y, 0);
  assert.ok(maxVy <= 0.5, `maxVy ${maxVy}`);
});

test('carSim_alongTheKerbAtAShallowAngle_keepsGoing', () => {
  const view = oneTileWorld({ walks: [SQUARE] });
  const sim = createCarSim(view);
  const th = (5 * Math.PI) / 180;
  sim.setPose({ x: -10, z: -1, th });
  sim.P.vx = 10 * Math.cos(th);
  sim.P.vz = 10 * Math.sin(th);
  for (let i = 0; i < Math.round(2 / STEP); i++) sim.step(GAS);
  assert.ok(sim.P.x > 5, `x only reached ${sim.P.x}`);
});

test('parseWalks_badRecords_areDropped', () => {
  const { walks } = parseWalks({
    version: 1,
    walks: [SQUARE, { id: 'b', kind: 'lawn', ring: [[0, 0], [1, 0], [0, 1]], holes: [] }, { id: 'c', kind: 'insel', ring: [[0, 0], [1, 0]], holes: [] }]
  });
  assert.deepEqual(walks.map((w) => w.id), ['a']);
});

test('parseWalks_wrongVersion_throws', () => {
  assert.throws(() => parseWalks({ version: 2, walks: [] }));
  assert.throws(() => parseWalks({ version: 1, walks: 'x' }));
});

test('cutWalks_clipsRingAndHoles_toTheBox', () => {
  const [w] = cutWalks([SQUARE], { x0: 3, x1: 20, z0: -5, z1: 20 });
  assert.ok(w.ring.every(([x]) => x >= 3));
  assert.equal(w.holes.length, 1);
  assert.equal(w.kind, 'trottoir');
});

test('cutWalks_outsideTheBox_isEmpty', () => {
  assert.deepEqual(cutWalks([SQUARE], { x0: 50, x1: 60, z0: 50, z1: 60 }), []);
});

test('patchTiles_setsWalksAndAddsTheSourceOnce', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zh-walks-'));
  try {
    const tilesDir = path.join(dir, 'tiles');
    fs.mkdirSync(tilesDir);
    const tile1 = path.join(tilesDir, '0_0.json');
    const tile2 = path.join(tilesDir, '1_0.json');
    fs.writeFileSync(tile1, JSON.stringify({ id: '0_0', box: { x0: 0, x1: 500, z0: 0, z1: 500 } }));
    fs.writeFileSync(tile2, JSON.stringify({ id: '1_0', box: { x0: 500, x1: 1000, z0: 0, z1: 500 } }));
    const metaFile = path.join(dir, 'meta.json');
    fs.writeFileSync(metaFile, JSON.stringify({ sources: [] }));
    const doc = { version: 1, walks: [{ id: 'a', kind: 'trottoir', ring: [[100, 100], [110, 100], [110, 110], [100, 110]], holes: [] }] };

    patchTiles(tilesDir, doc, metaFile);
    patchTiles(tilesDir, doc, metaFile);

    assert.deepEqual(JSON.parse(fs.readFileSync(tile1, 'utf8')).walks.map((w) => w.id), ['a']);
    assert.ok(!('walks' in JSON.parse(fs.readFileSync(tile2, 'utf8'))));
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    assert.equal(meta.sources.filter((line) => line === SOURCE_LINE).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('walkTop_isKerbOverTheRoad', () => {
  assert.ok(Math.abs(WALK_TOP - 0.18) < 1e-9);
});

test('walkIndex_insideRing_outsideHole', () => {
  const at = walkIndex([SQUARE]);
  assert.equal(at(8, 8), true);
  assert.equal(at(3, 3), false);
  assert.equal(at(12, 5), false);
});

test('walkSlab_everyVertexOnTheSlopePlusWalkTop', () => {
  const s = walkSlab(SQUARE_NO_HOLE, slope, fan);
  for (let i = 0; i < s.positions.length; i += 3) {
    assert.ok(Math.abs(s.positions[i + 1] - (0.1 * s.positions[i] + WALK_TOP)) < 1e-6, `vertex ${i / 3}`);
  }
  assert.ok(s.positions.length > 0);
  for (let i = 0; i < s.colors.length; i += 3) assert.deepEqual([s.colors[i], s.colors[i + 1], s.colors[i + 2]], [PAVING.r, PAVING.g, PAVING.b]);
});

test('walkSlab_cutIntoFourMetreCells', () => {
  const s = walkSlab(SQUARE_NO_HOLE, slope, fan);
  const xs = new Set();
  for (let i = 0; i < s.positions.length; i += 3) xs.add(s.positions[i]);
  for (const x of [0, WALK_CELL, 2 * WALK_CELL, 10]) assert.ok(xs.has(x), `missing lattice x ${x}`);
});

test('walkSlab_cellInsideAHole_isSkipped', () => {
  const s = walkSlab(HOLE_SQUARE, slope, fan);
  for (let t = 0; t < s.indices.length; t += 3) {
    const [a, b, c] = [s.indices[t], s.indices[t + 1], s.indices[t + 2]];
    const cx = (s.positions[a * 3] + s.positions[b * 3] + s.positions[c * 3]) / 3;
    const cz = (s.positions[a * 3 + 2] + s.positions[b * 3 + 2] + s.positions[c * 3 + 2]) / 3;
    assert.ok(!(cx > 4 && cx < 8 && cz > 4 && cz < 8), `triangle centroid (${cx}, ${cz}) inside the hole`);
  }
});

test('walkSlab_cellCentreInAHoleButEdgeOutside_stillPaved', () => {
  // PR#2671 review: cell (0..4, 0..4) has its centre in the hole (0.5..5) but the 0.5 m strip along the ring edge is
  // paving; skipping the whole cell left that strip bare
  const walk = { id: 'e', kind: 'trottoir', ring: [[0, 0], [8, 0], [8, 8], [0, 8]], holes: [[[0.5, 0.5], [5, 0.5], [5, 5], [0.5, 5]]] };
  const contours = [];
  walkSlab(walk, () => 0, (contour, holes) => { contours.push({ contour, holes }); return []; });
  const corner = contours.find(({ contour }) => contour.some(([x, z]) => x === 0 && z === 0));
  assert.ok(corner, 'the corner cell was skipped');
  assert.equal(corner.holes.length, 1);
});

test('walkSlab_cellWhollyInsideAHole_isSkipped', () => {
  const walk = { id: 'w', kind: 'trottoir', ring: [[0, 0], [20, 0], [20, 20], [0, 20]], holes: [[[2, 2], [18, 2], [18, 18], [2, 18]]] };
  const contours = [];
  walkSlab(walk, () => 0, (contour) => { contours.push(contour); return []; });
  assert.ok(!contours.some((c) => c.every(([x, z]) => x >= 4 && x <= 16 && z >= 4 && z <= 16)), 'a cell inside the hole was triangulated');
});

test('kerbFaces_reachFromTheRoadToTheSlabTop', () => {
  const k = kerbFaces(SQUARE_NO_HOLE, () => 0);
  const ys = [];
  for (let i = 1; i < k.positions.length; i += 3) ys.push(k.positions[i]);
  assert.ok(Math.abs(Math.min(...ys) - (ROAD_LIFT - 0.02)) < 1e-6);
  assert.ok(Math.abs(Math.max(...ys) - WALK_TOP) < 1e-6);
  for (let i = 0; i < k.colors.length; i += 3) assert.deepEqual([k.colors[i], k.colors[i + 1], k.colors[i + 2]], [KERB_STONE.r, KERB_STONE.g, KERB_STONE.b]);
});

test('kerbFaces_edgesSubdividedToTwoMetres', () => {
  const k = kerbFaces(SQUARE_NO_HOLE, () => 0);
  assert.ok(k.indices.length / 6 >= 5, `${k.indices.length / 6} quads`);
});

// Task 5: the real AV walks fetched and patched into the committed tiles (pipeline/av_walks.py,
// tools/tile-walks.mjs). geodienste.ch returns 403 to every request from this sandbox (other hosts are reachable),
// so this is not run here -- skipped rather than failing, same as the other "run the data step first" tests in this
// suite (e.g. tests/bodenacker6.test.mjs).
const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const tileFiles = fs.readdirSync(new URL('tiles/', DATA)).filter((file) => file.endsWith('.json'));
const walkCount = tileFiles.reduce((total, file) => {
  const tile = JSON.parse(fs.readFileSync(new URL(`tiles/${file}`, DATA), 'utf8'));
  return total + (tile.walks?.length ?? 0);
}, 0);

test('committedTiles_carryTheSurveyWalks', { skip: walkCount === 0 && 'fetch and patch real AV walks first (pipeline/av_walks.py, tools/tile-walks.mjs)' }, () => {
  assert.ok(walkCount > 5000, `${walkCount} walks across the committed tiles`);
  for (const file of tileFiles) {
    const tile = JSON.parse(fs.readFileSync(new URL(`tiles/${file}`, DATA), 'utf8'));
    for (const walk of tile.walks ?? []) {
      assert.ok(parseWalks({ version: 1, walks: [walk] }).walks.length === 1, `${file}: ${walk.id} fails parseWalks' record check`);
    }
  }
  const meta = JSON.parse(fs.readFileSync(new URL('meta.json', DATA), 'utf8'));
  assert.ok(meta.sources.includes(SOURCE_LINE));
});
