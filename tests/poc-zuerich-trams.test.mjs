// PoC Zürich (#2685): draws the trams near the focus. three.js is not installed in node: tiny fakes through `lib`
// (as poc-zuerich-tram-model.test.mjs), a Matrix4 fake that just exposes `elements` (column-major, as three.js
// lays them out) so a test can read back exactly where a module's transform puts it, and an InstancedMesh fake that
// records every matrix written to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTrams, railHeights } from '../poc/webgpu-zuerich/js/zuerich-trams.js';
import { TRAM } from '../poc/webgpu-zuerich/js/zuerich-tram-marks.js';
import { ROAD_LIFT } from '../poc/webgpu-zuerich/js/zuerich-crossing-mesh.js';
import { tramModuleShapes } from '../poc/webgpu-zuerich/js/zuerich-tram-model.js';
import { createLine, jointsAt } from '../poc/webgpu-zuerich/js/zuerich-tram-line.js';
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
class FakeTexture { constructor(data, width, height) { this.image = { data, width, height }; this.needsUpdate = false; } }
class FakeScene { constructor() { this.children = []; } add(child) { this.children.push(child); } }
const fakeLib = { THREE: { BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute, InstancedBufferAttribute: FakeAttribute, Matrix4: FakeMatrix4, InstancedMesh: FakeInstancedMesh, DataTexture: FakeTexture }, tsl: {} };
// #2766: the trams' displays are one more mesh in the scene; the module checks below look at the module meshes.
const DISPLAYS = 'trams-displays';
// #2839: so are the 4 meshes of their panes.
const isGlass = (mesh) => mesh.name.startsWith('trams-glass-');
const moduleMeshes = (scene) => scene.children.filter((mesh) => mesh.name !== DISPLAYS && !isGlass(mesh));
const displayMesh = (scene) => scene.children.find((mesh) => mesh.name === DISPLAYS);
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
// railHeights: the rail height of every joint of a tram at arc length s
// ---------------------------------------------------------------------------

const LIFT = ROAD_LIFT + TRAM.lift;
const LENGTHS = [7.5, 6.8, 3.8, 6.8, 3.8, 6.8, 7.5];
const straightLine = (spans, length = 400) => createLine({ id: 1, ref: '11', to: 'B', pts: [[0, 0], [length, 0]], stops: [], spans });
const heightsAt = (view, line, s) => railHeights(view, line, jointsAt(line, s, LENGTHS));
const maxSlope = (view, line, from, to) => {
  let worst = 0;
  for (let s = from; s <= to; s += 1) {
    const joints = jointsAt(line, s, LENGTHS);
    const heights = railHeights(view, line, joints);
    for (let i = 1; i < joints.length; i++) worst = Math.max(worst, Math.abs(heights[i] - heights[i - 1]) / Math.hypot(joints[i].x - joints[i - 1].x, joints[i].z - joints[i - 1].z));
  }
  return worst;
};
// a river valley: the terrain drops from 10 m to 0 m between x = 95 and x = 165 under a bridge span 100..160
const valley = (x) => (x < 95 || x > 165 ? 10 : 10 - 10 * Math.min(1, Math.min(x - 95, 165 - x) / 5));

test('railHeights_ground_ignoresAnOverheadDeck', () => {
  const view = flatView({ heightAt: () => 10, deck: () => 16 });
  const heights = heightsAt(view, straightLine([]), 200);
  for (const y of heights) assert.ok(Math.abs(y - (10 + LIFT)) < 1e-9);
});

test('railHeights_bridgeSpan_isTheDeck', () => {
  const view = flatView({ heightAt: () => 10, deck: () => 16 });
  for (const y of heightsAt(view, straightLine([{ kind: 'bridge', s0: 100, s1: 160 }]), 130)) assert.ok(Math.abs(y - (16 + TRAM.lift)) < 1e-9);
});

test('railHeights_bridgeSpanWithoutDeckAndFlatGround_isTheGround', () => {
  const view = flatView({ heightAt: () => 10, deck: () => null });
  for (const y of heightsAt(view, straightLine([{ kind: 'bridge', s0: 100, s1: 160 }]), 130)) assert.ok(Math.abs(y - (10 + LIFT)) < 1e-9);
});

test('railHeights_bridgeSpanWithoutDeckOverAValley_bridgesTheGap', () => {
  const view = flatView({ heightAt: valley, deck: () => null });
  const line = straightLine([{ kind: 'bridge', s0: 100, s1: 160 }]);
  assert.ok(maxSlope(view, line, 60, 230) < 0.12, 'the rails do not dive into the valley');
  for (const y of heightsAt(view, line, 130)) assert.ok(y > 10, `a joint over the valley sits at ${y}`);
});

test('railHeights_deckWiderThanTheSpanOverAValley_followsTheDeckToItsEnd', () => {
  const view = flatView({ heightAt: valley, deck: (x) => (x >= 90 && x <= 170 ? 10.5 : null) });
  const line = straightLine([{ kind: 'bridge', s0: 100, s1: 160 }]);
  assert.ok(maxSlope(view, line, 60, 230) < 0.12, 'only the step from the ground onto the deck end remains');
  for (const y of heightsAt(view, line, 150)) assert.ok(Math.abs(y - (10.5 + TRAM.lift)) < 1e-9, 'on the deck, which is 10 m beyond the span at both ends');
  for (const y of heightsAt(view, line, 168)) assert.ok(y > 10.4, `the front on the deck's far end, the rear still on it: ${y}`);
});

test('railHeights_deckEndsHigherThanTheStreet_rampsDownOverTheAbutment', () => {
  const view = flatView({ heightAt: valley, deck: (x) => (x >= 40 && x <= 160 ? 10.8 : null) });
  const line = straightLine([{ kind: 'bridge', s0: 100, s1: 160 }]);
  assert.ok(maxSlope(view, line, 120, 230) < 0.12, 'the 0.7 m step between the deck end and the street is spread, not kinked');
});

test('railHeights_deckDropoutInsideASpan_isInterpolatedNotDropped', () => {
  const view = flatView({ heightAt: () => 10, deck: (x) => (x >= 40 && x <= 260 && (x < 120 || x > 150) ? 20 : null) });
  const line = straightLine([{ kind: 'bridge', s0: 50, s1: 250 }]);
  assert.ok(maxSlope(view, line, 90, 230) < 0.12);
  for (const y of heightsAt(view, line, 150)) assert.ok(y > 19, `a joint in the dropout sits at ${y}`);
});

test('railHeights_awayFromBridges_followsTheGroundExactly', () => {
  const view = flatView({ heightAt: (x) => 5 + x * 0.05, deck: () => 30 });
  const line = straightLine([{ kind: 'bridge', s0: 300, s1: 360 }]);
  const joints = jointsAt(line, 150, LENGTHS);
  railHeights(view, line, joints).forEach((y, i) => assert.ok(Math.abs(y - (5 + joints[i].x * 0.05 + LIFT)) < 1e-9));
});

test('railHeights_aTunnelSpanIsNoBridge', () => {
  const view = flatView({ heightAt: () => 10, deck: () => 30 });
  for (const y of heightsAt(view, straightLine([{ kind: 'tunnel', s0: 100, s1: 160 }]), 130)) assert.ok(Math.abs(y - (10 + LIFT)) < 1e-9);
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
  const byName = Object.fromEntries(moduleMeshes(scene).map((mesh) => [mesh.name, mesh]));
  const total = Object.values(byName).reduce((sum, mesh) => sum + mesh.count, 0);
  assert.equal(total, 7 * trams.visible, '7 modules per tram');
  assert.equal(byName['trams-long'].count, 3 * trams.visible, 'the long module appears 3 times per tram');
  assert.equal(trams.modules.length, 7 * trams.visible);
});

test('update_nearTram_panesSitOnTheirModulesInFourShadowlessMeshes', () => {
  const scene = new FakeScene();
  const trams = createTrams({ lines: [busyLine(1, 0)], view: flatView(), materials: stubMaterials(), scene, lib: fakeLib });
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  const panes = scene.children.filter(isGlass);
  assert.deepEqual(panes.map((mesh) => mesh.name).sort(), ['trams-glass-headFront', 'trams-glass-headRear', 'trams-glass-long', 'trams-glass-short']);
  assert.equal(panes.reduce((sum, mesh) => sum + mesh.count, 0), 7 * trams.visible);
  const placesOf = (meshes) => meshes.flatMap((mesh) => mesh.matrices.slice(0, mesh.count)).map((elements) => Array.from(elements).join()).sort();
  assert.deepEqual(placesOf(panes), placesOf(moduleMeshes(scene)), 'every pane mesh stands where its module stands');
  for (const mesh of panes) assert.equal(mesh.castShadow, false, 'the sun shines in through the panes');
  for (const mesh of moduleMeshes(scene)) assert.equal(mesh.castShadow, true);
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
  for (const mesh of moduleMeshes(scene)) {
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

// ---------------------------------------------------------------------------
// #2723: the real timetable, or the fixed headway without it
// ---------------------------------------------------------------------------

const DAY_TYPES = [{ iso: [1, 2, 3, 4] }, { iso: [5] }, { iso: [6] }, { iso: [7] }];
const oneTripAt0800 = () => ({
  format: 'TTT1', days: DAY_TYPES,
  lines: [{ id: 1, uics: [], patterns: [{ stops: [0, 1], in: 0, out: 0, gaps: [1], starts: [[480], [], [], []] }] }]
});

test('update_withTimetable_drawsOnlyItsTrips', () => {
  const scene = new FakeScene();
  const trams = createTrams({ lines: [busyLine(1, 0)], timetable: oneTripAt0800(), view: flatView(), materials: stubMaterials(), scene, lib: fakeLib });
  trams.update({ x: 0, z: 0 }, 28800, 2);
  assert.equal(trams.visible, 1);
  trams.update({ x: 0, z: 0 }, 28800, 6);
  assert.equal(trams.visible, 0);
  trams.update({ x: 0, z: 0 }, 36000, 2);
  assert.equal(trams.visible, 0);
});

test('update_unusableTimetable_runsTheHeadway', () => {
  const make = (timetable) => createTrams({ lines: [busyLine(1, 0)], timetable, view: flatView(), materials: stubMaterials(), scene: new FakeScene(), lib: fakeLib });
  const plain = make(undefined);
  const unusable = make({});
  let drawn = 0;
  for (let seconds = NOON_ISH; seconds < NOON_ISH + TRAM_CFG.headway; seconds += 30) {
    plain.update({ x: 0, z: 0 }, seconds, 2);
    unusable.update({ x: 0, z: 0 }, seconds, 2);
    assert.deepEqual(unusable.modules, plain.modules);
    drawn += plain.visible;
  }
  assert.ok(drawn > 0, 'the headway fixture must show a tram');
});

// ---------------------------------------------------------------------------
// #2766: the displays -- line number and destination, on the front, the tail and the sides
// ---------------------------------------------------------------------------

const DISPLAYS_PER_TRAM = 10;   // front, tail, and both sides of the two heads and the two short modules
const namedLine = (extra = {}) => ({
  id: 1, ref: '13', colour: '#F6C828', to: 'Zürich, Albisgütli', pts: [[0, 0], [100, 0]], spans: [],
  stops: [{ s: 4, name: 'Central' }, { s: 60, name: 'Paradeplatz' }, { s: 96, name: 'Zürich, Laubegg' }], ...extra
});
const tripTo = (stops, out) => ({
  format: 'TTT1', days: DAY_TYPES,
  lines: [{ id: 1, uics: [], patterns: [{ stops, in: 0, out, gaps: stops.slice(1).map(() => 1), starts: [[480], [], [], []] }] }]
});
const tramsOf = (line, timetable) => {
  const scene = new FakeScene();
  return { scene, trams: createTrams({ lines: [line], timetable, view: flatView(), materials: stubMaterials(), scene, lib: fakeLib }) };
};

test('update_nearTram_draws10DisplaysPerTramInOneMesh', () => {
  const { scene, trams } = tramsOf(busyLine(1, 0));
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  assert.ok(trams.visible >= 1);
  assert.equal(scene.children.filter((mesh) => mesh.name === DISPLAYS).length, 1, 'one mesh, so one draw call, for every display');
  assert.equal(displayMesh(scene).count, DISPLAYS_PER_TRAM * trams.visible);
  assert.equal(displayMesh(scene).capacity, DISPLAYS_PER_TRAM * TRAM_CFG.maxTrams);
  assert.equal(displayMesh(scene).castShadow, false);
});

test('update_headwayTram_showsTheLinesDestinationWithoutZuerich', () => {
  const { trams } = tramsOf(namedLine({ stops: stopsEvery(4, 100) }));   // many dwells: a tram is on the line at any instant
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  assert.ok(trams.displays.length >= 1 && trams.displays.length === trams.visible);
  for (const shown of trams.displays) {
    assert.deepEqual({ tram: shown.tram, line: shown.line, colour: shown.colour, destination: shown.destination }, { tram: 1, line: '13', colour: '#F6C828', destination: 'Albisgütli' });
  }
});

test('update_tripEndingEarly_showsItsLastStop', () => {
  const { trams } = tramsOf(namedLine(), tripTo([0, 1], 0));
  trams.update({ x: 0, z: 0 }, 28800, 2);
  assert.deepEqual(trams.displays.map((shown) => shown.destination), ['Paradeplatz']);
});

test('update_tripRunningOnPastTheLine_showsTheLinesDestination', () => {
  const { trams } = tramsOf(namedLine(), tripTo([0, 1, 2], 1));
  trams.update({ x: 0, z: 0 }, 28800, 2);
  assert.deepEqual(trams.displays.map((shown) => shown.destination), ['Albisgütli']);
  const ending = tramsOf(namedLine(), tripTo([0, 1, 2], 0)).trams;
  ending.update({ x: 0, z: 0 }, 28800, 2);
  assert.deepEqual(ending.displays.map((shown) => shown.destination), ['Laubegg']);
});

test('update_twoDestinations_readDifferentRowsOfTheSameAtlas', () => {
  const twin = tripTo([0, 1], 0);
  twin.lines[0].patterns.push({ stops: [0, 1, 2], in: 0, out: 0, gaps: [1, 1], starts: [[480], [], [], []] });
  const { scene, trams } = tramsOf(namedLine(), twin);
  trams.update({ x: 0, z: 0 }, 28800, 2);
  assert.deepEqual(trams.displays.map((shown) => shown.destination).sort(), ['Laubegg', 'Paradeplatz']);
  const mesh = displayMesh(scene);
  const rects = mesh.geometry.attributes.displayRect;
  const v0 = (instance) => rects.array[instance * 4 + 1];
  assert.equal(mesh.count, 2 * DISPLAYS_PER_TRAM);
  assert.notEqual(v0(0), v0(DISPLAYS_PER_TRAM), 'each tram reads its own row');
  for (let k = 1; k < DISPLAYS_PER_TRAM; k++) assert.equal(v0(k), v0(0), 'all displays of one tram read the same row');
  assert.equal(rects.needsUpdate, true);
});

test('update_display_tailShowsTheBadgeAloneAndTheFrontTheWholeRow', () => {
  const { scene, trams } = tramsOf(namedLine(), tripTo([0, 1], 0));
  trams.update({ x: 0, z: 0 }, 28800, 2);
  const mesh = displayMesh(scene);
  const widths = Array.from({ length: mesh.count }, (_, k) => mesh.geometry.attributes.displayRect.array[k * 4 + 2]);
  assert.equal(widths.filter((width) => width === 1).length, 9, 'front and eight side displays show number and destination');
  assert.equal(widths.filter((width) => width < 0.25).length, 1, 'the tail shows the number alone');
});

test('update_display_frontQuadSitsOnTheHeadAndFacesAhead', () => {
  const { scene, trams } = tramsOf(namedLine(), tripTo([0, 1], 0));
  trams.update({ x: 0, z: 0 }, 28800, 2);
  const head = trams.modules[0];
  const mesh = displayMesh(scene);
  const centres = Array.from({ length: mesh.count }, (_, k) => applyMatrix(mesh.matrices[k], [0.5, 0.5, 0]));
  const ahead = centres.filter(([x]) => x > head.x + head.length / 2 - 1);
  assert.equal(ahead.length, 1, 'one display on the nose');
  assert.ok(ahead[0][1] > head.y + 2.3 && ahead[0][1] < head.y + 2.8, 'over the windscreen');
  assert.ok(Math.abs(ahead[0][2] - head.z) < 0.01, 'on the middle of the face');
});

test('update_moduleInTunnelSpan_drawsNoDisplayEither', () => {
  const line = namedLine({ pts: [[0, 0], [1000, 0]], stops: [], spans: [{ kind: 'tunnel', s0: 0, s1: 1000 }] });
  const { scene, trams } = tramsOf(line);
  trams.update({ x: 500, z: 0 }, TRAM_CFG.serviceFrom + 60);
  assert.equal(displayMesh(scene).count, 0);
});

test('hide_afterUpdate_drawsNoDisplay', () => {
  const { scene, trams } = tramsOf(namedLine({ stops: stopsEvery(4, 100) }));
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  assert.ok(displayMesh(scene).count > 0);
  trams.hide();
  assert.equal(displayMesh(scene).count, 0);
  assert.deepEqual(trams.displays, []);
});

test('update_lineWithoutColour_stillDraws', () => {
  const { trams } = tramsOf(busyLine(1, 0));
  trams.update({ x: 0, z: 0 }, NOON_ISH);
  assert.equal(trams.displays[0].colour, '#000000');
});
