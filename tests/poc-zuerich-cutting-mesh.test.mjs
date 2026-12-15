// PoC Zürich (#1989): the meshes of the street cuttings -- the paved corridor floor on the road surface material and
// the concrete retaining walls with their coping, built per tile from the cutting index (zuerich-cuttings.js). Straight
// cuttings over flat ground, so every expected number is read off the pts. three.js is not installed in node: tiny fakes
// through the trailing `lib`, and a stub material cache that never calls the factories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCuttingIndex, CUTTING } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { cuttingTileSteps } from '../poc/webgpu-zuerich/js/zuerich-cutting-mesh.js';

// The trench of the cuttings tests: a road along +x from -40 to 40, dug 7 m deep, a wall on each side.
const trenchCuttings = [1, -1].map((side) => ({
  id: `1:${side}:0`, road: 1, hw: 4, side,
  pts: Array.from({ length: 41 }, (_, k) => [-40 + 2 * k, 0, 0, 7])
}));
const trench = createCuttingIndex(trenchCuttings);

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
  rotateX() { return this; }
  addGroup(start, count, materialIndex) { (this.groups ??= []).push({ start, count, materialIndex }); }
  dispose() { this.disposed += 1; }
}
class FakeMesh {
  constructor(geometry, material) { this.geometry = geometry; this.material = material; this.castShadow = false; this.receiveShadow = false; }
}
class FakeGroup { constructor(name) { this.name = name; this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }
const fakeLib = { THREE: { Group: FakeGroup, Mesh: FakeMesh, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute } };

function stubCache() {
  const made = new Map();
  return {
    get(key, layer, make) {
      if (!made.has(key)) made.set(key, { key, layer, make });
      return made.get(key);
    },
    keys: () => [...made.keys()]
  };
}

const finish = (steps) => { for (;;) { const step = steps.next(); if (step.done) return step.value; } };
const HALF = { x0: -48, x1: 0, z0: -20, z1: 20 };
const OTHER = { x0: 0, x1: 48, z0: -20, z1: 20 };

const meshNamed = (group, name) => group.children.find((mesh) => mesh.name === name);
const quadsOf = (mesh) => {
  const out = [];
  for (let t = 0; t < mesh.geometry.index.array.length; t += 6) {
    out.push([0, 1, 2, 5].map((k) => {
      const v = mesh.geometry.index.array[t + k] * 3;
      return [mesh.geometry.attributes.position.array[v], mesh.geometry.attributes.position.array[v + 1], mesh.geometry.attributes.position.array[v + 2]];
    }));
  }
  return out;
};

test('cuttingTileSteps_splitsStepsByMidpoint_betweenAdjacentBoxes', () => {
  const cache = stubCache();
  const A = finish(cuttingTileSteps(trench, HALF, cache, 0, fakeLib));
  const B = finish(cuttingTileSteps(trench, OTHER, cache, 0, fakeLib));
  assert.ok(A && B);
  // 41 samples on each side, so 40 steps: the midpoints -39 .. -1 fall in one box, 1 .. 39 in the other -- 20 steps per
  // side per box, a wall and a coping quad each
  for (const group of [A, B]) {
    const walls = meshNamed(group, 'cutting-walls');
    assert.equal(walls.geometry.index.array.length / 6, 80, `${walls.geometry.index.array.length / 6} quads, expected 80 (20 steps x 2 sides x wall and coping)`);
  }
  const mids = [...quadsOf(meshNamed(A, 'cutting-walls')), ...quadsOf(meshNamed(B, 'cutting-walls'))]
    .map((quad) => Math.round(quad.reduce((sum, [x]) => sum + x, 0) / 4)).sort((a, b) => a - b);
  // every step midpoint drawn exactly once per side: 40 steps, two sides, a wall and a coping quad each
  assert.deepEqual(mids, Array.from({ length: 160 }, (_, k) => -39 + (k % 40) * 2).sort((a, b) => a - b),
    'every step midpoint drawn exactly once per side');
});

// The face normal of a quad's first triangle: cross(Q1 - Q0, Q2 - Q0).
const normalOf = (quad) => {
  const u = [quad[1][0] - quad[0][0], quad[1][1] - quad[0][1], quad[1][2] - quad[0][2]];
  const v = [quad[2][0] - quad[0][0], quad[2][1] - quad[0][1], quad[2][2] - quad[0][2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
};

test('cuttingTileSteps_wallQuads_faceTheRoad_withACopingBehind', () => {
  const group = finish(cuttingTileSteps(trench, { x0: -48, x1: 48, z0: -20, z1: 20 }, stubCache(), 0, fakeLib));
  const walls = meshNamed(group, 'cutting-walls');
  let wall = 0;
  let coping = 0;
  for (const quad of quadsOf(walls)) {
    const zs = quad.map(([, , z]) => z);
    const ys = quad.map(([, y]) => y);
    if (ys.every((y) => Math.abs(y - (7 + CUTTING.coping)) < 1e-6)) {
      coping++;
      // the coping's top face: CUTTING.copingDepth deep behind the wall line, facing up
      assert.ok(quad.every(([, , z]) => Math.abs(Math.abs(z) - 5.5) < 1e-6 || Math.abs(Math.abs(z) - 5.9) < 1e-6), `coping corners at ${zs}`);
      assert.ok(normalOf(quad)[1] > 0, `the coping at ${zs} faces down`);
      continue;
    }
    wall++;
    // the wall quad: two corners on the floor less the skirt, two on the top plus the coping, on its side's wall line
    assert.equal(zs.every((z) => Math.abs(Math.abs(z) - 5.5) < 1e-6), true, `wall corners off the wall line: ${zs}`);
    assert.ok(ys.filter((y) => Math.abs(y + 0.3) < 1e-6).length === 2 && ys.filter((y) => Math.abs(y - (7 + CUTTING.coping)) < 1e-6).length === 2, `wall ys ${ys}`);
    // its normal points to the road: -z for the +z side, +z for the -z side
    const nz = normalOf(quad)[2];
    assert.ok(nz * Math.sign(zs[0]) < 0, `wall at z ${zs[0]} faces away from the road (nz ${nz})`);
  }
  assert.equal(wall, 80, `${wall} wall quads, 2 per step`);
  assert.equal(coping, 80, `${coping} coping quads, 2 per step`);
});

test('cuttingTileSteps_floorQuads_lieOnTheFloorAcrossTheCorridor', () => {
  const group = finish(cuttingTileSteps(trench, { x0: -48, x1: 48, z0: -20, z1: 20 }, stubCache(), 0, fakeLib));
  const floor = meshNamed(group, 'cutting-floor');
  assert.equal(floor.geometry.index.array.length / 6, 80, `${floor.geometry.index.array.length / 6} floor quads, expected 80 (40 steps x 2 sides)`);
  for (const quad of quadsOf(floor)) {
    for (const [, y] of quad) assert.ok(Math.abs(y) < 1e-6, `floor vertex at y ${y}`);
    const zs = quad.map(([, , z]) => z);
    assert.ok(quad.every(([, , z]) => Math.abs(z) >= 4 - 1e-6 && Math.abs(z) <= 5.5 + 1e-6), `floor corners at ${zs} lie outside the corridor band`);
    assert.ok(normalOf(quad)[1] > 0, `the floor quad at (${quad[0]}) faces down`);
  }
});

test('cuttingTileSteps_materialsAndShadows', () => {
  const cache = stubCache();
  const group = finish(cuttingTileSteps(trench, { x0: -48, x1: 48, z0: -20, z1: 20 }, cache, 7, fakeLib));
  assert.deepEqual(cache.keys().sort(), ['roadSurface', 'tunnel/concrete']);
  assert.equal(meshNamed(group, 'cutting-floor').material.key, 'roadSurface');
  const walls = meshNamed(group, 'cutting-walls');
  assert.equal(walls.material.key, 'tunnel/concrete');
  assert.equal(walls.castShadow, true);
  assert.equal(walls.receiveShadow, true);
  assert.equal(meshNamed(group, 'cutting-floor').receiveShadow, true);
  for (const mesh of group.children) {
    assert.ok(mesh.geometry.getAttribute('tileCell').array.every((v) => v === 7), mesh.name);
  }
});

test('cuttingTileSteps_underMinWall_noWallButTheFloor', () => {
  const low = createCuttingIndex([{
    id: '1:1:0', road: 1, hw: 4, side: 1,
    pts: Array.from({ length: 21 }, (_, k) => [-20 + 2 * k, 0, 0, 0.1])
  }]);
  const group = finish(cuttingTileSteps(low, { x0: -24, x1: 24, z0: -20, z1: 20 }, stubCache(), 0, fakeLib));
  assert.ok(group);
  assert.ok(meshNamed(group, 'cutting-floor'), 'the floor stays');
  assert.equal(meshNamed(group, 'cutting-walls'), undefined, 'a wall under CUTTING.minWall is not drawn');
});

test('cuttingTileSteps_awayFromEveryStep_returnsNull', () => {
  const empty = finish(cuttingTileSteps(trench, { x0: 100, x1: 200, z0: 100, z1: 200 }, stubCache(), 0, fakeLib));
  assert.equal(empty, null);
});