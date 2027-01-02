// #2853: the `open-roofs` mesh of one tile -- every roof of the tile in one geometry with one shared material, built in steps.
// three.js is not installed in node: tiny fakes through the `lib` argument, and a stub material cache.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openRoofTileSteps } from '../poc/webgpu-zuerich/js/zuerich-open-roof-mesh.js';
import { openRoofsOfTile } from '../poc/webgpu-zuerich/js/zuerich-open-roof-data.js';
import { KIND } from '../poc/webgpu-zuerich/js/zuerich-open-roofs.js';
import { STEP_WORK } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';

class FakeAttribute {
  constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; }
}
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
}
class FakeMesh {
  constructor(geometry, material) { this.geometry = geometry; this.material = material; }
}
class FakeVector2 {
  constructor(x, y) { this.x = x; this.y = y; }
}
const fakeLib = { THREE: {
  BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute, Mesh: FakeMesh, Vector2: FakeVector2,
  ShapeUtils: { triangulateShape: (contour) => contour.slice(2).map((_, k) => [0, k + 1, k + 2]) }
} };

function stubCache() {
  const made = new Map();
  return { made, get(key, layer) { if (!made.has(key)) made.set(key, { key, layer }); return made.get(key); } };
}

function run(steps) {
  let yields = 0;
  for (;;) {
    const step = steps.next();
    if (step.done) return { value: step.value, yields };
    yields++;
  }
}

const shelter = (x) => ({ id: `w${x}`, k: KIND.stop, h: 3.4, r: [x, 0, x + 8, 0, x + 8, 2, x, 2], p: [x + 1, 1, x + 7, 1] });

test('openRoofTileSteps_noRows_addsNothing', () => {
  assert.equal(run(openRoofTileSteps([], () => 400, stubCache(), 7, fakeLib)).value, null);
  assert.equal(run(openRoofTileSteps(null, () => 400, stubCache(), 7, fakeLib)).value, null);
});

test('openRoofTileSteps_manyRoofs_areOneMeshWithOneSharedMaterial', () => {
  const materials = stubCache();
  const { value } = run(openRoofTileSteps([shelter(0), shelter(20), shelter(40)], () => 400, materials, 7, fakeLib));
  assert.equal(value.mesh.name, 'open-roofs');
  assert.equal(value.mesh.castShadow, true);
  assert.equal(value.mesh.receiveShadow, true);
  assert.deepEqual([...materials.made.keys()], ['openRoof']);
  assert.equal(materials.made.get('openRoof').layer, 'detail');
  const again = run(openRoofTileSteps([shelter(0)], () => 400, materials, 8, fakeLib)).value;
  assert.equal(again.mesh.material, value.mesh.material);
});

test('openRoofTileSteps_theGeometryCarriesPositionColourGlowAndTheTilesCell', () => {
  const { mesh, info } = run(openRoofTileSteps([shelter(0), shelter(20)], () => 400, stubCache(), 7, fakeLib)).value;
  const count = mesh.geometry.getAttribute('position').count;
  assert.equal(info.vertices, count);
  assert.equal(mesh.geometry.getAttribute('color').count, count);
  assert.equal(mesh.geometry.getAttribute('glow').count, count);
  assert.equal(mesh.geometry.getAttribute('normal').count, count);
  assert.ok(mesh.geometry.getAttribute('tileCell').array.every((cell) => cell === 7));
  assert.ok(mesh.geometry.index.array.every((index) => index < count));
  assert.deepEqual(info, { count: 2, posts: 4, vertices: count });
});

test('openRoofTileSteps_thePostsAreTheOnlyObstacles', () => {
  const { props } = run(openRoofTileSteps([shelter(0), shelter(20)], () => 400, stubCache(), 7, fakeLib)).value;
  assert.deepEqual(props.map((prop) => [prop.kind, prop.x, prop.z]), [['roofPost', 1, 1], ['roofPost', 7, 1], ['roofPost', 21, 1], ['roofPost', 27, 1]]);
  for (const prop of props) assert.ok(prop.r < 0.3 && prop.y0 === 400 && prop.y1 > 403);
});

test('openRoofTileSteps_aTileFullOfRoofs_isBuiltInSeveralSteps', () => {
  const rows = Array.from({ length: 400 }, (_, k) => shelter(k * 10));
  const { value, yields } = run(openRoofTileSteps(rows, () => 400, stubCache(), 7, fakeLib));
  assert.ok(value.info.vertices > STEP_WORK.vertex, 'more vertices than one step holds');
  assert.ok(yields >= 2, `${yields} yields`);
});

test('openRoofsOfTile_inNodeThereAreNoRoofs', () => {
  assert.deepEqual(openRoofsOfTile('15_8'), []);
});
