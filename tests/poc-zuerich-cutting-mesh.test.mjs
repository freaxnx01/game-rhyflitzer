// PoC Zürich (#1989): what a street cutting looks like -- the paved floor of the corridor between the carriageway and the wall,
// and the concrete retaining wall with its coping standing on the wall line. three.js is not installed in node: tiny fakes
// through the `lib` argument, and a stub material cache that never calls the factories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUTTING, createCuttingIndex, wallPoint } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { cuttingTileSteps, SKIRT } from '../poc/webgpu-zuerich/js/zuerich-cutting-mesh.js';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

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

// A straight cutting along x at z = 0, floor 5, top 12, side +1 (the wall stands at z = hw + kerb = 5.5).
const CUT = { id: '1:1:0', road: 1, hw: 4, side: 1,
  pts: [[0, 0, 5, 12], [2, 0, 5, 12], [4, 0, 5, 12], [6, 0, 5, 12]] };
const BOX = { x0: -10, x1: 20, z0: -10, z1: 10 };
const index = createCuttingIndex([CUT]);
const build = (box) => finish(cuttingTileSteps(index, box, stubCache(), 7, fakeLib));

const meshOf = (group, name) => group.children.find((mesh) => mesh.name === name);
const triangles = (mesh) => {
  const positions = mesh.geometry.getAttribute('position').array;
  const indices = mesh.geometry.index.array;
  const out = [];
  for (let t = 0; t < indices.length; t += 3) out.push([0, 1, 2].map((k) => [0, 1, 2].map((axis) => positions[indices[t + k] * 3 + axis])));
  return out;
};
// The normal of a triangle, as three computes it from the winding.
function normalOf([a, b, c]) {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

test('cuttingTileSteps_withNoStepInTheBox_isNull', () => {
  assert.equal(build({ x0: 500, x1: 600, z0: 500, z1: 600 }), null);
  assert.equal(finish(cuttingTileSteps(createCuttingIndex(), BOX, stubCache(), 7, fakeLib)), null);
});

test('cuttingTileSteps_buildsAFloorAndAWallOnTheRoadSurfaceAndTheTunnelConcrete', () => {
  const group = build(BOX);
  assert.equal(group.name, 'cuttings');
  assert.deepEqual(group.children.map((mesh) => mesh.name), ['cutting-floor', 'cutting-walls']);
  assert.deepEqual(meshOf(group, 'cutting-floor').material, { key: 'roadSurface', layer: 'detail' });
  assert.deepEqual(meshOf(group, 'cutting-walls').material, { key: 'tunnel/concrete', layer: 'detail' });
  assert.equal(meshOf(group, 'cutting-walls').castShadow, true);
  assert.equal(meshOf(group, 'cutting-walls').receiveShadow, true);
  for (const mesh of group.children) {
    const cell = mesh.geometry.getAttribute('tileCell');
    assert.equal(cell.count, mesh.geometry.getAttribute('position').count, mesh.name);
    assert.ok(cell.array.every((value) => value === 7), mesh.name);
  }
});

test('cuttingTileSteps_floor_pavesTheCorridorAtTheStepsFloorFacingUp', () => {
  const floor = triangles(meshOf(build(BOX), 'cutting-floor'));
  assert.equal(floor.length, (CUT.pts.length - 1) * 2);
  for (const triangle of floor) {
    assert.ok(normalOf(triangle)[1] > 0, `a floor triangle faces down: ${JSON.stringify(triangle)}`);
    for (const [, y, z] of triangle) {
      assert.equal(y, 5);
      assert.ok(z >= -CUT.hw - 1e-9 && z <= CUT.hw + CUTTING.kerb + 1e-9, `a floor vertex at z ${z} leaves the corridor`);
    }
  }
});

test('cuttingTileSteps_wall_standsOnTheWallLineFromUnderTheFloorToTheCoping', () => {
  const walls = triangles(meshOf(build(BOX), 'cutting-walls'));
  const steps = CUT.pts.length - 1;
  assert.equal(walls.length, steps * 4, 'one upright quad and one coping face per step');
  const upright = walls.filter((triangle) => Math.abs(normalOf(triangle)[1]) < 1e-9);
  const coping = walls.filter((triangle) => normalOf(triangle)[1] > 0);
  assert.equal(upright.length, steps * 2);
  assert.equal(coping.length, steps * 2);
  for (const triangle of upright) {
    // the wall faces the road: its normal points towards -z, the side the carriageway lies on
    assert.ok(normalOf(triangle)[2] < 0, `a wall quad faces away from the road: ${JSON.stringify(triangle)}`);
    for (const [, y, z] of triangle) {
      assert.ok(Math.abs(z - (CUT.hw + CUTTING.kerb)) < 1e-6, `a wall vertex at z ${z} is off the wall line`);
      assert.ok(Math.abs(y - (5 - SKIRT)) < 1e-6 || Math.abs(y - (12 + CUTTING.coping)) < 1e-6, `a wall vertex at y ${y}`);
    }
  }
  for (const triangle of coping) {
    for (const [, y, z] of triangle) {
      assert.ok(Math.abs(y - (12 + CUTTING.coping)) < 1e-6, `coping at y ${y}`);   // the positions are float32
      assert.ok(z >= CUT.hw + CUTTING.kerb - 1e-6 && z <= CUT.hw + CUTTING.kerb + CUTTING.copingDepth + 1e-6, `coping at z ${z}`);
    }
  }
});

test('cuttingTileSteps_wallUnderMinWall_isNotDrawn', () => {
  const flat = { ...CUT, pts: CUT.pts.map(([x, z, floor]) => [x, z, floor, floor + CUTTING.minWall / 2]) };
  const group = finish(cuttingTileSteps(createCuttingIndex([flat]), BOX, stubCache(), 7, fakeLib));
  assert.deepEqual(group.children.map((mesh) => mesh.name), ['cutting-floor'], 'the corridor is still paved');
});

// #1989: a cutting that crosses a tile edge is drawn by both tiles, each taking the steps whose midpoint falls in its box, so
// every step is drawn exactly once over the two of them.
test('cuttingTileSteps_overATileEdge_drawsEveryStepExactlyOnce', () => {
  const west = build({ x0: -10, x1: 3, z0: -10, z1: 10 });
  const east = build({ x0: 3, x1: 20, z0: -10, z1: 10 });
  const quadsOf = (group) => (group ? triangles(meshOf(group, 'cutting-floor')).length / 2 : 0);
  assert.equal(quadsOf(west) + quadsOf(east), CUT.pts.length - 1);
  assert.ok(quadsOf(west) > 0 && quadsOf(east) > 0);
});

test('cuttingTileSteps_onTheOtherSide_stillFacesTheRoadAndLooksUp', () => {
  const mirrored = { ...CUT, side: -1 };
  const group = finish(cuttingTileSteps(createCuttingIndex([mirrored]), BOX, stubCache(), 7, fakeLib));
  for (const triangle of triangles(meshOf(group, 'cutting-floor'))) {
    assert.ok(normalOf(triangle)[1] > 0, 'a floor triangle on the -z side faces down');
  }
  for (const triangle of triangles(meshOf(group, 'cutting-walls')).filter((t) => Math.abs(normalOf(t)[1]) < 1e-9)) {
    assert.ok(normalOf(triangle)[2] > 0, 'a wall quad on the -z side faces away from the road');
    for (const [, , z] of triangle) assert.ok(Math.abs(z + CUT.hw + CUTTING.kerb) < 1e-6, `a wall vertex at z ${z}`);
  }
});

test('wallPoint_isTheFootOfTheDrawnWall', () => {
  assert.deepEqual(wallPoint(CUT, 0), [0, CUT.hw + CUTTING.kerb]);
  assert.deepEqual(wallPoint(CUT, 3), [6, CUT.hw + CUTTING.kerb]);
});

// #2391: the terrain is cut along the same mitred outline the floor is drawn on, so nothing is open at a bend -- and on the inside of
// a bend tighter than the corridor is wide, where a mitred quad would fold over, the floor still faces up.
const inPlan = ([a, b, c], x, z) => {
  const side = (p, q) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
  const turns = [side(a, b), side(b, c), side(c, a)];
  return turns.every((t) => t >= -1e-4) || turns.every((t) => t <= 1e-4);
};
const BENDS = {
  outside: { ...CUT, pts: [[0, 0, 5, 12], [10, 0, 5, 12], [17, -7, 5, 12]] },
  hairpin: { ...CUT, side: -1, pts: [[0, 0, 5, 12], [4, 0, 5, 12], [5, -2, 5, 12], [4, -4, 5, 12], [0, -4, 5, 12]] }
};

for (const [name, cutting] of Object.entries(BENDS)) {
  test(`cuttingTileSteps_atABend_${name}_everyHoleInTheGroundHasAFloorFacingUp`, () => {
    const bent = createCuttingIndex([cutting]);
    const box = { x0: -40, x1: 40, z0: -40, z1: 40 };
    const floor = triangles(meshOf(finish(cuttingTileSteps(bent, box, stubCache(), 7, fakeLib)), 'cutting-floor'));
    for (const triangle of floor) assert.ok(normalOf(triangle)[1] > 0, `a floor triangle faces down: ${JSON.stringify(triangle)}`);
    let holes = 0;
    for (let x = -10; x <= 25; x += 0.25) {
      for (let z = -20; z <= 10; z += 0.25) {
        if (!bent.shapesAt(x, z).some((shape) => pointInRing(x, z, shape.ring))) continue;
        holes++;
        assert.ok(floor.some((triangle) => inPlan(triangle, x, z)), `the ground is open at (${x}, ${z}) and no floor lies there`);
      }
    }
    assert.ok(holes > 100, `${holes} samples in the hole`);
  });
}

test('cuttingTileSteps_atABend_theWallsMeetOnTheMitre', () => {
  const walls = triangles(meshOf(finish(cuttingTileSteps(createCuttingIndex([BENDS.outside]), { x0: -40, x1: 40, z0: -40, z1: 40 }, stubCache(), 7, fakeLib)), 'cutting-walls'));
  const [x, z] = wallPoint(BENDS.outside, 1);
  const steps = [walls.slice(0, 2), walls.slice(4, 6)];
  for (const upright of steps) {
    assert.ok(upright.flat().some((v) => Math.hypot(v[0] - x, v[2] - z) < 1e-3), 'a wall stops short of the joint');
  }
});
