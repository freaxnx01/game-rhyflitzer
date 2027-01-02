// #1551 Task 13: the tiled world -- a WorldView over loaded tiles (cutWorld on the fixture with FIXTURE_GRID, 4 x 4 tiles of
// 580 m) answers as the slice view over the same data does: the fixture's carved and quantised terrain, all its roads and
// buildings, and the bridges of every tile baked together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { cutPolyline } from '../world.js';
import { FIXTURE_GRID, tileBox, tileId, tileOf } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { levelWaterBodies, carveWaterBeds, createKeepIndex } from '../poc/webgpu-zuerich/js/zuerich-water.js';
import { markWaterCrossings } from '../poc/webgpu-zuerich/js/zuerich-crossings.js';
import { bridgesFromPieces, profileAlong } from '../poc/webgpu-zuerich/js/zuerich-bridges.js';
import { LANDMARKS } from '../poc/webgpu-zuerich/js/zuerich-jump.js';
import { cutWorld } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { buildPortals, toWorld } from '../poc/webgpu-zuerich/js/zuerich-portals.js';

const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const readJson = (name) => JSON.parse(read(name));
const world = readJson('world.json');
const out = cutWorld({
  world, terrain: parseMmh(read('terrain.mmh')), gwr: readJson('gwr.json'), parks: readJson('parks.json'),
  stations: readJson('stations.json'), districts: readJson('districts.json'), places: [],
  facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
  meta: readJson('meta.json')
}, FIXTURE_GRID, { landmarks: LANDMARKS });

const ALL_IDS = [...out.tiles.keys()];
const REACH = 40;   // m: zuerich-driveworld.js's nearestRoad only looks this far for a road

function tiledWith(ids, tunnels = [], portals = [], cuttings = []) {
  const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, tunnels, portals, cuttings });
  for (const id of ids) view.addTile(id, out.tiles.get(id));
  return view;
}

// The slice view over the same world: the fixture's terrain carved and quantised as the tiler does it (built here, not taken
// from cutWorld), the roads with the untagged water crossings marked, and the bridges of every tile baked together.
const raw = parseMmh(read('terrain.mmh'));
const terrain = parseMmh(read('terrain.mmh'));
terrain.data = new Float32Array(terrain.data);
const roads = markWaterCrossings(world.roads, world.water, (x, z) => heightAt(raw, x, z));
const water = levelWaterBodies(world.water);
carveWaterBeds(terrain, water, createKeepIndex(roads, world.buildings));
for (let k = 0; k < terrain.data.length; k++) terrain.data[k] = Math.round(terrain.data[k] * 100) / 100;
const tileJsons = [...out.tiles.values()].map((tile) => tile.json);
const baked = {
  pieces: tileJsons.flatMap((tile) => tile.bridges.pieces),
  areas: tileJsons.flatMap((tile) => tile.bridges.areas)
};
const sliceBridges = bridgesFromPieces(baked, (x, z) => heightAt(terrain, x, z));
const slice = viewFromSlice({ roads, buildings: world.buildings, water }, terrain, sliceBridges);

// Points the same on every run (mulberry32).
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// `count` points within `band` m of an inner tile edge line (x or z = -580, 0, 580), inside the grid.
function edgePoints(count, band, seed) {
  const random = seeded(seed);
  const { x0, z0, size, cols } = FIXTURE_GRID;
  const span = size * cols;
  return Array.from({ length: count }, () => {
    const line = (1 + Math.floor(random() * (cols - 1))) * size;
    const across = line + (random() * 2 - 1) * band;
    const along = random() * span;
    return random() < 0.5 ? [x0 + across, z0 + along] : [x0 + along, z0 + across];
  });
}

test('tile_recordHasParsedHeights', () => {
  const view = tiledWith(['1_1']);
  const record = view.tile('1_1');
  assert.equal(record.heights.hdr.w, 146);
  assert.equal(record.heights.hdr.h, 146);
  assert.ok(record.heights.data instanceof Float32Array);
  assert.deepEqual([record.id, record.i, record.j, record.cell], ['1_1', 1, 1, 5]);
  assert.deepEqual(record.box, tileBox(1, 1, FIXTURE_GRID));
  assert.equal(record.data.id, '1_1');
  assert.equal(view.tile('2_2'), null);
  assert.deepEqual(view.loadedIds(), ['1_1']);
});

test('buildingsNear_findsNeighbourHomedBuilding', () => {
  let found = null;
  for (const [id, { json }] of out.tiles) {
    for (const building of json.buildings) {
      const vertex = building.ring.find(([x, z]) => {
        const cell = tileOf(x, z, FIXTURE_GRID);
        const next = cell && tileId(cell.i, cell.j);
        const box = cell && tileBox(cell.i, cell.j, FIXTURE_GRID);
        return next && next !== id && x > box.x0 + 0.5 && z > box.z0 + 0.5 && x < box.x1 - 0.5 && z < box.z1 - 0.5;
      });
      if (vertex) { found = { home: id, building, vertex }; break; }
    }
    if (found) break;
  }
  assert.ok(found, 'a building reaches into a neighbour tile');
  const { home, building, vertex: [x, z] } = found;
  const cell = tileOf(x, z, FIXTURE_GRID);
  const next = tileId(cell.i, cell.j);
  assert.ok(!tiledWith([next]).buildingsNear(x, z, 0.2).some((b) => b.id === building.id), 'not found without its home tile');
  const view = tiledWith([home, next]);
  assert.ok(view.buildingsNear(x, z, 0.2).some((b) => b.id === building.id), `building ${building.id} from tile ${next}`);
});

test('removeTile_neighbourKeepsEdgeQueries', () => {
  const view = tiledWith(['1_1', '2_1']);
  const box = tileBox(1, 1, FIXTURE_GRID);
  const points = Array.from({ length: 100 }, (_, k) => [box.x1, box.z0 + (k + 0.5) * (box.z1 - box.z0) / 100]);
  const heights = (v) => points.map(([x, z]) => v.heightAt(x, z));
  const rest = (v) => points.map(([x, z]) => ({ road: v.nearestRoad(x, z), ground: v.bridges.groundAt(x, z, Infinity) }));
  const before = heights(view);
  const changes = [];
  view.onChange((change) => changes.push(change));
  view.removeTile('2_1');
  assert.deepEqual(changes, [{ added: [], removed: ['2_1'] }]);
  assert.deepEqual(view.loadedIds(), ['1_1']);
  // 1_1 answers the heights of its own edge line
  assert.deepEqual(heights(view), before);
  // The roads and decks homed in 2_1 that reach the edge leave with it (on this edge 66 of the 100 nearest roads and 4 grounds
  // on a deck came from 2_1), so the rest equals a world that only ever had 1_1: nothing of 2_1 stays behind.
  assert.deepEqual(rest(view), rest(tiledWith(['1_1'])));
});

test('ensureLoaded_resolvesAfterTilesAdded', async () => {
  const view = tiledWith([]);
  const [x, z] = [10, -100];
  const wanted = view.wanted(x, z, 300);
  assert.ok(wanted.length >= 2, wanted.join());
  let done = false;
  const loaded = view.ensureLoaded(x, z, 300).then(() => { done = true; });
  for (const id of wanted.slice(0, -1)) {
    view.addTile(id, out.tiles.get(id));
    await Promise.resolve();
    assert.equal(done, false, `pending after ${id}`);
  }
  view.addTile(wanted.at(-1), out.tiles.get(wanted.at(-1)));
  await loaded;
  assert.equal(done, true);
  let again = false;
  await view.ensureLoaded(x, z, 300).then(() => { again = true; });
  assert.equal(again, true);
});

test('nearestRoad_acrossEdge_matchesSliceView', () => {
  const view = tiledWith(ALL_IDS);
  let near = 0;
  for (const [x, z] of edgePoints(500, 20, 1551)) {
    const got = view.nearestRoad(x, z);
    const want = slice.nearestRoad(x, z);
    // A ground road is cut at the tile edge (Liang-Barsky in clipPolyline): the cut point is the road's own point but rounded,
    // so the gap to a cut piece can differ from the uncut road's in the last bits (seen: 3e-14 m). Nothing else may differ.
    assert.ok(Math.abs(got.gap - want.gap) <= 1e-9, `gap at (${x.toFixed(2)}, ${z.toFixed(2)}): ${got.gap} vs ${want.gap}`);
    assert.equal(got.bridge, want.bridge, `bridge flag at (${x.toFixed(2)}, ${z.toFixed(2)})`);
    if (want.gap < REACH) near++;
  }
  assert.ok(near > 400, `most points lie near a road (${near})`);
});

test('bridges_groundAt_matchesSliceView', () => {
  const view = tiledWith(ALL_IDS);
  const pieces = baked.pieces;
  const perPiece = Math.ceil(2000 / pieces.length);
  let onDeck = 0;
  for (const piece of pieces) {
    for (let k = 0; k < perPiece; k++) {
      const t = (piece.len * (k + 0.5)) / perPiece;
      const [x, z] = cutPolyline(piece.pts, t).at(-1);
      const y = profileAlong(piece, t) + 0.3;
      const got = view.bridges.groundAt(x, z, y);
      assert.equal(got, slice.bridges.groundAt(x, z, y), `groundAt(${x}, ${z}, ${y}) on ${piece.road.id}`);
      assert.equal(view.bridges.surfaceAt(x, z, y), slice.bridges.surfaceAt(x, z, y));
      if (view.bridges.surfaceAt(x, z, y) !== null) onDeck++;
    }
  }
  assert.ok(onDeck >= 2000 * 0.9, `points on a deck: ${onDeck}`);
  for (const road of tileJsons.flatMap((tile) => tile.roads).filter((r) => r.bridge)) {
    assert.ok(view.bridges.pieceFor(road) || view.bridges.areaFor(road), `deck of bridge road ${road.id}`);
  }
  assert.equal(view.bridges.pieces.length, pieces.length);
  assert.equal(view.bridges.areas.length, baked.areas.length);
});

// #1551 Task 20b: the streamer adds a tile in steps (its heights, road grid, building and road indexes were one step of up to
// 2 ms in the browser). The tile joins the world only at the end, with its change event, and the world then answers exactly as
// after addTile.
test('addTileSteps_buildsInStepsAndJoinsAtTheEnd', () => {
  const [first, id] = ALL_IDS;
  const stepped = tiledWith([first]);
  const changes = [];
  stepped.onChange((change) => changes.push(change));
  const steps = stepped.addTileSteps(id, out.tiles.get(id));
  let yields = 0;
  while (!steps.next().done) {
    yields++;
    assert.equal(stepped.tile(id), null, `the tile is in the world after ${yields} steps`);
    assert.equal(changes.length, 0);
  }
  assert.ok(yields >= 4, `${yields} steps`);
  assert.deepEqual(changes, [{ added: [id], removed: [] }]);
  const whole = tiledWith([first, id]);
  const { x0, x1, z0, z1 } = tileBox(...id.split('_').map(Number), FIXTURE_GRID);
  const random = seeded(11);
  let buildings = 0;
  for (let k = 0; k < 200; k++) {
    const x = x0 + random() * (x1 - x0), z = z0 + random() * (z1 - z0);
    assert.equal(stepped.heightAt(x, z), whole.heightAt(x, z));
    assert.deepEqual(stepped.nearestRoad(x, z), whole.nearestRoad(x, z));
    const near = stepped.buildingsNear(x, z, 30);
    assert.deepEqual(near, whole.buildingsNear(x, z, 30));
    buildings += near.length;
  }
  assert.ok(buildings > 0, 'the points meet buildings');
});

// #1590: a tunnel under the loaded tiles -- the car's ground is the tube floor inside the tube's window, the terrain above it,
// and the tube's walls come with the bridges' ones. The tube is synthetic (a straight 60 m bore 10 m under the ground at a
// point of the fixture), so the expected heights are the terrain reading minus the bore depth.
const BORE = 10;   // m the synthetic tube lies under the ground

function synthetic(view, x, z) {
  const floor = Math.round((view.heightAt(x, z) - BORE) * 100) / 100;
  return { id: 1, kind: 'road', name: 'Probe', cls: '4m Strasse', gallery: false, w: 7,
    pts: [[x - 30, z, floor], [x + 30, z, floor]], portals: [true, true], floor };
}

test('groundAt_insideTunnel_returnsFloor', () => {
  const plain = tiledWith(ALL_IDS);
  const [x, z] = [120, -200];
  const tube = synthetic(plain, x, z);
  const view = tiledWith(ALL_IDS, [tube]);
  assert.equal(view.bridges.groundAt(x, z, tube.floor + 1), tube.floor);
  assert.equal(view.bridges.groundAt(x, z, Infinity), plain.heightAt(x, z), 'setPose still lands on the hill above');
  assert.equal(view.bridges.groundAt(x, z + 20, tube.floor + 1), plain.heightAt(x, z + 20), 'beside the tube the terrain stays');
  assert.equal(view.heightAt(x, z), plain.heightAt(x, z), 'the terrain field itself is untouched');
});

test('wallsNear_insideTunnel_addsTheTubeWalls', () => {
  const plain = tiledWith(ALL_IDS);
  const [x, z] = [120, -200];
  const tube = synthetic(plain, x, z);
  const view = tiledWith(ALL_IDS, [tube]);
  const walls = view.bridges.wallsNear(x, z, 10, tube.floor + 1);
  assert.ok(walls.length >= 2, `${walls.length} rings inside the tube`);
  assert.deepEqual(view.bridges.wallsNear(x, z, 10, tube.floor + 1), [...plain.bridges.wallsNear(x, z, 10, tube.floor + 1), ...view.tunnels.wallsNear(x, z, 10, tube.floor + 1)]);
});

// #1940: in the cutting in front of a hill portal the car's ground is the tunnel floor, so it drives in level instead of up the face
test('groundAt_inAPortalCutting_returnsTheLaneFloor', () => {
  const plain = tiledWith(ALL_IDS);
  const [x, z] = [120, -200];
  const tube = synthetic(plain, x, z);
  // a 1:1 hill rising east of the tube's west mouth, so that mouth is a hill portal with a cutting in front of it
  const hill = (hx) => tube.floor + Math.max(0, hx - (x - 30));
  const portal = buildPortals([tube], hill).find((found) => found.cls === 'hill');
  assert.ok(portal, 'the probe tube got no hill portal');
  const view = tiledWith(ALL_IDS, [tube], [portal]);
  const [cx, cz] = toWorld(portal, portal.front / 2, 0);   // in the cutting, in front of the mouth
  assert.equal(view.bridges.groundAt(cx, cz, tube.floor + 1), portal.ends[0].floor);
  assert.notEqual(plain.bridges.groundAt(cx, cz, tube.floor + 1), portal.ends[0].floor, 'the terrain there is not the floor already');
});

test('tunnels_withoutTunnelData_isAnEmptyIndex', () => {
  const view = tiledWith(['1_1']);
  assert.equal(view.tunnels.at(0, 0), null);
  assert.equal(view.tunnels.inTube(0, 0, 0), false);
});

// #1989: a street cutting under the loaded tiles -- in the corridor between the walls the car's ground is the cutting floor, on
// the bench behind a wall the top, and the wall itself is a collision ring, so the car cannot climb the bank. The cutting is
// synthetic (60 m along +x with a floor DIG metres under the ground at a point of the fixture), so the expected heights are the
// terrain reading minus that depth.
const DIG = 6;      // m the synthetic cutting's floor lies under the ground
const round2 = (value) => Math.round(value * 100) / 100;

function syntheticCutting(view, x, z) {
  const top = round2(view.heightAt(x, z));
  const floor = round2(top - DIG);
  // side 1 and a centre line drawn towards +x: the wall stands at z + hw + kerb = z + 5.5
  return { id: '1:1:0', road: 1, hw: 4, side: 1,
    pts: [[x - 30, z, floor, top], [x, z, floor, top], [x + 30, z, floor, top]] };
}

test('groundAt_inACuttingCorridor_isTheFloorAndOnTheBenchTheTop', () => {
  const plain = tiledWith(ALL_IDS);
  const [x, z] = [120, -200];
  const cutting = syntheticCutting(plain, x, z);
  const view = tiledWith(ALL_IDS, [], [], [cutting]);
  const [floor, top] = [cutting.pts[1][2], cutting.pts[1][3]];
  assert.equal(view.bridges.groundAt(x, z, Infinity), floor, 'in the corridor the ground is the cutting floor');
  assert.equal(view.bridges.groundAt(x, z + 3, Infinity), floor);
  assert.equal(view.bridges.groundAt(x, z + 8, Infinity), Math.max(plain.heightAt(x, z + 8), top), 'on the bench it is the top');
  assert.equal(view.bridges.groundAt(x, z + 40, Infinity), plain.bridges.groundAt(x, z + 40, Infinity), 'past the probe nothing changes');
  assert.equal(view.heightAt(x, z), plain.heightAt(x, z), 'the terrain field itself is untouched');
  assert.equal(view.cuttings.cuttings.length, 1);
});

test('wallsNear_inACutting_addsTheWallRings', () => {
  const plain = tiledWith(ALL_IDS);
  const [x, z] = [120, -200];
  const cutting = syntheticCutting(plain, x, z);
  const view = tiledWith(ALL_IDS, [], [], [cutting]);
  const rings = view.bridges.wallsNear(x, z + 5, 3, Infinity);
  assert.ok(rings.length > 0, 'no wall ring beside the cutting');
  assert.deepEqual(rings, [...plain.bridges.wallsNear(x, z + 5, 3, Infinity), ...view.cuttings.wallsNear(x, z + 5, 3)]);
  for (const ring of rings) {
    for (const [, rz] of ring) assert.ok(rz >= z + 5.5 - 1e-6, `a ring point at z ${rz} stands in the corridor`);
  }
});

// #1989: a car on a bridge deck over a cutting stays on the deck -- the decks come before the cutting in the ground chain.
test('groundAt_onADeckOverACutting_staysOnTheDeck', () => {
  const plain = tiledWith(ALL_IDS);
  const piece = baked.pieces[0];
  const along = piece.len / 2;
  const [x, z] = cutPolyline(piece.pts, along).at(-1);
  const y = profileAlong(piece, along) + 0.3;
  const cutting = syntheticCutting(plain, x, z);
  const view = tiledWith(ALL_IDS, [], [], [cutting]);
  assert.equal(view.bridges.surfaceAt(x, z, y), plain.bridges.surfaceAt(x, z, y));
  assert.notEqual(view.bridges.surfaceAt(x, z, y), null, 'the probe point is not on a deck');
  assert.equal(view.bridges.groundAt(x, z, y), plain.bridges.groundAt(x, z, y), 'the deck still wins over the cutting floor');
  assert.notEqual(view.bridges.groundAt(x, z, y), cutting.pts[1][2]);
});

// #1902: the baked zebra crossings -- global like the cuttings, answered by view.crossings; an empty index draws none
test('crossings_answeredByTheView_emptyWithoutTheParameter', () => {
  const box = { x0: -10, x1: 10, z0: -10, z1: 10 };
  const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID,
    crossings: [[0, 0, 0, 7, 0], [10, 5, 90, 5.5, 1]] });
  assert.deepEqual(view.crossings.inBox(box), [[0, 0, 0, 7, 0]]);
  assert.deepEqual(view.crossings.inBox({ x0: 10, x1: 20, z0: 0, z1: 20 }), [[10, 5, 90, 5.5, 1]]);
  assert.deepEqual(tiledWith(['1_1']).crossings.inBox(box), [], 'without the parameter nothing is drawn');
});

// #1900: the tile's street-tree sidecar rows (fetchTile's third file) reach the tile record's data
test('addTileSteps_treeRows_reachRecordDataStreetTrees', () => {
  const rows = [[1.5, -2.5, 12.3, 7.1, 0], [2.5, -3.5, 9.1, 5.0, 1]];
  const view = tiledWith([]);
  const steps = view.addTileSteps('1_1', { ...out.tiles.get('1_1'), trees: rows });
  let step;
  do step = steps.next(); while (!step.done);
  assert.deepEqual(view.tile('1_1').data.streetTrees, rows);
});

test('addTileSteps_withoutTreeRows_streetTreesIsEmpty', () => {
  assert.deepEqual(tiledWith(['1_1']).tile('1_1').data.streetTrees, []);
});

// #2445: the tile's ground colour map bitmap rides with the files and the record takes it over (detailJob clears the
// files after addTileSteps, so the build reads it from the record); without one the record's ground is null.
test('addTileSteps_groundBitmap_reachesTheRecord', () => {
  const bitmap = { closed: 0, close() { this.closed++; } };
  const view = tiledWith([]);
  view.addTile('1_1', { ...out.tiles.get('1_1'), ground: bitmap });
  assert.equal(view.tile('1_1').ground, bitmap);
  assert.equal(tiledWith(['1_1']).tile('1_1').ground, null);
});

// #2412: the baked tram ways -- global like the crossings, answered by view.tram; an empty index draws none
test('tram_answeredByTheView_emptyWithoutTheParameter', () => {
  const box = { x0: -10, x1: 10, z0: -10, z1: 10 };
  const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID,
    tram: [[[-10, 0], [20, 0]]] });
  assert.deepEqual(view.tram.ways, [[[-10, 0], [20, 0]]]);
  assert.deepEqual(view.tram.inBox(box), [[[-10, 0], [10, 0]]]);
  assert.deepEqual(tiledWith(['1_1']).tram.inBox(box), [], 'without the parameter nothing is drawn');
});

test('groundAt_withoutCuttings_isTheChainAsItWas', () => {
  const view = tiledWith(ALL_IDS);
  const random = seeded(1989);
  const { x0, z0, size, cols, rows } = FIXTURE_GRID;
  assert.deepEqual(view.cuttings.cuttings, []);
  for (let k = 0; k < 50; k++) {
    const x = x0 + random() * size * cols;
    const z = z0 + random() * size * rows;
    assert.equal(view.bridges.groundAt(x, z, Infinity), slice.bridges.groundAt(x, z, Infinity), `groundAt(${x}, ${z})`);
    assert.equal(view.cuttings.floorAt(x, z), null);
    assert.equal(view.cuttings.liftAt(x, z, 7), 7);
  }
});

// #2803: a road that runs into a house ends at its facade when the tile loads: the world's roads, its nearest-road query and the route
// graph read the cleared line, the tile file is not touched.
test('addTile_roadRunningIntoAHouse_endsAtTheFacadeInTheWorld', () => {
  const id = ALL_IDS[0];
  const files = out.tiles.get(id);
  const json = structuredClone(typeof files.json === 'string' ? JSON.parse(files.json) : files.json);
  const { x0, z0 } = tileBox(...id.split('_').map(Number), FIXTURE_GRID);
  const [cx, cz] = [x0 + 200, z0 + 200];
  json.buildings = [{ id: 9990001, h: 9, ring: [[cx, cz - 10], [cx + 20, cz - 10], [cx + 20, cz + 10], [cx, cz + 10]] }];
  json.roads = [{ id: 9990002, n: '', cls: 'service', w: 4, mark: 'none', bridge: false, layer: 0, origId: 9990002, pts: [[cx - 30, cz], [cx + 10, cz]] }];
  const original = json.roads[0];
  const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, tunnels: [], portals: [], cuttings: [] });
  view.addTile(id, { ...files, json });
  const [road] = view.tile(id).data.roads;
  assert.equal(view.tile(id).data.roads.length, 1);
  const end = road.pts[road.pts.length - 1];
  assert.ok(Math.abs(end[0] - cx) < 0.01 && end[1] === cz, `the road ends at the wall (${end})`);
  assert.deepEqual(road.pts[0], [cx - 30, cz]);
  assert.equal(view.roadsNear(cx - 5, cz, 3).length, 1);
  assert.equal(view.roadsNear(cx + 5, cz, 3).length, 0, 'nothing drawn inside the house');
  assert.deepEqual(original.pts, [[cx - 30, cz], [cx + 10, cz]], 'the road of the tile file itself is left as it is');
});
