// #1813: the Hochrhein's load chain (#1802) -- which region and world file a page load gets, and the measured terrain
// that goes with it: a generated world, the region's own file, the hand-traced fallback, an uploaded .mmh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHochrheinData } from '../hochrhein-load.js';
import { REGIONS } from '../regions.js';
import { savedKey } from '../worlds.js';
import { fnv1a } from '../terrainbake.js';

const WORLD_FILE = JSON.stringify({ format: 'MMW1', roads: [], junctions: [], water: [], buildings: [], rail: [],
  waterSdf: { x0: -100, z0: -100, w: 2, h: 2, step: 8, data: '' }, anchors: { landmarks: {}, cps: [] }, bbox: [0, 0, 1, 1] });

const noBody = async () => { throw new Error('no body'); };
// a fetch over a map of URL -> body (a JSON string, or a terrain buffer); everything else is a 404
const fakeFetch = (map) => async (url) => (url in map
  ? { ok: true, status: 200, json: async () => JSON.parse(map[url]), text: async () => map[url], arrayBuffer: async () => map[url] }
  : { ok: false, status: 404, json: noBody, text: noBody, arrayBuffer: noBody });

// game.js's parseMMH stays in game.js and is passed in: the chain only cares which buffer it gets
const parseMmh = (buf) => ({ hdr: { from: buf } });

const load = (over = {}) => loadHochrheinData({ search: '', href: 'https://game.example/', fetch: fakeFetch({}),
  idbGet: async () => null, parseMmh, regions: REGIONS, ...over });

const ID = '0123456789ab';

// a saved generated world (IndexedDB), as worlds.js checkFiles wants it: real .mmh bytes, matching meta and world
function savedWorld() {
  let hj = JSON.stringify({ format: 'MMH1', w: 3, h: 2, step: 4, x0: -4, z0: -2, sources: ['swissALTI3D'] });
  while ((8 + hj.length) % 4) hj += ' ';
  const terrain = new ArrayBuffer(8 + hj.length + 3 * 2 * 4), u8 = new Uint8Array(terrain);
  u8.set([77, 77, 72, 49], 0); new DataView(terrain).setUint32(4, hj.length, true); u8.set(new TextEncoder().encode(hj), 8);
  const metaText = JSON.stringify({ format: 'MMR1', id: ID, pipelineVersion: '1', name: 'Ahausen',
    bbox: { lv95: [2667000, 1259750, 2669000, 1261750] }, license: 'ODbL 1.0' });
  const worldText = JSON.stringify({ ...JSON.parse(WORLD_FILE), region: { id: ID, name: 'Ahausen', gemeinden: ['Ahausen'],
    villages: [{ t: 'AHAUSEN', x: 0, z: 0, r: 450 }], jlist: [{ n: 'Kirche', x: 10, z: 20 }], treeBox: [-1000, 1000, -1000, 1000], forestAbove: null } });
  return { worldText, terrain, metaText };
}

test('loadHochrheinData: a generated world that is gone falls back to Hochrhein and reports it', async () => {
  const data = await load({ search: `?world=${ID}`, fetch: fakeFetch({ './data/world_hochrhein.json': WORLD_FILE }) });
  assert.deepEqual(data.worldGone, { id: ID, reason: 'expired', bbox: null });   // nothing on the host: a 404 is an expired world
  assert.equal(data.region.id, 'hochrhein');
  assert.equal(data.gen, null);
  assert.equal(data.world.format, 'MMW1');
  assert.equal(data.layout.sdf.step, 8);   // an MMW1 world has a layout
});

test('loadHochrheinData: a saved generated world is its own region and brings its own terrain', async () => {
  const saved = savedWorld();
  const data = await load({ search: `?world=${ID}`, idbGet: async (k) => (k === savedKey(ID) ? saved : null) });
  assert.equal(data.worldGone, null);
  assert.equal(data.gen.from, 'file');
  assert.equal(data.region.id, `world:${ID}`);
  assert.equal(data.region.name, 'Ahausen');
  assert.equal(data.realSrc, 'bundled');
  assert.equal(data.real.hdr.from, data.gen.terrain);   // GEN.terrain, not a fetch of the region's .mmh
});

test('loadHochrheinData: a region without a world file falls back to Hochrhein with regionFallback set', async () => {
  const data = await load({ search: '?region=ehrendingen', fetch: fakeFetch({ './data/world_hochrhein.json': WORLD_FILE }) });
  assert.equal(data.regionFallback, 'Ehrendingen');   // #127: the HUD names the region that was missing
  assert.equal(data.region.id, 'hochrhein');
  assert.equal(data.world.format, 'MMW1');
  assert.equal(data.real, null);
});

test('loadHochrheinData: a hand-traced region keeps a missing world and has no layout', async () => {
  const data = await load();
  assert.equal(data.world, null);
  assert.equal(data.layout, null);
  assert.equal(data.region.id, 'hochrhein');
  assert.equal(data.regionFallback, null);
  assert.equal(data.worldGone, null);
});

test('loadHochrheinData: an uploaded terrain wins over the bundled one', async () => {
  const map = { './data/terrain_hochrhein.mmh': 'bundled-mmh' };
  const uploaded = await load({ fetch: fakeFetch(map), idbGet: async (k) => (k === 'terrain' ? 'uploaded-mmh' : null) });
  assert.equal(uploaded.realSrc, 'uploaded');
  assert.equal(uploaded.real.hdr.from, 'uploaded-mmh');
  const bundled = await load({ fetch: fakeFetch(map) });
  assert.equal(bundled.realSrc, 'bundled');
  assert.equal(bundled.real.hdr.from, 'bundled-mmh');
});

test('loadHochrheinData: a broken terrain file means no measured terrain', async () => {
  const data = await load({ fetch: fakeFetch({ './data/terrain_hochrhein.mmh': 'rubbish' }), parseMmh: () => { throw new Error('bad-terrain'); } });
  assert.equal(data.real, null);
  assert.equal(data.realSrc, 'bundled');
});

test('loadHochrheinData (#2215): worldHash/terrainHash are the bundled files\' fnv1a, hashed from the exact bytes fetched', async () => {
  const map = { './data/world_hochrhein.json': WORLD_FILE, './data/terrain_hochrhein.mmh': 'bundled-mmh' };
  const data = await load({ fetch: fakeFetch(map) });
  assert.equal(data.worldHash, fnv1a(new TextEncoder().encode(WORLD_FILE)));
  assert.equal(data.terrainHash, fnv1a(new TextEncoder().encode('bundled-mmh')));
});

test('loadHochrheinData (#2215): worldHash/terrainHash stay null for an uploaded terrain and a generated world', async () => {
  const uploaded = await load({ fetch: fakeFetch({ './data/world_hochrhein.json': WORLD_FILE }), idbGet: async (k) => (k === 'terrain' ? 'uploaded-mmh' : null) });
  assert.ok(uploaded.worldHash);   // the world file is still bundled -- only the terrain is uploaded
  assert.equal(uploaded.terrainHash, null);

  const saved = savedWorld();
  const gen = await load({ search: `?world=${ID}`, idbGet: async (k) => (k === savedKey(ID) ? saved : null) });
  assert.equal(gen.worldHash, null);
  assert.equal(gen.terrainHash, null);
});

test('loadHochrheinData (#2215): a missing world file leaves worldHash null', async () => {
  const data = await load();   // no fetch map entries at all -> 404
  assert.equal(data.worldHash, null);
});
