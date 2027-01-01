// #2846: the Zürich PoC's grass -- a tile's green map (where something grows and what), the shade of the trees' blobs,
// the field of cells the blades read, and the numbers of the blades' layers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GREEN_PX, GROWTH, GREEN_SHARE, FIELD, BLADE_SHAPE, FLOWER_HEAD, GRASS_LAYERS,
  steepness, fillRings, greenMap, greenMapSteps, greenAt, shadeMap, shadeAt,
  encodeHeight, decodeHeight, createGrassField, grassLayers, bladeBytes, latticeOffset, grassWanted,
} from '../poc/webgpu-zuerich/js/zuerich-grass.js';

const ASPHALT = 0, SETT = 1, GRASS = 4, SOIL = 5, BUILDING = 255;
const BOX = { x0: 0, z0: 0, x1: 500, z1: 500 };
const PX = 64;
const MATERIAL_PX = 64;

// A 500 m tile on a 4 m height grid: level, but for a bank that climbs 2 m a metre east of x = 400.
function heights(bank = false) {
  const w = 126, h = 126, step = 4;
  const data = new Float32Array(w * h);
  if (bank) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = Math.max(0, i * step - 400) * 2;
  return { hdr: { w, h, step, x0: 0, z0: 0 }, data };
}

function tileOf({ material = new Uint8Array(MATERIAL_PX * MATERIAL_PX).fill(ASPHALT), data = {}, bank = false } = {}) {
  return { box: BOX, heights: heights(bank), material, data };
}

// The material map with the square of texels [from, to) set to `id`.
function withPatch(id, from, to, material = new Uint8Array(MATERIAL_PX * MATERIAL_PX).fill(ASPHALT)) {
  for (let row = from; row < to; row++) for (let column = from; column < to; column++) material[row * MATERIAL_PX + column] = id;
  return material;
}

const square = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]];
const texel = (bytes, column, row) => [bytes[(row * PX + column) * 2] / 255, bytes[(row * PX + column) * 2 + 1] / 255];
const near = (actual, expected, slack, message) => assert.ok(Math.abs(actual - expected) <= slack, `${message ?? ''} ${actual} vs ${expected}`);

test('steepness: level ground is 0, a bank is 1', () => {
  const steep = steepness(heights(true));
  assert.equal(steep[10 * 126 + 10], 0);
  assert.equal(steep[10 * 126 + 110], 1);
});

test('fillRings: paints the texels inside the outline and leaves the hole', () => {
  const painted = new Set();
  fillRings([square(100, 100, 300, 300), square(180, 180, 220, 220)], BOX, PX, (at) => painted.add(at));
  const index = (x, z) => Math.round((z / 500) * (PX - 1)) * PX + Math.round((x / 500) * (PX - 1));
  assert.ok(painted.has(index(150, 150)));
  assert.ok(!painted.has(index(200, 200)), 'the hole');
  assert.ok(!painted.has(index(50, 50)), 'outside');
  assert.ok(!painted.has(index(350, 150)), 'outside, in the same rows');
});

test('greenMap: no material map, no green map', () => {
  assert.equal(greenMap({ ...tileOf(), material: null }, PX), null);
});

test('greenMap: level asphalt stays bare, grass grows, a forest floor grows less', () => {
  const material = withPatch(SOIL, 40, 60, withPatch(GRASS, 8, 28));
  const bytes = greenMap(tileOf({ material }), PX);
  assert.equal(bytes.length, PX * PX * 2);
  assert.equal(texel(bytes, 33, 33)[0], 0);
  near(texel(bytes, 18, 18)[0], GREEN_SHARE.grass, 0.01);
  near(texel(bytes, 18, 18)[1], GROWTH.garden, 0.01);
  near(texel(bytes, 50, 50)[0], GREEN_SHARE.wood, 0.01);
  near(texel(bytes, 50, 50)[1], GROWTH.wood, 0.01);
});

test('greenMap: a bank is green though the photo calls it asphalt; a building on it is not', () => {
  const material = new Uint8Array(MATERIAL_PX * MATERIAL_PX).fill(ASPHALT);
  for (let row = 30; row < 40; row++) for (let column = 54; column < 62; column++) material[row * MATERIAL_PX + column] = BUILDING;
  const bytes = greenMap(tileOf({ material, bank: true }), PX);
  near(texel(bytes, 58, 10)[0], GREEN_SHARE.slope, 0.01);
  near(texel(bytes, 58, 10)[1], GROWTH.bank, 0.01);
  assert.equal(texel(bytes, 58, 35)[0], 0);
  assert.equal(texel(bytes, 20, 10)[0], 0, 'the level part');
});

test('greenMap: the edge between grass and asphalt is soft', () => {
  const bytes = greenMap(tileOf({ material: withPatch(GRASS, 8, 28) }), PX);
  const across = [26, 27, 28, 29].map((column) => texel(bytes, column, 18)[0]);
  assert.ok(across[0] > across[1] && across[1] > across[2] && across[2] >= across[3], String(across));
  assert.ok(across[1] < 1 && across[2] > 0);
});

test('greenMap: a park lawn is mown, a paved park and a square are bare, a meadow is long and green', () => {
  const material = withPatch(GRASS, 0, 32);
  const data = {
    parks: [{ ground: 'grass', ring: square(20, 20, 120, 120) }, { ground: 'paved', ring: square(140, 20, 230, 120) }],
    fields: [{ kind: 'meadow', ring: square(300, 300, 480, 480) }, { kind: 'farmland', ring: square(300, 20, 480, 200) }],
    squares: [{ ring: square(20, 140, 120, 230) }],
  };
  const bytes = greenMap(tileOf({ material, data }), PX);
  const at = (x, z) => texel(bytes, Math.round((x / 500) * (PX - 1)), Math.round((z / 500) * (PX - 1)));
  near(at(70, 70)[0], 1, 0.01);
  near(at(70, 70)[1], GROWTH.lawn, 0.01, 'lawn');
  assert.equal(at(185, 70)[0], 0, 'paved park');
  assert.equal(at(70, 185)[0], 0, 'square');
  near(at(390, 390)[0], GREEN_SHARE.meadow, 0.01);
  near(at(390, 390)[1], GROWTH.meadow, 0.01, 'meadow');
  assert.equal(at(390, 110)[0], 0, 'a field that is no meadow keeps its look');
});

test('greenMap: nothing grows on the rails', () => {
  const material = new Uint8Array(MATERIAL_PX * MATERIAL_PX).fill(GRASS);
  const row = 31, z = (row * 500) / (PX - 1);   // along a row of texels: at this size a texel is wider than the cleared strip
  const data = { rail: { tracks: [{ pts: [[0, z], [500, z]] }] } };
  const bytes = greenMap(tileOf({ material, data }), PX);
  assert.ok(texel(bytes, 30, row)[0] < 0.6, 'thinned to under the share blades stand on');
  near(texel(bytes, 30, 10)[0], 1, 0.01);
});

test('greenMap: sett and paving never turn green, however steep', () => {
  const bytes = greenMap(tileOf({ material: new Uint8Array(MATERIAL_PX * MATERIAL_PX).fill(SETT), bank: true }), PX);
  assert.ok(bytes.filter((value, index) => index % 2 === 0).every((value) => value === 0));
});

test('greenMapSteps: the same bytes in steps as at once, and it does yield', () => {
  const tile = tileOf({ material: withPatch(GRASS, 8, 28), bank: true });
  const steps = greenMapSteps(tile, PX);
  let yields = 0;
  let next = steps.next();
  while (!next.done) { yields++; next = steps.next(); }
  assert.ok(yields >= 4);
  assert.deepEqual(next.value, greenMap(tile, PX));
});

test('greenMap: the default map is GREEN_PX a side', () => {
  const material = new Uint8Array(512 * 512).fill(GRASS);
  assert.equal(greenMap({ box: BOX, heights: heights(), material, data: {} }).length, GREEN_PX * GREEN_PX * 2);
});

test('greenAt: bilinear between texels, clamped at the tile edge', () => {
  const bytes = new Uint8Array(PX * PX * 2);
  bytes[(10 * PX + 10) * 2] = 255;
  bytes[(10 * PX + 10) * 2 + 1] = 128;
  const pitch = 500 / (PX - 1);
  near(greenAt(bytes, BOX, 10 * pitch, 10 * pitch, [0, 0], PX)[0], 1, 1e-6);
  near(greenAt(bytes, BOX, 10.5 * pitch, 10 * pitch, [0, 0], PX)[0], 0.5, 1e-6);
  near(greenAt(bytes, BOX, 10.5 * pitch, 10.5 * pitch, [0, 0], PX)[0], 0.25, 1e-6);
  assert.equal(greenAt(bytes, BOX, -40, 900, [0, 0], PX)[0], 0);
});

test('shadeMap: dark under a tree, open beside it, darker where two blobs overlap', () => {
  const look = { opacity: 0.6, core: 0.45 };
  const one = shadeMap([[250, 250, 40]], BOX, look, PX);
  near(shadeAt(one, BOX, 250, 250, PX), 0.6, 0.01);
  assert.equal(shadeAt(one, BOX, 100, 100, PX), 0);
  const edge = shadeAt(one, BOX, 250 + 30, 250, PX);
  assert.ok(edge > 0 && edge < 0.6, String(edge));
  const two = shadeMap([[250, 250, 40], [250, 250, 40]], BOX, look, PX);
  near(shadeAt(two, BOX, 250, 250, PX), 1 - 0.4 * 0.4, 0.01);
});

test('encodeHeight: a height survives its two bytes to the centimetre', () => {
  for (const height of [FIELD.low, 0, 12.34, 397.21, 600]) {
    const [high, low] = encodeHeight(height);
    assert.ok(Number.isInteger(high) && high >= 0 && high <= 255 && Number.isInteger(low) && low >= 0 && low <= 255);
    near(decodeHeight(high, low), height, 0.005 + 1e-9);
  }
});

// A field over ground that rises a centimetre a metre east, green east of x = 0, blocked on the line z = 5.
function fieldOf(extra = {}) {
  const calls = { count: 0 };
  const field = createGrassField({
    size: 16,
    heightAt: (x) => { calls.count++; return x * 0.01; },
    greenOf: (x, z, out) => { out[0] = x >= 0 ? 1 : 0; out[1] = 0.5; out[2] = 0.4; return out; },
    blocked: (x, z) => z === 5,
    ...extra,
  });
  return { field, calls };
}

test('field: nothing stands before a cell is filled; filled cells hold height, density, growth and shade', () => {
  const { field } = fieldOf();
  field.aim(0, 0);
  assert.equal(field.pending, 256);
  assert.equal(field.cellAt(3, 3).density, 0);
  assert.equal(field.step(1000), true);
  assert.equal(field.pending, 0);
  assert.equal(field.step(1000), false);
  const cell = field.cellAt(3, 3);
  near(cell.height, 0.03, 1e-9);
  assert.equal(cell.density, 1);
  near(cell.growth, 0.5, 1 / FIELD.steps);
  near(cell.shade, 0.4, 1 / FIELD.steps);
  assert.equal(field.cellAt(-3, 3).density, 0, 'no green');
  assert.equal(field.cellAt(3, 5).density, 0, 'blocked');
});

test('field: the cells nearest the middle are filled first', () => {
  const { field } = fieldOf();
  field.aim(4, 0);
  field.step(9);
  assert.equal(field.cellAt(4, 0).density, 1);
  assert.equal(field.cellAt(11, 7).density, 0);
  assert.equal(field.pending, 256 - 9);
});

test('field: a step to the side reads only the column that comes in, and that column is empty at once', () => {
  const { field, calls } = fieldOf();
  field.aim(4, 0);
  field.step(1000);
  assert.equal(field.cellAt(-4, 0).density, 0);
  assert.equal(field.cellAt(11, 0).density, 1);
  calls.count = 0;
  assert.equal(field.aim(5, 0), true);
  assert.equal(field.pending, 16);
  assert.equal(field.cellAt(12, 0).density, 0, 'the texel still held x = -4');
  field.step(1000);
  assert.equal(calls.count, 16);
  assert.equal(field.cellAt(12, 0).density, 1);
  near(field.cellAt(12, 0).height, 0.12, 1e-9);
  assert.equal(field.aim(5, 0), false, 'not moved');
});

test('field: a jump further than the window empties it', () => {
  const { field } = fieldOf();
  field.aim(4, 0);
  field.step(1000);
  field.aim(400, 0);
  assert.equal(field.pending, 256);
  assert.ok(field.data.every((value, index) => index % 4 !== 2 || value === 0));
});

test('field: where no green map is loaded nothing stands, and a refresh reads every cell again without emptying any', () => {
  let loaded = false;
  const { field } = fieldOf({ greenOf: (x, z, out) => { if (!loaded) return null; out[0] = 1; out[1] = 0; out[2] = 0; return out; } });
  field.aim(0, 0);
  field.step(1000);
  assert.equal(field.cellAt(2, 2).density, 0);
  loaded = true;
  field.refresh();
  assert.equal(field.pending, 256);
  field.step(1000);
  assert.equal(field.cellAt(2, 2).density, 1);
  field.refresh();
  assert.equal(field.cellAt(2, 2).density, 1);
});

test('field: a thin green share stands thin', () => {
  const { field } = fieldOf({ greenOf: (x, z, out) => { out[0] = x >= 0 ? 0.725 : 0.5; out[1] = 0; out[2] = 0; return out; } });
  field.aim(0, 0);
  field.step(1000);
  near(field.cellAt(2, 2).density, 0.5, 0.01);
  assert.equal(field.cellAt(-2, 2).density, 0);
});

test('layers: the light profile draws fewer blades over a shorter reach, in as many draw calls', () => {
  const normal = grassLayers('normal'), light = grassLayers('light');
  assert.equal(grassLayers(undefined), GRASS_LAYERS.normal);
  assert.equal(normal.length, 2);
  assert.equal(light.length, 2);
  assert.ok(bladeBytes(light) * 2 <= bladeBytes(normal));
  for (const k of [0, 1]) {
    assert.ok(light[k].count < normal[k].count);
    assert.ok(light[k].fade[1] < normal[k].fade[1]);
  }
  for (const layer of [...normal, ...light]) {
    // the square reaches the end of the fade ahead of the camera, and the field covers it wherever it is turned
    assert.ok(layer.ahead + layer.box / 2 >= layer.fade[1], layer.name);
    assert.ok(layer.ahead + layer.box / 2 + 2 <= FIELD.size / 2, layer.name);
    assert.ok(layer.fade[0] < layer.fade[1]);
  }
  assert.equal(bladeBytes(normal), (normal[0].count + normal[1].count) * 16);
});

test('flowerShape_stalkAndHead_stalkIsGreenAndHeadIsWiderThanHigh', () => {
  const [stalk, ...head] = [0, 3, 6].map((k) => BLADE_SHAPE.index.slice(k, k + 3));
  const at = (vertex) => BLADE_SHAPE.flower[vertex];
  assert.ok(stalk.every((vertex) => at(vertex)[1] < FLOWER_HEAD), 'no part of the stalk takes the flower colour');
  const coloured = [...new Set(head.flat())].filter((vertex) => at(vertex)[1] >= FLOWER_HEAD);
  assert.ok(coloured.length >= 3, 'the head has the flower colour');
  const halfWidth = 0.017, length = 0.4;   // m: LOOK.flowerHead and about a meadow flower's length
  const across = head.flat().map((vertex) => at(vertex)[0] * halfWidth), up = head.flat().map((vertex) => at(vertex)[1] * length);
  assert.ok(Math.max(...across) - Math.min(...across) > (Math.max(...up) - Math.min(...up)) * 0.8, 'a head, not a cone');
});

test('blade shape: seven vertices, three triangles, all wound the same way, leaf and flower alike', () => {
  assert.equal(BLADE_SHAPE.leaf.length, 7);
  assert.equal(BLADE_SHAPE.flower.length, 7);
  assert.equal(BLADE_SHAPE.index.length, 9);
  for (const shape of [BLADE_SHAPE.leaf, BLADE_SHAPE.flower]) {
    for (let k = 0; k < 9; k += 3) {
      const [a, b, c] = [0, 1, 2].map((n) => shape[BLADE_SHAPE.index[k + n]]);
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      assert.ok(area >= 0, `triangle ${k / 3} winds the other way`);
    }
    assert.ok(shape.every(([, along]) => along >= 0 && along <= 1));
  }
});

test('latticeOffset: a blade keeps its place in the world as the square moves', () => {
  const box = 20, seed = 0.37;
  const worldAt = (centre) => centre + (((seed + latticeOffset(centre, box)) % 1) - 0.5) * box;
  const first = worldAt(103.2);
  for (const centre of [103.9, 106, 110.5]) near(worldAt(centre), first, 1e-9);
  near(Math.abs(worldAt(131) - first) % box, 0, 1e-9, 'or wraps by whole squares');
  near(worldAt(-47.5) - worldAt(-47.1), 0, 1e-9, 'west of the origin too');
});

test('grassWanted: on unless the link says grass=0', () => {
  assert.equal(grassWanted(''), true);
  assert.equal(grassWanted('?light=1'), true);
  assert.equal(grassWanted('?grass=1'), true);
  assert.equal(grassWanted('?at=1,2,3&grass=0'), false);
});
