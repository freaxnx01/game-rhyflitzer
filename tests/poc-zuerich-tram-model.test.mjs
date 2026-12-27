// PoC Zürich (#2685): the tram model -- 7 modules of about 43 m, at most 2.45 m wide, under the triangle budget, and
// every number finite. The shapes are pure arrays; three.js is not installed in node, so tramModules gets tiny fakes
// through `lib`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TRAM_MODEL, TRAM_MATERIAL_KEY, tramModuleShapes, tramDisplaySlots, tramDisplayQuad, tramModules, tramLength, tramTriangles
} from '../poc/webgpu-zuerich/js/zuerich-tram-model.js';

class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  computeBoundingSphere() {}
}
const fakeLib = { THREE: { BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute }, tsl: {} };

const modules = tramModuleShapes();
const distinctShapes = [...new Set(modules.map((module) => module.shape))];
const extent = (shape, axis) => {
  let [low, high] = [Infinity, -Infinity];
  for (let k = axis; k < shape.positions.length; k += 3) {
    low = Math.min(low, shape.positions[k]);
    high = Math.max(high, shape.positions[k]);
  }
  return [low, high];
};

test('tramModuleShapes_default_has7ModulesOf42To44Metres', () => {
  assert.equal(modules.length, 7);
  const length = tramLength(modules);
  assert.ok(length >= 42 && length <= 44, `length ${length}`);
  assert.deepEqual(modules.map((module) => module.key), ['headFront', 'long', 'shortPantograph', 'long', 'short', 'long', 'headRear']);
});

test('tramModuleShapes_default_isAtMost2Point45MetresWide', () => {
  for (const shape of distinctShapes) {
    const [low, high] = extent(shape, 2);
    assert.ok(high - low <= 2.45, `width ${high - low}`);
    assert.ok(Math.abs(high + low) < 1e-9, 'the body is centred on the track');
  }
});

test('tramModuleShapes_default_staysUnderTheTriangleBudget', () => {
  const total = tramTriangles(modules) + 2 * tramDisplaySlots().length;   // #2766: a display is one quad
  assert.ok(total < TRAM_MODEL.triangleBudget, `${total} triangles`);
  assert.ok(total > 1500, `${total} triangles: a tram with windows, doors and bogies is not this small`);
});

test('tramModuleShapes_default_hasOnlyFiniteNumbersAndUnitNormals', () => {
  for (const slot of tramDisplaySlots()) assert.ok(slot.matrix.length === 16 && slot.matrix.every(Number.isFinite), 'display slot');
  for (const shape of distinctShapes) {
    for (const name of ['positions', 'normals', 'colours', 'surface']) assert.ok(shape[name].every(Number.isFinite), name);
    const vertices = shape.positions.length / 3;
    assert.equal(shape.normals.length, vertices * 3);
    assert.equal(shape.colours.length, vertices * 3);
    assert.equal(shape.surface.length, vertices * 2);
    assert.ok(shape.indices.every((index) => Number.isInteger(index) && index >= 0 && index < vertices));
    assert.ok(vertices < 65536, 'a 16 bit index holds the module');
    for (let k = 0; k < shape.normals.length; k += 3) {
      assert.ok(Math.abs(Math.hypot(shape.normals[k], shape.normals[k + 1], shape.normals[k + 2]) - 1) < 1e-6);
    }
  }
});

test('tramModuleShapes_default_modulesMeetAtTheirPivots', () => {
  assert.equal(modules[0].pivotFront, null);
  assert.equal(modules[6].pivotRear, null);
  for (let k = 0; k < modules.length - 1; k++) {
    const rearJoint = modules[k].offset - modules[k].pivotRear;
    const frontJoint = modules[k + 1].offset - modules[k + 1].pivotFront;
    assert.ok(Math.abs(rearJoint - frontJoint) < 1e-9, `joint ${k}`);
  }
  for (const module of modules) {
    const [low, high] = extent(module.shape, 0);
    assert.ok(low >= -module.length / 2 - 1e-9 && high <= module.length / 2 + 1e-9, `${module.key} stays inside its length`);
  }
});

test('tramModuleShapes_default_carbodiesRideOnBogiesAndTheLongModulesHang', () => {
  assert.deepEqual(modules.map((module) => module.bogies.length), [1, 0, 1, 0, 1, 0, 1]);
  assert.equal(modules[0].bogies[0], -modules[6].bogies[0]);
});

test('tramModuleShapes_default_standsOnTheRailAndReachesTheWire', () => {
  const lows = distinctShapes.map((shape) => extent(shape, 1)[0]);
  assert.ok(Math.min(...lows) >= 0 && Math.min(...lows) < 0.02, 'the wheels stand on y = 0');
  const pantograph = modules.find((module) => module.key === 'shortPantograph').shape;
  assert.ok(Math.abs(extent(pantograph, 1)[1] - TRAM_MODEL.wireHeight) < 1e-9);
  const others = distinctShapes.filter((shape) => shape !== pantograph).map((shape) => extent(shape, 1)[1]);
  assert.ok(Math.max(...others) <= TRAM_MODEL.kitY + 1e-9);
});

test('tramModuleShapes_wireHeightNull_foldsThePantographTo3Point6Metres', () => {
  const folded = tramModuleShapes({ wireHeight: null }).find((module) => module.key === 'shortPantograph').shape;
  assert.ok(Math.abs(extent(folded, 1)[1] - 3.6) < 1e-9);
});

test('tramModuleShapes_doorSidesBoth_addsTheLeftDoors', () => {
  const both = tramModuleShapes({ doorSides: 'both' });
  assert.ok(tramTriangles(both) > tramTriangles(modules));
  assert.ok(tramTriangles(both) < TRAM_MODEL.triangleBudget);
});

// #2766: the displays are one unit quad laid onto the body per slot (the texture names line and destination, see
// poc-zuerich-tram-display.test.mjs, which also holds the hex colour check the display shapes had here).
const slots = tramDisplaySlots();
// Column-major Matrix4 times the quad's point (u, v, 0).
const onQuad = (matrix, u, v) => [0, 1, 2].map((k) => matrix[k] * u + matrix[4 + k] * v + matrix[12 + k]);
const corners = (slot) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => onQuad(slot.matrix, u, v));
const normalOf = (slot) => slot.matrix.slice(8, 11);
const frontSlot = slots.find((slot) => slot.module === 0 && Math.abs(normalOf(slot)[0]) > 0.5);
const rearSlot = slots.find((slot) => slot.module === 6 && Math.abs(normalOf(slot)[0]) > 0.5);
const sideSlots = slots.filter((slot) => Math.abs(normalOf(slot)[2]) > 0.5);

test('tramDisplaySlots_frontAndRear_sitOnTheirOwnEnds', () => {
  for (const [x] of corners(frontSlot)) assert.ok(x > TRAM_MODEL.head / 2 - 1, 'front display on the front face');
  for (const [x] of corners(rearSlot)) assert.ok(x < -TRAM_MODEL.head / 2 + 1, 'rear display on the tail face');
  assert.ok(normalOf(frontSlot)[0] > 0.9, 'the front display faces forward');
  assert.ok(normalOf(rearSlot)[0] < -0.9, 'the rear display faces backward');
  assert.equal(frontSlot.part, 'full', 'the front names the destination');
  assert.equal(rearSlot.part, 'badge', 'the tail shows the number alone');
});

test('tramDisplaySlots_sides_showNumberAndDestinationOnBothWalls', () => {
  assert.equal(sideSlots.length, 8);
  for (const side of [1, -1]) {
    const wall = sideSlots.filter((slot) => Math.sign(normalOf(slot)[2]) === side);
    assert.deepEqual(wall.map((slot) => slot.module), [0, 2, 4, 6], 'both heads and the two short modules');
  }
  for (const slot of sideSlots) {
    assert.equal(slot.part, 'full');
    for (const [x, y, z] of corners(slot)) {
      assert.ok(Math.abs(z) > TRAM_MODEL.halfWidth && Math.abs(z) < TRAM_MODEL.halfWidth + 0.05, 'just proud of the wall');
      assert.ok(y > 1.9 && y < 2.32, `in the top of the window (${y})`);
      assert.ok(Math.abs(x) < modules[slot.module].length / 2, 'within its module');
    }
  }
});

test('tramDisplaySlots_everyQuad_readsLeftToRightFromOutside', () => {
  for (const slot of slots) {
    const [right, up, normal] = [slot.matrix.slice(0, 3), slot.matrix.slice(4, 7), normalOf(slot)];
    const cross = [right[1] * up[2] - right[2] * up[1], right[2] * up[0] - right[0] * up[2], right[0] * up[1] - right[1] * up[0]];
    assert.ok(cross[0] * normal[0] + cross[1] * normal[1] + cross[2] * normal[2] > 0, 'right x up points out of the display');
    assert.ok(up[1] > 0, 'the text stands upright');
    const centre = onQuad(slot.matrix, 0.5, 0.5);
    assert.ok(centre[0] * normal[0] + centre[2] * normal[2] > 0, 'the display faces away from the body');
    assert.ok(Math.abs(Math.hypot(...normal) - 1) < 1e-9);
  }
});

test('tramDisplaySlots_everyQuad_keepsTheCellsShape', () => {
  const ratio = (slot) => Math.hypot(...slot.matrix.slice(0, 3)) / Math.hypot(...slot.matrix.slice(4, 7));
  for (const slot of slots.filter((s) => s.part === 'full')) assert.ok(Math.abs(ratio(slot) / ratio(frontSlot) - 1) < 0.06, 'sides as the front (which leans back a little)');
  assert.ok(ratio(frontSlot) > 4 && ratio(frontSlot) < 5);
});

test('tramDisplayQuad_fakeLib_isOneUnitQuadWithUv', () => {
  const quad = tramDisplayQuad(fakeLib);
  assert.deepEqual(Object.keys(quad.attributes).sort(), ['normal', 'position', 'uv']);
  assert.equal(quad.attributes.position.count, 4);
  assert.equal(quad.index.count, 6);
});

test('tramModules_fakeLib_sharesOneGeometryPerKeyWith4Buffers', () => {
  const tram = tramModules(fakeLib);
  assert.equal(tram.modules.length, 7);
  assert.equal(new Set(tram.modules.map((module) => module.geometry)).size, 5);
  assert.equal(tram.modules[1].geometry, tram.modules[3].geometry);
  for (const module of tram.modules) {
    assert.equal(module.materialKey, TRAM_MATERIAL_KEY);
    assert.deepEqual(Object.keys(module.geometry.attributes).sort(), ['color', 'normal', 'position', 'surface']);
    assert.equal(module.geometry.index.count % 3, 0);
  }
  assert.equal(tram.triangles, tramTriangles(modules));
});
