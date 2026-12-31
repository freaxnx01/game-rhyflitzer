// #1551 final review I2: a tile request that never settles must fail after its deadline, so the streamer marks it failed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchTile, fetchOk, TILE_FETCH_TIMEOUT_MS } from '../poc/webgpu-zuerich/js/zuerich-tile-fetch.js';

// A fetch that never answers on its own and only rejects when its signal aborts, like a stalled request.
const hangingFetch = (url, init) => new Promise((resolve, reject) => {
  init.signal.addEventListener('abort', () => reject(init.signal.reason));
});

const okFetch = (url) => Promise.resolve({
  ok: true, status: 200, json: async () => ({ url }), arrayBuffer: async () => new ArrayBuffer(4)
});

const docFetch = (doc) => Promise.resolve({
  ok: true, status: 200, json: async () => doc, arrayBuffer: async () => new ArrayBuffer(4)
});

test('fetchTile_hangingRequest_rejectsAfterTheTimeout', async () => {
  await assert.rejects(fetchTile('./data/', '1_2', { fetchImpl: hangingFetch, timeoutMs: 20 }), { name: 'TimeoutError' });
});

test('fetchTile_passesASignalToEveryRequest', async () => {
  const signals = [];
  const files = await fetchTile('./data/', '1_2', { fetchImpl: (url, init) => { signals.push(init?.signal); return okFetch(url); } });
  assert.equal(signals.length, 3);
  assert.ok(signals.every((signal) => signal instanceof AbortSignal));
  assert.deepEqual(files.json, { url: './data/tiles/1_2.json' });
  assert.equal(files.zth.byteLength, 4);
});

// #1900: the tile's street-tree sidecar (data/trees/<id>.json, TRE1) loads with the tile; a missing
// file means the tile has no register trees, any other failure fails the tile like the other files.
test('fetchTile_treeSidecar_loadsItsRowsWithTheTile', async () => {
  const rows = [[1.5, -2.5, 12.3, 7.1, 0], [2.5, -3.5, 9.1, 5.0, 1]];
  const files = await fetchTile('./data/', '1_2', {
    fetchImpl: (url) => (url.endsWith('trees/1_2.json') ? docFetch({ format: 'TRE1', trees: rows }) : okFetch(url))
  });
  assert.deepEqual(files.trees, rows);
});

test('fetchTile_noTreeSidecar_treesAreEmptyAndTheTileStillLoads', async () => {
  const files = await fetchTile('./data/', '1_2', {
    fetchImpl: (url) => (url.endsWith('trees/1_2.json') ? Promise.resolve({ ok: false, status: 404 }) : okFetch(url))
  });
  assert.deepEqual(files.trees, []);
  assert.deepEqual(files.json, { url: './data/tiles/1_2.json' });
  assert.equal(files.zth.byteLength, 4);
});

test('fetchTile_treeSidecarFails_theTileFails', async () => {
  await assert.rejects(fetchTile('./data/', '1_2', {
    fetchImpl: (url) => (url.endsWith('trees/1_2.json') ? Promise.resolve({ ok: false, status: 500 }) : okFetch(url))
  }), /trees\/1_2\.json: 500/);
});

test('fetchTile_treeSidecarHangs_rejectsAfterTheTimeout', async () => {
  await assert.rejects(fetchTile('./data/', '1_2', {
    fetchImpl: (url, init) => (url.endsWith('trees/1_2.json') ? hangingFetch(url, init) : okFetch(url)),
    timeoutMs: 20
  }), { name: 'TimeoutError' });
});

test('fetchOk_nonOkStatus_throws', async () => {
  await assert.rejects(fetchOk('x', undefined, async () => ({ ok: false, status: 404 })), /x: 404/);
});

// #2445: the tile's ground colour map (the bake's .gc.webp) loads with the tile when its index entry says gnd -- decoded
// off the main thread, with its own catch, so a failed map never fails the tile.
test('fetchTile_withoutGnd_groundIsNullAndNoMapIsRequested', async () => {
  const requests = [];
  const files = await fetchTile('./data/', '1_2', {
    fetchImpl: (url) => { requests.push(url); return okFetch(url); },
    entry: { bytes: 113447 }
  });
  assert.equal(files.ground, null);
  assert.ok(requests.every((url) => !url.endsWith('.gc.webp')), 'no ground map was requested');
});

test('fetchTile_withGnd_returnsTheDecodedBitmap', async () => {
  const bitmap = { closed: 0, close() { this.closed++; } };
  const decodes = [];
  const files = await fetchTile('./data/', '1_2', {
    fetchImpl: (url) => url.endsWith('tiles/1_2.gc.webp')
      ? Promise.resolve({ ok: true, status: 200, blob: async () => ({ blob: true }) })
      : okFetch(url),
    entry: { gnd: 1 },
    decodeImage: async (blob, options) => { decodes.push({ blob, options }); return bitmap; },
    bytesOf: () => new Uint8Array(1)
  });
  assert.equal(files.ground, bitmap);
  assert.deepEqual(files.json, { url: './data/tiles/1_2.json' });
  assert.equal(files.zth.byteLength, 4);
  assert.deepEqual(decodes, [{ blob: { blob: true }, options: { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } }]);
});

test('fetchTile_failedMapRequest_warnsAndTheTileStillLoads', async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    // #2446: the tile's material map is requested beside the colour map and loads here, so the one warning is the colour map's
    const files = await fetchTile('./data/', '1_2', {
      fetchImpl: (url) => {
        if (url.endsWith('.gc.webp')) return Promise.resolve({ ok: false, status: 404 });
        return url.endsWith('.gm.png') ? Promise.resolve({ ok: true, status: 200, blob: async () => ({ material: true }) }) : okFetch(url);
      },
      entry: { gnd: 1 },
      decodeImage: async (blob) => { if (!blob.material) throw new Error('decode broke'); return { close() {} }; },
      bytesOf: () => new Uint8Array(1)
    });
    assert.equal(files.ground, null, 'the failed map gives ground: null');
    assert.deepEqual(files.json, { url: './data/tiles/1_2.json' }, 'the tile still loads');
    assert.equal(files.zth.byteLength, 4);
    assert.equal(warnings.length, 1, 'the failure is logged once');
    assert.match(String(warnings[0]), /1_2/);
  } finally {
    console.warn = warn;
  }
});

test('timeout_isTwentySeconds', () => {
  assert.equal(TILE_FETCH_TIMEOUT_MS, 20000);
});
