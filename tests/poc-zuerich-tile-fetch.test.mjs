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

test('fetchTile_hangingRequest_rejectsAfterTheTimeout', async () => {
  await assert.rejects(fetchTile('./data/', '1_2', { fetchImpl: hangingFetch, timeoutMs: 20 }), { name: 'TimeoutError' });
});

test('fetchTile_passesASignalToBothRequests', async () => {
  const signals = [];
  const files = await fetchTile('./data/', '1_2', { fetchImpl: (url, init) => { signals.push(init?.signal); return okFetch(url); } });
  assert.equal(signals.length, 2);
  assert.ok(signals.every((signal) => signal instanceof AbortSignal));
  assert.deepEqual(files.json, { url: './data/tiles/1_2.json' });
  assert.equal(files.zth.byteLength, 4);
});

test('fetchOk_nonOkStatus_throws', async () => {
  await assert.rejects(fetchOk('x', undefined, async () => ({ ok: false, status: 404 })), /x: 404/);
});

test('timeout_isTwentySeconds', () => {
  assert.equal(TILE_FETCH_TIMEOUT_MS, 20000);
});
