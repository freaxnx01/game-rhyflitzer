// #1578: the traffic lights of one Zürich PoC tile -- masts, housings with visors, lamps and stop lines.
// three.js is not installed in node: tiny fakes through the `lib` argument and a stub material cache that never calls a factory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signalParts, signalTileSteps, seatDeckHeads, stopLineCorners, lampCount, LAMP_COLOURS, SIGNAL } from '../poc/webgpu-zuerich/js/zuerich-signal-mesh.js';

class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class FakeGeometry {
  constructor(vertices = 24) { this.attributes = { position: new FakeAttribute(new Float32Array(vertices * 3), 3) }; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  translate() { return this; }
  rotateX() { return this; }
}
class FakeMesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; } }
class FakeInstanced extends FakeMesh { constructor(geometry, material, count) { super(geometry, material); this.count = count; } }
class FakeGroup { constructor() { this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }
const fakeLib = {
  THREE: {
    Group: FakeGroup, Mesh: FakeMesh, InstancedMesh: FakeInstanced, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute,
    InstancedBufferAttribute: FakeAttribute, BoxGeometry: FakeGeometry, CylinderGeometry: FakeGeometry
  },
  tsl: {}
};
const stubCache = () => ({ get: (key, layer) => ({ key, layer }) });
const finish = (steps) => {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};

const CAR = { set: 1, x: 10, z: 20, th: 0, axis: 0, ped: false, deck: false };       // faces east: the traffic drives west
const PED = { set: 1, x: 12, z: 20, th: Math.PI / 2, axis: 0, ped: true, deck: false };
const flat = { groundAt: () => 5, deckAt: () => null, walkLift: () => 0 };
const translation = (item) => item.matrix.slice(12, 15);

test('signalParts_aCarHeadHasAMastAHousingThreeLampsAndThreeVisors', () => {
  const parts = signalParts([CAR], () => 5);
  assert.equal(parts.masts.length, 1);
  assert.equal(parts.housings.length, 1 + 3, 'the housing, then one visor per lamp');
  assert.deepEqual(parts.lamps.map((lamp) => lamp.slot), ['red', 'amber', 'green']);
  assert.equal(lampCount(CAR), 3);
});

test('signalParts_aPedestrianHeadHasRedAndGreenOnly', () => {
  const parts = signalParts([PED], () => 5);
  assert.deepEqual(parts.lamps.map((lamp) => lamp.slot), ['red', 'green']);
  assert.equal(parts.housings.length, 1 + 2);
  assert.equal(lampCount(PED), 2);
});

test('signalParts_mastStandsOnTheBaseAndIsAsTallAsTheKind', () => {
  const [car, ped] = signalParts([CAR, PED], () => 7).masts;
  assert.deepEqual(translation(car), [10, 7, 20]);
  assert.equal(car.matrix[5], SIGNAL.carMast);
  assert.equal(ped.matrix[5], SIGNAL.pedMast);
});

test('signalParts_redIsOnTop_andTheHeadHangsOnTheSideThatFacesTheTraffic', () => {
  const { lamps, masts } = signalParts([CAR], () => 0);
  const [red, amber, green] = lamps.map((lamp) => translation(lamp));
  assert.ok(red[1] > amber[1] && amber[1] > green[1], 'red above amber above green');
  assert.ok(lamps.every((lamp) => translation(lamp)[0] > translation(masts[0])[0]), 'in front of the mast, towards the east');
  assert.ok(red[1] < SIGNAL.carMast + 0.1, 'under the top of the housing');
  assert.ok(Math.abs(red[2] - 20) < 1e-9, 'straight in front of the mast, not beside it');
});

test('signalParts_lampBaseCountsLampsOfEveryHeadBefore', () => {
  const parts = signalParts([CAR, PED, CAR], () => 0);
  assert.deepEqual(Array.from(parts.lampBase), [0, 3, 5]);
  assert.equal(parts.lamps.length, 8);
  assert.deepEqual(parts.lamps.map((lamp) => lamp.head), [0, 0, 0, 1, 1, 2, 2, 2]);
});

test('stopLineCorners_acrossTheRoad_halfADepthAlongIt', () => {
  const corners = stopLineCorners({ x: 0, z: 0, th: 0, w: 4.5 });
  const xs = corners.map(([x]) => x);
  const zs = corners.map(([, z]) => z);
  assert.equal(Math.max(...xs) - Math.min(...xs), SIGNAL.stopLineDepth);
  assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - (4.5 - 2 * SIGNAL.stopLineInset)) < 1e-9);
});

test('signalTileSteps_buildsNamedInstancedMeshes', () => {
  const group = finish(signalTileSteps({ heads: [CAR, PED], stopLines: [{ x: 8, z: 20, th: 0, w: 4.5 }] }, flat, stubCache(), 9, fakeLib));
  assert.equal(group.name, 'signals');
  assert.deepEqual(group.children.map((mesh) => mesh.name), ['signal-masts', 'signal-housings', 'signal-lamps', 'signal-stoplines']);
  const byName = Object.fromEntries(group.children.map((mesh) => [mesh.name, mesh]));
  assert.equal(byName['signal-masts'].count, 2);
  assert.equal(byName['signal-lamps'].count, 5);
  assert.equal(byName['signal-housings'].count, 2 + 5);
  assert.equal(byName['signal-lamps'].instanceColor.array.length, 5 * 3);
  assert.deepEqual(Array.from(byName['signal-lamps'].instanceColor.array.slice(0, 3)), LAMP_COLOURS.off.map(Math.fround));
  assert.equal(byName['signal-stoplines'].material.key, 'stopline');
  assert.deepEqual(group.userData.heads, [CAR, PED]);
  assert.equal(group.userData.lamps, byName['signal-lamps']);
  for (const mesh of group.children) assert.ok(mesh.geometry.getAttribute('tileCell').array.every((value) => value === 9));
});

test('signalTileSteps_emptyBucket_isNull', () => {
  assert.equal(finish(signalTileSteps({ heads: [], stopLines: [] }, flat, stubCache(), 9, fakeLib)), null);
  assert.equal(finish(signalTileSteps(undefined, flat, stubCache(), 9, fakeLib)), null);
});

test('signalTileSteps_stopLinesLieOnTheGroundPlusTheLifts', () => {
  const group = finish(signalTileSteps({ heads: [], stopLines: [{ x: 8, z: 20, th: 0, w: 4.5 }] }, flat, stubCache(), 9, fakeLib));
  const [mesh] = group.children;
  assert.equal(mesh.name, 'signal-stoplines');
  const positions = mesh.geometry.getAttribute('position').array;
  for (let k = 1; k < positions.length; k += 3) assert.ok(Math.abs(positions[k] - (5 + 0.06 + 0.04)) < 1e-6);
});

test('signalParts_onBridgeDeck_usesDeckHeight', () => {
  const ctx = { groundAt: () => 2, deckAt: (x, z, y) => (y === undefined || y > 8 ? 12 : null), walkLift: () => 0 };
  const deckHead = { ...CAR, deck: true };
  const group = finish(signalTileSteps({ heads: [deckHead, CAR], stopLines: [] }, ctx, stubCache(), 1, fakeLib));
  const masts = group.children.find((mesh) => mesh.name === 'signal-masts');
  assert.equal(masts.instanceMatrix.array[13], 12, 'a deck head stands on the deck');
  assert.equal(masts.instanceMatrix.array[16 + 13], 2, 'a ground head under the deck stays on the ground');
});

test('seatDeckHeads_deckArrivesAfterTheBuild_liftsMastHousingAndLampsTogether', () => {
  let deck = null;
  const ctx = { groundAt: () => 2, deckAt: () => deck, walkLift: () => 0 };
  const deckHead = { ...CAR, deck: true };
  const group = finish(signalTileSteps({ heads: [CAR, deckHead], stopLines: [] }, ctx, stubCache(), 1, fakeLib));
  const part = (name) => group.children.find((mesh) => mesh.name === name).instanceMatrix.array;
  const before = { masts: part('signal-masts').slice(), housings: part('signal-housings').slice(), lamps: part('signal-lamps').slice() };
  assert.deepEqual(group.userData.waiting, [1], 'the deck head waits for its deck');
  assert.equal(seatDeckHeads(group.userData), 0, 'no deck yet: nothing moves');
  deck = 12;
  assert.equal(seatDeckHeads(group.userData), 1);
  const up = (name, index) => part(name)[index * 16 + 13] - before[name.replace('signal-', '')][index * 16 + 13];
  assert.ok(Math.abs(up('signal-masts', 1) - 10) < 1e-4, 'the mast moves from the ground (2) to the deck (12)');
  assert.ok(Math.abs(up('signal-masts', 0)) < 1e-6, 'the other head stays');
  const second = group.userData.housingBase[1];
  assert.ok(Math.abs(up('signal-housings', second) - 10) < 1e-4 && Math.abs(up('signal-housings', second + 3) - 10) < 1e-4, 'housing and its visors move');
  assert.ok(Math.abs(up('signal-lamps', group.userData.lampBase[1] + 2) - 10) < 1e-4, 'lamps move');
  assert.ok(Math.abs(up('signal-housings', 0)) < 1e-6 && Math.abs(up('signal-lamps', 0)) < 1e-6);
  assert.deepEqual(group.userData.waiting, []);
  assert.equal(seatDeckHeads(group.userData), 0, 'seated once only');
});

test('signalParts_onASidewalk_standsOnTheSlab', () => {
  const ctx = { groundAt: () => 2, deckAt: () => null, walkLift: () => 0.18 };
  const group = finish(signalTileSteps({ heads: [CAR], stopLines: [] }, ctx, stubCache(), 1, fakeLib));
  const masts = group.children.find((mesh) => mesh.name === 'signal-masts');
  assert.ok(Math.abs(masts.instanceMatrix.array[13] - 2.18) < 1e-5);
});
