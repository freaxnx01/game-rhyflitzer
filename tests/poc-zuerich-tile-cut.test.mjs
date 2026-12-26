// #1551 Task 10: the tile cut -- one world (world.json, terrain, sidecars) cut into per-tile JSON + ZTH heights and the global
// files (index, coarse, global, far, map, jump). Runs on today's fixture slice with FIXTURE_GRID (4 x 4 tiles of 580 m).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseMmh } from '../worlds.js';
import { polylineLength, dropRepeats } from '../world.js';
import { FIXTURE_GRID, tileBox, tileId, tileOf } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { heightAt, pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { clipPolyline } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { levelWaterBodies, carveWaterBeds, createKeepIndex } from '../poc/webgpu-zuerich/js/zuerich-water.js';
import { resolveBridges, bridgesFromPieces } from '../poc/webgpu-zuerich/js/zuerich-bridges.js';
import { markWaterCrossings } from '../poc/webgpu-zuerich/js/zuerich-crossings.js';
import { prepareRail, sleeperSpots } from '../poc/webgpu-zuerich/js/zuerich-rail.js';
import { drawnHeight, ringCentre } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';
import { LANDMARKS } from '../poc/webgpu-zuerich/js/zuerich-jump.js';
import { cutWorld, farBox, GROUND_MARGIN, TREE_KEEP_OUT_REACH } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { PAVE_RADIUS } from '../poc/webgpu-zuerich/js/zuerich-pavement.js';

const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const readJson = (name) => JSON.parse(read(name));
const world = readJson('world.json');
const freshTerrain = () => parseMmh(read('terrain.mmh'));
const inputs = (over = {}) => ({
  world, terrain: freshTerrain(), gwr: readJson('gwr.json'), parks: readJson('parks.json'), stations: readJson('stations.json'),
  districts: readJson('districts.json'), places: [], facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
  meta: readJson('meta.json'), tunnels: readJson('tunnels.json').tunnels, ...over
});

const out = cutWorld(inputs(), FIXTURE_GRID, { landmarks: LANDMARKS });
const tiles = [...out.tiles.values()].map((tile) => tile.json);
const raw = freshTerrain();
const throughJson = (value) => JSON.parse(JSON.stringify(value));

// The carved grid, built independently of cutWorld: what the bridges and the tile heights must be measured against.
const carved = freshTerrain();
carved.data = new Float32Array(carved.data);
const levelled = levelWaterBodies(world.water);
// #1583: the untagged water crossings marked on the raw grid first (their banks read the quay tops), as the page does
const marked = markWaterCrossings(world.roads, world.water, (x, z) => heightAt(raw, x, z));
carveWaterBeds(carved, levelled, createKeepIndex(marked, world.buildings));
const carvedAt = (x, z) => heightAt(carved, x, z);

const inBox = (box, [x, z], eps = 1e-6) => x >= box.x0 - eps && x <= box.x1 + eps && z >= box.z0 - eps && z <= box.z1 + eps;

test('cut_everyBuildingOnce', () => {
  assert.equal(out.tiles.size, 16);
  const ids = tiles.flatMap((tile) => tile.buildings.map((building) => building.id));
  assert.equal(ids.length, 4653);
  assert.equal(new Set(ids).size, 4653);
  assert.equal(out.index.totals.buildings, 4653);
  for (const tile of tiles) assert.equal(out.index.tiles[tile.id].buildings, tile.buildings.length);
});

test('cut_roadLengthPreserved', () => {
  const original = world.roads.filter((road) => !road.bridge).reduce((sum, road) => sum + polylineLength(road.pts), 0);
  const pieces = tiles.flatMap((tile) => tile.roads);
  for (const piece of pieces) assert.ok(piece.origId !== undefined && piece.origId !== null, 'piece keeps origId');
  // the stretches over the water that #1583 made bridges (and the squares made deck areas) are ground roads in world.json
  const cut = pieces.filter((piece) => !piece.bridge || piece.untagged || piece.area).reduce((sum, piece) => sum + polylineLength(piece.pts), 0);
  assert.ok(Math.abs(cut - original) <= 0.5, `${cut} vs ${original}`);
  assert.equal(out.index.totals.roads, pieces.length);
});

test('cut_edgeSamplesShared', () => {
  const heights = new Map([...out.tiles].map(([id, tile]) => [id, parseZth(tile.zth)]));
  let pairs = 0;
  for (let j = 0; j < FIXTURE_GRID.rows; j++) {
    for (let i = 0; i < FIXTURE_GRID.cols; i++) {
      const a = heights.get(tileId(i, j));
      const { w, h } = a.hdr;
      assert.equal(w, 146);
      assert.equal(h, 146);
      if (i + 1 < FIXTURE_GRID.cols) {
        const east = heights.get(tileId(i + 1, j));
        for (let r = 0; r < h; r++) assert.equal(a.data[r * w + w - 1], east.data[r * w], `${i}_${j} east row ${r}`);
        pairs++;
      }
      if (j + 1 < FIXTURE_GRID.rows) {
        const south = heights.get(tileId(i, j + 1));
        for (let c = 0; c < w; c++) assert.equal(a.data[(h - 1) * w + c], south.data[c], `${i}_${j} south column ${c}`);
        pairs++;
      }
    }
  }
  assert.equal(pairs, 24);
});

function ringGap(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const [bx, bz] = ring[i];
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
    const u = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
    best = Math.min(best, Math.hypot(x - (ax + dx * u), z - (az + dz * u)));
  }
  return best;
}

test('cut_waterCarvedBeforeCut', () => {
  const limmat = out.global.water.filter((body) => body.name === 'Limmat');
  assert.ok(limmat.length > 0, 'the Limmat is in global.json');
  let deepest = null;
  for (const [id, tile] of out.tiles) {
    const { hdr, data } = parseZth(tile.zth);
    for (let r = 0; r < hdr.h; r += 2) {
      for (let c = 0; c < hdr.w; c += 2) {
        const x = hdr.x0 + c * hdr.step, z = hdr.z0 + r * hdr.step;
        const body = limmat.find((b) => b.rings.some((ring) => pointInRing(x, z, ring)));
        if (!body) continue;
        const gap = Math.min(...body.rings.map((ring) => ringGap(ring, x, z)));
        if (!deepest || gap > deepest.gap) deepest = { id, x, z, gap, h: data[r * hdr.w + c], level: body.level };
      }
    }
  }
  assert.ok(deepest, 'a tile sample inside the Limmat');
  assert.ok(deepest.h <= deepest.level - 0.4, `${deepest.h} at (${deepest.x}, ${deepest.z}) vs level ${deepest.level}`);
  assert.ok(heightAt(raw, deepest.x, deepest.z) > deepest.level - 0.4, 'the raw terrain there is the water surface (so the cut carved it)');
});

test('cut_bridgeSeatedOnCarvedGrid', () => {
  const { pieces } = resolveBridges(marked, carvedAt);
  const key = (id, [x, z]) => `${id}@${x},${z}`;
  const expected = new Map(pieces.map((piece) => [key(piece.road.id, piece.line[0]), piece]));
  const baked = tiles.flatMap((tile) => tile.bridges.pieces);
  assert.equal(baked.length, pieces.length);
  for (const piece of baked) {
    const whole = expected.get(key(piece.road.id, piece.start));
    assert.ok(whole, `piece of road ${piece.road.id}`);
    assert.ok(Math.abs(piece.prof[0][1] - whole.prof[0][1]) <= 1e-6, `start of ${piece.road.id}`);
    assert.ok(Math.abs(piece.prof.at(-1)[1] - whole.prof.at(-1)[1]) <= 1e-6, `end of ${piece.road.id}`);
  }
  // Bridge roads reach their tile whole, next to their piece.
  for (const tile of tiles) {
    for (const piece of tile.bridges.pieces) {
      const road = tile.roads.find((r) => r.bridge && r.id === piece.road.id && dropRepeats(r.pts)[0][0] === piece.start[0] && dropRepeats(r.pts)[0][1] === piece.start[1]);
      assert.ok(road, `bridge road ${piece.road.id} in tile ${tile.id}`);
    }
  }
});

test('cut_areaDeckBakedInItsHomeTileWithItsRoad', () => {
  // #1583: the Rathausbrücke square is a deck area; it bakes whole into the tile of its outline's centre, with its road
  const { areas } = resolveBridges(marked, carvedAt);
  assert.deepEqual(areas.map((area) => area.road.id), [8147286]);
  const baked = tiles.flatMap((tile) => (tile.bridges.areas || []).map((area) => ({ tile, area })));
  assert.equal(baked.length, areas.length);
  for (const { tile, area } of baked) {
    const live = areas.find((a) => a.road.id === area.road.id);
    const home = tileOf(...ringCentre(live.ring), FIXTURE_GRID);
    assert.equal(tile.id, tileId(home.i, home.j));
    const road = tile.roads.find((r) => r.area && r.id === area.road.id);
    assert.ok(road, `area road ${area.road.id} in tile ${tile.id}`);
    const loaded = bridgesFromPieces(tile.bridges, carvedAt);
    assert.ok(loaded.areaFor(road), 'areaFor finds the baked area from the tile road');
    const xs = live.ring.map((p) => p[0]);
    const zs = live.ring.map((p) => p[1]);
    let inside = 0;
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.5) {
      for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.5) {
        if (!pointInRing(x, z, live.ring)) continue;
        inside++;
        const y = live.heightAt(x, z);
        assert.ok(Math.abs(loaded.surfaceAt(x, z, y + 0.3) - y) <= 1e-9, `surfaceAt(${x}, ${z})`);
      }
    }
    assert.ok(inside > 1000, inside);
    assert.deepEqual(loaded.areaFor(road).walls, throughJson(live.walls));
  }
});

test('cut_refusesMisalignedGrid', () => {
  assert.throws(() => cutWorld(inputs(), { ...FIXTURE_GRID, x0: -1158 }, { landmarks: LANDMARKS }), /align/);
});

test('cut_refusesTerrainNotCoveringTiles', () => {
  assert.throws(() => cutWorld(inputs(), { ...FIXTURE_GRID, cols: 5, rows: 5 }, { landmarks: LANDMARKS }), /cover/);
});

test('cut_refusesFarBridgePiece', () => {
  // 800 m of bridge running east off the grid: its midpoint lies 440 m past the east edge, its far end 840 m.
  const far = { id: 999000001, n: 'Weitbrücke', cls: 'secondary', w: 8, bridge: true, layer: 1, pts: [[1200, 0], [2000, 0]] };
  const withFar = { ...world, roads: [...world.roads, far] };
  assert.throws(() => cutWorld(inputs({ world: withFar }), FIXTURE_GRID, { landmarks: LANDMARKS }), /700 m/);
});

test('cut_missingLandmarkFails', () => {
  const landmarks = [...LANDMARKS, { name: 'Nirgendturm', id: 1, address: 'Nirgendwo 1' }];
  assert.throws(() => cutWorld(inputs(), FIXTURE_GRID, { landmarks }), /Nirgendturm/);
  assert.throws(() => cutWorld(inputs({ places: [{ name: 'Nirgendplatz', osm: 'n1' }] }), FIXTURE_GRID, { landmarks: LANDMARKS }), /Nirgendplatz/);
});

test('farBox_MeshedRoof_TopIncludesRr', () => {
  // #1661 part 2: a baked roof mesh (rm) counts its rr in the box top; without the mesh the house is drawn flat, as today
  const ring = [[10, 20], [18, 20], [18, 32], [10, 32]];
  const rm = { n: [40, 40, 30, 40, 80, 30], t: [0, 1, 4, 1, 2, 5, 1, 5, 4, 2, 3, 5, 3, 0, 4, 3, 4, 5] };
  assert.equal(farBox({ id: 7, h: 9, roof: 'hipped', rr: 3.4, rm, ring }, () => 400)[6], 412.4);
  assert.equal(farBox({ id: 7, h: 9, roof: 'hipped', rr: 3.4, ring }, () => 400)[6], 409);
});

test('far_oneBoxPerBuilding', () => {
  let flat = null;
  for (const tile of tiles) {
    const boxes = out.far[tile.id];
    assert.equal(boxes.length, tile.buildings.length, tile.id);
    boxes.forEach((box, k) => {
      assert.equal(box.length, 7);
      assert.ok(box[6] > box[5] + 2, `${tile.id} box ${k}`);
      if (!flat && tile.buildings[k].roof === 'flat') flat = { box, building: tile.buildings[k] };
    });
  }
  assert.ok(flat, 'a flat-roofed building');
  const ground = carvedAt(...ringCentre(flat.building.ring));
  assert.ok(Math.abs(flat.box[6] - (ground + drawnHeight(flat.building))) <= 0.1, `${flat.box[6]} vs ${ground + drawnHeight(flat.building)}`);
  assert.ok(Math.abs(flat.box[5] - (ground - 2)) <= 0.1);
});

test('cut_railPerTileSumsToWhole', () => {
  const rail = prepareRail(world, { water: levelled }, carved, readJson('tunnels.json').tunnels);
  assert.equal(rail.stats.underground, 110);   // #1590: the tracks in a TLM rail tunnel are not cut into the tiles
  const sum = (key) => Object.values(out.index.tiles).reduce((total, tile) => total + tile[key], 0);
  assert.equal(rail.stats.bridges, 2);
  assert.equal(sum('railBridges'), rail.stats.bridges);
  assert.equal(sum('railDrawn'), rail.stats.drawn);
  assert.equal(out.index.totals.railDrawn, rail.stats.drawn);
  assert.equal(out.index.totals.railBridges, 2);
  // The tracks survive the JSON of the tile file: the same sleepers as the whole tracks.
  const whole = rail.tracks.flatMap((track) => sleeperSpots(track)).length;
  const parts = tiles.flatMap((tile) => tile.rail.tracks).flatMap((track) => sleeperSpots(track)).length;
  assert.equal(parts, whole);
  for (const tile of tiles) assert.equal(tile.rail.lines.length, tile.rail.tracks.length);
});

test('cut_parksClippedAndTreesHomed', () => {
  const trees = tiles.reduce((total, tile) => total + tile.parkTrees.length, 0);
  assert.equal(trees, 880);
  assert.equal(out.index.totals.parkTrees, 880);
  let rings = 0;
  for (const tile of tiles) {
    for (const tree of tile.parkTrees) assert.ok(inBox(tile.box, [tree.x, tree.z]), `tree in ${tile.id}`);
    for (const park of tile.parks) {
      for (const ring of [park.ring, ...park.holes]) {
        assert.ok(ring.length >= 3);
        for (const point of ring) assert.ok(inBox(tile.box, point), `park ${park.id} in ${tile.id}`);
        rings++;
      }
    }
    for (const area of [...tile.forests, ...tile.fields]) for (const point of area.ring) assert.ok(inBox(tile.box, point));
  }
  assert.ok(rings >= 88, `${rings} park rings`);
});

test('cut_contentCoversHomedBuildings', () => {
  for (const tile of tiles) {
    const { content, box } = tile;
    assert.ok(content.x0 <= box.x0 && content.x1 >= box.x1 && content.z0 <= box.z0 && content.z1 >= box.z1);
    for (const building of tile.buildings) for (const point of building.ring) assert.ok(inBox(content, point, 0), `${building.id} in ${tile.id}`);
    assert.deepEqual(out.index.tiles[tile.id].content, content);
  }
});

test('cut_spotsMatchStartPose', () => {
  const spot = out.index.spots.Limmatquai;
  assert.ok(Math.abs(spot.x - 16.0) <= 0.1 && Math.abs(spot.z - -125.5) <= 0.1, `${spot.x}, ${spot.z}`);
  assert.deepEqual(out.index.start, spot);
  assert.deepEqual(Object.keys(out.index.spots).sort(), ['Bahnhofplatz', 'Bahnhofstrasse', 'Limmatquai', 'Niederdorfstrasse']);
});

test('cut_mapRoadsDrivableFlag', () => {
  const named = out.map.roads.filter((road) => road.n);
  assert.ok(named.length > 100);
  for (const road of named) {
    assert.ok(typeof road.c === 'string' && road.c.length > 0);
    assert.ok(road.p.length >= 4 && road.p.length % 2 === 0);
    assert.ok(road.p.every(Number.isInteger));
    assert.ok(road.d === 0 || road.d === 1);
  }
  assert.ok(out.map.roads.some((road) => road.c === 'footway' && road.d === 0));
  assert.ok(out.map.roads.some((road) => road.c === 'primary' && road.d === 1));
});

test('cut_globalAndIndexShape', () => {
  assert.deepEqual(Object.keys(out.global).sort(), ['facadeParams', 'fields', 'forests', 'streams', 'water']);
  assert.deepEqual(out.global.water.map((body) => body.level), levelled.map((body) => body.level));
  const coarse = parseZth(out.coarse);
  assert.deepEqual([coarse.hdr.w, coarse.hdr.h, coarse.hdr.step, coarse.hdr.x0, coarse.hdr.z0], [117, 117, 20, -1160, -1160]);
  for (const key of ['version', 'origin', 'base', 'built', 'frame', 'tile', 'step', 'sources', 'license', 'spots', 'start', 'totals', 'tiles']) {
    assert.ok(key in out.index, key);
  }
  assert.equal(out.index.totals.derived, 21);
  for (const tile of tiles) {
    const keys = ['box', 'bridges', 'buildings', 'content', 'fields', 'forests', 'ground', 'gwr', 'id', 'models', 'parkTrees', 'parks', 'rail', 'roads', 'skirt'];
    if ('treeKeepOut' in tile) keys.push('treeKeepOut');
    assert.deepEqual(Object.keys(tile).sort(), keys.sort());
    for (const id of Object.keys(tile.gwr)) assert.ok(tile.buildings.some((building) => String(building.id) === id));
    assert.ok(tile.skirt >= 0.5);
    assert.ok(out.index.tiles[tile.id].bytes > out.tiles.get(tile.id).zth.byteLength);
  }
  assert.ok(out.jump.entries.length > 100 && out.jump.entries.every((entry) => 'pose' in entry));
});

test('clipPolyline_keepsSegmentCrossingCorner', () => {
  // Neither vertex lies inside the box: the segment cuts across its corner, from (0, 40) to (40, 0).
  const pieces = clipPolyline([[-10, 50], [50, -10]], { x0: 0, x1: 100, z0: 0, z1: 100 });
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].length, 2);
  const near = ([x, z], [ex, ez]) => Math.abs(x - ex) < 1e-9 && Math.abs(z - ez) < 1e-9;
  assert.ok(near(pieces[0][0], [0, 40]) && near(pieces[0][1], [40, 0]), JSON.stringify(pieces));
  // A line in, out and in again gives two pieces, each cut on the edge.
  assert.equal(clipPolyline([[-10, 10], [10, 10], [10, -10], [20, -10], [20, 10]], { x0: 0, x1: 100, z0: 0, z1: 100 }).length, 2);
});

test('cli_fixture_writesEveryFile', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zh-tiler-'));
  try {
    const fixture = (name) => fileURLToPath(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
    const poc = (name) => fileURLToPath(new URL(`../poc/webgpu-zuerich/${name}`, import.meta.url));
    const emptyPlaces = path.join(dir, 'places-empty.json');
    fs.writeFileSync(emptyPlaces, '[]');
    const outDir = path.join(dir, 'out');
    const run = spawnSync(process.execPath, [poc('tools/tile-world.mjs'),
      '--world', fixture('world.json'), '--terrain', fixture('terrain.mmh'), '--gwr', fixture('gwr.json'),
      '--parks', fixture('parks.json'), '--stations', fixture('stations.json'), '--districts', fixture('districts.json'),
      '--places', emptyPlaces, '--facade-params', poc('data/facade-params.json'), '--meta', fixture('meta.json'),
      '--tunnels', fixture('tunnels.json'), '--out', outDir, '--fixture-grid'], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    for (const name of ['index.json', 'global.json', 'far.json', 'jump.json', 'map.json', 'meta.json']) JSON.parse(fs.readFileSync(path.join(outDir, name)));
    assert.ok(fs.statSync(path.join(outDir, 'coarse.zth')).size > 0);
    const index = JSON.parse(fs.readFileSync(path.join(outDir, 'index.json')));
    assert.equal(index.totals.buildings, 4653);
    const files = fs.readdirSync(path.join(outDir, 'tiles'));
    assert.equal(files.filter((f) => f.endsWith('.json')).length, 16);
    assert.equal(files.filter((f) => f.endsWith('.zth')).length, 16);
    for (const f of files.filter((n) => n.endsWith('.json'))) JSON.parse(fs.readFileSync(path.join(outDir, 'tiles', f)));
    assert.match(run.stdout, /gzip/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// #1551 Task 16: what colours a tile's ground reaches past its box -- the paving polylines by PAVE_RADIUS, the forest, field and
// park rings by GROUND_MARGIN -- so a tile coloured from its own file matches its neighbour on the shared edge.
test('cut_groundReachesPastTheBox', () => {
  const within = (box, margin) => ([x, z]) => x >= box.x0 - margin - 1e-9 && x <= box.x1 + margin + 1e-9 && z >= box.z0 - margin - 1e-9 && z <= box.z1 + margin + 1e-9;
  let pastEdge = 0;
  for (const { json: tile } of out.tiles.values()) {
    const { paving, forests, fields, parks } = tile.ground;
    for (const pts of paving) {
      assert.ok(pts.length >= 2 && pts.every(within(tile.box, PAVE_RADIUS)), `${tile.id}: paving outside its margin`);
      if (!pts.every(within(tile.box, 0))) pastEdge++;
    }
    for (const item of [...forests, ...fields, ...parks]) assert.ok(item.ring.every(within(tile.box, GROUND_MARGIN)), `${tile.id}: ring outside its margin`);
    // the tile's own rings are the ground rings cut back to the box: as many or fewer
    assert.ok(tile.parks.length <= parks.length && tile.forests.length <= forests.length);
  }
  assert.ok(pastEdge > 100, `${pastEdge} paving lines reach past a tile edge`);
});

// #1786: a forest tile carries the outlines of the houses homed in other tiles that reach within TREE_KEEP_OUT_REACH of its box,
// so its trees keep clear of them as of its own houses; a tile without forest, or with no such house, has no treeKeepOut.
test('cutWorld_forestTile_carriesForeignHousesNearItsBox', () => {
  // the house's bounding box overlaps the tile box grown by the reach
  const near = (ring, box) => Math.max(...ring.map(([x]) => x)) >= box.x0 - TREE_KEEP_OUT_REACH && Math.min(...ring.map(([x]) => x)) <= box.x1 + TREE_KEEP_OUT_REACH
    && Math.max(...ring.map(([, z]) => z)) >= box.z0 - TREE_KEEP_OUT_REACH && Math.min(...ring.map(([, z]) => z)) <= box.z1 + TREE_KEEP_OUT_REACH;
  const homes = new Map(tiles.flatMap((tile) => tile.buildings.map((building) => [building, tile.id])));
  let carried = 0;
  for (const tile of tiles) {
    const expected = [...homes].filter(([building, id]) => id !== tile.id && near(building.ring, tile.box)).map(([building]) => building.ring);
    const wanted = tile.forests.length > 0 && expected.length > 0;
    assert.equal('treeKeepOut' in tile, wanted, `${tile.id}: treeKeepOut present`);
    if (!wanted) continue;
    assert.deepEqual(new Set(tile.treeKeepOut.map((ring) => JSON.stringify(ring))), new Set(expected.map((ring) => JSON.stringify(ring))), tile.id);
    carried += tile.treeKeepOut.length;
  }
  assert.ok(carried > 0, 'the fixture has forest tiles next to houses of other tiles');
});

// #1634: a tile JSON never carries a `walks` key unless the cut was given a walks document, and then only the tiles
// a walk actually reaches.
test('cutWorld_withoutWalks_tileJsonHasNoWalksKey', () => {
  for (const tile of tiles) assert.ok(!('walks' in tile), `${tile.id}: unexpected walks key`);
});

test('cutWorld_withWalks_putsClippedWalksInTheirTiles', () => {
  const square = { id: 'w1', kind: 'trottoir', ring: [[-300, -300], [-290, -300], [-290, -290], [-300, -290]], holes: [] };
  const withWalks = cutWorld(inputs({ walks: { version: 1, walks: [square] } }), FIXTURE_GRID, { landmarks: LANDMARKS });
  const byId = new Map([...withWalks.tiles].map(([id, tile]) => [id, tile.json]));
  assert.equal(byId.get('1_1').walks.length, 1);
  for (const [id, tile] of byId) if (id !== '1_1') assert.ok(!('walks' in tile), `${id}: unexpected walks`);
  assert.equal(withWalks.index.totals.walks, 1);
});
