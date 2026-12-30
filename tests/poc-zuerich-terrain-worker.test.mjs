// #2845: the terrain worker (?worker=1) -- it makes the very terrain the main thread makes, a build waits for it without holding the
// frame, and a worker that fails costs nothing but the time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cutFrom, terrainOf, buffersOf } from '../poc/webgpu-zuerich/js/zuerich-terrain-worker.js';
import { createTerrainClient, wantsTerrainWorker } from '../poc/webgpu-zuerich/js/zuerich-terrain-client.js';
import { terrainArraySteps } from '../poc/webgpu-zuerich/js/zuerich-ground.js';
import { finish } from '../poc/webgpu-zuerich/js/zuerich-surface.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { createStreamer } from '../poc/webgpu-zuerich/js/zuerich-streamer.js';
import { BUILD_WAITS } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';
import { fetchTile } from '../poc/webgpu-zuerich/js/zuerich-tile-fetch.js';
import { buildTile } from '../poc/webgpu-zuerich/js/zuerich-tile-mesh.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const bytesOf = (name) => Uint8Array.from(fs.readFileSync(new URL(name, DATA))).buffer;
const readJson = (name) => JSON.parse(fs.readFileSync(new URL(name, DATA), 'utf8'));
const frame = readJson('index.json').frame;
const lists = { tunnels: readJson('tunnels.json').tunnels, portals: readJson('portals.json').portals, cuttings: readJson('cuttings.json').cuttings };

function recordOf(id) {
  const data = JSON.parse(new TextDecoder().decode(bytesOf(`tiles/${id}.json`)));
  return { id, box: data.box, heights: parseZth(bytesOf(`tiles/${id}.zth`)), data, cell: 7 };
}

// A Worker that answers when it is told to: what crosses it is cloned and transferred as the browser does.
function fakeWorker({ fail = false } = {}) {
  let cut = null;
  const queue = [];
  const worker = {
    terminated: false,
    terminate() { worker.terminated = true; },
    postMessage(message, transfer = []) {
      const data = structuredClone(message, { transfer });
      if (data.cut) cut = cutFrom(data.cut);
      else queue.push(data);
    },
    answer() {
      for (const data of queue.splice(0)) {
        const result = fail ? { id: data.id, error: 'broken' } : terrainOf(data, cut);
        worker.onmessage({ data: structuredClone(result, { transfer: fail ? [] : buffersOf(result) }) });
      }
    }
  };
  return worker;
}

class Vector2 { constructor(x, y) { this.x = x; this.y = y; } }
class BufferAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class BufferGeometry {
  attributes = {};
  setAttribute(name, attribute) { this.attributes[name] = attribute; return this; }
  getAttribute(name) { return this.attributes[name]; }
  setIndex(index) { this.index = index; return this; }
}
class Group { children = []; userData = {}; add(...items) { this.children.push(...items); } }
class Mesh { userData = {}; children = []; constructor(geometry, material) { this.geometry = geometry; this.material = material; } }
const lib = { THREE: { Vector2, BufferAttribute, BufferGeometry, Group, Mesh } };
const materials = { get: (key) => key };

test('terrainOf_tileWithATunnelAndCuttings_isTheMainThreadsTerrainByteForByte', () => {
  const cut = cutFrom(lists);
  for (const id of ['14_6', '13_8', '15_5']) {
    const record = recordOf(id);
    const plain = finish(terrainArraySteps(record, cut, frame));
    const there = terrainOf({ id, json: bytesOf(`tiles/${id}.json`), heights: structuredClone(record.heights), box: record.box, frame }, cutFrom(structuredClone(lists)));
    assert.deepEqual({ ...there, id: undefined }, { ...plain, id: undefined }, id);
  }
});

test('buildTile_withTheWorker_waitsForItAndPutsTheSameTerrainFirst', () => {
  const view = { box: frame, tunnels: null, cuttings: null };
  const cut = cutFrom(lists);
  const worker = fakeWorker();
  const client = createTerrainClient({ ...lists, makeWorker: () => worker });
  const record = recordOf('14_6');
  const plain = finish(terrainArraySteps(record, cut, frame));
  client.offer('14_6', bytesOf('tiles/14_6.json'));
  const steps = buildTile(record, { ...view, terrainWorker: client }, materials, ['terrain'], lib);
  assert.equal(steps.next().value, 'terrain');
  assert.equal(steps.next().value, BUILD_WAITS);
  assert.equal(steps.next().value, BUILD_WAITS);
  worker.answer();
  const { done, value: group } = steps.next();
  assert.equal(done, true);
  assert.deepEqual(group.children.map((mesh) => mesh.name), ['terrain']);
  const { attributes, index } = group.children[0].geometry;
  assert.deepEqual([attributes.position.array, attributes.normal.array, attributes.color.array, attributes.paved.array, index.array],
    [plain.arrays.positions, plain.arrays.normals, plain.colors, plain.paved, plain.arrays.indices]);
  assert.deepEqual(record.surface, plain.surface);
  assert.ok(record.heights.data.length > 0, 'the page keeps its own heights');
});

test('terrainClient_noBytesOrAFailedTile_leavesTheTerrainToTheMainThread', () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const worker = fakeWorker({ fail: true });
    const client = createTerrainClient({ ...lists, makeWorker: () => worker });
    const record = { id: 'a', box: {}, heights: { hdr: {}, data: new Float32Array(1) } };
    assert.equal(client.start(record, frame), null);
    client.offer('a', new ArrayBuffer(2));
    const job = client.start(record, frame);
    worker.answer();
    assert.deepEqual(job, { done: true, result: null });
    // a worker that dies lets every waiting build go on
    client.offer('a', new ArrayBuffer(2));
    const waiting = client.start(record, frame);
    worker.onerror({ message: 'gone' });
    assert.deepEqual(waiting, { done: true, result: null });
    assert.equal(worker.terminated, true);
    client.offer('a', new ArrayBuffer(2));
    assert.equal(client.start(record, frame), null);
    const none = createTerrainClient({ ...lists, makeWorker: () => { throw new Error('no workers here'); } });
    assert.equal(none.start(record, frame), null);
  } finally {
    console.warn = warn;
  }
});

test('streamer_buildThatWaits_isAskedOnceAFrame', async () => {
  let asked = 0;
  let ready = false;
  const none = { set() {} };
  const streamer = createStreamer({
    world: { *addTileSteps() {}, tile: (id) => ({ id }), removeTile() {} }, grid: { x0: 0, z0: 0, size: 500, cols: 1, rows: 1 },
    distances: { load: 100, unload: 100, buildingsLoad: -1, buildingsUnload: -1 }, fetchTile: async () => ({}),
    *buildTile() {
      while (!ready) { asked++; yield BUILD_WAITS; }
      return {};
    },
    *buildTileBuildings() { return {}; }, disposeTile() {}, scene: { add() {}, remove() {} }, fade: none, now: () => performance.now()
  });
  streamer.update({ x: 250, z: 250 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  streamer.tick(Infinity);
  streamer.tick(50);
  assert.equal(asked, 2);
  ready = true;
  streamer.tick(50);
  assert.equal(streamer.stats().layers.detail, 1);
});

test('fetchTile_onBytes_getsTheFileAsItCame', async () => {
  const json = new TextEncoder().encode('{"id":"1_1"}');
  const got = [];
  const response = (body) => ({ ok: true, status: 200, arrayBuffer: async () => body.buffer, json: async () => JSON.parse(new TextDecoder().decode(body)) });
  const fetchImpl = async (url) => (url.includes('/trees/') ? { ok: false, status: 404 } : response(url.endsWith('.json') ? json : new Uint8Array(4)));
  const files = await fetchTile('/', '1_1', { fetchImpl, onBytes: (id, bytes) => got.push([id, bytes]) });
  assert.deepEqual(files.json, { id: '1_1' });
  assert.deepEqual(got, [['1_1', json.buffer]]);
  assert.deepEqual((await fetchTile('/', '1_1', { fetchImpl })).json, { id: '1_1' });
});

test('wantsTerrainWorker_onlyWithTheSwitch', () => {
  assert.equal(wantsTerrainWorker(''), false);
  assert.equal(wantsTerrainWorker('?worker=0'), false);
});
