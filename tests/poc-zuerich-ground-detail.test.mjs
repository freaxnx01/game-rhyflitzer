// #2446: the ground's detail up close -- the surface rows of the road mesh, the grain set and its files, the tile's
// material map. three.js is not installed in node: the fake lib stands in for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import {
  SURFACE, DETAIL_LAYERS, DETAIL_SIZE, DETAIL_SIZE_LIGHT, DETAIL_MEAN, DETAIL_ANISOTROPY, MATERIAL_PX,
  detailLayer, detailBytes, surfaceOfByte, roadSurfaceRow, pushSurfaceRows, detailPlaceholder, makeDetailTexture,
  redChannel, loadGroundDetail, makeMaterialTexture, materialPlaceholder, materialBytes
} from '../poc/webgpu-zuerich/js/zuerich-ground-detail.js';
import { roadSurface } from '../poc/webgpu-zuerich/js/zuerich-roads.js';
import { fetchTile } from '../poc/webgpu-zuerich/js/zuerich-tile-fetch.js';

const POC = new URL('../poc/webgpu-zuerich/', import.meta.url);
const GROUND = new URL('assets/ground/', POC);
const MB = 1024 * 1024;

class FakeTexture {
  constructor(data, width, height, depth) { this.image = { data, width, height, depth }; }
}
const lib = {
  THREE: {
    DataArrayTexture: FakeTexture,
    DataTexture: class extends FakeTexture { constructor(data, width, height, format, type) { super(data, width, height); this.format = format; this.type = type; } },
    Vector2: class { constructor(x, y) { this.x = x; this.y = y; } },
    ShapeUtils: { triangulateShape: (contour) => contour.slice(2).map((_, k) => [0, k + 1, k + 2]) },
    RedFormat: 'red', UnsignedByteType: 'u8', NoColorSpace: '', RepeatWrapping: 'repeat',
    LinearFilter: 'linear', LinearMipmapLinearFilter: 'trilinear', NearestFilter: 'nearest'
  }
};

// ---- the surfaces

test('SURFACE_firstSix_areTheBakesMaterialIds', () => {
  const source = readFileSync(new URL('../pipeline/surface_osm.py', import.meta.url), 'utf8');
  const names = source.match(/^MATERIALS = \(([^)]*)\)/m)[1].match(/"(\w+)"/g).map((name) => name.slice(1, -1));
  assert.deepEqual(names.map((name) => SURFACE[name]), [0, 1, 2, 3, 4, 5]);
});

test('surfaceOfByte_idsStay_everythingElseIsNone', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(surfaceOfByte), [0, 1, 2, 3, 4, 5]);
  assert.equal(surfaceOfByte(255), SURFACE.none, 'a building or water');
  assert.equal(surfaceOfByte(6), SURFACE.none);
});

test('detailLayer_aSurfaceTakesItsOwnLayer_slabsConcrete_kerbGranite', () => {
  assert.deepEqual(['asphalt', 'sett', 'paving', 'gravel', 'grass', 'soil'].map((name) => DETAIL_LAYERS[detailLayer(SURFACE[name])].name),
    ['asphalt', 'granite', 'concrete', 'gravel', 'grass', 'soil']);
  assert.equal(DETAIL_LAYERS[detailLayer(SURFACE.slab)].name, 'concrete');
  assert.equal(DETAIL_LAYERS[detailLayer(SURFACE.kerb)].name, 'granite');
  assert.equal(detailLayer(SURFACE.none), 0, 'a valid layer even where nothing is drawn with it');
});

// ---- the road's surface rows

test('roadSurfaceRow_sf_width_andAStableSeed', () => {
  const road = { sf: 1, w: 5, pts: [[10, 20], [30, 20]] };
  const row = roadSurfaceRow(road, 5);
  assert.equal(row[0], SURFACE.sett);
  assert.equal(row[1], 5);
  assert.ok(row[2] >= 0 && row[2] < 1, `seed ${row[2]}`);
  assert.deepEqual(roadSurfaceRow(road, 5), row, 'the same at every load');
  assert.notEqual(roadSurfaceRow({ ...road, pts: [[11, 20], [30, 20]] }, 5)[2], row[2], 'another road, another seed');
});

test('roadSurfaceRow_withoutOrWithABadSf_isAsphalt', () => {
  for (const sf of [undefined, null, -1, 6, 255, 1.5, '1']) {
    assert.equal(roadSurfaceRow({ sf, pts: [[0, 0], [1, 0]] }, 4)[0], SURFACE.asphalt, String(sf));
  }
});

test('pushSurfaceRows_appendsOneRowPerVertex', () => {
  const out = [9];
  pushSurfaceRows(out, [1, 5, 0.25], 2);
  assert.deepEqual(out, [9, 1, 5, 0.25, 1, 5, 0.25]);
});

const noBridges = { areaFor: () => null, pieceFor: () => null };

test('roadSurface_ribbons_carryOneRowPerVertexWithTheirOwnSurfaceAndWidth', () => {
  const roads = [
    { id: 1, w: 6, pts: [[0, 0], [40, 0]] },
    { id: 2, w: 11, sf: 1, pts: [[0, 50], [40, 50]] },
    { id: 3, w: 1, sf: 3, pts: [[0, 90], [10, 90]] }
  ];
  const surface = roadSurface(roads, () => 0, noBridges, lib);
  assert.equal(surface.surf.length, surface.positions.length, 'three values a vertex, as the positions');
  for (const { id, from, to } of surface.parts) {
    const road = roads.find((entry) => entry.id === id);
    for (let v = from; v < to; v++) {
      assert.equal(surface.surf[v * 3], road.sf ?? SURFACE.asphalt, `road ${id} vertex ${v}`);
      assert.equal(surface.surf[v * 3 + 1], Math.max(road.w, 2.5), 'the drawn width, never under 2.5 m');
      assert.equal(surface.surf[v * 3 + 2], surface.surf[from * 3 + 2], 'one seed a road');
    }
  }
});

test('roadSurface_pavedAreaAndRibbonMixed_theAreaHasWidthZero', () => {
  const square = { id: 7, sf: 2, w: 5, pts: [[0, 0], [10, 0], [10, 10], [0, 10]] };
  const street = { id: 8, w: 6, pts: [[0, 30], [40, 30]] };
  const bridges = {
    areaFor: (road) => (road === square ? { ring: square.pts, heightAt: () => 3 } : null),
    pieceFor: () => null
  };
  const surface = roadSurface([square, street], () => 0, bridges, lib);
  assert.equal(surface.surf.length, surface.positions.length);
  const [area, ribbon] = surface.parts;
  assert.deepEqual(surface.surf.slice(area.from * 3, area.from * 3 + 2), [SURFACE.paving, 0], 'world coordinates, no tracks');
  assert.deepEqual(surface.surf.slice(ribbon.from * 3, ribbon.from * 3 + 2), [SURFACE.asphalt, 6]);
});

test('roadSurface_hiddenRoad_leavesNoRows', () => {
  const surface = roadSurface([{ id: 1, origId: 5, w: 6, pts: [[0, 0], [40, 0]] }], () => 0, noBridges, lib, new Set([5]));
  assert.equal(surface.positions.length, 0);
  assert.equal((surface.surf ?? []).length, 0);
});

// ---- the grain set

test('detailBytes_theSetStaysInItsBudget_andTheLightProfileTakesAQuarter', () => {
  assert.ok(detailBytes(DETAIL_SIZE) <= 17 * MB, `${detailBytes(DETAIL_SIZE)} bytes`);
  assert.equal(detailBytes(DETAIL_SIZE), Math.round(1024 * 1024 * 6 * 4 / 3));
  assert.equal(DETAIL_SIZE_LIGHT * 2, DETAIL_SIZE);
  assert.ok(Math.abs(detailBytes(DETAIL_SIZE_LIGHT) * 4 - detailBytes(DETAIL_SIZE)) <= 4);
});

test('detailPlaceholder_everyLayerOneMeanTexel_filteredAsTheRealSet', () => {
  const placeholder = detailPlaceholder(lib);
  assert.deepEqual(Array.from(placeholder.image.data), new Array(DETAIL_LAYERS.length).fill(DETAIL_MEAN), 'the mean: no grain');
  assert.deepEqual([placeholder.image.width, placeholder.image.height, placeholder.image.depth], [1, 1, DETAIL_LAYERS.length]);
  const real = makeDetailTexture(DETAIL_LAYERS.map(() => new Uint8Array(4)), 2, lib);
  for (const key of ['format', 'type', 'colorSpace', 'wrapS', 'wrapT', 'magFilter', 'minFilter', 'generateMipmaps', 'anisotropy']) {
    assert.equal(placeholder[key], real[key], key);
  }
});

test('makeDetailTexture_layersInOrder_oneByteATexel_repeatingWithMipmaps', () => {
  const layers = DETAIL_LAYERS.map((_, index) => new Uint8Array(4).fill(index + 1));
  const texture = makeDetailTexture(layers, 2, lib);
  assert.deepEqual(Array.from(texture.image.data), [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6]);
  assert.deepEqual([texture.image.width, texture.image.height, texture.image.depth], [2, 2, 6]);
  assert.equal(texture.format, 'red');
  assert.equal(texture.colorSpace, '', 'data, not colour');
  assert.equal(texture.wrapS, 'repeat');
  assert.equal(texture.wrapT, 'repeat');
  assert.equal(texture.minFilter, 'trilinear');
  assert.equal(texture.generateMipmaps, true);
  assert.equal(texture.anisotropy, DETAIL_ANISOTROPY);
  assert.equal(texture.needsUpdate, true);
});

test('redChannel_takesEveryFourthByte', () => {
  assert.deepEqual(Array.from(redChannel(new Uint8ClampedArray([7, 0, 0, 255, 9, 1, 1, 255]))), [7, 9]);
});

const okImage = () => Promise.resolve({ ok: true, status: 200, blob: async () => ({}) });
const stubs = (over = {}) => ({
  url: 'g/', size: 2, lib, pause: async () => {},
  fetchImpl: okImage,
  decode: async () => ({ closed: 0, close() { this.closed++; } }),
  pixelsOf: () => new Uint8ClampedArray([5, 0, 0, 255, 6, 0, 0, 255, 7, 0, 0, 255, 8, 0, 0, 255]),
  ...over
});

test('loadGroundDetail_everyLayerFetchedDecodedAndClosed_givesTheArrayTexture', async () => {
  const requests = [];
  const bitmaps = [];
  const sizes = [];
  const texture = await loadGroundDetail(stubs({
    fetchImpl: (url) => { requests.push(url); return okImage(); },
    decode: async () => { const bitmap = { closed: 0, close() { this.closed++; } }; bitmaps.push(bitmap); return bitmap; },
    pixelsOf: (bitmap, size) => { sizes.push(size); return new Uint8ClampedArray([5, 0, 0, 255, 6, 0, 0, 255, 7, 0, 0, 255, 8, 0, 0, 255]); }
  }));
  assert.deepEqual(requests, DETAIL_LAYERS.map((layer) => `g/${layer.name}.webp`));
  assert.deepEqual(sizes, new Array(DETAIL_LAYERS.length).fill(2), 'read back at the asked size (half on the light profile)');
  assert.ok(bitmaps.every((bitmap) => bitmap.closed === 1), 'every bitmap closed once');
  assert.equal(texture.image.depth, DETAIL_LAYERS.length);
  assert.deepEqual(Array.from(texture.image.data.slice(0, 4)), [5, 6, 7, 8]);
});

test('loadGroundDetail_aFileFails_warnsOnceAndGivesNull', async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const missing = await loadGroundDetail(stubs({
      fetchImpl: (url) => (url.endsWith('gravel.webp') ? Promise.resolve({ ok: false, status: 404 }) : okImage())
    }));
    assert.equal(missing, null);
    assert.equal(warnings.length, 1, 'one warning for the whole set');
    assert.match(String(warnings[0]), /gravel\.webp: 404/);
    const broken = await loadGroundDetail(stubs({ decode: async () => { throw new Error('decode broke'); } }));
    assert.equal(broken, null);
    assert.equal(warnings.length, 2);
  } finally {
    console.warn = warn;
  }
});

// ---- the files: what is shipped is what is credited

test('assets/ground_holdsExactlyTheLayersFilesAndTheirLicence', () => {
  const files = readdirSync(GROUND).sort();
  assert.deepEqual(files, [...DETAIL_LAYERS.map((layer) => `${layer.name}.webp`), 'LICENSE.md'].sort());
});

test('assets/ground_download_staysAround3MB', () => {
  const total = DETAIL_LAYERS.reduce((sum, layer) => sum + statSync(new URL(`${layer.name}.webp`, GROUND)).size, 0);
  assert.ok(total <= 3 * MB, `${total} bytes`);
});

test('everyLayer_isNamedWithItsSourceAndCC0_inTheLicenceTheCreditsAndThePage', () => {
  const licence = readFileSync(new URL('LICENSE.md', GROUND), 'utf8');
  const credits = readFileSync(new URL('../CREDITS.md', import.meta.url), 'utf8');
  const creditsLine = credits.split('\n').find((line) => line.includes('assets/ground/')) ?? '';
  for (const { name, asset } of DETAIL_LAYERS) {
    const row = licence.split('\n').find((line) => line.includes(`${name}.webp`)) ?? '';
    assert.ok(row.includes(asset), `LICENSE.md names ${asset} for ${name}.webp`);
    assert.ok(row.includes(`https://ambientcg.com/a/${asset}`), `LICENSE.md links ${asset}`);
    assert.ok(row.includes('CC0'), `LICENSE.md states CC0 for ${name}.webp`);
    assert.ok(creditsLine.includes(asset), `CREDITS.md names ${asset}`);
  }
  assert.match(licence, /creativecommons\.org\/publicdomain\/zero\/1\.0/);
  assert.match(creditsLine, /ambientCG/);
  assert.match(creditsLine, /CC0/);
  const page = readFileSync(new URL('index.html', POC), 'utf8');
  assert.match(page.slice(page.indexOf('id="credit"')), /ambientCG, CC0/, 'the page credits the textures');
});

test('theBakeTool_bakesTheSameLayersFromTheSameSets', () => {
  const tool = readFileSync(new URL('tools/ground_detail_textures.py', POC), 'utf8');
  const pairs = [...tool.matchAll(/^\s+\("(\w+)", "(\w+)"\),$/gm)].map(([, name, asset]) => ({ name, asset }));
  assert.deepEqual(pairs, DETAIL_LAYERS.map(({ name, asset }) => ({ name, asset })));
  assert.equal(Number(tool.match(/^SIZE = (\d+)$/m)[1]), DETAIL_SIZE);
});

// ---- the tile's material map

test('makeMaterialTexture_oneByteATexel_nearestUnflippedWithoutMipmaps', () => {
  const bytes = new Uint8Array(MATERIAL_PX * MATERIAL_PX);
  const texture = makeMaterialTexture(bytes, lib);
  assert.equal(texture.image.data, bytes);
  assert.deepEqual([texture.image.width, texture.image.height], [MATERIAL_PX, MATERIAL_PX]);
  assert.equal(texture.format, 'red');
  assert.equal(texture.magFilter, 'nearest', 'ids must not blend');
  assert.equal(texture.minFilter, 'nearest');
  assert.equal(texture.generateMipmaps, false);
  assert.equal(texture.flipY, false, 'row 0 is the north edge, as the colour map');
  assert.equal(texture.needsUpdate, true);
});

test('materialPlaceholder_oneTexelOf255_noSurface', () => {
  const placeholder = materialPlaceholder(lib);
  assert.deepEqual(Array.from(placeholder.image.data), [255]);
  assert.equal(surfaceOfByte(placeholder.image.data[0]), SURFACE.none);
  const real = makeMaterialTexture(new Uint8Array(4), lib, 2);
  for (const key of ['format', 'type', 'colorSpace', 'flipY', 'magFilter', 'minFilter', 'generateMipmaps']) assert.equal(placeholder[key], real[key], key);
});

test('materialBytes_readsTheMapAtItsOwnSize', () => {
  const asked = [];
  const bytes = materialBytes({ bitmap: true }, (bitmap, px) => { asked.push(px); return new Uint8ClampedArray([4, 4, 4, 255, 255, 255, 255, 255]); });
  assert.deepEqual(asked, [MATERIAL_PX]);
  assert.deepEqual(Array.from(bytes), [4, 255]);
});

const okFetch = (url) => Promise.resolve({
  ok: true, status: 200, json: async () => ({ url }), arrayBuffer: async () => new ArrayBuffer(4), blob: async () => ({ url })
});

test('fetchTile_withGnd_returnsTheMaterialMapsBytes_andClosesItsBitmap', async () => {
  const decoded = [];
  const files = await fetchTile('./data/', '1_2', {
    fetchImpl: okFetch,
    entry: { gnd: 1 },
    decodeImage: async (blob) => { const bitmap = { url: blob.url, closed: 0, close() { this.closed++; } }; decoded.push(bitmap); return bitmap; },
    bytesOf: (bitmap) => new Uint8Array([bitmap.url.endsWith('.gm.png') ? 3 : 0])
  });
  assert.deepEqual(Array.from(files.material), [3]);
  const map = decoded.find((bitmap) => bitmap.url === './data/tiles/1_2.gm.png');
  assert.equal(map.closed, 1, 'nothing downstream owns the material bitmap');
  assert.equal(files.ground.url, './data/tiles/1_2.gc.webp');
  assert.equal(files.ground.closed, 0, 'the colour map stays open for its texture');
});

test('fetchTile_withoutGnd_requestsNoMaterialMap', async () => {
  const requests = [];
  const files = await fetchTile('./data/', '1_2', { fetchImpl: (url) => { requests.push(url); return okFetch(url); }, entry: {} });
  assert.equal(files.material, null);
  assert.ok(requests.every((url) => !url.endsWith('.gm.png')));
});

test('fetchTile_failedMaterialMap_warnsOnceAndTheTileStillLoadsWithItsColourMap', async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const bitmap = { close() {} };
    const files = await fetchTile('./data/', '1_2', {
      fetchImpl: (url) => (url.endsWith('.gm.png') ? Promise.resolve({ ok: false, status: 404 }) : okFetch(url)),
      entry: { gnd: 1 },
      decodeImage: async () => bitmap
    });
    assert.equal(files.material, null);
    assert.equal(files.ground, bitmap);
    assert.deepEqual(files.json, { url: './data/tiles/1_2.json' });
    assert.equal(warnings.length, 1);
    assert.match(String(warnings[0]), /material map of tile 1_2/);
  } finally {
    console.warn = warn;
  }
});
