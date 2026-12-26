// PoC Zürich (#2685): the tram model -- 7 modules of about 43 m, at most 2.45 m wide, under the triangle budget, and
// every number finite. The shapes are pure arrays; three.js is not installed in node, so tramModules gets tiny fakes
// through `lib`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TRAM_MODEL, TRAM_MATERIAL_KEY, tramModuleShapes, tramDisplayShapes, tramModules, tramLength, tramTriangles, shapeTriangles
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
  const display = tramDisplayShapes({ line: '11', colour: '#1c9e4a', destination: 'Bahnhof Enge' });
  const total = tramTriangles(modules) + shapeTriangles(display.front) + shapeTriangles(display.rear);
  assert.ok(total < TRAM_MODEL.triangleBudget, `${total} triangles`);
  assert.ok(total > 1500, `${total} triangles: a tram with windows, doors and bogies is not this small`);
});

test('tramModuleShapes_default_hasOnlyFiniteNumbersAndUnitNormals', () => {
  const display = tramDisplayShapes({ line: '4', colour: '#49479d', destination: 'Tiefenbrunnen' });
  for (const shape of [...distinctShapes, display.front, display.rear]) {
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

test('tramDisplayShapes_frontAndRear_sitOnTheirOwnEnds', () => {
  const display = tramDisplayShapes({ line: '11', colour: '#1c9e4a', destination: 'Rehalp' });
  assert.ok(extent(display.front, 0)[0] > TRAM_MODEL.head / 2 - 1, 'front display on the front face');
  assert.ok(extent(display.rear, 0)[1] < -TRAM_MODEL.head / 2 + 1, 'rear display on the tail face');
  assert.ok(shapeTriangles(display.front) > shapeTriangles(display.rear), 'only the front names the destination');
  assert.throws(() => tramDisplayShapes({ line: '11', colour: 'green' }), /hex colour/);
});

test('tramModules_fakeLib_sharesOneGeometryPerKeyWith4Buffers', () => {
  const tram = tramModules(fakeLib, { display: { line: '11', colour: '#1c9e4a', destination: 'Rehalp' } });
  assert.equal(tram.modules.length, 7);
  assert.equal(new Set(tram.modules.map((module) => module.geometry)).size, 5);
  assert.equal(tram.modules[1].geometry, tram.modules[3].geometry);
  for (const module of tram.modules) {
    assert.equal(module.materialKey, TRAM_MATERIAL_KEY);
    assert.deepEqual(Object.keys(module.geometry.attributes).sort(), ['color', 'normal', 'position', 'surface']);
    assert.equal(module.geometry.index.count % 3, 0);
  }
  assert.equal(tram.displays.materialKey, TRAM_MATERIAL_KEY);
  assert.equal(tram.triangles, tramTriangles(modules));
});
