// PoC Zürich (#1902): the zebra crossings of one tile -- the stripes as one `crossing-stripes` mesh, one quad per
// stripe, on the same ground the road ribbon lies on plus 0.10 m (the ribbon's own 0.06 m lift and 0.04 m over it).
// three.js is not installed in node: tiny fakes through the `lib` argument, and a stub material cache that never
// calls the factories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCrossingIndex } from '../poc/webgpu-zuerich/js/zuerich-crossing-marks.js';
import { crossingTileSteps } from '../poc/webgpu-zuerich/js/zuerich-crossing-mesh.js';

class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  computeVertexNormals() {}
  computeBoundingSphere() {}
}
class FakeMesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; } }
class FakeGroup { constructor() { this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }
const fakeLib = { THREE: { Group: FakeGroup, Mesh: FakeMesh, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute }, tsl: {} };
const stubCache = () => ({ get: (key, layer) => ({ key, layer }) });

const finish = (steps) => {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};

// the stripes sample this: the far corner of a crossing lies 0.01 m higher than the near one
const groundAt = (x, z) => 3 + x * 0.01 + z * 0.001;
const LIFT = 0.1;   // the ribbon's 0.06 m plus the stripes' 0.04 m over it
const BOX = { x0: 0, x1: 20, z0: 0, z1: 20 };
const CROSSING = [10, 5, 0, 7, 0];   // deg 0: along +x, so the six stripes lie at z 2.25 ... 7.75
const build = (index) => finish(crossingTileSteps(index, BOX, groundAt, stubCache(), 7, fakeLib));

const vertices = (mesh) => {
  const array = mesh.geometry.getAttribute('position').array;
  return Array.from({ length: array.length / 3 }, (_, k) => [array[k * 3], array[k * 3 + 1], array[k * 3 + 2]]);
};

test('crossingTileSteps_withoutCrossings_isNull', () => {
  assert.equal(build(createCrossingIndex([[-100, -100, 0, 7, 0]])), null);
  assert.equal(finish(crossingTileSteps(createCrossingIndex(), BOX, groundAt, stubCache(), 7, fakeLib)), null);
});

test('crossingTileSteps_buildsOneStripesMeshOnTheRoadMarkingMaterial', () => {
  const group = build(createCrossingIndex([CROSSING]));
  assert.equal(group.name, 'crossings');
  assert.deepEqual(group.children.map((mesh) => mesh.name), ['crossing-stripes']);
  const mesh = group.children[0];
  assert.deepEqual(mesh.material, { key: 'roadMarking', layer: 'detail' });
  assert.equal(mesh.receiveShadow, true);
  assert.equal(mesh.castShadow, false);
  const cell = mesh.geometry.getAttribute('tileCell');
  assert.equal(cell.count, mesh.geometry.getAttribute('position').count);
  assert.ok(cell.array.every((value) => value === 7));
});

test('crossingTileSteps_oneQuadPerStripe_overTheGroundPlusTheLifts', () => {
  const mesh = build(createCrossingIndex([CROSSING])).children[0];
  const verts = vertices(mesh);
  assert.equal(verts.length, 6 * 4, 'six stripes of one crossing, four corners each');
  assert.equal(mesh.geometry.index.array.length, 6 * 6, 'two triangles per stripe');
  for (const [x, y, z] of verts) {
    assert.ok(Math.abs(y - (groundAt(x, z) + LIFT)) < 1e-6, `a corner at (${x}, ${z}) lies ${y - groundAt(x, z)} m over the ground`);
    assert.ok(x >= 8.5 - 1e-9 && x <= 11.5 + 1e-9, `a corner at x ${x} leaves the 3 m crossing`);
    assert.ok(z >= 5 - 2.75 - 1e-9 && z <= 5 + 2.75 + 1e-9, `a corner at z ${z} leaves the road`);
  }
});

// the stripe quads face up: over a cutting floor the stripes lie level on it, like the ribbon
test('crossingTileSteps_quadsFaceUp', () => {
  const mesh = build(createCrossingIndex([[10, 5, 90, 9, 1]])).children[0];
  const positions = mesh.geometry.getAttribute('position').array;
  const indices = mesh.geometry.index.array;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    const up = (positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a])
      - (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]);
    assert.ok(up > 0, `triangle ${t / 3} faces down`);
  }
});

// the streamer builds a tile in steps bounded by counted work: a tile of many crossings yields between batches
test('crossingTileSteps_manyCrossings_yieldsBetweenBoundedSteps', () => {
  const crossings = Array.from({ length: 500 }, (_, k) => [k * 0.01, k * 0.01, 0, 7, 0]);
  const steps = crossingTileSteps(createCrossingIndex(crossings), BOX, groundAt, stubCache(), 3, fakeLib);
  let yields = 0;
  for (;;) {
    const step = steps.next();
    if (step.done) break;
    yields++;
  }
  assert.ok(yields >= 1, `${yields} yields for 500 crossings`);
  assert.equal(finish(crossingTileSteps(createCrossingIndex([CROSSING]), BOX, groundAt, stubCache(), 3, fakeLib)) && 1, 1);
  const one = crossingTileSteps(createCrossingIndex([CROSSING]), BOX, groundAt, stubCache(), 3, fakeLib);
  let small = 0;
  for (;;) { const step = one.next(); if (step.done) break; small++; }
  assert.equal(small, 0, 'one crossing is one step');
});
