// #1551 Task 14: the far city -- one instanced grey box per building, per tile, from far.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { FIXTURE_GRID, tileCell, parseTileId } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { LANDMARKS } from '../poc/webgpu-zuerich/js/zuerich-jump.js';
import { cutWorld } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { buildFarCity, farBoxArrays, farMatrix, hiddenFarSlots, setFarBoxShown } from '../poc/webgpu-zuerich/js/zuerich-far-city.js';

const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const readJson = (name) => JSON.parse(read(name));
const out = cutWorld({
  world: readJson('world.json'), terrain: parseMmh(read('terrain.mmh')), gwr: readJson('gwr.json'), parks: readJson('parks.json'),
  stations: readJson('stations.json'), districts: readJson('districts.json'), places: [],
  facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))), meta: readJson('meta.json')
}, FIXTURE_GRID, { landmarks: LANDMARKS });
const far = JSON.parse(JSON.stringify(out.far));

class Attribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class Geometry {
  constructor() { this.attributes = {}; this.index = null; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  getAttribute(name) { return this.attributes[name]; }
  setIndex(index) { this.index = index; }
  clone() { const copy = new Geometry(); Object.assign(copy.attributes, this.attributes); copy.index = this.index; return copy; }
}
class InstancedMesh {
  // like three: every instance starts at the identity
  constructor(geometry, material, count) { this.geometry = geometry; this.material = material; this.count = count; this.instanceMatrix = { array: new Float32Array(count * 16).map((_, i) => (i % 16) % 5 === 0 ? 1 : 0) }; this.castShadow = true; }
}
const lib = { THREE: { BufferGeometry: Geometry, BufferAttribute: Attribute, InstancedBufferAttribute: Attribute, InstancedMesh } };
const meshes = buildFarCity(far, FIXTURE_GRID, { grey: true }, lib);

const apply = (m, o, [x, y, z]) => [m[o] * x + m[o + 4] * y + m[o + 8] * z + m[o + 12], m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + m[o + 13], m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + m[o + 14]];

test('farCity_instancePerBox', () => {
  const ids = Object.keys(far).filter((id) => far[id].length > 0);
  assert.ok(ids.length > 0);
  assert.equal(meshes.size, ids.length);
  for (const id of ids) assert.equal(meshes.get(id).count, far[id].length, id);
  const id = ids[0];
  const [cx, cz, w, d, angle, y0, y1] = far[id][0];
  const m = meshes.get(id).instanceMatrix.array;
  const top = apply(m, 0, [0, 1, 0]);
  const bottom = apply(m, 0, [0, 0, 0]);
  assert.ok(Math.abs(top[1] - y1) < 1e-3 && Math.abs(bottom[1] - y0) < 1e-3);
  assert.ok(Math.abs(top[0] - cx) < 1e-3 && Math.abs(top[2] - cz) < 1e-3);
  // the footprint: the unit x edge maps to length w along (cos, sin), the unit z edge to d across it
  const east = apply(m, 0, [0.5, 0, 0]);
  const south = apply(m, 0, [0, 0, 0.5]);
  assert.ok(Math.abs(Math.hypot(east[0] - cx, east[2] - cz) * 2 - w) < 1e-3);
  assert.ok(Math.abs(Math.hypot(south[0] - cx, south[2] - cz) * 2 - d) < 1e-3);
  assert.ok(Math.abs(east[0] - cx - (w / 2) * Math.cos(angle)) < 1e-3 && Math.abs(east[2] - cz - (w / 2) * Math.sin(angle)) < 1e-3);
  assert.deepEqual([...farMatrix(far[id][0])], [...m.slice(0, 16)]);
});

test('farCity_box_topAndFourSides_20vertices', () => {
  const box = farBoxArrays();
  assert.equal(box.position.length / 3, 20);
  assert.equal(box.index.length, 30);
  assert.equal(meshes.values().next().value.geometry.getAttribute('position').count, 20);
});

test('farCity_tileCellPerInstance', () => {
  for (const [id, mesh] of meshes) {
    const { i, j } = parseTileId(id);
    const attribute = mesh.geometry.getAttribute('tileCell');
    assert.equal(attribute.count, far[id].length);
    assert.ok([...attribute.array].every((v) => v === tileCell(i, j, FIXTURE_GRID)), id);
  }
});

test('farCity_noShadow', () => {
  for (const mesh of meshes.values()) assert.equal(mesh.castShadow, false);
});

// #1551 fix round 1: the far box of a building a landmark model stands in for is not drawn (its slot collapses to nothing), and
// comes back when the model does not load.
test('farCity_hiddenSlot_collapsesItsBox_andComesBack', () => {
  const id = Object.keys(far).find((key) => far[key].length > 1);
  const hidden = new Set([`${id} 1`]);
  const built = buildFarCity(far, FIXTURE_GRID, { grey: true }, lib, hidden);
  const m = built.get(id).instanceMatrix.array;
  assert.ok(m.slice(16, 32).every((v) => v === 0), 'the hidden box is collapsed');
  assert.deepEqual([...m.slice(0, 16)], [...farMatrix(far[id][0])], 'its neighbour is drawn');
  setFarBoxShown(built, far, id, 1, true);
  assert.deepEqual([...m.slice(16, 32)], [...farMatrix(far[id][1])]);
  assert.equal(built.get(id).instanceMatrix.needsUpdate, true);
  setFarBoxShown(built, far, id, 1, false);
  assert.ok(m.slice(16, 32).every((v) => v === 0));
});

test('hiddenFarSlots_skipsMissingLandmarks', () => {
  const slots = { a: [['1_1', 3]], b: [['2_0', 0], ['2_0', 5]] };
  assert.deepEqual([...hiddenFarSlots(slots, new Set())].sort(), ['1_1 3', '2_0 0', '2_0 5']);
  assert.deepEqual([...hiddenFarSlots(slots, new Set(['b']))], ['1_1 3']);
});
