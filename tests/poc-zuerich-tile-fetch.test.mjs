// #1551 final review I2: a tile request that never settles must fail after its deadline, so the streamer marks it failed.
// #2445: the tile's ground colour map (tiles/<id>.gc.webp) loads with the files when the index entry says gnd -- decoded
// off the main thread, its request and decode under their own catch, so a failing map never fails the tile.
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

// A fake bitmap: close() counts, so a test can say the tile closed it exactly once.
function fakeBitmaps() {
  const made = [];
  return {
    made,
    decode: async (blob, options) => {
      const bitmap = { blob, options, closed: 0, close() { this.closed += 1; } };
      made.push(bitmap);
      return bitmap;
    }
  };
}

// A fetch impl whose map request answers what the test wants; everything else is a plain ok response.
function mapFetch(mapAnswer) {
  return (url) => url.endsWith('.gc.webp')
    ? (typeof mapAnswer === 'function' ? mapAnswer(url) : Promise.resolve(mapAnswer))
    : okFetch(url);
}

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

test('timeout_isTwentySeconds', () => {
  assert.equal(TILE_FETCH_TIMEOUT_MS, 20000);
});

// ------------------------------------------------------------------ #2445: the ground colour map

test('fetchTile_noGroundEntry_makesNoMapRequest', async () => {
  const asked = [];
  const files = await fetchTile('./data/', '1_2', {
    fetchImpl: (url) => { asked.push(url); return okFetch(url); },
    entry: { bytes: 1 }        // no gnd: the bake left this tile without a map
  });
  assert.deepEqual(files, { json: { url: './data/tiles/1_2.json' }, zth: files.zth, trees: [], ground: null });
  assert.ok(files.zth.byteLength === 4);
  assert.ok(!asked.some((url) => url.endsWith('.gc.webp')), 'no map request without gnd');
});

test('fetchTile_groundEntry_decodesTheBitmapOffTheMainThread', async () => {
  const bitmaps = fakeBitmaps();
  const blob = { size: 8 };
  const files = await fetchTile('./data/', '1_2', {
    fetchImpl: mapFetch(Promise.resolve({ ok: true, status: 200, blob: async () => blob })),
    entry: { gnd: 1 },
    decodeBitmap: bitmaps.decode
  });
  assert.equal(files.ground, bitmaps.made[0], 'the decoded bitmap travels with the files');
  assert.equal(files.ground.blob, blob);
  assert.deepEqual(files.ground.options, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  assert.equal(files.ground.closed, 0);
  assert.deepEqual(files.trees, [], 'the sidecar still loads');
  assert.equal(files.zth.byteLength, 4);
});

test('fetchTile_groundMapFails_warnsAndTheTileStillLoads', async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  const bitmaps = fakeBitmaps();
  try {
    const files = await fetchTile('./data/', '1_2', {
      fetchImpl: mapFetch(Promise.resolve({ ok: false, status: 500 })),
      entry: { gnd: 1 },
      decodeBitmap: bitmaps.decode
    });
    assert.equal(files.ground, null, 'the tile keeps its procedural colour');
    assert.deepEqual(files.json, { url: './data/tiles/1_2.json' }, 'the tile itself loads');
    assert.equal(warnings.length, 1, 'the map failure is logged, not thrown');
    assert.match(String(warnings[0][0]), /1_2/);
  } finally {
    console.warn = warn;
  }
});

test('fetchTile_groundMapDecodeFails_warnsAndTheTileStillLoads', async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const files = await fetchTile('./data/', '1_2', {
      fetchImpl: mapFetch(Promise.resolve({ ok: true, status: 200, blob: async () => ({ size: 8 }) })),
      entry: { gnd: 1 },
      decodeBitmap: async () => { throw new Error('broken webp'); }
    });
    assert.equal(files.ground, null);
    assert.equal(files.zth.byteLength, 4, 'the tile still loads');
    assert.equal(warnings.length, 1);
  } finally {
    console.warn = warn;
  }
});

test('fetchTile_coreFileFails_closesTheBitmapTheMapAlreadyDecoded', async () => {
  const bitmaps = fakeBitmaps();
  // the map answers before the heights request fails: the bitmap exists and must not leak
  await assert.rejects(fetchTile('./data/', '1_2', {
    fetchImpl: (url) => (url.endsWith('.zth')
      ? Promise.resolve({ ok: false, status: 500, json: async () => ({}) })
      : (url.endsWith('.gc.webp')
        ? Promise.resolve({ ok: true, status: 200, blob: async () => ({ size: 8 }) })
        : okFetch(url))),
    entry: { gnd: 1 },
    decodeBitmap: bitmaps.decode
  }), /zth: 500/);
  assert.equal(bitmaps.made.length, 1);
  assert.equal(bitmaps.made[0].closed, 1, 'the tile failed, so its map\'s bitmap is closed');
});
