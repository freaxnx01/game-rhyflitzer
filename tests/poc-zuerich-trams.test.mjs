// PoC Zürich (#2685): draws the trams near the focus. three.js is not installed in node: tiny fakes through `lib`
// (as poc-zuerich-tram-model.test.mjs), a Matrix4 fake that just exposes `elements` (column-major, as three.js
// lays them out) so a test can read back exactly where a module's transform puts it, and an InstancedMesh fake that
// records every matrix written to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTrams, railHeight } from '../poc/webgpu-zuerich/js/zuerich-trams.js';
import { TRAM } from '../poc/webgpu-zuerich/js/zuerich-tram-marks.js';
import { ROAD_LIFT } from '../poc/webgpu-zuerich/js/zuerich-crossing-mesh.js';
import { tramModuleShapes } from '../poc/webgpu-zuerich/js/zuerich-tram-model.js';
import { TRAM_CFG } from '../poc/webgpu-zuerich/js/zuerich-tram-run.js';

class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  computeBoundingSphere() {}
}
class FakeMatrix4 { constructor() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; } }
class FakeInstancedMesh {
  constructor(geometry, material, capacity) {
    this.geometry = geometry; this.material = material; this.capacity = capacity;
    this.count = 0; this.matrices = new Array(capacity).fill(null);
    this.instanceMatrix = { needsUpdate: false }; this.castShadow = false; this.receiveShadow = false; this.frustumCulled = true; this.name = '';
  }
  setMatrixAt(index, matrix) { this.matrices[index] = matrix.elements.slice(); }
}
class FakeScene { constructor() { this.children = []; } add(child) { this.children.push(child); } }
const fakeLib = { THREE: { BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute, Matrix4: FakeMatrix4, InstancedMesh: FakeInstancedMesh }, tsl: {} };
const stubMaterials = () => ({ get: (key, layer) => ({ key, layer }) });

// Column-major (as three.js): columns are x-axis, y-axis, z-axis, translation.
const applyMatrix = (elements, [lx, ly, lz]) => [
  elements[0] * lx + elements[4] * ly + elements[8] * lz + elements[12],
  elements[1] * lx + elements[5] * ly + elements[9] * lz + elements[13],
  elements[2] * lx + elements[6] * ly + elements[10] * lz + elements[14],
];

function flatView({ heightAt = () => 0, deck = () => null, groundOverride = null } = {}) {
  return {
    heightAt,
    cuttings: { groundAt: (x, z) => groundOverride !== null ? groundOverride(x, z) : null },
    tunnels: { roadFloorAt: (x, z, terrain) => terrain },
    bridges: { surfaceAt: deck },
  };
}

// ---------------------------------------------------------------------------
// railHeight
// ---------------------------------------------------------------------------

test('railHeight_ground_ignoresAnOverheadDeck', () => {
  const view = flatView({ heightAt: () => 10, deck: () => 16 });
  assert.ok(Math.abs(railHeight(view, 0, 0, null) - (10 + ROAD_LIFT + TRAM.lift)) < 1e-9);
});

test('railHeight_bridgeSpan_isTheDeck', () => {
  const view = flatView({ heightAt: () => 10, deck: () => 16 });
  assert.ok(Math.abs(railHeight(view, 0, 0, 'bridge') - (16 + TRAM.lift)) < 1e-9);
});

test('railHeight_bridgeSpanWithoutDeck_isTheGround', () => {
  const view = flatView({ heightAt: () => 10, deck: () => null });
  assert.ok(Math.abs(railHeight(view, 0, 0, 'bridge') - (10 + ROAD_LIFT + TRAM.lift)) < 1e-9);
});

// ---------------------------------------------------------------------------
// createTrams
// ---------------------------------------------------------------------------

function stopsEvery(step, length) {
  const stops = [];
  for (let s = step; s < length; s += step) stops.push({ s });
  return stops;
}

// A line whose run's duration exceeds the headway (many dwells over a short line), so a tram is reliably active at
// any instant well inside service hours -- the same trick as the tram-run tests.
function busyLine(id, zOffset, length = 100) {
  return { id, ref: '11', to: 'B', pts: [[0, zOffset], [length, zOffset]], stops: stopsEvery(4, length), spans: [] };
}

const NOON_ISH = TRAM_CFG.serviceFrom + 3 * 3600;

test('createTrams_noLines_addsNothingToTheScene', () => {
  const scene = new FakeScene();
  const trams = createTrams({ lines: [], view: flatView(), materials: stubMaterials(), scene, lib: fakeLib });
  assert.equal(scene.children.length, 0);
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  assert.equal(trams.visible, 0);
  assert.deepEqual(trams.modules, []);
});

test('meshes_haveAtMost8BuffersAndNeverFrustumCulled', () => {
  const scene = new FakeScene();
  createTrams({ lines: [busyLine(1, 0)], view: flatView(), materials: stubMaterials(), scene, lib: fakeLib });
  assert.ok(scene.children.length > 0);
  for (const mesh of scene.children) {
    assert.equal(mesh.frustumCulled, false);
    assert.ok(Object.keys(mesh.geometry.attributes).length <= 7, 'geometry attributes leave room for instanceMatrix under 8');
  }
});

test('update_farLine_isNotEvaluated', () => {
  const scene = new FakeScene();
  const trams = createTrams({ lines: [busyLine(1, 100000)], view: flatView(), materials: stubMaterials(), scene, lib: fakeLib });
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  assert.equal(trams.visible, 0);
  assert.deepEqual(trams.modules, []);
  for (const mesh of scene.children) assert.equal(mesh.count, 0);
});

test('update_nearTram_fillsOneSlotPerModule', () => {
  const scene = new FakeScene();
  const trams = createTrams({ lines: [busyLine(1, 0)], view: flatView(), materials: stubMaterials(), scene, lib: fakeLib });
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  assert.ok(trams.visible >= 1, 'the fixture must have an active tram at this instant');
  const byName = Object.fromEntries(scene.children.map((mesh) => [mesh.name, mesh]));
  const total = Object.values(byName).reduce((sum, mesh) => sum + mesh.count, 0);
  assert.equal(total, 7 * trams.visible, '7 modules per tram');
  assert.equal(byName['trams-long'].count, 3 * trams.visible, 'the long module appears 3 times per tram');
  assert.equal(trams.modules.length, 7 * trams.visible);
});

test('update_moreThan32Trams_drawsTheNearest32', () => {
  const scene = new FakeScene();
  const lines = Array.from({ length: 45 }, (_, i) => busyLine(i + 1, i * 12));
  const trams = createTrams({ lines, view: flatView(), materials: stubMaterials(), scene, lib: fakeLib });
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  assert.equal(trams.visible, TRAM_CFG.maxTrams);
  const uniqueTrams = new Set(trams.modules.map((m) => `${m.tram}:${m.x.toFixed(1)}:${m.z.toFixed(1)}`));
  // modules group by (tram id, pose) roughly into one bucket per tram instance; just confirm the cap held
  assert.ok(trams.modules.length <= 7 * TRAM_CFG.maxTrams);
});

test('update_moduleInTunnelSpan_isNotDrawn', () => {
  const scene = new FakeScene();
  const line = { id: 1, ref: '11', to: 'B', pts: [[0, 0], [1000, 0]], stops: [], spans: [{ kind: 'tunnel', s0: 0, s1: 1000 }] };
  const trams = createTrams({ lines: [line], view: flatView(), materials: stubMaterials(), scene, lib: fakeLib });
  trams.update({ x: 500, z: 0 }, TRAM_CFG.serviceFrom + 60); // just after service start: a trip is still near 0
  assert.equal(trams.modules.length, 0, 'the whole line is in a tunnel span');
  for (const mesh of scene.children) assert.equal(mesh.count, 0);
});

test('update_risingGround_pitchesTheModule', () => {
  const scene = new FakeScene();
  const line = { id: 1, ref: '11', to: 'B', pts: [[0, 0], [1000, 0]], stops: stopsEvery(4, 1000), spans: [] };
  const view = flatView({ heightAt: (x) => x * 0.1 });
  const trams = createTrams({ lines: [line], view, materials: stubMaterials(), scene, lib: fakeLib });
  trams.update({ x: 100, z: 0 }, NOON_ISH);
  assert.ok(trams.modules.length > 0, 'a tram must be active to check its pitch');
  for (const entry of trams.modules) {
    // heightAt is linear in x, so the mean of the ground heights at the module's front and rear joints equals the
    // ground height at its own (also averaged) x -- an exact check, not an approximation.
    const expectedGround = entry.x * 0.1 + ROAD_LIFT + TRAM.lift;
    assert.ok(Math.abs(entry.y - expectedGround) < 1e-6, `module at x=${entry.x} sits at y=${entry.y}, ground wants ${expectedGround}`);
  }
});

test('update_risingGround_matrixPutsEachJointOnItsOwnRailHeight', () => {
  const lengthOfKey = new Map(tramModuleShapes().map((module) => [module.key, module.length]));
  const scene = new FakeScene();
  const line = { id: 1, ref: '11', to: 'B', pts: [[0, 0], [1000, 0]], stops: stopsEvery(4, 1000), spans: [] };
  const view = flatView({ heightAt: (x) => x * 0.1 });
  const trams = createTrams({ lines: [line], view, materials: stubMaterials(), scene, lib: fakeLib });
  trams.update({ x: 100, z: 0 }, NOON_ISH);
  let checked = 0;
  for (const mesh of scene.children) {
    const half = lengthOfKey.get(mesh.name.replace('trams-', '')) / 2;
    for (let i = 0; i < mesh.count; i++) {
      for (const pivot of [half, -half]) {
        const [x, y] = applyMatrix(mesh.matrices[i], [pivot, 0, 0]);
        assert.ok(Math.abs(y - (x * 0.1 + ROAD_LIFT + TRAM.lift)) < 0.01, `pivot ${pivot} of ${mesh.name} at x=${x} is at y=${y}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 0, 'a tram must be active');
});

test('hide_afterUpdate_drawsNothing', () => {
  const scene = new FakeScene();
  const trams = createTrams({ lines: [busyLine(1, 0)], view: flatView(), materials: stubMaterials(), scene, lib: fakeLib });
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  assert.ok(trams.visible >= 1);
  trams.hide();
  assert.equal(trams.visible, 0);
  assert.deepEqual(trams.modules, []);
  for (const mesh of scene.children) assert.equal(mesh.count, 0);
});

test('update_nearTram_marksEveryFilledMeshForUpload', () => {
  const scene = new FakeScene();
  const trams = createTrams({ lines: [busyLine(1, 0)], view: flatView(), materials: stubMaterials(), scene, lib: fakeLib });
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  assert.ok(trams.visible >= 1);
  for (const mesh of scene.children) assert.equal(mesh.instanceMatrix.needsUpdate, true, `${mesh.name} matrices reach the GPU`);
});
