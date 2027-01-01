// #1900 Task 5: the street trees as instanced meshes in a tile's trees stage -- the register rows as
// blobs, trunks and crowns, the park trees deduplicated against them, no real-time shadow by default.
// #2847: the crowns are leaf cards. Broadleaves and conifers share one mesh (the conifers' own mesh,
// `street-tree-cones`, is gone: three draw calls a tile, not four), and a fourth mesh holds the fine
// crowns of the same trees, shown only near the camera (`street-tree-leaves`). three.js is not installed in node: the same tiny fakes
// the tile-mesh tests use, through the trailing `lib`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTreesForTile, streetTreeSteps, TREE_BATCH } from '../poc/webgpu-zuerich/js/zuerich-trees.js';
import { STEP_WORK, stepTally, resetStepTally } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';

const threeWork = { instances: 0 };

class FakeAttribute {
  constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; }
}
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  computeBoundingSphere() { this.boundingSphere = { center: { x: 0, y: 0, z: 0 }, radius: 1 }; }
  translate() { return this; }
  rotateX() { return this; }
  dispose() { this.disposed = (this.disposed ?? 0) + 1; }
}
class FakeSolid extends FakeGeometry {
  constructor() { super(); this.setAttribute('position', new FakeAttribute(new Float32Array(24 * 3), 3)); }
}
class FakeMesh {
  constructor(geometry, material) { this.geometry = geometry; this.material = material; this.visible = true; this.castShadow = false; }
  dispatchEvent(event) { this.events.push(event.type); }
}
class FakeInstanced extends FakeMesh {
  constructor(geometry, material, count) { super(geometry, material); this.count = count; this.isInstancedMesh = true; threeWork.instances += count; }
}
class FakeGroup { constructor() { this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }

const fakeLib = {
  THREE: {
    Group: FakeGroup, Mesh: FakeMesh, InstancedMesh: FakeInstanced, BufferGeometry: FakeGeometry,
    BufferAttribute: FakeAttribute, InstancedBufferAttribute: FakeAttribute,
    CylinderGeometry: FakeSolid, PlaneGeometry: FakeSolid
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

/** Runs a generator to the end, returning its value. */
function finish(steps) {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

// 3 broadleaf (kind 0) and 2 conifer (kind 1) rows, as a TRE1 sidecar holds them
const ROWS = [
  [10, 20, 12, 7, 0], [30, 20, 15, 8, 0], [50, 20, 10, 6, 0],
  [70, 20, 18, 6, 1], [90, 20, 9, 4, 1]
];

test('streetTreeSteps_fourInstancedMeshes_withTheCellsAndMaterials', () => {
  const materials = stubCache();
  const group = finish(streetTreeSteps(ROWS, () => 400, materials, 77, fakeLib));
  assert.equal(group.name, 'street-trees');
  const [blobs, trunks, crowns, leaves] = group.children;
  assert.equal(group.children.length, 4);
  assert.deepEqual([blobs.name, trunks.name, crowns.name, leaves.name],
    ['street-tree-blobs', 'street-tree-trunks', 'street-tree-crowns', 'street-tree-leaves']);
  // #2847: every tree is in the one crown mesh, broadleaf or conifer, and in the fine-crown mesh
  assert.deepEqual([blobs.count, trunks.count, crowns.count, leaves.count], [5, 5, 5, 5]);
  assert.equal(leaves.visible, false, 'the fine crowns wait for showNearCrowns');
  for (const mesh of group.children) {
    const cell = mesh.geometry.getAttribute('tileCell');
    assert.ok(cell, mesh.name);
    assert.ok(cell.array.every((value) => value === 77), mesh.name);
    assert.equal(mesh.material.layer, 'detail', mesh.name);
  }
  // the park trees' own materials, shared; #2847: the fine crowns' leaf material is its own entry, the cone's is gone
  assert.deepEqual([blobs.material.key, trunks.material.key, crowns.material.key, leaves.material.key],
    ['parkTree/blob', 'parkTree/trunk', 'parkTree/crown', 'parkTree/leaves']);
  assert.deepEqual(materials.keys().sort(), ['parkTree/blob', 'parkTree/crown', 'parkTree/leaves', 'parkTree/trunk']);
});

test('streetTreeSteps_noRows_noGroup', () => {
  assert.equal(finish(streetTreeSteps([], () => 400, stubCache(), 77, fakeLib)), null);
});

test('streetTreeSteps_stepsAreBoundedByWork', () => {
  const rows = Array.from({ length: 120 }, (_, k) => [k, -k, 12, 7, k % 2]);
  const steps = streetTreeSteps(rows, () => 0, stubCache(), 77, fakeLib);
  let count = 0;
  let units = 0;
  for (let step = null; !step?.done; count++) {
    resetStepTally();
    step = steps.next();
    const treeUnits = stepTally.units.tree ?? 0;
    assert.ok(treeUnits <= STEP_WORK.tree, `step ${count}: ${treeUnits} tree units (a step is ${STEP_WORK.tree})`);
    units += treeUnits;
  }
  // 3 units a tree (the park-tree cost) plus a full step per setup: geometries and instanced meshes
  assert.ok(units >= 3 * rows.length, `${units} units for ${rows.length} trees`);
  assert.ok(count >= Math.ceil((3 * rows.length) / TREE_BATCH), `${count} steps`);
  assert.equal(TREE_BATCH, STEP_WORK.tree);
});

test('streetTreeSteps_composesTheMatrices', () => {
  const materials = stubCache();
  const group = finish(streetTreeSteps([[10, 20, 12, 7, 0]], (x, z) => 400 + x + z, materials, 77, fakeLib));
  const [blobs, trunks, crowns] = group.children;
  const column = (array, k) => Math.hypot(array[4 * k], array[4 * k + 1], array[4 * k + 2]);
  // trunk: at the ground, as tall as the shape's trunkScale, turned by the height's hash
  const trunk = trunks.instanceMatrix.array;
  assert.ok(Math.abs(trunk[12] - 10) < 1e-3 && Math.abs(trunk[13] - 430) < 1e-3 && Math.abs(trunk[14] - 20) < 1e-3,
    `trunk position ${trunk[12]}, ${trunk[13]}, ${trunk[14]}`);
  assert.ok(Math.abs(column(trunk, 1) - (0.3 * 12 + 0.3 * 0.7 * 12)) < 1e-5, 'sy = trunkScale');   // Float32 rounding
  // broadleaf crown: a unit crown scaled to crownRadius/crownHeight, standing at the crown's foot
  const crown = crowns.instanceMatrix.array;
  assert.ok(Math.abs(crown[12] - 10) < 1e-3 && Math.abs(crown[13] - (430 + 0.3 * 12)) < 1e-3 && Math.abs(crown[14] - 20) < 1e-3,
    `crown position ${crown[12]}, ${crown[13]}, ${crown[14]}`);
  assert.ok(Math.abs(column(crown, 0) - 3.5) < 1e-5, 'crownRadius = crown / 2');
  assert.ok(Math.abs(column(crown, 1) - 0.7 * 12) < 1e-5, 'crownHeight = height - crownBase');
  // blob: on the ground, tilted to the slope, as wide as blobRadius
  const blob = blobs.instanceMatrix.array;
  assert.ok(Math.abs(blob[12] - 10) < 1e-3 && Math.abs(blob[13] - (430 + 0.06)) < 1e-3 && Math.abs(blob[14] - 20) < 1e-3,
    `blob position ${blob[12]}, ${blob[13]}, ${blob[14]}`);
  assert.ok(Math.abs(column(blob, 0) - 1.25 * 3.5) < 1e-5, 'blobRadius = 1.25 * crownRadius');
});

// a tile record as the trees stage sees it: rows on data.streetTrees, park trees on data.parkTrees
function tileRecord(streetTrees, parkTrees) {
  return {
    id: '8_5', cell: 77, box: { x0: 0, x1: 500, z0: 0, z1: 500 },
    data: { streetTrees, parkTrees, forests: [] }
  };
}

test('treeTileSteps_drawsTheStreetTrees_andDeduplicatesTheParkTrees', () => {
  const tile = tileRecord(ROWS, [
    { x: 10.5, z: 20.5, osm: true },   // 0.7 m from a drawn register tree: gives way (mapped, 5 m)
    { x: 40, z: 20, osm: true },       // 10 m from the nearest row: stays (mapped, 5 m)
    { x: 62, z: 20 }                   // 8 m from the conifer row: gives way (scattered, 12 m)
  ]);
  const group = buildTreesForTile(tile, { heightAt: () => 400 }, stubCache(), fakeLib);
  assert.equal(group.userData.streetCount, 5);
  assert.equal(group.userData.parkCount, 1, 'the mapped tree 10 m off and only it stays');
  assert.ok(group.children.some((child) => child.name === 'street-trees'));
  assert.ok(group.children.some((child) => child.name === 'park-trees'));
});

test('treeTileSteps_withoutStreetRows_parkCountAsBefore', () => {
  const parkTrees = [{ x: 10.5, z: 20.5, osm: true }, { x: 40, z: 20, osm: true }];
  const group = buildTreesForTile(tileRecord([], parkTrees), { heightAt: () => 400 }, stubCache(), fakeLib);
  assert.equal(group.userData.streetCount, 0);
  assert.equal(group.userData.parkCount, 2);
  assert.ok(!group.children.some((child) => child.name === 'street-trees'));
});

test('treeTileSteps_noRealTimeShadowByDefault_setRealShadowsSwitchesBoth', () => {
  const tile = tileRecord(ROWS, [{ x: 300, z: 300, osm: true }]);
  const group = buildTreesForTile(tile, { heightAt: () => 400 }, stubCache(), fakeLib);
  const street = group.children.find((child) => child.name === 'street-trees');
  const park = group.children.find((child) => child.name === 'park-trees');
  // #2847: the fourth mesh is the fine crowns of the same trees; the coarse crowns cast for them, so it never casts
  const [sBlobs, sTrunks, sCrowns, sLeaves] = street.children;
  const [pBlobs, pTrunks, pCrowns, pLeaves] = park.children;
  assert.deepEqual([sBlobs.visible, sTrunks.castShadow, sCrowns.castShadow, sLeaves.castShadow],
    [true, false, false, false], 'no real-time shadow by default');
  group.userData.setRealShadows(true);
  assert.deepEqual([sBlobs.visible, sTrunks.castShadow, sCrowns.castShadow, sLeaves.castShadow], [false, true, true, false]);
  assert.deepEqual([pBlobs.visible, pTrunks.castShadow, pCrowns.castShadow, pLeaves.castShadow], [false, true, true, false]);
  group.userData.setRealShadows(false);
  assert.deepEqual([sBlobs.visible, sTrunks.castShadow, sCrowns.castShadow, sLeaves.castShadow], [true, false, false, false]);
  assert.deepEqual([pBlobs.visible, pTrunks.castShadow, pCrowns.castShadow, pLeaves.castShadow], [true, false, false, false]);
});
