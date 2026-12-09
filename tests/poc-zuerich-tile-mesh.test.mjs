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
import { buildTile, buildCoarseTiles, disposeTile, DETAIL_STAGES } from '../poc/webgpu-zuerich/js/zuerich-tile-mesh.js';
import { buildGlobalWater } from '../poc/webgpu-zuerich/js/zuerich-ground.js';

const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const readJson = (name) => JSON.parse(read(name));
const out = cutWorld({
  world: readJson('world.json'), terrain: parseMmh(read('terrain.mmh')), gwr: readJson('gwr.json'), parks: readJson('parks.json'),
  stations: readJson('stations.json'), districts: readJson('districts.json'), places: [],
  facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
  meta: readJson('meta.json')
}, FIXTURE_GRID, { landmarks: LANDMARKS });

const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID });
for (const [id, files] of out.tiles) view.addTile(id, files);

class FakeAttribute {
  constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; }
}
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; this.disposed = 0; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  computeVertexNormals() {}
  computeBoundingSphere() { this.boundingSphere = { center: { x: 0, y: 0, z: 0 }, radius: 1 }; }
  translate() { return this; }
  dispose() { this.disposed += 1; }
}
class FakeSolid extends FakeGeometry {
  constructor() { super(); this.setAttribute('position', new FakeAttribute(new Float32Array(24 * 3), 3)); }
}
class FakeMesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; this.visible = true; } }
class FakeInstanced extends FakeMesh {
  constructor(geometry, material, count) { super(geometry, material); this.count = count; this.isInstancedMesh = true; this.disposed = 0; }
  dispose() { this.disposed += 1; }
}
class FakeGroup { constructor() { this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }
class FakeMatrix { compose() { return this; } toArray() {} }
class FakeVector { constructor(...v) { this.v = v; } set() { return this; } }
class FakeVector2 {
  constructor(x, y) { this.x = x; this.y = y; }
  equals(other) { return other.x === this.x && other.y === this.y; }
}
class FakeQuaternion { setFromAxisAngle() { return this; } }
// A fan is enough for the counts these tests check; three's earcut does the real triangulation in the browser.
const FakeShapeUtils = { triangulateShape: (contour) => contour.slice(2).map((_, k) => [0, k + 1, k + 2]) };
const fakeLib = {
  THREE: {
    Group: FakeGroup, Mesh: FakeMesh, InstancedMesh: FakeInstanced, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute,
    InstancedBufferAttribute: FakeAttribute, Matrix4: FakeMatrix, Vector3: FakeVector, Vector2: FakeVector2, Quaternion: FakeQuaternion,
    Sphere: FakeVector, DoubleSide: 2, CylinderGeometry: FakeSolid, BoxGeometry: FakeSolid, ShapeUtils: FakeShapeUtils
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
  for (const key of ['terrain', 'roadSurface', 'lamp/globe', 'lamp/post']) assert.ok(materials.keys().includes(key), key);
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
  assert.deepEqual(DETAIL_STAGES, ['terrain', 'roads', 'rail', 'bridges']);
  assert.throws(() => buildTile(view.tile('2_2'), view, stubCache(), ['nope'], fakeLib).next(), /nope/);
});

// The streamer runs build steps for a few milliseconds per frame: no step may take long. Measured on the heaviest fixture tiles
// (the HB rail field, the most buildings, the Limmat bridges) after one warm-up build. Each step is timed in three builds and its
// fastest time counts, so a garbage collection that happens to fall into a step does not fail the test.
test('buildTile_stepsAreShort', () => {
  build('1_1');
  const stepTimes = (id) => {
    const times = [];
    const steps = buildTile(view.tile(id), view, stubCache(), DETAIL_STAGES, fakeLib);
    for (;;) {
      const t0 = performance.now();
      const step = steps.next();
      times.push(performance.now() - t0);
      if (step.done) return times;
    }
  };
  const fastest = [];
  for (const id of ['1_1', '2_1', '2_2', '1_2']) {
    const runs = [stepTimes(id), stepTimes(id), stepTimes(id)];
    fastest.push(...runs[0].map((_, k) => Math.min(...runs.map((run) => run[k]))));
  }
  const max = Math.max(...fastest);
  console.log(`build steps: ${fastest.length}, slowest ${max.toFixed(2)} ms`);
  assert.ok(max < 4, `the slowest build step takes ${max} ms`);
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

test('buildCoarseTiles_count', () => {
  const materials = stubCache();
  const coarse = buildCoarseTiles(out.coarse, out.global, out.index, materials, fakeLib);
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
