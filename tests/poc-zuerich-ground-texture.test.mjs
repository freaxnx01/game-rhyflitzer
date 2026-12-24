// #2445 (part 4/5 of #2439): the tile's ground colour as a texture -- one per loaded tile, swapped per mesh into the
// shared terrain and roadSurface materials, disposed exactly once with the tile. Built on the fixture cut into
// FIXTURE_GRID tiles; three.js is not installed in node, so the textures come from fakes through `lib` and the
// material cache is a stub (the shared materials themselves need three).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { FIXTURE_GRID } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { LANDMARKS } from '../poc/webgpu-zuerich/js/zuerich-jump.js';
import { cutWorld } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { buildTile, disposeTile, DETAIL_STAGES } from '../poc/webgpu-zuerich/js/zuerich-tile-mesh.js';
import { buildPortals } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { lineSamples } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { makeGroundTexture, groundPlaceholder, GROUND_ANISOTROPY } from '../poc/webgpu-zuerich/js/zuerich-ground-texture.js';

const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const readJson = (name) => JSON.parse(read(name));
const fixtureTerrain = parseMmh(read('terrain.mmh'));
const out = cutWorld({
  world: readJson('world.json'), terrain: parseMmh(read('terrain.mmh')), gwr: readJson('gwr.json'),
  parks: readJson('parks.json'), stations: readJson('stations.json'), districts: readJson('districts.json'), places: [],
  facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
  meta: readJson('meta.json'), tunnels: readJson('tunnels.json').tunnels
}, FIXTURE_GRID, { landmarks: LANDMARKS });

// The fixture world, once with the frame's tunnels and portals (the apron and the floor), once with a street cutting.
const plainWorld = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID });
for (const [id, files] of out.tiles) plainWorld.addTile(id, files);
const tunnels = readJson('tunnels.json').tunnels;
const tunnelWorld = createTiledWorld({
  index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, tunnels,
  portals: buildPortals(tunnels, (x, z) => heightAt(fixtureTerrain, x, z))
});
tunnelWorld.addTile('0_2', out.tiles.get('0_2'));
const road = plainWorld.tile('2_2').data.roads.find((r) => !r.bridge && r.cls === 'residential' && lineSamples(r.pts, 2).length >= 16);
const round2 = (value) => Math.round(value * 100) / 100;
const cuttingWorld = createTiledWorld({
  index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID,
  cuttings: [{
    id: `${road.id}:1:0`, road: road.id, hw: Math.max(road.w || 4, 2.5) / 2, side: 1,
    pts: lineSamples(road.pts, 2).slice(0, 16).map(({ x, z }) => {
      const top = round2(heightAt(fixtureTerrain, x, z));
      return [round2(x), round2(z), round2(top - 6), top];
    })
  }]
});
cuttingWorld.addTile('2_2', out.tiles.get('2_2'));

// ------------------------------------------------------------------ the fakes (three is not installed in node)

class FakeTexture {
  constructor(image) {
    this.image = image;
    this.disposed = 0;
    this.needsUpdate = false;
    this.type = 'uint8';                       // three's Texture default (UnsignedByteType)
    this.colorSpace = 'no-color-space';
    this.magFilter = 'linear';                 // three's Texture defaults; DataTexture overrides to Nearest
    this.minFilter = 'linear-mipmap-linear';
  }
  dispose() { this.disposed += 1; }
}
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
    this.geometry = geometry; this.material = material; this.visible = true; this.userData = {}; this.events = [];
  }
  dispatchEvent(event) { this.events.push(event.type); }
}
class FakeInstanced extends FakeMesh {
  constructor(geometry, material, count) {
    super(geometry, material);
    this.count = count; this.isInstancedMesh = true; this.disposed = 0; threeWork.instances += count;
  }
  dispose() { this.disposed += 1; }
}
class FakeGroup {
  constructor() { this.children = []; this.userData = {}; }
  add(...items) { this.children.push(...items); }
}
class FakeMatrix { compose() { return this; } toArray() {} }
class FakeVector { constructor(...v) { this.v = v; } set() { return this; } }
class FakeColor { setRGB(r, g, b) { Object.assign(this, { r, g, b }); return this; } }
class FakeShape {
  constructor() { this.points = []; }
  moveTo(x, y) { this.points.push([x, y]); }
  lineTo(x, y) { this.points.push([x, y]); }
  closePath() {}
}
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
const fakeLib = {
  THREE: {
    Group: FakeGroup, Mesh: FakeMesh, InstancedMesh: FakeInstanced, BufferGeometry: FakeGeometry,
    BufferAttribute: FakeAttribute, InstancedBufferAttribute: FakeAttribute, Matrix4: FakeMatrix,
    Vector3: FakeVector, Vector2: class { constructor(x, y) { this.x = x; this.y = y; } equals(other) { return other.x === this.x && other.y === this.y; } },
    Quaternion: class { setFromAxisAngle() { return this; } }, Color: FakeColor, Shape: FakeShape,
    ShapeGeometry: FakeShapeGeometry, Sphere: FakeVector, DoubleSide: 2,
    ShapeUtils: { triangulateShape: (contour) => contour.slice(2).map((_, k) => [0, k + 1, k + 2]) },
    CylinderGeometry: FakeSolid, ConeGeometry: FakeSolid, PlaneGeometry: FakeSolid, BoxGeometry: FakeSolid,
    InterleavedBuffer: FakeInterleavedBuffer, InterleavedBufferAttribute: FakeInterleavedAttribute,
    Texture: FakeTexture,
    DataTexture: class extends FakeTexture {
      constructor(image, width, height) { super(image); this.width = width; this.height = height; }
    },
    SRGBColorSpace: 'srgb',
    UnsignedByteType: 'uint8',
    LinearFilter: 'linear',
    LinearMipmapLinearFilter: 'linear-mipmap-linear'
  },
  tsl: {}
};

function stubCache() {
  const made = new Map();
  return {
    get(key, layer, make) {
      assert.equal(typeof make, 'function');
      if (!made.has(key)) made.set(key, { key, layer });
      return made.get(key);
    }
  };
}

function meshesOf(object) {
  const own = object.geometry ? [object] : [];
  return [...own, ...(object.children || []).flatMap(meshesOf)];
}

function* build(tile, view) {
  return yield* buildTile(tile, view, stubCache(), DETAIL_STAGES, fakeLib);
}

/** Runs a build generator to its end. */
function runToEnd(steps) {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** A fake bitmap as fetchTile would hand the record. */
function fakeBitmap() {
  return { closed: 0, close() { this.closed += 1; } };
}

/** The tile `id` of `view` with a ground bitmap, as a fetched tile arrives at buildTile. */
const groundTile = (view, id) => ({ ...view.tile(id), ground: fakeBitmap() });

// ------------------------------------------------------------------ the textures themselves

test('makeGroundTexture_srgbUnflippedMipmappedAnisotropic', () => {
  const bitmap = fakeBitmap();
  const texture = makeGroundTexture(bitmap, fakeLib);
  assert.equal(texture.image, bitmap);
  assert.equal(texture.colorSpace, 'srgb');
  assert.equal(texture.flipY, false);
  assert.equal(texture.generateMipmaps, true);
  assert.equal(texture.anisotropy, GROUND_ANISOTROPY);
  assert.equal(GROUND_ANISOTROPY, 4);
  assert.equal(texture.needsUpdate, true, 'the source is set at construction');
});

test('groundPlaceholder_onePixelAlphaZeroSameAsTheMaps', () => {
  const placeholder = groundPlaceholder(fakeLib);
  assert.equal(placeholder.width, 1);
  assert.equal(placeholder.height, 1);
  assert.deepEqual([...placeholder.image], [0, 0, 0, 0], 'transparent black: no weight, no colour');
  const map = makeGroundTexture(fakeBitmap(), fakeLib);
  for (const key of ['colorSpace', 'type', 'magFilter', 'minFilter', 'flipY', 'generateMipmaps']) {
    assert.equal(placeholder[key], map[key], key);
  }
});

// ------------------------------------------------------------------ the assignment at the end of buildTile

// The materials whose meshes take the aerial colour, and the meshes the fixture's tiles draw on them.
const GROUND_MATERIALS = new Set(['terrain', 'roadSurface']);

function splitByGroundMaterial(group) {
  const on = new Map();
  const off = [];
  for (const mesh of meshesOf(group)) {
    if (GROUND_MATERIALS.has(mesh.material.key)) on.set(mesh.name, mesh);
    else off.push(mesh);
  }
  return { on, off };
}

test('buildTile_groundMeshes_takeTheTileTextureOnTheSharedMaterials', () => {
  const tile = groundTile(plainWorld, '1_1');
  const bitmap = tile.ground;
  const group = runToEnd(build(tile, plainWorld));
  const { on, off } = splitByGroundMaterial(group);
  assert.deepEqual([...on.keys()].sort(), ['roads', 'terrain'], 'the terrain and the road ribbon');
  const ground = group.userData.ground;
  assert.ok(ground, 'the tile owns its ground texture');
  assert.equal(ground.bitmap, bitmap, 'the texture holds the fetched bitmap');
  assert.ok(ground.texture instanceof FakeTexture);
  for (const mesh of on.values()) assert.equal(mesh.userData.groundColour, ground.texture, mesh.name);
  // no other mesh takes one: lamps, markings, rail, bridges, trees keep the placeholder's today-look
  assert.ok(off.length > 5, `${off.length} meshes off the ground materials`);
  for (const mesh of off) assert.equal(mesh.userData.groundColour, undefined, mesh.name);
  // the record handed the bitmap over
  assert.equal(tile.ground, null);
});

test('buildTile_tunnelApronAndCuttingFloor_takeItTheTubeFloorDoesNot', () => {
  const apron = runToEnd(build(groundTile(tunnelWorld, '0_2'), tunnelWorld));
  const apronOn = splitByGroundMaterial(apron).on;
  for (const name of ['terrain', 'roads', 'tunnel-apron']) assert.ok(apronOn.has(name), `${name} on the ground materials`);
  const tubeFloor = meshesOf(apron).filter((mesh) => mesh.name === 'tunnel-floor');
  assert.ok(tubeFloor.length > 0, 'the fixture tile draws a tube floor');
  for (const mesh of tubeFloor) assert.equal(mesh.userData.groundColour, undefined,
    'the photo under a tunnel shows the ground above the tube, not its colour');
  assert.ok(splitByGroundMaterial(apron).off.length > 3, 'portals, lights and voids stay off');

  const cut = runToEnd(build(groundTile(cuttingWorld, '2_2'), cuttingWorld));
  const cutOn = splitByGroundMaterial(cut).on;
  assert.ok(cutOn.has('cutting-floor'), 'the cutting floor is a road surface');
  assert.equal(cutOn.get('cutting-floor').userData.groundColour, cut.userData.ground.texture);
  assert.ok(cutOn.has('terrain') && cutOn.has('roads'));
});

test('buildTile_tileWithoutAMap_keepsThePlaceholderLook', () => {
  const tile = { ...plainWorld.tile('1_1'), ground: null };   // the bake left none, or the request failed
  const group = runToEnd(build(tile, plainWorld));
  assert.equal(group.userData.ground, undefined);
  for (const mesh of meshesOf(group)) assert.equal(mesh.userData.groundColour, undefined, mesh.name);
  assert.equal(tile.ground, null);
});

test('disposeTile_freesTheTextureOnceAndClosesTheBitmap', () => {
  const tile = groundTile(plainWorld, '1_1');
  const group = runToEnd(build(tile, plainWorld));
  const { texture, bitmap } = group.userData.ground;
  const referencing = meshesOf(group).filter((mesh) => mesh.userData.groundColour === texture).length;
  assert.ok(referencing > 1, `${referencing} meshes reference the texture; it is still freed once`);
  disposeTile(group);
  assert.equal(texture.disposed, 1, 'the tile\'s own texture; the shared materials stay');
  assert.equal(bitmap.closed, 1, 'the decoded bitmap is released with it');
});

test('disposeTile_groupWithoutAGroundTexture_leavesItAlone', () => {
  const tile = { ...plainWorld.tile('1_1'), ground: null };
  const group = runToEnd(build(tile, plainWorld));
  disposeTile(group);   // must not throw: nothing to free
  assert.equal(group.userData.ground, undefined);
});

// The fixture's own sanity: the ground rings reach past the tile box, where the weights of #2445 Task 2 matter.
test('fixture_groundRings_reachPastTheTileBox', () => {
  const tile = plainWorld.tile('1_1');
  let outside = 0;
  for (const line of [...tile.data.ground.paving || [], ...tile.data.roads.map((r) => r.pts)]) {
    for (const [x, z] of line) {
      if (x < tile.box.x0 || x > tile.box.x1 || z < tile.box.z0 || z > tile.box.z1) outside++;
    }
  }
  assert.ok(outside > 0, `${outside} paving or road points lie outside their tile's box`);
});