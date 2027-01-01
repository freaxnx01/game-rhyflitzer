// #1551 Task 16: the meshes of one tile (terrain, roads, rail, bridges), the coarse tiles and the global water, built from the
// fixture cut into FIXTURE_GRID tiles (4 x 4 tiles of 580 m). three.js is not installed in node: tiny fakes through the `lib`
// argument, and a stub material cache that never calls the factories (those need three).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { FIXTURE_GRID, tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { LANDMARKS } from '../poc/webgpu-zuerich/js/zuerich-jump.js';
import { cutWorld } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { treeSpots, treeTileSteps, buildTreesForTile, TILE_TREE_BUDGET, TREE_BATCH, forestTreeShape, TREE_WALL_GAP } from '../poc/webgpu-zuerich/js/zuerich-trees.js';
import { TREE_KEEP_OUT_REACH } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { pointInRing, heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { checkLamp } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
import { buildPortals } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { lineSamples } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { buildTile, buildCoarseTiles, disposeTile, DETAIL_STAGES, COARSE_SKIRT } from '../poc/webgpu-zuerich/js/zuerich-tile-mesh.js';
import { withSkirts, frameEdgeSkirts } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { coarseSurface } from '../poc/webgpu-zuerich/js/zuerich-terrain-field.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { buildGlobalWater } from '../poc/webgpu-zuerich/js/zuerich-ground.js';
import { buildTileBuildings, buildingTotals, VERTEX_BUDGET, SAMPLE_BUDGET, HOUSE_VERTEX_BUDGET, BUILDING_BATCH, DATUM_TESTS_PER_SAMPLE } from '../poc/webgpu-zuerich/js/zuerich-buildings.js';
import { pileFootprint, DECK, streetPiecesOf, datumPiecesOf } from '../poc/webgpu-zuerich/js/zuerich-building-plan.js';
import { ringCentre, streetEdge } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';
import { createFacadeSwitch } from '../poc/webgpu-zuerich/js/zuerich-facade-switch.js';
import { parseFacadeParams } from '../poc/webgpu-zuerich/js/zuerich-facade-params.js';
import { STEP_WORK, stepTally, resetStepTally } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';
import { ERAS, facadeLookup } from '../poc/webgpu-zuerich/js/zuerich-facade-rules.js';

const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const readJson = (name) => JSON.parse(read(name));
const fixtureTerrain = parseMmh(read('terrain.mmh'));
const out = cutWorld({
  world: readJson('world.json'), terrain: parseMmh(read('terrain.mmh')), gwr: readJson('gwr.json'), parks: readJson('parks.json'),
  stations: readJson('stations.json'), districts: readJson('districts.json'), places: [],
  facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
  meta: readJson('meta.json'), tunnels: readJson('tunnels.json').tunnels
}, FIXTURE_GRID, { landmarks: LANDMARKS });

const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID });
for (const [id, files] of out.tiles) view.addTile(id, files);

// #1551 Task 20b: the work three would do in one go behind a builder's back: the vertices whose normals computeVertexNormals
// computes, the instances an InstancedMesh fills with identity matrices in its constructor.
const threeWork = { normals: 0, instances: 0 };

class FakeAttribute {
  constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; }
}
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; this.disposed = 0; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  computeVertexNormals() { threeWork.normals += this.getAttribute('position').count; }
  computeBoundingSphere() { this.boundingSphere = { center: { x: 0, y: 0, z: 0 }, radius: 1 }; }
  translate() { return this; }
  rotateX() { return this; }
  addGroup(start, count, materialIndex) { (this.groups ??= []).push({ start, count, materialIndex }); }
  dispose() { this.disposed += 1; }
}
class FakeSolid extends FakeGeometry {
  constructor() { super(); this.setAttribute('position', new FakeAttribute(new Float32Array(24 * 3), 3)); }
}
class FakeMesh {
  constructor(geometry, material) {
    this.geometry = geometry; this.material = material; this.visible = true; this.events = []; this.userData = {};
  }
  dispatchEvent(event) { this.events.push(event.type); }
}
class FakeInstanced extends FakeMesh {
  constructor(geometry, material, count) { super(geometry, material); this.count = count; this.isInstancedMesh = true; this.disposed = 0; threeWork.instances += count; }
  dispose() { this.disposed += 1; }
}
class FakeGroup { constructor() { this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }
// #2445: the ground colour map's texture, as the real THREE.Texture the page makes of the decoded bitmap
class FakeTexture {
  constructor(image) { this.image = image; this.disposed = 0; }
  dispose() { this.disposed++; }
}
class FakeMatrix { compose() { return this; } toArray() {} }
class FakeVector { constructor(...v) { this.v = v; } set() { return this; } }
class FakeVector2 {
  constructor(x, y) { this.x = x; this.y = y; }
  equals(other) { return other.x === this.x && other.y === this.y; }
}
class FakeQuaternion { setFromAxisAngle() { return this; } }
class FakeColor { setRGB(r, g, b) { Object.assign(this, { r, g, b }); return this; } }
class FakeShape {
  constructor() { this.points = []; }
  moveTo(x, y) { this.points.push([x, y]); }
  lineTo(x, y) { this.points.push([x, y]); }
  closePath() {}
}
// a flat cap as a fan over the shape's points
class FakeShapeGeometry extends FakeGeometry {
  constructor(shape) {
    super();
    const n = shape.points.length;
    this.setAttribute('position', new FakeAttribute(new Float32Array(shape.points.flatMap(([x, y]) => [x, 0, -y])), 3));
    this.setIndex(new FakeAttribute(Uint32Array.from({ length: (n - 2) * 3 }, (_, k) => (k % 3 === 0 ? 0 : Math.floor(k / 3) + (k % 3))), 1));
  }
}
class FakeInterleavedBuffer { constructor(array, stride) { this.array = array; this.stride = stride; this.count = array.length / stride; } }
class FakeInterleavedAttribute {
  constructor(data, itemSize, offset) { Object.assign(this, { data, itemSize, offset, count: data.count, isInterleavedBufferAttribute: true }); }
}
// A fan is enough for the counts these tests check; three's earcut does the real triangulation in the browser.
const FakeShapeUtils = { triangulateShape: (contour) => contour.slice(2).map((_, k) => [0, k + 1, k + 2]) };
const fakeLib = {
  THREE: {
    Group: FakeGroup, Mesh: FakeMesh, InstancedMesh: FakeInstanced, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute,
    InstancedBufferAttribute: FakeAttribute, Matrix4: FakeMatrix, Vector3: FakeVector, Vector2: FakeVector2, Quaternion: FakeQuaternion,
    Sphere: FakeVector, DoubleSide: 2, CylinderGeometry: FakeSolid, ConeGeometry: FakeSolid, PlaneGeometry: FakeSolid, BoxGeometry: FakeSolid, ShapeUtils: FakeShapeUtils,
    Color: FakeColor, Shape: FakeShape, ShapeGeometry: FakeShapeGeometry, InterleavedBuffer: FakeInterleavedBuffer,
    InterleavedBufferAttribute: FakeInterleavedAttribute, Texture: FakeTexture,
    DataTexture: class extends FakeTexture {
      constructor(data, width, height) { super({ data, width, height }); }
    },
    SRGBColorSpace: 'srgb', LinearMipmapLinearFilter: 1008, LinearFilter: 1006
  },
  tsl: {}
};

function stubCache() {
  const made = new Map();
  return {
    get(key, layer, make) {
      assert.equal(typeof make, 'function');
      if (!made.has(key)) made.set(key, { key, layer, disposed: 0, dispose() { this.disposed += 1; } });
      return made.get(key);
    },
    photo(id, url) { return this.get(`photo:${id}`, 'buildings', () => url); },
    all: () => [...made.values()],
    keys: () => [...made.keys()]
  };
}

function build(id, materials = stubCache(), stages = DETAIL_STAGES) {
  const steps = buildTile(view.tile(id), view, materials, stages, fakeLib);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

function meshesOf(object) {
  const own = object.geometry ? [object] : [];
  return [...own, ...(object.children || []).flatMap(meshesOf)];
}

const built = new Map();
const builtTile = (id) => {
  if (!built.has(id)) built.set(id, build(id));
  return built.get(id);
};

test('buildTile_terrainVertsEqualTileSamplesPlusSkirt', () => {
  const tile = view.tile('1_1');
  assert.equal(tile.heights.hdr.w, 146);
  assert.equal(tile.heights.hdr.h, 146);
  const terrain = meshesOf(builtTile('1_1')).filter((mesh) => mesh.name === 'terrain');
  assert.equal(terrain.length, 1);
  assert.equal(terrain[0].geometry.getAttribute('position').count, 146 * 146 + 2 * (146 + 146));
  assert.equal(terrain[0].geometry.getAttribute('color').count, 146 * 146 + 2 * (146 + 146));
});

test('buildTile_materialsReusedAcrossTiles', () => {
  const materials = stubCache();
  build('1_2', materials);
  const after = materials.all().length;
  assert.ok(after >= 6, `${after} materials`);
  build('2_0', materials);
  assert.equal(materials.all().length, after);
  // #2446: the road ribbons have a material of their own (`roadRibbon`, reading each road's surface row)
  for (const key of ['terrain', 'roadRibbon', 'lamp/globe', 'lamp/post']) assert.ok(materials.keys().includes(key), key);
  assert.ok(materials.keys().some((key) => key.startsWith('bridge/structure')));
  for (const material of materials.all()) assert.equal(material.layer, 'detail', material.key);
});

// The ground roads of `from` that end on the line x = 0 where a piece of the same OSM road in `to` starts or ends.
function cutPoints(from, to) {
  const ends = (road) => [road.pts[0], road.pts[road.pts.length - 1]];
  const cuts = [];
  for (const a of view.tile(from).data.roads.filter((road) => !road.bridge)) {
    for (const p of ends(a).filter(([x]) => Math.abs(x) < 1e-6)) {
      const twin = view.tile(to).data.roads.find((b) => b.origId === a.origId && ends(b).some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6));
      if (twin) cuts.push({ p, half: Math.max(a.w || 4, 2.5) / 2 });
    }
  }
  return cuts;
}

function vertices(mesh) {
  const array = mesh.geometry.getAttribute('position').array;
  return Array.from({ length: array.length / 3 }, (_, k) => [array[k * 3], array[k * 3 + 1], array[k * 3 + 2]]);
}

test('buildTile_roadRibbonEndsMeetAtEdge', () => {
  const roadsOf = (id) => vertices(meshesOf(builtTile(id)).find((mesh) => mesh.name === 'roads'));
  const [west, east] = [roadsOf('1_0'), roadsOf('2_0')];
  const cuts = cutPoints('1_0', '2_0');
  assert.ok(cuts.length >= 5, `${cuts.length} cut roads`);
  for (const { p, half } of cuts) {
    // the end pair lies half the ribbon's width from the cut point
    const pair = west.filter(([x, , z]) => Math.abs(Math.hypot(x - p[0], z - p[1]) - half) < 1e-3);
    assert.ok(pair.length >= 2, `cut at z ${p[1]}: ${pair.length} end vertices`);
    for (const v of pair) {
      const gap = Math.min(...east.map((w) => Math.hypot(w[0] - v[0], w[1] - v[1], w[2] - v[2])));
      assert.ok(gap <= 1e-6, `cut at z ${p[1]}: the neighbour's ribbon starts ${gap} m off`);
    }
  }
});

// #2726: a road beside a tile edge has half its ribbon past the edge. Built before the neighbour is loaded, those vertices took
// the 20 m coarse grid -- 2.4 m over the Stampfenbachstrasse, a wedge of road across the Wasserwerkstrasse junction.
test('buildTile_ribbonPastTheEdge_neighbourNotLoaded_liesAtTheTilesOwnEdgeHeight', () => {
  const [id, files] = [...out.tiles].find(([key]) => key === '1_0');
  const alone = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID });
  alone.addTile(id, files);
  const tile = alone.tile(id);
  const past = roadVerticesPastTheEdge(tile, alone).filter(([x, y, z]) => Math.abs(alone.heightAt(x, z) - ownEdgeHeight(tile, x, z)) > 0.3);
  assert.ok(past.length >= 3, `${past.length} vertices past the edge where the coarse grid disagrees`);
  for (const [x, y, z] of past) {
    assert.ok(Math.abs(y - RIBBON_LIFT - ownEdgeHeight(tile, x, z)) < 1e-3, `(${x}, ${z}): ribbon ${y}, the tile's edge ${ownEdgeHeight(tile, x, z)}`);
  }
});

test('buildTile_ribbonPastTheEdge_neighbourLoaded_liesOnTheNeighboursGround', () => {
  const past = roadVerticesPastTheEdge(view.tile('1_0'), view).filter(([x, y, z]) => view.detailAt(x, z) !== null);
  assert.ok(past.length >= 3, `${past.length} vertices past the edge`);
  for (const [x, y, z] of past) assert.ok(Math.abs(y - RIBBON_LIFT - view.detailAt(x, z)) < 1e-3, `(${x}, ${z}): ribbon ${y}`);
});

const clampTo = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const ownEdgeHeight = ({ heights, box }, x, z) => heightAt(heights, clampTo(x, box.x0, box.x1), clampTo(z, box.z0, box.z1));

// The road ribbon vertices of `tile`, built over `world`, that lie past the tile's box (ground roads only).
function roadVerticesPastTheEdge(tile, world) {
  const ground = { ...tile, data: { ...tile.data, roads: tile.data.roads.filter((road) => !road.bridge) } };
  const steps = buildTile(ground, world, stubCache(), ['roads'], fakeLib);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const { box } = tile;
  return vertices(meshesOf(step.value).find((mesh) => mesh.name === 'roads'))
    .filter(([x, , z]) => x < box.x0 - 0.01 || x > box.x1 + 0.01 || z < box.z0 - 0.01 || z > box.z1 + 0.01);
}

test('buildTile_everyGeometryHasTileCell', () => {
  let meshes = 0;
  for (const id of out.tiles.keys()) {
    const tile = view.tile(id);
    for (const mesh of meshesOf(builtTile(id))) {
      const cell = mesh.geometry.getAttribute('tileCell');
      assert.ok(cell, `${id}: ${mesh.name} has no tileCell`);
      assert.equal(cell.count, mesh.geometry.getAttribute('position').count, `${id}: ${mesh.name}`);
      assert.ok(cell.array.every((value) => value === tile.cell), `${id}: ${mesh.name}`);
      meshes++;
    }
  }
  assert.ok(meshes > 100, `${meshes} meshes checked`);
  const names = new Set([...built.values()].flatMap((group) => meshesOf(group).map((mesh) => mesh.name)));
  for (const name of ['terrain', 'roads', 'lamp-posts', 'lamp-heads', 'bridge-slabs', 'bridge-parapets', 'rail-bed']) assert.ok(names.has(name), name);
});

test('buildTile_yieldsPerStage', () => {
  for (const stages of [DETAIL_STAGES, ['terrain'], ['terrain', 'roads']]) {
    const steps = buildTile(view.tile('2_2'), view, stubCache(), stages, fakeLib);
    const named = [];
    let inner = 0;
    let step = steps.next();
    while (!step.done) {
      if (step.value === undefined) inner++;
      else named.push(step.value);
      step = steps.next();
    }
    assert.deepEqual(named, stages);
    assert.ok(inner > stages.length, `${inner} steps inside the stages`);
    assert.equal(step.value.userData.id, '2_2');
  }
  // #1590: 'tunnels' after 'bridges'; #1989: 'cuttings' after 'tunnels'; #1902: 'markings' after 'roads'; #1634: 'walks' after 'roads';
  // #1719: 'squares' after 'terrain', before 'roads' (its own paving sits under the road ribbons the roads stage draws);
  // #1720: 'fountains' last (after the roads and squares it aligns against and the walks it may stand on)
  assert.deepEqual(DETAIL_STAGES, ['terrain', 'squares', 'roads', 'walks', 'markings', 'signals', 'rail', 'bridges', 'tunnels', 'cuttings', 'trees', 'fountains']);
  assert.throws(() => buildTile(view.tile('2_2'), view, stubCache(), ['nope'], fakeLib).next(), /nope/);
});

// #1634: the Zürich AV sidewalks and traffic islands -- a tile whose data carries walks gets a `walks` mesh with
// vertices, a tile without walks gets none at all.
test('buildTile_tileWithWalks_hasAWalksMesh', () => {
  const record = view.tile('2_2');
  const walked = { ...record, data: { ...record.data, walks: [{ id: 'w', kind: 'trottoir', ring: [[100, 100], [110, 100], [110, 110], [100, 110]], holes: [] }] } };
  const steps = buildTile(walked, view, stubCache(), ['walks'], fakeLib);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const walksMesh = meshesOf(step.value).find((mesh) => mesh.name === 'walks');
  assert.ok(walksMesh, 'no walks mesh');
  assert.ok(walksMesh.geometry.getAttribute('position').count > 0);
});

test('buildTile_tileWithoutWalks_hasNoWalksMesh', () => {
  const group = build('2_2', stubCache(), ['walks']);
  assert.equal(meshesOf(group).find((mesh) => mesh.name === 'walks'), undefined);
});

// #1719: a tile whose data carries squares gets one `squares` mesh (paving + kerb band, one draw call) on the
// road's own ground, every vertex SQUARE_LIFT or SQUARE_LIFT + 0.005 above it; a tile without squares gets none.
test('buildTile_tileWithSquares_hasASquaresMeshOnTheRoadGround', () => {
  const materials = stubCache();
  const record = view.tile('2_2');
  const squared = { ...record, data: { ...record.data, squares: [{ id: 'w1', ways: [], tone: 'slabs', ring: [[100, 100], [110, 100], [110, 110], [100, 110]], holes: [] }] } };
  const steps = buildTile(squared, view, materials, ['squares'], fakeLib);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const group = step.value;
  const squaresMesh = meshesOf(group).find((mesh) => mesh.name === 'squares');
  assert.ok(squaresMesh, 'no squares mesh');
  assert.ok(squaresMesh.geometry.getAttribute('color'));
  assert.ok(materials.keys().includes('squareSurface'));
  const positions = squaresMesh.geometry.getAttribute('position').array;
  for (let v = 0; v < positions.length / 3; v++) {
    const x = positions[v * 3];
    const y = positions[v * 3 + 1];
    const z = positions[v * 3 + 2];
    const ground = view.heightAt(x, z);
    const onPaving = Math.abs(y - (ground + 0.04)) < 1e-6;
    const onKerb = Math.abs(y - (ground + 0.045)) < 1e-6;
    assert.ok(onPaving || onKerb, `vertex (${x}, ${z}) y=${y} ground=${ground}`);
  }
  assert.equal(group.userData.squares.count, 1);
  assert.ok(group.userData.squares.area > 0);
});

test('buildTile_tileWithoutSquares_hasNoSquaresMesh', () => {
  const group = build('2_2', stubCache(), ['squares']);
  assert.equal(meshesOf(group).find((mesh) => mesh.name === 'squares'), undefined);
  assert.equal(group.userData.squares, null);
});

// #1720: a tile whose data carries fountains gets a `fountains` (stone) mesh and, where any fountain has water, a
// `fountain-water` mesh; a tile without fountains adds neither.
test('buildTile_fountainsStageBuildsStoneAndWaterMeshes', () => {
  const tile = view.tile('2_2');
  const [x, z] = [tile.box.x0 + 100, tile.box.z0 + 100];
  tile.data.fountains = [[x, z, 0, 0, 0, 1], [x + 10, z, 0, 1, 1, 0], [x + 20, z, 0, 2, 3, 1]];
  try {
    const group = build('2_2');
    const named = (name) => meshesOf(group).filter((mesh) => mesh.name === name);
    assert.equal(named('fountains').length, 1);
    assert.equal(named('fountain-water').length, 1);
    assert.equal(named('fountains')[0].geometry.getAttribute('position').count, 60 + 102 + 216);
    assert.equal(named('fountain-water')[0].geometry.getAttribute('position').count, 6 + 24);
    assert.deepEqual(group.userData.fountains, { count: 3, byKind: [1, 1, 1, 0], water: 2 });
    const y = named('fountains')[0].geometry.getAttribute('position').array[1];
    assert.ok(y >= view.heightAt(x, z) - 0.01 && y <= view.heightAt(x, z) + 1.3);
  } finally {
    delete tile.data.fountains;
  }
});

// #2732: the Aqui-Brunnen's wall is the fourth kind.
test('buildTile_wallFountain_isCountedAndDrawn', () => {
  const tile = view.tile('2_2');
  tile.data.fountains = [[tile.box.x0 + 100, tile.box.z0 + 100, 0, 3, 2, 1]];
  try {
    const group = build('2_2');
    const named = (name) => meshesOf(group).filter((mesh) => mesh.name === name);
    assert.equal(named('fountains')[0].geometry.getAttribute('position').count, 324);
    assert.equal(named('fountain-water')[0].geometry.getAttribute('position').count, 24);
    assert.deepEqual(group.userData.fountains, { count: 1, byKind: [0, 0, 0, 1], water: 1 });
  } finally {
    delete tile.data.fountains;
  }
});

test('buildTile_allFountainsOffMeansNoWaterMesh', () => {
  const tile = view.tile('2_2');
  tile.data.fountains = [[tile.box.x0 + 50, tile.box.z0 + 50, 0, 0, 0, 0]];
  try {
    const group = build('2_2');
    assert.equal(meshesOf(group).filter((mesh) => mesh.name === 'fountain-water').length, 0);
  } finally {
    delete tile.data.fountains;
  }
});

test('buildTile_noFountainsKeyMeansNothing', () => {
  const group = build('2_2');
  assert.equal(meshesOf(group).filter((mesh) => mesh.name.startsWith('fountain')).length, 0);
  assert.equal(group.userData.fountains, null);
});

// #1719: a road named in the tile's `squareRoads` (set by tools/tile-squares.mjs: a square's own outline way, or a
// path wholly inside one) stops being drawn by the roads stage -- its ribbon gone from the `roads` mesh, its lamps
// gone from the spots the stage reports.
function nearRoadRibbon(spot, road) {
  let best = Infinity;
  for (let i = 1; i < road.pts.length; i++) {
    const [px, pz] = road.pts[i - 1];
    const [qx, qz] = road.pts[i];
    const dx = qx - px;
    const dz = qz - pz;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((spot.x - px) * dx + (spot.z - pz) * dz) / len2));
    best = Math.min(best, Math.hypot(spot.x - (px + dx * t), spot.z - (pz + dz * t)));
  }
  return best < Math.max(road.w || 4, 2.5) / 2 + 2;
}

test('buildTile_squareRoads_dropsItsRibbonAndLamps', () => {
  const record = view.tile('2_2');
  const before = build('2_2', stubCache(), ['roads']);
  const beforeVerts = meshesOf(before).find((mesh) => mesh.name === 'roads').geometry.getAttribute('position').count;
  const road = record.data.roads.find((r) => !r.bridge && before.userData.lampSpots.some((spot) => nearRoadRibbon(spot, r)));
  assert.ok(road, 'no road in tile 2_2 has a lamp near it to test with');

  const squared = { ...record, data: { ...record.data, squareRoads: [road.origId] } };
  const steps = buildTile(squared, view, stubCache(), ['roads'], fakeLib);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const after = step.value;
  const afterVerts = meshesOf(after).find((mesh) => mesh.name === 'roads').geometry.getAttribute('position').count;
  assert.ok(afterVerts < beforeVerts, `${afterVerts} >= ${beforeVerts}`);
  assert.ok(!after.userData.lampSpots.some((spot) => nearRoadRibbon(spot, road)), 'a lamp still stands near the hidden road');
});

// #2378: the markings stage draws the Velostreifen lines after the crossings -- a `bike-lane` group on the ribbon the roads
// stage drew, one `bike-lane-lines` mesh on the shared crossing material. A tile whose roads carry no cycle mark gets none.
test('buildTile_cycleRoads_getABikeLaneGroup', () => {
  const materials = stubCache();
  const group = build('1_1', materials, ['roads', 'markings']);
  const names = group.children.map((child) => child.name);
  assert.ok(names.includes('bike-lane'), `${names}: no bike-lane group`);
  const lane = group.children.find((child) => child.name === 'bike-lane');
  assert.deepEqual(lane.children.map((mesh) => mesh.name), ['bike-lane-lines']);
  assert.equal(lane.children[0].material.key, 'crossing', 'the shared crossing material, so the yellow tuning reaches the lines');
  assert.ok(materials.keys().includes('crossing'));

  const tile = view.tile('1_1');
  const bare = { ...tile, data: { ...tile.data, roads: tile.data.roads.filter((road) => !(road.mark || '').startsWith('cycle')) } };
  const steps = buildTile(bare, view, stubCache(), ['roads', 'markings'], fakeLib);
  let step = steps.next();
  while (!step.done) step = steps.next();
  assert.ok(!step.value.children.some((child) => child.name === 'bike-lane'), 'a bike-lane group without cycle roads');
});

// #2412: the markings stage lays the tram rails after the bike lane -- a `tram` group with one `tram-rails` mesh on
// the dark steel tram material, set into the ribbon the roads stage drew. A view without tram ways adds none.
test('buildTile_tramWays_getATramGroupAfterTheBikeLane', () => {
  const road = view.tile('1_1').data.roads.find((r) => !r.bridge && (r.w ?? 0) >= 4);
  const tramView = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, tram: [road.pts] });
  tramView.addTile('1_1', out.tiles.get('1_1'));
  const steps = buildTile(tramView.tile('1_1'), tramView, stubCache(), ['roads', 'markings'], fakeLib);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const names = step.value.children.map((child) => child.name);
  assert.ok(names.includes('bike-lane'), `${names}: no bike-lane group`);
  assert.ok(names.includes('tram'), `${names}: no tram group`);
  assert.ok(names.indexOf('tram') > names.indexOf('bike-lane'), 'the tram group comes after the bike-lane group');
  const tram = step.value.children.find((child) => child.name === 'tram');
  assert.deepEqual(tram.children.map((mesh) => mesh.name), ['tram-rails']);
  assert.equal(tram.children[0].material.key, 'tram');
  assert.ok(tram.children[0].geometry.getAttribute('position').count > 0, 'no rail vertices');

  // the shared view has no tram ways: no tram group anywhere
  assert.ok(!build('1_1', stubCache(), ['roads', 'markings']).children.some((child) => child.name === 'tram'));
});

// #1590: the frame's tunnels are global, like the water -- the view answers them and every tile builds the pieces meeting its box.
// Tile 0_2 holds the Ulmbergtunnel's tube and its southwestern portal. #1940: the portal walls come from the baked portals, which
// tools/portals.mjs writes from the tiles; here they are built over the fixture's own terrain.
test('buildTile_ulmbergtunnel_putsATubeUnderAnOpenedGround', () => {
  const tunnels = readJson('tunnels.json').tunnels;
  const tunnelWorld = createTiledWorld({
    index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, tunnels,
    portals: buildPortals(tunnels, (x, z) => heightAt(fixtureTerrain, x, z))
  });
  tunnelWorld.addTile('0_2', out.tiles.get('0_2'));
  const steps = buildTile(tunnelWorld.tile('0_2'), tunnelWorld, stubCache(), ['terrain', 'tunnels'], fakeLib);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const names = meshesOf(step.value).map((mesh) => mesh.name);
  for (const part of ['tunnel-floor', 'tunnel-shell', 'tunnel-portals', 'tunnel-lights']) assert.ok(names.includes(part), part);
  // the exact cut adds vertices where it crosses a 4 m triangle, so the hole shows in the ground's area, not in its triangle count
  assert.ok(groundArea(step.value) < groundArea(build('0_2', stubCache(), ['terrain'])) - 100,
    'the ground stays closed over the portal');
});

// The m2 of the tile's terrain mesh in plan, read off its own positions and index (the fake geometry's arrays).
function groundArea(group) {
  const geometry = meshesOf(group).find((mesh) => mesh.name === 'terrain').geometry;
  const positions = geometry.attributes.position.array;
  const indices = geometry.index.array;
  let sum = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    sum += Math.abs((positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2])
      - (positions[c] - positions[a]) * (positions[b + 2] - positions[a + 2])) / 2;
  }
  return sum;
}

// The streamer runs build steps for a few milliseconds per frame: no step may take long. Work is counted, never timed (#1551
// Task 20b: a wall-clock assert failed at 4.89 ms under load, and node does not see the browser's share): in every step the work
// the builders report (zuerich-step-work.js) stays within one step's budget plus the one report that crossed it, no single report
// is more than a step, and what three would do in one go -- computing a geometry's normals, filling an instanced mesh with identity
// matrices -- stays under a step's vertices. Measured on the heaviest fixture tiles (the HB rail field, the most buildings, the
// Limmat bridges); the slowest step in node goes to the log only.
test('buildTile_stepsAreShort', () => {
  let steps = 0;
  let slowest = 0;
  for (const id of ['1_1', '2_1', '2_2', '1_2']) {
    const generator = buildTile(view.tile(id), view, stubCache(), DETAIL_STAGES, fakeLib);
    for (;;) {
      resetStepTally();
      threeWork.normals = 0;
      threeWork.instances = 0;
      const t0 = performance.now();
      const step = generator.next();
      slowest = Math.max(slowest, performance.now() - t0);
      steps++;
      const units = JSON.stringify(stepTally.units);
      assert.ok(stepTally.largest <= 1, `${id}: one report of ${stepTally.largest} steps (${units})`);
      assert.ok(stepTally.load <= 1 + stepTally.largest, `${id}: ${stepTally.load} steps of work in one step (${units})`);
      const three = threeWork.normals + threeWork.instances;
      assert.ok(three <= STEP_WORK.vertex, `${id}: three did ${threeWork.normals} normals and ${threeWork.instances} instances in one step`);
      if (step.done) break;
    }
  }
  console.log(`build steps: ${steps}, slowest ${slowest.toFixed(2)} ms in node`);
});

// #1719: a 200 x 200 m square (2500 lattice cells) must not blow the step budget either -- the squares stage spends
// on the same 'sample' unit the roads stage already does, so the streamer never stalls on a big square.
test('buildTile_squaresStage_stepsAreShortForABigSquare', () => {
  const record = view.tile('2_2');
  const { box } = record;
  const x0 = box.x0 + 10;
  const z0 = box.z0 + 10;
  const bigSquare = { id: 'w-big', ways: [], tone: 'asphalt', ring: [[x0, z0], [x0 + 200, z0], [x0 + 200, z0 + 200], [x0, z0 + 200]], holes: [] };
  const squared = { ...record, data: { ...record.data, squares: [bigSquare] } };
  const generator = buildTile(squared, view, stubCache(), ['squares'], fakeLib);
  for (;;) {
    resetStepTally();
    threeWork.normals = 0;
    threeWork.instances = 0;
    const step = generator.next();
    const units = JSON.stringify(stepTally.units);
    assert.ok(stepTally.largest <= 1, `one report of ${stepTally.largest} steps (${units})`);
    assert.ok(stepTally.load <= 1 + stepTally.largest, `${stepTally.load} steps of work in one step (${units})`);
    const three = threeWork.normals + threeWork.instances;
    assert.ok(three <= STEP_WORK.vertex, `three did ${threeWork.normals} normals and ${threeWork.instances} instances in one step`);
    if (step.done) break;
  }
});

// PR#2675 review: the squares stage charged a square's ring length, not its work -- one big square was triangulated
// and sampled whole in one step while the tally stayed small. Count the ground samples each step really takes.
test('buildTile_squaresStage_groundSamplesPerStepBounded', () => {
  const record = view.tile('2_2');
  const { box } = record;
  const x0 = box.x0 + 10;
  const z0 = box.z0 + 10;
  const bigSquare = { id: 'w-big', ways: [], tone: 'asphalt', ring: [[x0, z0], [x0 + 200, z0], [x0 + 200, z0 + 200], [x0, z0 + 200]], holes: [] };
  const squared = { ...record, data: { ...record.data, squares: [bigSquare] } };
  let samples = 0;
  const counting = Object.create(view, { heightAt: { value: (x, z) => { samples++; return view.heightAt(x, z); } } });
  const generator = buildTile(squared, counting, stubCache(), ['squares'], fakeLib);
  let most = 0;
  for (;;) {
    samples = 0;
    const step = generator.next();
    most = Math.max(most, samples);
    if (step.done) break;
  }
  assert.ok(most <= 2 * STEP_WORK.sample, `${most} ground samples in one step`);
});

// #1551: a tile's colours depend on its own file alone, so on every shared edge two tiles built each with nothing else loaded
// colour the edge vertices exactly alike.
test('buildTile_edgeColoursMatchBuiltAlone', () => {
  const { cols, rows } = FIXTURE_GRID;
  const edges = new Map();
  for (const id of out.tiles.keys()) {
    const alone = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID });
    alone.addTile(id, out.tiles.get(id));
    const steps = buildTile(alone.tile(id), alone, stubCache(), ['terrain'], fakeLib);
    let step;
    do step = steps.next(); while (!step.done);
    const geometry = step.value.children[0].geometry;
    const [positions, colors, paved] = ['position', 'color', 'paved'].map((name) => geometry.getAttribute(name).array);
    const top = 146 * 146;   // the skirt copies come after the surface
    const byPoint = new Map();
    for (let v = 0; v < top; v++) byPoint.set(`${positions[v * 3]},${positions[v * 3 + 2]}`, [colors[v * 3], colors[v * 3 + 1], colors[v * 3 + 2], paved[v]]);
    edges.set(id, byPoint);
  }
  let vertical = 0;
  let checked = 0;
  let differing = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      for (const [di, dj] of [[1, 0], [0, 1]]) {
        if (i + di >= cols || j + dj >= rows) continue;
        const [a, b] = [edges.get(`${i}_${j}`), edges.get(`${i + di}_${j + dj}`)];
        for (const [point, colour] of a) {
          const other = b.get(point);
          if (!other) continue;
          checked++;
          if (di === 1) vertical++;
          if (colour.some((value, k) => value !== other[k])) differing++;
        }
      }
    }
  }
  assert.equal(vertical, 1752);
  assert.equal(checked, 2 * 1752);
  assert.equal(differing, 0, `${differing} of ${checked} shared edge vertices differ`);
});

// #2445 Task 4: the tile's ground colour map becomes one texture per tile, assigned at the end of buildTile to every
// mesh the shared ground materials draw (terrain, road ribbons, tunnel aprons, cutting floors) and to no other mesh;
// a tile without a map assigns nothing (the meshes then sample the transparent placeholder and look as today).
function buildGroundTile(id, bitmap, stages = DETAIL_STAGES) {
  const steps = buildTile({ ...view.tile(id), ground: bitmap ?? null }, view, stubCache(), stages, fakeLib);
  let step;
  do step = steps.next(); while (!step.done);
  return step.value;
}
const fakeBitmap = () => ({ closed: 0, close() { this.closed++; } });

test('buildTile_groundMap_assignsTheTextureToTheGroundMeshesOnly', () => {
  const group = buildGroundTile('1_1', fakeBitmap());
  const textured = meshesOf(group).filter((mesh) => mesh.userData.groundColour !== undefined);
  const names = new Set(textured.map((mesh) => mesh.name));
  assert.deepEqual([...names], ['terrain', 'roads'], `${[...names]}: only the terrain and road meshes`);
  const one = textured[0].userData.groundColour;
  assert.ok(one instanceof FakeTexture);
  for (const mesh of textured) assert.equal(mesh.userData.groundColour, one, 'one texture shared by the tile');
  for (const mesh of meshesOf(group)) {
    if (['terrain', 'roads'].includes(mesh.name)) continue;
    assert.equal(mesh.userData.groundColour, undefined, `${mesh.name} is not a ground mesh`);
  }
  assert.equal(group.userData.groundTexture, one);
  assert.ok(group.userData.groundBitmap.closed === 0, 'the bitmap stays open until the tile is disposed');
});

test('buildTile_groundMap_reachesTheTunnelApron', () => {
  const tunnels = readJson('tunnels.json').tunnels;
  const tunnelWorld = createTiledWorld({
    index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, tunnels,
    portals: buildPortals(tunnels, (x, z) => heightAt(fixtureTerrain, x, z))
  });
  tunnelWorld.addTile('0_2', out.tiles.get('0_2'));
  const steps = buildTile({ ...tunnelWorld.tile('0_2'), ground: fakeBitmap() }, tunnelWorld, stubCache(), DETAIL_STAGES, fakeLib);
  let step;
  do step = steps.next(); while (!step.done);
  const apron = meshesOf(step.value).find((mesh) => mesh.name === 'tunnel-apron');
  const floor = meshesOf(step.value).find((mesh) => mesh.name === 'tunnel-floor');
  assert.ok(apron?.userData.groundColour, 'the apron is on the road surface material');
  assert.equal(floor.userData.groundColour, undefined, 'the tunnel floor is sheltered from the aerial colour');
});

test('buildTile_groundMap_reachesTheCuttingFloor', () => {
  const road = view.tile('2_2').data.roads.find((r) => !r.bridge && r.cls === 'residential' && lineSamples(r.pts, 2).length >= 16);
  const cutting = cuttingAlong(road);
  const cutWorldView = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, cuttings: [cutting] });
  cutWorldView.addTile('2_2', out.tiles.get('2_2'));
  const steps = buildTile({ ...cutWorldView.tile('2_2'), ground: fakeBitmap() }, cutWorldView, stubCache(), ['terrain', 'roads', 'cuttings'], fakeLib);
  let step;
  do step = steps.next(); while (!step.done);
  const meshes = meshesOf(step.value);
  const floor = meshes.find((mesh) => mesh.name === 'cutting-floor');
  const walls = meshes.find((mesh) => mesh.name === 'cutting-walls');
  assert.ok(floor?.userData.groundColour, 'the cutting floor is on the road surface material');
  assert.equal(walls.userData.groundColour, undefined, 'the concrete wall is not a ground mesh');
});

test('buildTile_withoutAMap_assignsNothing', () => {
  const group = buildGroundTile('1_1', null);
  for (const mesh of meshesOf(group)) assert.equal(mesh.userData.groundColour, undefined, mesh.name);
  assert.equal(group.userData.groundTexture, null);
  assert.equal(group.userData.groundBitmap, null);
});

test('disposeTile_disposesTheGroundTextureOnceAndClosesTheBitmap', () => {
  const bitmap = fakeBitmap();
  const group = buildGroundTile('1_1', bitmap);
  const texture = group.userData.groundTexture;
  disposeTile(group);
  assert.equal(texture.disposed, 1);
  assert.equal(bitmap.closed, 1);
  assert.equal(group.userData.groundTexture.disposed, 1, 'disposed exactly once');
});

test('buildTile_userData', () => {
  const id = [...out.tiles.keys()].find((key) => view.tile(key).data.rail.tracks.length > 3);
  const group = builtTile(id);
  const { lampSpots, rail, stats } = group.userData;
  assert.equal(group.userData.id, id);
  assert.ok(lampSpots.length > 0 && lampSpots.every((spot) => Number.isFinite(spot.y)));
  assert.equal(typeof rail.update, 'function');
  const verts = meshesOf(group).reduce((sum, mesh) => sum + mesh.geometry.getAttribute('position').count, 0);
  assert.equal(stats.verts, verts);
  assert.ok(stats.draws > 3 && stats.draws < meshesOf(group).length, `${stats.draws} draws`);
});

// #2057: the roads stage places lamps against the view's roadsNear (a tile's own roads are cut at its box, so the
// neighbour's road at an edge is only reachable through the view), so every placed spot stands clear of every
// drivable road around it. One A3 exception, by design: a bridge road's lamp stands on the deck and may lie over a
// ground road (the fixture's Sihlstrasse deck lamp, tile 0_1) -- not dropped.
test('buildTile_lampSpots_standOnNoRoadRibbon', () => {
  const findings = [];
  let total = 0;
  for (const id of out.tiles.keys()) {
    const group = build(id, stubCache(), ['terrain', 'roads']);
    for (const spot of group.userData.lampSpots) {
      const finding = checkLamp(spot, view.roadsNear(spot.x, spot.z, 12));
      if (finding) findings.push({ tile: id, ...finding });
      total++;
    }
  }
  assert.ok(total > 2500, `${total} spots`);
  assert.equal(findings.length, 1, JSON.stringify(findings));
  assert.match(findings[0].id, /^lamp:-683\.[0-9],-86\.[0-9]$/, 'the Sihlstrasse deck lamp over the service road');
});

// #1903: real Zürich street lamps -- posts, heads and span wires built from a tile's `lamps` key (Stadt Zürich
// data via tools/street-lamps.mjs), falling back to the procedural grid when the key is absent.
const instancedNamed = (group, name) => meshesOf(group).filter((mesh) => mesh.name === name);

test('buildTile_realLampsBuildPostsHeadsAndWires', () => {
  const tile = view.tile('2_2');
  const box = tile.box;
  const [x, z] = [box.x0 + 100, box.z0 + 100];
  tile.data.lamps = [[x, z, 0, 0, 0], [x + 10, z, 1, 1.5708, 4.5]];
  try {
    const group = build('2_2');
    const masts = group.userData.props.filter((p) => p.kind === 'mast').length;
    assert.equal(instancedNamed(group, 'lamp-posts')[0].count, 1 + masts);   // #2845: the masts are instances of the posts' mesh
    assert.equal(instancedNamed(group, 'lamp-heads')[0].count, 2);
    assert.equal(instancedNamed(group, 'lamp-wires')[0].count, 1);
    assert.deepEqual(group.userData.lamps, { real: true, posts: 1, hanging: 1 });
    const [post, hang] = group.userData.lampSpots;
    assert.ok(Math.abs(post.y - (view.heightAt(x, z) + 7.2)) < 0.05);
    assert.ok(Math.abs(hang.y - (view.heightAt(x + 10, z) + 6.5)) < 0.05);
    const wire = instancedNamed(group, 'lamp-wires')[0].instanceMatrix.array;
    assert.ok(Math.abs(wire[13] - (hang.y + 0.25)) < 1e-4);                       // translation y
    assert.ok(Math.abs(Math.hypot(wire[0], wire[2]) - 9) < 1e-3);                 // local x scaled to 2 * half
  } finally {
    delete tile.data.lamps;
  }
});

test('buildTile_emptyRealLampsMeansNoLampMeshes', () => {
  const tile = view.tile('2_2');
  tile.data.lamps = [];
  try {
    const group = build('2_2');
    assert.equal(meshesOf(group).filter((mesh) => mesh.name.startsWith('lamp-')).length, 0);
    assert.deepEqual(group.userData.lamps, { real: true, posts: 0, hanging: 0 });
  } finally {
    delete tile.data.lamps;
  }
});

test('buildTile_noLampsKeyKeepsProceduralLamps', () => {
  const group = build('2_2');
  const { lampSpots, lamps } = group.userData;
  assert.equal(lamps.real, false);
  assert.equal(lamps.posts, lampSpots.length);
  assert.equal(instancedNamed(group, 'lamp-wires').length, 0);
  const heads = instancedNamed(group, 'lamp-heads')[0].instanceMatrix.array;
  assert.ok(lampSpots.every((spot, k) => Math.abs(heads[k * 16 + 13] - (spot.ground + 7.2)) < 1e-4 && heads[k * 16] === 1));
});

test('buildCoarseTiles_count', () => {
  const materials = stubCache();
  const coarse = buildCoarseTiles(out.coarse, out.global, out.index, materials, null, fakeLib);
  assert.equal(coarse.size, 16);
  for (const [id, mesh] of coarse) {
    const [i, j] = id.split('_').map(Number);
    const cell = mesh.geometry.getAttribute('tileCell');
    assert.ok(cell, id);
    assert.ok(cell.array.every((value) => value === j * FIXTURE_GRID.cols + i), id);
    // 580 m at 20 m: 30 x 30 vertices plus the skirts
    assert.equal(mesh.geometry.getAttribute('position').count, 30 * 30 + 2 * (30 + 30));
    const box = tileBox(i, j, FIXTURE_GRID);
    const xs = vertices(mesh).map(([x]) => x);
    assert.equal(Math.min(...xs), box.x0);
    assert.equal(Math.max(...xs), box.x1);
  }
  assert.deepEqual(materials.keys(), ['coarse']);
  assert.equal(materials.all()[0].layer, null, 'the coarse ground is not faded: the streamer shows and hides it');
});

test('buildGlobalWater_waterAndStreams', () => {
  const materials = stubCache();
  const group = buildGlobalWater(out.global, materials, view.heightAt, fakeLib);
  const names = meshesOf(group).map((mesh) => mesh.name).sort();
  assert.deepEqual(names, ['streams', 'water']);
  assert.deepEqual(materials.keys().sort(), ['stream', 'water']);
  for (const material of materials.all()) assert.equal(material.layer, null, 'global water is never faded');
});

test('disposeTile_keepsMaterials', () => {
  const materials = stubCache();
  const group = build([...out.tiles.keys()].find((key) => view.tile(key).data.rail.tracks.length > 3), materials);
  const meshes = meshesOf(group);
  disposeTile(group);
  for (const mesh of meshes) assert.ok(mesh.geometry.disposed >= 1, `${mesh.name} geometry not disposed`);
  const instanced = meshes.filter((mesh) => mesh.isInstancedMesh);
  assert.ok(instanced.some((mesh) => mesh.name === 'lamp-posts') && instanced.some((mesh) => mesh.name === 'rail-sleepers'));
  for (const mesh of instanced) assert.equal(mesh.disposed, 1, `${mesh.name}: its instance buffers are not freed`);
  for (const material of materials.all()) assert.equal(material.disposed, 0, material.key);
});

// #1551 round 5: three 0.187 frees a mesh's render objects (bindings, uniform buffers) only on the mesh's or the material's
// 'dispose' event, not the geometry's -- the materials are shared, so without the mesh's event every unloaded tile stays reachable.
test('disposeTile_firesDisposeOnEveryMesh', () => {
  const group = build([...out.tiles.keys()].find((key) => view.tile(key).data.rail.tracks.length > 3), stubCache());
  const meshes = meshesOf(group).filter((mesh) => !mesh.isInstancedMesh);
  assert.ok(meshes.length > 3);
  disposeTile(group);
  for (const mesh of meshes) assert.deepEqual(mesh.events, ['dispose'], `${mesh.name}: its render objects stay`);
});

// ---------------------------------------------------------------- #1551 Task 17: the buildings layer per tile

const photos = JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/facades/photos.json', import.meta.url)));
const facadeParams = parseFacadeParams(JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))));
const POC = new URL('../poc/webgpu-zuerich/', import.meta.url);
const landmarks = {
  replaces: JSON.parse(fs.readFileSync(new URL('assets/landmarks/replaces.json', POC))),
  remainders: JSON.parse(fs.readFileSync(new URL('assets/landmarks/remainders.json', POC)))
};

/** Runs buildTileBuildings to the end: { group, yields }. */
function buildHouses(tile, materials = stubCache(), options = { photos, facadeParams, landmarks }) {
  const steps = buildTileBuildings(tile, view, options, materials, fakeLib);
  let yields = 0;
  for (;;) {
    const step = steps.next();
    if (step.done) return { group: step.value, yields };
    yields++;
  }
}

const builtHouses = new Map();
const housesOf = (id) => {
  if (!builtHouses.has(id)) builtHouses.set(id, buildHouses(view.tile(id)).group);
  return builtHouses.get(id);
};
const tileWith = (hit) => [...out.tiles.keys()].find((id) => hit(view.tile(id)));
const photoTile = tileWith((tile) => tile.data.buildings.some((building) => Object.hasOwn(photos, String(building.id))));
const derivedTile = tileWith((tile) => out.index.tiles[tile.id].derived > 0);

test('buildings_batchOf150_yields', () => {
  const id = tileWith((tile) => tile.data.buildings.length >= 400);
  const tile = view.tile(id);
  const { group, yields } = buildHouses({ ...tile, data: { ...tile.data, buildings: tile.data.buildings.slice(0, 400) } }, stubCache(), { photos, facadeParams });
  assert.ok(yields >= 3, `${yields} yields`);
  assert.equal(group.userData.count, 400);
});

test('buildings_wallsCarryTileCell', () => {
  let walls = 0;
  for (const id of out.tiles.keys()) {
    const tile = view.tile(id);
    for (const mesh of meshesOf(housesOf(id))) {
      const cell = mesh.geometry.getAttribute('tileCell');
      assert.ok(cell, `${id}: ${mesh.name} has no tileCell`);
      if (!mesh.name.startsWith('walls ')) {
        assert.ok(cell.array.every((value) => value === tile.cell), `${id}: ${mesh.name}`);
        continue;
      }
      // the walls' cell rides in the interleaved buffer of WALL_BUFFERS (one more attribute, no further vertex buffer)
      assert.equal(cell.isInterleavedBufferAttribute, true, `${id}: ${mesh.name}`);
      assert.equal(cell.data, mesh.geometry.getAttribute('wallTop').data, `${id}: ${mesh.name}`);
      for (let v = 0; v < cell.count; v++) assert.equal(cell.data.array[v * cell.data.stride + cell.offset], tile.cell, `${id}: ${mesh.name} vertex ${v}`);
      walls++;
    }
  }
  assert.ok(walls > 16, `${walls} wall meshes checked`);
});

// #1588: the hut off Utoquai (611595644) stands fully in the fixture's Zürichsee and gets a 'piles' mesh, one 0.25 m timber
// box (6 faces, 24 vertices each) per post of its footprint, up to its deck.
test('buildings_houseInWater_getsAPilesMesh', () => {
  const id = tileWith((tile) => tile.data.buildings.some((building) => building.id === 611595644));
  const group = housesOf(id);
  const piles = meshesOf(group).find((mesh) => mesh.name === 'piles');
  assert.ok(piles, 'no piles mesh');
  const house = group.userData.houses.find((h) => h.id === 611595644);
  const level = pileFootprint(view.tile(id).data.buildings.find((b) => b.id === 611595644), view.water).level;
  assert.equal(house.base, level + DECK);
  const posts = piles.geometry.getAttribute('position').count / 24;
  assert.ok(Number.isInteger(posts) && posts >= 4 && posts <= 24, `${posts} posts`);
});

// #1576: the storey grid is counted up from the street datum -- 75732015's Limmatquai wall stands about 1.8 m below
// its centre, so its walls carry the datum as their baseY and the eaves over it as their wallTop, the eaves themselves
// stay at base + height, and the photo wall starts at the datum plus its band.
test('buildings_storeyGrid_isCountedFromTheStreetDatum', () => {
  const id = tileWith((tile) => tile.data.buildings.some((building) => building.id === 75732015));
  const tile = view.tile(id);
  const building = tile.data.buildings.find((b) => b.id === 75732015);
  const { group } = buildHouses({ ...tile, data: { ...tile.data, buildings: [building] } }, stubCache(), { photos, facadeParams });
  const house = group.userData.houses.find((h) => h.id === 75732015);
  const [cx, cz] = ringCentre(building.ring);
  const centre = view.heightAt(cx, cz);
  const drop = centre - house.datum;
  assert.ok(drop > 1.5 && drop < 2.1, `the street wall stands ${drop.toFixed(2)} m below the centre`);
  assert.ok(Math.abs(house.base - centre) < 1e-9, 'the base stays the centre height');
  assert.ok(Math.abs(house.eaves - (house.base + building.h)) < 1e-9, 'the eaves stay at base + height');
  const walls = meshesOf(group).filter((mesh) => mesh.name.startsWith('walls '));
  assert.ok(walls.length >= 2, 'the procedural and the derived walls');
  const wallTopOf = (mesh) => mesh.geometry.getAttribute('wallTop');
  const levelsOf = (mesh) => mesh.geometry.getAttribute('levels');
  for (const mesh of walls) {
    const baseY = mesh.geometry.getAttribute('baseY');
    for (let v = 0; v < baseY.count; v++) assert.ok(Math.abs(baseY.array[v] - house.datum) < 1e-6, `${mesh.name}: baseY ${baseY.array[v]}`);
    const wallTop = wallTopOf(mesh);
    for (let v = 0; v < wallTop.count; v++) {
      assert.ok(Math.abs(wallTop.data.array[v * wallTop.data.stride + wallTop.offset] - (house.eaves - house.datum)) < 1e-6, `${mesh.name}: wallTop`);
    }
  }
  const photo = meshesOf(group.userData.facadeSets.photo).find((mesh) => mesh.name.startsWith('photo '));
  assert.ok(photo, 'the house has a photo wall');
  const edge = streetEdge(house.ring, streetPiecesOf(tile.data));
  const levels = levelsOf(walls[0]);
  const groundStorey = levels.data.array[levels.offset];                    // levels = (ground storey height, top of the storeys)
  const rowStart = house.walls[edge].rowStart;
  const bandStart = house.datum + Math.max(groundStorey, rowStart);        // photoBand starts over the ground storey, raised to the rows
  assert.ok(Math.abs(photo.geometry.getAttribute('position').array[1] - bandStart) < 1e-6, `photo base ${photo.geometry.getAttribute('position').array[1]} vs ${bandStart}`);
});

// #2845: one wall mesh per kind of ground storey, not one per era and use (up to 19 a tile): the era rides per vertex.
test('buildings_wallMeshes_onePerGroundStorey_withTheEraPerVertex', () => {
  const seen = new Set();
  for (const id of out.tiles.keys()) {
    const tile = view.tile(id);
    const walls = meshesOf(housesOf(id)).filter((mesh) => mesh.name.startsWith('walls ') && mesh.name !== 'walls derived');
    const names = walls.map((mesh) => mesh.name);
    assert.equal(new Set(names).size, names.length, `${id}: ${names}`);
    for (const name of names) assert.match(name, /^walls (shop|plain)(\/derived)?$/);
    const expected = { shop: new Set(), plain: new Set() };
    for (const building of tile.data.buildings) {
      const { era, category } = facadeLookup(tile.data.gwr, building.id);
      expected[category === 'mixed' ? 'shop' : 'plain'].add(ERAS.indexOf(era));
    }
    for (const mesh of walls) {
      const era = mesh.geometry.getAttribute('era');
      assert.equal(era.data, mesh.geometry.getAttribute('wallTop').data, `${id}: ${mesh.name} era has a buffer of its own`);
      for (let v = 0; v < era.count; v++) {
        const value = era.data.array[v * era.data.stride + era.offset];
        assert.ok(expected[mesh.name.includes('shop') ? 'shop' : 'plain'].has(value), `${id}: ${mesh.name} vertex ${v} era ${value}`);
        seen.add(value);
      }
    }
  }
  assert.ok(seen.size > 3, `eras seen: ${[...seen]}`);
});

test('facadeSwitch_appliesToLaterTiles', () => {
  const facades = createFacadeSwitch();
  assert.equal(facades.mode, 'derived');
  facades.set('procedural');
  facades.set('derived');
  const group = housesOf(derivedTile);
  const { derived, proceduralOfDerived, photo } = group.userData.facadeSets;
  derived.visible = false;
  for (const mesh of proceduralOfDerived) mesh.visible = true;
  facades.register(group);
  assert.equal(derived.visible, true);
  assert.ok(proceduralOfDerived.length > 0);
  for (const mesh of proceduralOfDerived) assert.equal(mesh.visible, false, mesh.name);
  assert.equal(photo.visible, false);
  facades.set('procedural');
  assert.equal(derived.visible, false);
  for (const mesh of proceduralOfDerived) assert.equal(mesh.visible, true, mesh.name);
  facades.unregister(group.userData.id);
  facades.set('derived');
  assert.equal(derived.visible, false, 'an unregistered group is left alone');
  assert.throws(() => facades.set('nope'), /nope/);
});

test('buildingTotals_sumOverTiles', () => {
  const groups = [housesOf(photoTile), housesOf(derivedTile === photoTile ? '0_0' : derivedTile)];
  const totals = buildingTotals(groups);
  const sum = (key) => groups.reduce((total, group) => total + group.userData[key], 0);
  for (const key of ['count', 'photoCount', 'derivedCount']) assert.equal(totals[key], sum(key), key);
  assert.ok(totals.count > 0 && totals.photoCount > 0 && totals.derivedCount > 0, JSON.stringify(totals));
  assert.equal(totals.houses.length, groups.reduce((total, group) => total + group.userData.houses.length, 0));
  assert.equal(totals.derivedDrawn.length, groups.reduce((total, group) => total + group.userData.derivedDrawn.length, 0));
  assert.equal(Object.keys(totals.wallSets).length, groups.reduce((total, group) => total + Object.keys(group.userData.wallSets).length, 0));
  assert.deepEqual(buildingTotals([]), { count: 0, photoCount: 0, derivedCount: 0, wallSets: {}, derivedDrawn: [], houses: [] });
});

test('buildings_photoMaterialsFromCache', () => {
  const materials = stubCache();
  const tile = view.tile(photoTile);
  const twin = { ...tile, id: 'twin', cell: tile.cell + 1 };
  const first = buildHouses(tile, materials).group;
  const keys = materials.keys().filter((key) => key.startsWith('photo:'));
  assert.ok(keys.length > 0);
  assert.equal(keys.length, first.userData.photoCount);
  const second = buildHouses(twin, materials).group;
  assert.equal(second.userData.photoCount, first.userData.photoCount);
  assert.deepEqual(materials.keys().filter((key) => key.startsWith('photo:')), keys, 'the same photo id is one cache entry');
  const quads = meshesOf(second.userData.facadeSets.photo);
  assert.equal(quads.length, keys.length);
  for (const quad of quads) assert.equal(quad.material.layer, 'buildings');
  for (const material of materials.all()) assert.equal(material.layer, 'buildings', material.key);
});

// the tiles together draw what the whole fixture does: every building once, the same houses derived as the tiler counted
// over the whole world, less the Rathaus (30067765), a derived Limmatquai house whose outline its landmark model replaces
test('buildings_tilesTogether_drawTheFixture', () => {
  const ids = [...out.tiles.keys()];
  const all = ids.reduce((sum, id) => sum + view.tile(id).data.buildings.length, 0);
  const derivedInIndex = Object.values(out.index.tiles).reduce((sum, stats) => sum + stats.derived, 0);
  const plain = buildingTotals(ids.map((id) => buildHouses(view.tile(id), stubCache(), { photos, facadeParams }).group));
  assert.equal(plain.count, all);
  assert.equal(plain.derivedCount, derivedInIndex);
  assert.equal(plain.derivedDrawn.length, derivedInIndex);

  const totals = buildingTotals(ids.map(housesOf));
  // #1551: replaces.json is made from the frame; the fixture lacks the two Zürich West towers' outlines
  const inFixture = new Set(ids.flatMap((id) => view.tile(id).data.buildings.map((building) => building.id)));
  const replaced = Object.values(landmarks.replaces).flat().filter((buildingId) => inFixture.has(buildingId));
  const remainders = Object.values(landmarks.remainders).flat().length;
  assert.equal(totals.count, all - replaced.length + remainders);
  const derivedReplaced = plain.houses.filter((house) => house.derived && replaced.includes(house.id)).map((house) => house.id);
  assert.deepEqual(derivedReplaced, [30067765]);
  assert.equal(totals.derivedCount, derivedInIndex - 1);
  assert.equal(totals.derivedDrawn.length, totals.derivedCount);
  assert.equal(new Set(totals.houses.map((house) => `${house.id} ${house.x} ${house.z}`)).size, totals.houses.length);
});

// #1635/#1652: the OSM outlines a landmark model stands in for are not drawn; what an outline has beside the model
// (remainders.json) is; a landmark whose model did not load gets its whole outline back
test('buildings_landmarkOutlines_hiddenRemaindersDrawn', () => {
  const [ofId] = landmarks.remainders.hauptbahnhof.map((part) => part.of);
  const id = tileWith((tile) => tile.data.buildings.some((building) => building.id === ofId));
  const tile = view.tile(id);
  const ids = (group) => group.userData.houses.map((house) => house.id);
  const replacedHere = Object.values(landmarks.replaces).flat().filter((buildingId) => tile.data.buildings.some((building) => building.id === buildingId));
  const group = housesOf(id);
  const ownRemainders = Object.values(landmarks.remainders).flat().filter((part) => replacedHere.includes(part.of));
  assert.equal(ids(group).filter((houseId) => replacedHere.includes(houseId)).length, ownRemainders.length);
  assert.ok(ids(group).filter((houseId) => houseId === ofId).length >= 1, 'the station wing stands');
  assert.deepEqual(group.userData.replaced.hauptbahnhof.sort(), landmarks.replaces.hauptbahnhof.filter((buildingId) => replacedHere.includes(buildingId)).sort());
  const missing = buildHouses(tile, stubCache(), { photos, facadeParams, landmarks: { ...landmarks, missing: new Set(['hauptbahnhof']) } }).group;
  const station = landmarks.replaces.hauptbahnhof.filter((buildingId) => replacedHere.includes(buildingId));
  for (const buildingId of station) assert.equal(ids(missing).filter((houseId) => houseId === buildingId).length, 1, `${buildingId}: the whole outline, once`);
  const plain = buildHouses(tile, stubCache(), { photos, facadeParams }).group;
  assert.equal(plain.userData.count, tile.data.buildings.length, 'without replaces.json every building is drawn');
});

// #1637: every roof carries its building's colour (roofStyle with the tile's own GWR rows) as the vec4 `roofTint`
test('buildings_roofsCarryTint_fromTileGwr', () => {
  const group = housesOf(photoTile);
  const roofs = meshesOf(group).filter((mesh) => /Roof$/.test(mesh.name));
  assert.ok(roofs.length >= 1);
  for (const roof of roofs) {
    const tint = roof.geometry.getAttribute('roofTint');
    assert.equal(tint.itemSize, 4);
    assert.equal(tint.count, roof.geometry.getAttribute('position').count);
    assert.ok(tint.array.every((value) => value >= 0 && value <= 1), roof.name);
  }
  const kinds = group.userData.roofKinds;
  assert.equal(Object.values(kinds).reduce((sum, n) => sum + n, 0), group.userData.count);
  assert.ok(group.userData.matched > 0 && group.userData.matched <= group.userData.count, 'GWR rows come from tile.data.gwr');
  for (const material of meshesOf(group).map((mesh) => mesh.material).flat()) assert.equal(material.layer, 'buildings', material.key);
});

// The streamer gives a layer a few milliseconds per frame, so every step after the planning loop -- the merge and interleave of
// the walls, the roofs, the photo quads -- is cut by work done, not by the clock (a wall-clock assert flakes under load): no step
// does more than VERTEX_BUDGET vertices plus the one geometry or 1024-vertex chunk that crosses the line, no planning step takes
// more than SAMPLE_BUDGET terrain samples plus the one house that crosses it (#1551 ruling: the spec's 4 ms over the plan's 150),
// nor more datum-search segment tests than that budget buys at DATUM_TESTS_PER_SAMPLE plus the searching house (#1576 review:
// the search never samples the ground, so without the charge it hid from the budget -- a dense tile's worst step measured 17 ms),
// nor builds more than HOUSE_VERTEX_BUDGET house vertices plus that house (Task 20b: the browser's share of a house),
// and the mesh phase takes several steps on a big tile. Measured on every fixture tile; the slowest step per phase goes to the log only.
test('buildings_stepsAreBoundedByWork', () => {
  const slowest = { plan: 0, meshes: 0 };
  const planTimes = [];
  let steps = 0;
  let mostUnits = 0;
  let mostSamples = 0;
  let mostHouseSamples = 0;
  let mostDatum = 0;
  for (const id of out.tiles.keys()) {
    const meter = { units: 0, largest: 0, samples: 0, largestSamples: 0 };
    const generator = buildTileBuildings(view.tile(id), view, { photos, facadeParams, landmarks, meter }, stubCache(), fakeLib);
    let total = 0;
    let meshSteps = 0;
    for (;;) {
      const phase = meter.phase ?? 'plan';
      const t0 = performance.now();
      const step = generator.next();
      const took = performance.now() - t0;
      slowest[phase] = Math.max(slowest[phase], took);
      if (phase === 'plan') planTimes.push(took);
      if (phase === 'meshes') meshSteps++;
      assert.ok(meter.units <= VERTEX_BUDGET + meter.largest, `${id}: ${meter.units} vertices in one step`);
      assert.ok(meter.samples <= SAMPLE_BUDGET + meter.largestSamples, `${id}: ${meter.samples} terrain samples in one step`);
      assert.ok((meter.datumTests ?? 0) <= SAMPLE_BUDGET * DATUM_TESTS_PER_SAMPLE + (meter.largestDatum ?? 0), `${id}: ${meter.datumTests} datum tests in one step`);
      assert.ok((meter.houseUnits ?? 0) <= HOUSE_VERTEX_BUDGET + meter.largest, `${id}: ${meter.houseUnits} house vertices in one step`);
      mostUnits = Math.max(mostUnits, meter.units);
      mostSamples = Math.max(mostSamples, meter.samples);
      mostDatum = Math.max(mostDatum, meter.datumTests ?? 0);
      total += meter.units;
      meter.units = 0;
      meter.samples = 0;
      meter.datumTests = 0;
      meter.houseUnits = 0;
      steps++;
      if (step.done) break;
    }
    assert.ok(meter.largest <= 4096, `${id}: one geometry of ${meter.largest} vertices`);
    assert.ok(meter.largestSamples <= SAMPLE_BUDGET, `${id}: one house took ${meter.largestSamples} terrain samples`);
    mostHouseSamples = Math.max(mostHouseSamples, meter.largestSamples);
    const merged = meshesOf(housesOf(id)).reduce((sum, mesh) => sum + mesh.geometry.getAttribute('position').count, 0);
    // built once, merged once, the walls interleaved once more: the metered work covers every vertex at least twice
    assert.ok(total >= 2 * merged, `${id}: only ${total} of the vertices metered (built + merged)`);
    assert.ok(meshSteps >= Math.floor((2 * merged) / (VERTEX_BUDGET + 4096)), `${id}: ${meshSteps} mesh steps for ${merged} vertices`);
  }
  console.log(`building steps: ${steps}, most ${mostUnits} vertices, most ${mostSamples} samples (one house ${mostHouseSamples}), most ${mostDatum} datum tests; plan steps median ${planTimes.sort((a, b) => a - b)[planTimes.length >> 1].toFixed(2)} ms, p95 ${planTimes[Math.floor(planTimes.length * 0.95)].toFixed(2)} ms, slowest ${slowest.plan.toFixed(2)} ms; slowest mesh step ${slowest.meshes.toFixed(2)} ms`);
  assert.equal(BUILDING_BATCH, 150);
});

// #1576 review: the datum search is visible to the step budget -- the meter reports its segment tests on their own line
// (datumTests, spendHouse): the densest tile charges every house on land, a house on piles (whose datum is the deck, not a
// street) charges nothing, and a tile without datum streets charges nothing at all.
test('buildings_datumSearch_isChargedToTheStepBudget', () => {
  const datumSegments = (tile) => datumPiecesOf(tile.data).reduce((sum, pts) => sum + pts.length - 1, 0);
  const built = (tile, buildings) => {
    const meter = { units: 0, largest: 0, samples: 0, largestSamples: 0 };
    buildHouses({ ...tile, data: { ...tile.data, ...(buildings ? { buildings } : {}) } }, stubCache(), { photos, facadeParams, landmarks, meter });
    return meter;
  };
  const dense = [...out.tiles.keys()].reduce((a, b) => (datumSegments(view.tile(b)) > datumSegments(view.tile(a)) ? b : a));
  const meter = built(view.tile(dense));
  assert.ok(meter.largestDatum > 0, `the densest tile ${dense} charges its houses' datum search`);
  assert.ok(meter.datumTests > meter.largestDatum, 'more than the one largest house is charged');
  const piles = view.tile(tileWith((tile) => tile.data.buildings.some((b) => b.id === 611595644)));
  assert.ok(datumSegments(piles) > 0, 'the pile house\'s tile has datum streets');
  assert.equal(built(piles, [piles.data.buildings.find((b) => b.id === 611595644)]).datumTests ?? 0, 0, 'a house on piles searches nothing');
  const stripped = { ...view.tile(dense), data: { ...view.tile(dense).data, roads: view.tile(dense).data.roads.filter((road) => road.bridge || road.layer !== 0) } };
  assert.equal(built(stripped).datumTests ?? 0, 0, 'without datum streets nothing is charged');
});

// ---------------------------------------------------------------- #1551 Task 18: trees and park trees per tile

const tileIds = [...out.tiles.keys()];

test('trees_onlyInsideTileBox_atMost600', () => {
  let total = 0;
  for (const id of tileIds) {
    const tile = view.tile(id);
    const spots = treeSpots(tile);
    assert.ok(spots.length <= 600, `${id}: ${spots.length} trees`);
    assert.equal(TILE_TREE_BUDGET, 600);
    for (const { x, z } of spots) assert.ok(x >= tile.box.x0 && x <= tile.box.x1 && z >= tile.box.z0 && z <= tile.box.z1, `${id}: tree at ${x}, ${z}`);
    total += spots.length;
  }
  assert.ok(total > 0, 'the fixture has forest trees');
});

test('trees_sameSeedSameTrees', () => {
  const id = tileIds.find((key) => treeSpots(view.tile(key)).length > 0);
  assert.deepEqual(treeSpots(view.tile(id)), treeSpots(view.tile(id)));
  const other = tileIds.find((key) => key !== id && treeSpots(view.tile(key)).length > 0);
  if (other) assert.notDeepEqual(treeSpots(view.tile(other)), treeSpots(view.tile(id)));
});

test('parkTrees_perTile_sumIs880', () => {
  const sum = tileIds.reduce((total, id) => total + view.tile(id).data.parkTrees.length, 0);
  assert.equal(sum, 880);
  const drawn = tileIds.reduce((total, id) => total + buildTreesForTile(view.tile(id), view, stubCache(), fakeLib).userData.parkCount, 0);
  assert.equal(drawn, 880);
});

test('buildTile_treesStageAppended', () => {
  assert.equal(DETAIL_STAGES.at(-2), 'trees');
});

test('trees_materialKeysAndTileCell', () => {
  const materials = stubCache();
  const id = tileIds.find((key) => view.tile(key).data.parkTrees.length > 0 && treeSpots(view.tile(key)).length > 0);
  const group = buildTreesForTile(view.tile(id), view, materials, fakeLib);
  // #2847: 'parkTree/leaves' is the fine crowns' leaf material (the trees near the camera)
  assert.deepEqual(materials.keys().sort(), ['parkTree/blob', 'parkTree/crown', 'parkTree/leaves', 'parkTree/trunk', 'tree/foliage', 'tree/trunk']);
  for (const mesh of meshesOf(group)) assert.ok(mesh.geometry.getAttribute('tileCell'), mesh.name);
  const parkGroup = group.children.find((child) => child.name === 'park-trees');
  const [blobs, trunks, crowns] = parkGroup.children;
  group.userData.setRealShadows(true);
  assert.deepEqual([blobs.visible, trunks.castShadow, crowns.castShadow], [false, true, true]);
  group.userData.setRealShadows(false);
  assert.deepEqual([blobs.visible, trunks.castShadow, crowns.castShadow], [true, false, false]);
});

// #1551 Task 25 fix round 3: trees (forest and park) are counted work, one unit per forest tree and three per park tree, and the
// setup (geometries, instanced meshes) fills steps of its own. Real tiles: the densest park, and the Altstetten tiles whose
// tree steps took 70 ms in the GPU browser.
const realTree = (id) => {
  const data = JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/tiles/${id}.json`, import.meta.url)));
  return { id, box: data.box, cell: 0, data: { ...data, forests: data.ground.forests ?? data.forests } };
};
const densestParkTile = () => fs.readdirSync(new URL('../poc/webgpu-zuerich/data/tiles/', import.meta.url))
  .filter((name) => name.endsWith('.json'))
  .map((name) => name.slice(0, -5))
  .reduce((best, id) => (realTree(id).data.parkTrees.length > realTree(best).data.parkTrees.length ? id : best), '10_0');
for (const id of ['14_1', '10_0', densestParkTile()]) {
  test(`trees_${id}_stepsAreBoundedByWork`, () => {
    const tile = realTree(id);
    const steps = treeTileSteps(tile, { heightAt: () => 0 }, stubCache(), fakeLib);
    let count = 0;
    let trees = 0;
    for (let step = null; !step?.done; count++) {
      resetStepTally();
      step = steps.next();
      const units = stepTally.units.tree ?? 0;
      assert.ok(units <= STEP_WORK.tree, `${id} step ${count}: ${units} tree units in one step (a step is ${STEP_WORK.tree}): ${JSON.stringify(stepTally.units)}`);
      trees += units;
    }
    const placed = treeSpots(tile).length + 3 * tile.data.parkTrees.length;
    assert.ok(trees >= placed, `${id}: ${trees} units counted, ${placed} trees to place`);
    assert.ok(count >= placed / STEP_WORK.tree, `${id}: ${count} steps for ${placed} tree units`);
  });
}

// #1786: a forest tree keeps its crown clear of every house: its own tile's and the other tiles' outlines in treeKeepOut.
function wallDistance(x, z, ring) {
  let best = Infinity;
  for (let k = 0; k < ring.length; k++) {
    const [ax, az] = ring[k];
    const [bx, bz] = ring[(k + 1) % ring.length];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}

function assertClear(spots, rings, label) {
  for (const { x, z } of spots) {
    const clearance = forestTreeShape(x, z).radius + TREE_WALL_GAP;
    for (const ring of rings) {
      assert.ok(!pointInRing(x, z, ring), `${label}: tree at ${x.toFixed(1)}, ${z.toFixed(1)} inside a house`);
      assert.ok(wallDistance(x, z, ring) >= clearance, `${label}: tree at ${x.toFixed(1)}, ${z.toFixed(1)} ${wallDistance(x, z, ring).toFixed(1)} m from a wall`);
    }
  }
}

test('trees_keepClearOfOwnAndForeignHouses', () => {
  const house = [[80, 80], [120, 80], [120, 120], [80, 120]];
  const foreign = [[190, -20], [230, -20], [230, 20], [190, 20]];
  const forest = { ring: [[0, 0], [200, 0], [200, 200], [0, 200]] };
  const tile = { id: '7_7', box: { x0: 0, x1: 200, z0: 0, z1: 200 }, data: { forests: [forest], buildings: [{ ring: house }], treeKeepOut: [foreign] } };
  const spots = treeSpots(tile);
  const bare = treeSpots({ ...tile, data: { forests: [forest], buildings: [] } });
  assert.ok(spots.length > 100 && spots.length < bare.length, `${spots.length} trees, ${bare.length} without the houses`);
  assertClear(spots, [house, foreign], 'synthetic');
});

test('trees_widestCrownFitsTheCutReach', () => {
  let widest = 0;
  for (let k = 0; k < 2000; k++) widest = Math.max(widest, forestTreeShape(k * 3.7, k * 1.3).radius);
  assert.ok(widest + TREE_WALL_GAP <= TREE_KEEP_OUT_REACH, `${widest} m crown`);
});

// The tester's house in the forest (Weiherholzstrasse 201, bldg 58743743): a fir stood in its roof.
test('trees_21_7_houseInTheForestHasNoTreeInIt', () => {
  const tile = realTree('21_7');
  const house = tile.data.buildings.find((building) => building.id === 58743743);
  assert.ok(house, 'bldg 58743743 is homed in 21_7');
  assertClear(treeSpots(tile), tile.data.buildings.map((building) => building.ring).concat(tile.data.treeKeepOut ?? []), '21_7');
});

test('disposeTile_freesTreeInstances', () => {
  const id = tileIds.find((key) => view.tile(key).data.parkTrees.length > 0);
  const group = build(id);
  const trees = meshesOf(group).filter((mesh) => mesh.isInstancedMesh && /tree/.test(mesh.name));
  assert.ok(trees.length >= 3);
  disposeTile(group);
  for (const mesh of trees) assert.equal(mesh.disposed, 1, mesh.name);
});

// #1989: a street cutting in a loaded tile -- the terrain loses the corridor between the walls, the road ribbon and its lamps lie
// level on the cutting floor instead of climbing the bank, and the concrete wall stands on the wall line. The cutting is
// synthetic: the first 30 m of a ground road of tile 2_2, with a floor DIG metres under the terrain.
const DIG = 6;
const RIBBON_LIFT = 0.06;   // ROAD_LIFT in zuerich-roads.js

function cuttingAlong(road) {
  const samples = lineSamples(road.pts, 2).slice(0, 16);
  const round2 = (value) => Math.round(value * 100) / 100;
  return { id: `${road.id}:1:0`, road: road.id, hw: Math.max(road.w || 4, 2.5) / 2, side: 1,
    pts: samples.map(({ x, z }) => {
      const top = round2(heightAt(fixtureTerrain, x, z));
      return [round2(x), round2(z), round2(top - DIG), top];
    }) };
}

test('buildTile_streetCutting_laysTheRibbonOnTheFloorAndWallsTheBank', () => {
  const road = view.tile('2_2').data.roads.find((r) => !r.bridge && r.cls === 'residential' && lineSamples(r.pts, 2).length >= 16);
  assert.ok(road, 'tile 2_2 has no long ground road to dig a cutting along');
  const cutting = cuttingAlong(road);
  const cutWorldView = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, cuttings: [cutting] });
  cutWorldView.addTile('2_2', out.tiles.get('2_2'));
  const steps = buildTile(cutWorldView.tile('2_2'), cutWorldView, stubCache(), ['terrain', 'roads', 'cuttings'], fakeLib);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const names = meshesOf(step.value).map((mesh) => mesh.name);
  for (const part of ['cutting-floor', 'cutting-walls']) assert.ok(names.includes(part), `${part} is missing: ${names}`);

  // a ribbon vertex over the corridor lies ROAD_LIFT over the cutting floor, not on the bank
  const ribbon = vertices(meshesOf(step.value).find((mesh) => mesh.name === 'roads'));
  const middle = cutting.pts[8];
  // the ribbon's vertices lie on the carriageway edges, half a width off the centre line the cutting's samples run along
  const onFloor = ribbon.filter(([x, y, z]) => Math.hypot(x - middle[0], z - middle[1]) < cutting.hw + 1
    && Math.abs(y - (middle[2] + RIBBON_LIFT)) < 0.2);
  assert.ok(onFloor.length > 0, `no ribbon vertex on the cutting floor ${middle[2]} near (${middle[0]}, ${middle[1]})`);
});

// #1902 v2: the stripes lie on the road surface the roads stage drew, not on the ground under it. At the Walchebrücke's west
// end (as at the Rudolf-Brun-Brücke, 20.9/-270.8) the deck piece runs over the bank, 1.1 m over the ground 3 m in from its end,
// and the ground street's ribbon is a chord over its edge samples: on the ground the stripes lay under the deck, out of sight.
// Every corner here lies 0.04 m over the highest drawn ribbon triangle under it (one that a street at the crossing reaches).
function drawnTop(mesh, x, z, reach) {
  const p = mesh.geometry.getAttribute('position').array;
  const index = mesh.geometry.index.array;
  let top = null;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
    const d = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / d;
    const l2 = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
    const y = l1 * p[a + 1] + l2 * p[b + 1] + l3 * p[c + 1];
    if (y <= reach && (top === null || y > top)) top = y;
  }
  return top;
}

test('buildTile_crossingAtABridgehead_liesOnTheDrawnDeckNotUnderIt', () => {
  const crossing = [-23.0, -759.4, 166, 7, 0];   // 3 m in from the Walchebrücke's west deck end, tile 1_0
  const crossingView = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, crossings: [crossing] });
  crossingView.addTile('1_0', out.tiles.get('1_0'));
  const steps = buildTile(crossingView.tile('1_0'), crossingView, stubCache(), ['roads', 'markings'], fakeLib);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const meshes = meshesOf(step.value);
  const roads = meshes.find((mesh) => mesh.name === 'roads');
  const stripes = meshes.find((mesh) => mesh.name === 'crossing-stripes');
  assert.ok(stripes, 'no crossing-stripes mesh');
  const reach = crossingView.heightAt(crossing[0], crossing[1]) + RIBBON_LIFT + 1.5;
  for (const [x, y, z] of vertices(stripes)) {
    const top = drawnTop(roads, x, z, reach);
    assert.ok(top !== null, `no ribbon drawn under the corner (${x}, ${z})`);
    assert.ok(Math.abs(y - (top + 0.04)) < 1e-4, `the corner (${x.toFixed(1)}, ${z.toFixed(1)}) lies at ${y.toFixed(3)}, the drawn ribbon at ${top.toFixed(3)}`);
  }
});

// ---------------------------------------------------------------- #1578: the traffic lights stage

// a level stretch of ground road in tile 1_1: the middle of its longest non-bridge segment and the way it runs
function plainRoadSpot() {
  const json = out.tiles.get('1_1').json;
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  let best = null;
  for (const road of data.roads.filter((r) => !r.bridge && r.w >= 5)) {
    for (let k = 1; k < road.pts.length; k++) {
      const [ax, az] = road.pts[k - 1];
      const [bx, bz] = road.pts[k];
      const length = Math.hypot(bx - ax, bz - az);
      if (!best || length > best.length) best = { length, x: (ax + bx) / 2, z: (az + bz) / 2, th: Math.atan2(bz - az, bx - ax), w: road.w };
    }
  }
  return best;
}

test('buildTile_runsTheSignalsStage_andLaysTheStopLineOnTheDrawnRibbon', () => {
  const spot = plainRoadSpot();
  const head = { set: 1, x: spot.x, z: spot.z, th: spot.th + Math.PI, axis: 0, ped: false, deck: false };
  const line = { x: spot.x, z: spot.z, th: spot.th, w: spot.w / 2 };
  const traffic = new Map([['1_1', { discs: [], heads: [head], stopLines: [line] }]]);
  const signalView = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, traffic });
  const files = out.tiles.get('1_1');
  signalView.addTile('1_1', { ...files, json: typeof files.json === 'string' ? files.json : structuredClone(files.json) });   // the stage writes `traffic` into the tile json: not into the shared one
  const steps = buildTile(signalView.tile('1_1'), signalView, stubCache(), ['roads', 'markings', 'signals'], fakeLib);
  const names = [];
  let step = steps.next();
  while (!step.done) {
    if (typeof step.value === 'string') names.push(step.value);
    step = steps.next();
  }
  assert.deepEqual(names, ['roads', 'markings', 'signals']);
  const group = step.value;
  const signals = group.children.find((child) => child.name === 'signals');
  assert.deepEqual(signals.children.map((child) => child.name), ['signal-masts', 'signal-housings', 'signal-lamps', 'signal-stoplines']);
  assert.equal(group.userData.signals.heads.length, 1);
  assert.equal(group.userData.signals.stopLines, 1);
  const roads = meshesOf(group).find((mesh) => mesh.name === 'roads');
  const stop = signals.children.find((child) => child.name === 'signal-stoplines');
  const reach = signalView.heightAt(spot.x, spot.z) + RIBBON_LIFT + 1.5;
  const corners = vertices(stop);
  assert.ok(corners.length >= 4);
  for (const [x, y, z] of corners) {
    const top = drawnTop(roads, x, z, reach);
    assert.ok(top !== null && Math.abs(y - (top + 0.04)) < 1e-4, `the corner (${x.toFixed(1)}, ${z.toFixed(1)}) lies at ${y.toFixed(3)}, the ribbon at ${top?.toFixed(3)}`);
  }
});

test('buildTile_withoutTraffic_hasNoSignalsGroup', () => {
  const group = build('1_1');
  assert.ok(!group.children.some((child) => child.name === 'signals'));
  assert.equal(group.userData.signals, null);
});

// ---------------------------------------------------------------- #1657: the frame boundary's outer skirts
//
// The horizon ring meets the frame's coarse terrain at the frame edge; a grazing view along that edge must not show
// sky between them, so the tiles standing on the boundary hang 25 m skirts on its edges. Everything else -- every
// other skirt, the vertex counts, the fingerprint -- stays exactly as it was.

// The skirt copies' vertex layout withSkirts appends: north (columns), east (rows), south (columns), west (rows);
// side s walks its tops in its own order (perimeterSides), `below` copies each `depth` metres lower.
const skirtAt = (positions, columns, rows, side, j) => {
  const n = columns * rows;
  const starts = { n, e: n + columns, s: n + columns + rows, w: n + 2 * columns + rows };
  return positions[(starts[side] + j) * 3 + 1];
};

test('outerSkirt_frameEdge_is25m', () => {
  const frame = out.index.frame;   // the fixture frame: x and z -1160..1160
  assert.deepEqual(frameEdgeSkirts(tileBox(0, 0, FIXTURE_GRID), frame, COARSE_SKIRT), { n: 25, e: COARSE_SKIRT, s: COARSE_SKIRT, w: 25 });
  assert.deepEqual(frameEdgeSkirts(tileBox(1, 1, FIXTURE_GRID), frame, COARSE_SKIRT),
    { n: COARSE_SKIRT, e: COARSE_SKIRT, s: COARSE_SKIRT, w: COARSE_SKIRT }, 'no frame edge, no deep skirt');

  const coarse = buildCoarseTiles(out.coarse, out.global, out.index, stubCache(), null, fakeLib);
  const positions = coarse.get('0_0').geometry.getAttribute('position').array;
  const columns = 30;
  const at = (v) => positions[v * 3 + 1];
  const near = (got, want, what) => assert.ok(Math.abs(got - want) < 1e-4, `${what}: ${got} vs ${want}`);
  for (let j = 0; j < columns; j++) {
    near(skirtAt(positions, columns, columns, 'n', j), at(j) - 25, `north skirt ${j}`);
    near(skirtAt(positions, columns, columns, 'w', j), at((columns - 1 - j) * columns) - 25, `west skirt ${j}`);
    near(skirtAt(positions, columns, columns, 'e', j), at(j * columns + columns - 1) - COARSE_SKIRT, `east skirt ${j}`);
    near(skirtAt(positions, columns, columns, 's', j), at((columns - 1) * columns + columns - 1 - j) - COARSE_SKIRT, `south skirt ${j}`);
  }
});

test('outerSkirt_innerTile_unchanged', () => {
  const coarse = buildCoarseTiles(out.coarse, out.global, out.index, stubCache(), null, fakeLib);
  const heights = out.coarse.hdr ? out.coarse : parseZth(out.coarse);
  const surface = coarseSurface(heights, tileBox(1, 1, FIXTURE_GRID));
  const plain = withSkirts(surface, surface.columns, surface.rows, COARSE_SKIRT);
  const inner = coarse.get('1_1').geometry;
  assert.deepEqual(Array.from(inner.getAttribute('position').array), Array.from(plain.positions), 'positions byte-equal');
  assert.deepEqual(Array.from(inner.index.array), Array.from(plain.indices), 'indices byte-equal');
});

test('outerSkirt_detailTile_onFrameEdge_is25m', () => {
  const group = build('0_0', stubCache(), ['terrain']);
  const positions = meshesOf(group).find((mesh) => mesh.name === 'terrain').geometry.getAttribute('position').array;
  const columns = 146;
  const rows = 146;
  const at = (v) => positions[v * 3 + 1];
  const skirt = view.tile('0_0').data.skirt;
  assert.ok(skirt < 25, `the fixture tile's own skirt (${skirt}) stays under the frame skirt`);
  const near = (got, want, what) => assert.ok(Math.abs(got - want) < 1e-4, `${what}: ${got} vs ${want}`);
  for (let j = 0; j < rows; j++) {
    near(skirtAt(positions, columns, rows, 'w', j), at((rows - 1 - j) * columns) - 25, `west skirt ${j}`);
    near(skirtAt(positions, columns, rows, 'n', j), at(j) - 25, `north skirt ${j}`);
    near(skirtAt(positions, columns, rows, 'e', j), at(j * columns + columns - 1) - skirt, `east skirt ${j}`);
    near(skirtAt(positions, columns, rows, 's', j), at((rows - 1) * columns + columns - 1 - j) - skirt, `south skirt ${j}`);
  }
});

// #2746: the patrol reads what the roads stage drew: the tile record keeps the ribbon, with the vertex range of every road in it.
test('buildTile_roadsStage_keepsTheDrawnRibbonWithAPartPerRoad', () => {
  const id = '1_0';
  const alone = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID });
  alone.addTile(id, out.tiles.get(id));
  const tile = alone.tile(id);
  const steps = buildTile(tile, alone, stubCache(), ['roads'], fakeLib);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const drawn = vertices(meshesOf(step.value).find((mesh) => mesh.name === 'roads'));
  const { ribbon } = tile;
  assert.ok(ribbon, 'the record has the ribbon');
  assert.equal(ribbon.positions.length, drawn.length * 3);
  drawn.forEach(([x, y, z], v) => assert.ok(Math.abs(ribbon.positions[v * 3 + 1] - y) < 1e-6 && Math.abs(ribbon.positions[v * 3] - x) < 1e-6 && Math.abs(ribbon.positions[v * 3 + 2] - z) < 1e-6, `vertex ${v}`));
  assert.ok(ribbon.parts.length >= 5, `${ribbon.parts.length} parts`);
  let next = 0;
  for (const part of ribbon.parts) {
    assert.equal(part.from, next, 'parts follow one another');
    assert.ok(part.to > part.from && Number.isInteger(part.to - part.from));
    assert.ok(tile.data.roads.some((road) => road.id === part.id), `road ${part.id} is the tile's`);
    next = part.to;
  }
  assert.equal(next, drawn.length, 'the parts cover every vertex');
  assert.ok(ribbon.indices.every((index) => index < drawn.length));
});

// #2780: the solid props a tile's stages report are the very ones they drew -- as many as the posts, masts, trunks and signal masts of
// the meshes, standing where the instances stand, so nothing invisible blocks and nothing drawn is missed.
test('buildTile_props_areTheDrawnPostsMastsTrunksAndSignalMasts', () => {
  const tile = view.tile('2_2');
  const { x0, z0 } = tile.box;
  tile.data.lamps = [[x0 + 50, z0 + 50, 0, 0, 0], [x0 + 80, z0 + 50, 1, 0, 4.5, 0, -4, 1, 6, 0]];   // a post, a hanging lamp with a facade and a mast
  tile.data.streetTrees = [[x0 + 100, z0 + 100, 14, 6, 0], [x0 + 120, z0 + 100, 12, 5, 1]];
  try {
    const group = build('2_2');
    const props = group.userData.props;
    const count = (name) => meshesOf(group).filter((mesh) => mesh.name === name).reduce((sum, mesh) => sum + mesh.count, 0);
    assert.equal(props.filter((p) => p.kind === 'mast').length, 1);
    assert.equal(props.filter((p) => p.kind === 'lamp' || p.kind === 'mast').length, count('lamp-posts'));   // #2845: one mesh for both
    assert.equal(props.filter((p) => p.kind === 'streetTree').length, count('street-tree-trunks'));
    assert.equal(props.filter((p) => p.kind === 'forestTree').length, count('trees-trunks'));
    assert.equal(props.filter((p) => p.kind === 'parkTree').length, count('park-tree-trunks'));
    assert.equal(props.filter((p) => p.kind === 'signalMast' || p.kind === 'pedMast').length, count('signal-masts'));
    assert.ok(props.some((p) => p.kind === 'lamp' && p.x === x0 + 50), 'the post stands where its row says');
    assert.ok(props.every((p) => Number.isFinite(p.x + p.z + p.y0 + p.y1) && p.y1 > p.y0), 'every prop has a place and a height');
  } finally {
    delete tile.data.lamps;
    delete tile.data.streetTrees;
  }
});

test('buildTile_props_registeredWithTheTile_stopTheCarAtAPostAndGoWithTheTile', () => {
  const tile = view.tile('2_2');
  const { x0, z0 } = tile.box;
  tile.data.lamps = [[x0 + 50, z0 + 50, 0, 0, 0]];
  try {
    const group = build('2_2');
    view.setTileProps('2_2', group.userData.props);
    const post = group.userData.props.find((p) => p.kind === 'lamp');
    assert.ok(view.propRingsNear(post.x, post.z, 3, post.y0).some((ring) => ring.prop === post));
    assert.ok(!view.propRingsNear(post.x, post.z, 3, post.y0 + 9).some((ring) => ring.prop === post), 'not for a car on a deck over it');
    view.setTileProps('2_2', []);
    assert.equal(view.propRingsNear(post.x, post.z, 3, post.y0).filter((ring) => ring.prop === post).length, 0);
  } finally {
    delete tile.data.lamps;
    view.setTileProps('2_2', []);
  }
});
