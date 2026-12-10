// #1551 Task 14: tile fade, tileCell attribute and material cache. three.js is not installed in node, so the pieces that need
// it get tiny fakes through the `lib` argument; the TSL node builders themselves are checked in the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURE_GRID, TILE } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { createTileFade, addTileCell, bayerIndex, bayerThreshold, BAYER_THRESHOLDS, cellToIJ, layerVisible, farVisible } from '../poc/webgpu-zuerich/js/zuerich-tile-fade.js';
import { createMaterialCache } from '../poc/webgpu-zuerich/js/zuerich-material-cache.js';
import { farMaterial } from '../poc/webgpu-zuerich/js/zuerich-far-city.js';

class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class FakeTexture { constructor(data, width, height) { this.image = { data, width, height }; } }
class FakeGeometry {
  constructor(count) { this.attributes = { position: new FakeAttribute(new Float32Array(count * 3), 3) }; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
}
class FakeMaterial { constructor() { this.maskNode = null; } }
let loads = 0;
class FakeLoader { load(url) { loads += 1; return { url }; } }
const lib = {
  THREE: { DataTexture: FakeTexture, BufferAttribute: FakeAttribute, MeshStandardNodeMaterial: FakeMaterial, TextureLoader: FakeLoader, RGBAFormat: 1, FloatType: 2, NearestFilter: 3 },
  tsl: { and: (a, b) => ({ op: 'and', a, b }), bool: (v) => ({ bool: v }) }
};
const fakeFade = { maskNode: (layer) => ({ mask: layer }) };

test('tileFade_setGet_texture', () => {
  const fade = createTileFade(TILE, lib);
  fade.set('3_4', 'detail', 0.25);
  fade.set('3_4', 'buildings', 0.5);
  const data = fade.texture.image.data;
  const texel = (4 * 17 + 3) * 4;
  assert.equal(data[texel], 0.25);
  assert.equal(data[texel + 1], 0.5);
  assert.equal(fade.get('3_4', 'buildings'), 0.5);
  assert.equal(fade.get('3_4', 'detail'), 0.25);
  assert.equal(fade.get('0_0', 'detail'), 0);
  assert.equal(fade.texture.image.width, 17);
  assert.equal(fade.texture.image.height, 13);
});

test('bayer4_thresholds', () => {
  assert.equal(BAYER_THRESHOLDS.length, 16);
  const indices = [];
  for (let y = 0; y < 4; y += 1) for (let x = 0; x < 4; x += 1) indices.push(bayerIndex(x, y));
  assert.deepEqual([...indices].sort((a, b) => a - b), Array.from({ length: 16 }, (_, k) => k));
  const thresholds = indices.map(bayerThreshold);
  assert.equal(new Set(thresholds).size, 16);
  assert.deepEqual([...thresholds].sort((a, b) => a - b), Array.from({ length: 16 }, (_, k) => (k + 0.5) / 16));
  assert.ok(Math.abs(thresholds.reduce((sum, t) => sum + t, 0) / 16 - 0.5) < 1e-12);
});

test('addTileCell_constant', () => {
  const geometry = new FakeGeometry(7);
  addTileCell(geometry, 42, lib);
  const attribute = geometry.getAttribute('tileCell');
  assert.equal(attribute.count, 7);
  assert.equal(attribute.itemSize, 1);
  assert.ok(attribute.array instanceof Float32Array);
  assert.ok([...attribute.array].every((v) => v === 42));
});

test('materialCache_makeOncePerKey', () => {
  const cache = createMaterialCache(fakeFade, lib);
  let made = 0;
  const make = () => { made += 1; return new FakeMaterial(); };
  const a = cache.get('road', 'detail', make);
  const b = cache.get('road', 'detail', make);
  assert.equal(made, 1);
  assert.equal(a, b);
  assert.deepEqual(a.maskNode, { mask: 'detail' });
  assert.deepEqual(a.maskShadowNode, { bool: true });
  assert.deepEqual(cache.keys(), ['road']);
  assert.deepEqual(cache.all(), [a]);
});

test('materialCache_setsMask_combinesExisting', () => {
  const cache = createMaterialCache(fakeFade, lib);
  const existing = { own: true };
  const material = cache.get('wall', 'buildings', () => Object.assign(new FakeMaterial(), { maskNode: existing }));
  assert.deepEqual(material.maskNode, { op: 'and', a: existing, b: { mask: 'buildings' } });
});

test('materialCache_photoOncePerBuilding', () => {
  loads = 0;
  const cache = createMaterialCache(fakeFade, lib);
  const a = cache.photo(77, 'a.jpg');
  const b = cache.photo(77, 'a.jpg');
  const c = cache.photo(78, 'b.jpg');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(loads, 2);
  assert.deepEqual(a.maskNode, { mask: 'buildings' });
});

test('materialCache_photo_buildsThroughMakePhoto_fadedOncePerBuilding', () => {
  loads = 0;
  const made = [];
  const cache = createMaterialCache(fakeFade, lib, (map) => {
    made.push(map);
    return Object.assign(new FakeMaterial(), { photoOf: map.url });
  });
  const a = cache.photo(77, 'a.jpg');
  assert.equal(cache.photo(77, 'a.jpg'), a);
  assert.equal(a.photoOf, 'a.jpg');
  assert.equal(made.length, 1);
  assert.equal(loads, 1);
  assert.deepEqual(a.maskNode, { mask: 'buildings' });
});

test('tileFade_fixtureGrid_texelPerCell', () => {
  const fade = createTileFade(FIXTURE_GRID, lib);
  fade.set('2_3', 'detail', 1);
  assert.equal(fade.texture.image.data[(3 * 4 + 2) * 4], 1);
});

test('cellToIJ_columnZero_survivesInterpolationError', () => {
  for (let j = 0; j < TILE.rows; j += 1) {
    for (let i = 0; i < TILE.cols; i += 1) {
      const cell = j * TILE.cols + i;
      for (const error of [0, -1e-4, 1e-4]) {
        const got = cellToIJ(cell + error, TILE.cols);
        assert.equal(got.j, j, `cell ${cell} ${error}`);
        assert.ok(Math.abs(got.i - i) < 1e-3, `cell ${cell} ${error}`);
      }
    }
  }
});

test('farMask_isExactComplementOfBuildingsMask', () => {
  for (const value of [0, 0.01, 0.25, 0.5, 0.75, 0.99, 1]) {
    for (const threshold of BAYER_THRESHOLDS) assert.notEqual(layerVisible(value, threshold), farVisible(value, threshold), `${value} ${threshold}`);
  }
  assert.equal(BAYER_THRESHOLDS.filter((t) => farVisible(1, t)).length, 0);
  assert.equal(BAYER_THRESHOLDS.filter((t) => farVisible(0, t)).length, 16);
});

test('materialCache_shadowMask_keepsOwnMaskNotTheFade', () => {
  const cache = createMaterialCache(fakeFade, lib);
  const own = { own: true };
  const material = cache.get('cut', 'buildings', () => Object.assign(new FakeMaterial(), { maskNode: own }));
  assert.equal(material.maskShadowNode, own);
  assert.notDeepEqual(material.maskShadowNode, material.maskNode);
});

// A recursive Proxy stands in for TSL: every property is a callable returning another proxy, so the builders run for real in
// node and any free identifier or missing destructured import throws a ReferenceError.
const chain = () => new Proxy(function node() {}, { get: (_t, key) => (key === Symbol.toPrimitive ? () => 0 : chain()), apply: () => chain() });
const proxyLib = { THREE: { ...lib.THREE }, tsl: chain() };

test('nodeBuilders_runWithRecursiveProxyTsl', () => {
  const fade = createTileFade(TILE, proxyLib);
  assert.ok(fade.maskNode('detail'));
  assert.ok(fade.maskNode('buildings'));
  assert.ok(fade.farMaskNode());
  assert.throws(() => fade.maskNode('nope'), /unknown tile layer/);
  const material = farMaterial(fade, proxyLib);
  assert.ok(material.maskNode && material.maskShadowNode);
  const cache = createMaterialCache(fade, proxyLib);
  const made = cache.get('road', 'detail', () => new FakeMaterial());
  assert.ok(made.maskNode && made.maskShadowNode);
  assert.equal(cache.get('road', 'detail', () => new FakeMaterial()), made);
});

// #1551 Task 16: global water and the coarse ground are shared materials that never fade (layer null).
test('materialCache_nullLayerIsNotFaded', () => {
  const cache = createMaterialCache(fakeFade, lib);
  let made = 0;
  const make = () => { made += 1; return new FakeMaterial(); };
  const water = cache.get('water', null, make);
  assert.equal(cache.get('water', null, make), water);
  assert.equal(made, 1);
  assert.equal(water.maskNode, null);
  assert.equal(water.maskShadowNode, undefined);
  assert.deepEqual(cache.keys(), ['water']);
});
