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

function tiledWith(ids, tunnels = [], portals = []) {
  const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, tunnels, portals });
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

// ---------------------------------------------------------------- #1989: the street cuttings in the world
import { CUTTING } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';

const round2 = (v) => Math.round(v * 100) / 100;

// A straight cutting dug into the open fixture ground: 200 m along x at z = 300, its wall on the +z side, the floor 7 m
// under the terrain and the top level with it -- the shape the baked cuttings of the city have, hand-built so every
// expected number is read off the pts.
function fixtureTrench(view) {
  const h = view.heightAt;
  return [{
    id: '999:1:0', road: 999, hw: 4, side: 1,
    pts: Array.from({ length: 101 }, (_, k) => {
      const x = -600 + 2 * k;
      return [x, 300, round2(h(x, 300) - 7), round2(h(x, 300))];
    })
  }];
}

function cuttingWorld(cuttings) {
  const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, cuttings });
  for (const id of ALL_IDS) view.addTile(id, out.tiles.get(id));
  return view;
}

test('groundAt_inACuttingCorridor_isTheFloor_onTheBenchTheTop', () => {
  const view = cuttingWorld(fixtureTrench(cuttingWorld([])));
  const [floor, top] = view.cuttings.cuttings[0].pts[50].slice(2);   // x = -500
  // the corridor: 2 m from the centre line, inside the wall
  assert.equal(view.bridges.groundAt(-500, 302, Infinity), floor);
  assert.equal(view.bridges.groundAt(-500, 304, Infinity), floor);
  // the bench behind the wall: the top wins over the ground there
  const bench = Math.max(view.heightAt(-500, 308), top);
  assert.equal(view.bridges.groundAt(-500, 308, Infinity), bench);
  assert.ok(bench >= top - 1e-9, `the bench is ${bench}, the top ${top}`);
  // past the probe there is no answer: the ground stays as it was
  assert.equal(view.cuttings.groundAt(-500, 330, view.heightAt), null);
});

// #1989's review focus: a bridge deck over a cutting keeps the car on the deck -- the deck comes before the cutting.
test('groundAt_deckOverACutting_wins', () => {
  const plain = cuttingWorld([]);
  const piece = baked.pieces.reduce((a, b) => (b.len > (a?.len ?? 0) ? b : a), null);
  const [x, z] = cutPolyline(piece.pts, piece.len / 2).at(-1);
  const deck = profileAlong(piece, piece.len / 2);
  const onDeck = plain.bridges.surfaceAt(x, z, deck + 0.3);
  assert.equal(onDeck, deck, 'the fixture piece has no deck at its own middle');
  // a cutting straight across the deck, its corridor right under it
  const trench = [{
    id: '999:1:0', road: 999, hw: 4, side: 1,
    pts: Array.from({ length: 101 }, (_, k) => {
      const xx = round2(x) - 100 + 2 * k;
      return [xx, round2(z), round2(deck - 10), round2(deck + 1)];
    })
  }];
  const view = cuttingWorld(trench);
  assert.ok(Math.abs(view.cuttings.floorAt(x, z) - (deck - 10)) < 0.01, 'the corridor really runs under the deck');
  assert.equal(view.bridges.groundAt(x, z, deck + 0.3), deck, 'the deck wins');
});

test('wallsNear_addsTheCuttingRings', () => {
  const plain = cuttingWorld([]);
  const view = cuttingWorld(fixtureTrench(plain));
  const rings = view.bridges.wallsNear(-500, 300, 6, view.bridges.groundAt(-500, 300, Infinity));
  const plainRings = plain.bridges.wallsNear(-500, 300, 6, view.bridges.groundAt(-500, 300, Infinity));
  const extra = rings.length - plainRings.length;
  assert.ok(extra >= 2, `${extra} cutting rings among ${rings.length} (was ${plainRings.length})`);
  const cutting = rings.filter((ring) => !plainRings.includes(ring));
  for (const ring of cutting) {
    // the ring behind the wall of the +z side: CUTTING.ring thick, on the wall line
    for (const [, rz] of ring) assert.ok(rz >= 305.5 - 1e-6 && rz <= 305.9 + 1e-6, `ring at z ${rz}`);
  }
});

// The whole-slice page without data/cuttings.json behaves exactly as before: the car's chain answers the old terms.
test('groundAt_withoutCuttings_equalsTodaysChain', () => {
  const view = cuttingWorld([]);
  const next = seeded(1989);
  for (let k = 0; k < 50; k++) {
    const x = -1100 + next() * 2200;
    const z = -1100 + next() * 2200;
    const expected = view.tunnels.floorAt(x, z, Infinity) ?? view.tunnels.cuttingFloorAt(x, z)
      ?? view.bridges.surfaceAt(x, z, Infinity) ?? view.heightAt(x, z);
    assert.equal(view.bridges.groundAt(x, z, Infinity), expected, `groundAt(${x}, ${z})`);
  }
  assert.deepEqual(view.cuttings.cuttings, []);
  assert.equal(view.cuttings.groundAt(0, 0, view.heightAt), null);
});
