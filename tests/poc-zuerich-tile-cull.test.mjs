// #2845: whole tiles are culled per pass (zuerich-tile-cull.js). three.js is not installed in node: small fakes with real boxes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTileCulling, groupBox } from '../poc/webgpu-zuerich/js/zuerich-tile-cull.js';

class Box3 {
  constructor() { this.min = [Infinity, Infinity]; this.max = [-Infinity, -Infinity]; }
  isEmpty() { return this.max[0] < this.min[0]; }
  union(box) { for (const k of [0, 1]) { this.min[k] = Math.min(this.min[k], box.min[k]); this.max[k] = Math.max(this.max[k], box.max[k]); } return this; }
  expandByScalar(by) { for (const k of [0, 1]) { this.min[k] -= by; this.max[k] += by; } return this; }
}
class Sphere {
  constructor(at = [0, 0], radius = -1) { this.at = at; this.radius = radius; }
  copy(other) { this.at = [...other.at]; this.radius = other.radius; return this; }
  applyMatrix4() { return this; }
  getBoundingBox(box) { box.min = this.at.map((v) => v - this.radius); box.max = this.at.map((v) => v + this.radius); return box; }
}
// a "camera" sees the x range [from, to]: its projection matrix is that range
class Matrix4 { multiplyMatrices(a) { this.range = a; return this; } }
class Frustum {
  setFromProjectionMatrix(matrix) { this.range = matrix.range; }
  intersectsBox(box) { return !box.isEmpty() && box.max[0] >= this.range[0] && box.min[0] <= this.range[1]; }
}
class Group {
  constructor() { this.children = []; this.visible = true; this.isGroup = true; }
  add(...nodes) { this.children.push(...nodes); }
  traverse(fn) { fn(this); for (const child of this.children) child.traverse ? child.traverse(fn) : fn(child); }
  updateMatrixWorld() { this.updates = (this.updates ?? 0) + 1; }
}
const lib = { THREE: { Box3, Sphere, Matrix4, Frustum, Group } };
const mesh = (x, r = 5) => ({ isMesh: true, visible: true, geometry: { boundingSphere: null, computeBoundingSphere() { this.made = (this.made ?? 0) + 1; this.boundingSphere = new Sphere([x, 0], r); } } });
const groupAt = (...xs) => { const group = new Group(); group.add(...xs.map((x) => mesh(x))); return group; };
const view = (from, to) => ({ projectionMatrix: [from, to] });
const cascade = (from, to) => ({ projectionMatrix: [from, to], isOrthographicCamera: true });

test('before_groupOutOfSight_isOffForThePassOnly', () => {
  const culling = createTileCulling(lib);
  const near = groupAt(0, 20);
  const far = groupAt(500);
  culling.add(near);
  culling.add(far);
  culling.before(view(-50, 50));
  assert.deepEqual([near.visible, far.visible], [true, false]);
  culling.after();
  assert.deepEqual([near.visible, far.visible], [true, true]);
});

test('before_groupPartlyInSight_staysOn', () => {
  const culling = createTileCulling(lib);
  const wide = groupAt(-400, 400);   // its two meshes lie left and right of the view: only a box around both can tell
  culling.add(wide);
  culling.before(view(390, 1000));
  assert.equal(wide.visible, true);
});

test('before_shadowPassInsideThePicture_testsAllGroupsAfresh', () => {
  const culling = createTileCulling(lib);
  const behind = groupAt(-100);
  culling.add(behind);
  culling.before(view(0, 500));
  assert.equal(behind.visible, false);
  culling.before(cascade(-200, 200));   // a house behind the camera still throws its shadow into the picture
  assert.equal(behind.visible, true);
  culling.after();
  culling.after();
  assert.equal(behind.visible, true);
});

test('before_groupThatCastsNoShadow_isLeftOutOfTheShadowPass', () => {
  const culling = createTileCulling(lib);
  const coarse = groupAt(0);
  culling.add(coarse, { casts: false });
  culling.before(cascade(-50, 50));
  assert.equal(coarse.visible, false);
  culling.before(view(-50, 50));
  assert.equal(coarse.visible, true);
});

test('before_groupHiddenByThePage_isNotSwitchedOn', () => {
  const culling = createTileCulling(lib);
  const group = groupAt(500);
  group.visible = false;
  culling.add(group);
  culling.before(view(-50, 50));
  culling.after();
  assert.equal(group.visible, false);
});

test('add_matricesAreUpdatedOnce_renewDoesItAgainWithTheNewMeshes', () => {
  const culling = createTileCulling(lib);
  const group = groupAt(0);
  culling.add(group);
  group.updateMatrixWorld();
  group.updateMatrixWorld(true);
  assert.equal(group.updates, 1);
  culling.before(view(480, 600));
  assert.equal(group.visible, false);
  group.add(mesh(500));   // the motorway that came later
  culling.renew(group);
  assert.equal(group.updates, 2);
  culling.before(view(480, 600));
  assert.equal(group.visible, true);
});

test('remove_groupIsLetGoAndVisible', () => {
  const culling = createTileCulling(lib);
  const group = groupAt(500);
  culling.add(group);
  culling.before(view(-50, 50));
  culling.remove(group);
  assert.equal(group.visible, true);
  assert.equal(culling.size, 0);
  assert.equal(Object.hasOwn(group, 'updateMatrixWorld'), false);
  culling.before(view(-50, 50));
  assert.equal(group.visible, true);
});

test('groupBox_usesTheSpheresThreeCullsBy_andSkipsEmptyMeshes', () => {
  const group = groupAt(0);
  const known = mesh(100);
  known.geometry.boundingSphere = new Sphere([100, 0], 1);
  const instanced = { isMesh: true, isInstancedMesh: true, boundingSphere: new Sphere([-50, 0], 10), geometry: {} };
  const empty = mesh(9999, -1);
  group.add(known, instanced, empty);
  const box = groupBox(group, lib);
  assert.deepEqual([box.min[0], box.max[0]], [-62, 103]);   // the spheres and 2 m around them
  assert.equal(known.geometry.made, undefined);
  assert.equal(groupBox(new Group(), lib).isEmpty(), true);
});
