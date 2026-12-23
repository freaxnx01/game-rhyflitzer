// #2163: datacache.js puts the device's copy of a data file in front of the early fetch and fills it after the load
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cachedFetch, fillCache, dataCacheOn, storeKey, DATA_CACHE_TIMEOUT_MS, DATA_CACHE_READ_TIMEOUT_MS } from '../datacache.js';
import { fnv1a } from '../terrainbake.js';

const bytes = (s) => new TextEncoder().encode(s);
const A = bytes('alpha-bytes'), B = bytes('bravo');
const HASHES = { './a.bin': { hash: fnv1a(A), size: A.byteLength }, './b.bin': { hash: fnv1a(B), size: B.byteLength } };
const hashOf = (buf) => fnv1a(new Uint8Array(buf));
const netResponse = (u8) => ({ ok: true, arrayBuffer: async () => u8.slice().buffer });
const newLog = () => ({ hits: [], misses: [] });

function fakeFetch(map = { './a.bin': A, './b.bin': B }) {
  const calls = [];
  const fn = async (url, opts) => { calls.push([url, opts]); return netResponse(map[url]); };
  return { fn, calls };
}

test('storeKey_prefixesTheUrl', () => { assert.equal(storeKey('./a.bin'), 'data:./a.bin'); assert.equal(DATA_CACHE_TIMEOUT_MS, 1500); assert.equal(DATA_CACHE_READ_TIMEOUT_MS, 20000); });

test('cachedFetch_validEntry_noNetwork', async () => {
  const net = fakeFetch(), log = newLog();
  const get = async (k) => (k === 'data:./a.bin' ? { hash: HASHES['./a.bin'].hash, buf: A.slice().buffer } : null);
  const r = await cachedFetch({ hashes: HASHES, get, fetchFn: net.fn, log })('./a.bin', { priority: 'low' });
  assert.equal(r.ok, true);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), A);
  assert.equal(net.calls.length, 0);
  assert.deepEqual(log, { hits: ['./a.bin'], misses: [] });
});

test('cachedFetch_otherHash_fetches', async () => {
  const net = fakeFetch(), log = newLog();
  const get = async () => ({ hash: 'deadbeef', buf: A.slice().buffer });
  const r = await cachedFetch({ hashes: HASHES, get, fetchFn: net.fn, log })('./a.bin', { priority: 'low' });
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), A);
  assert.deepEqual(net.calls, [['./a.bin', { priority: 'low' }]]);
  assert.deepEqual(log, { hits: [], misses: ['./a.bin'] });
});

test('cachedFetch_truncatedEntry_fetches', async () => {
  const net = fakeFetch(), log = newLog();
  const get = async () => ({ hash: HASHES['./a.bin'].hash, buf: A.slice(0, 3).buffer });
  await cachedFetch({ hashes: HASHES, get, fetchFn: net.fn, log })('./a.bin');
  assert.equal(net.calls.length, 1);
});

test('cachedFetch_malformedEntry_fetches', async () => {
  for (const bad of [null, undefined, {}, { hash: HASHES['./a.bin'].hash, buf: 'x' }, 'text']) {
    const net = fakeFetch(), log = newLog();
    await cachedFetch({ hashes: HASHES, get: async () => bad, fetchFn: net.fn, log })('./a.bin');
    assert.equal(net.calls.length, 1, JSON.stringify(bad));
    assert.deepEqual(log.misses, ['./a.bin']);
  }
});

test('cachedFetch_storeThrows_fetches', async () => {
  const net = fakeFetch(), log = newLog();
  const r = await cachedFetch({ hashes: HASHES, get: async () => { throw new Error('blocked'); }, fetchFn: net.fn, log })('./a.bin');
  assert.equal(r.ok, true);
  assert.equal(net.calls.length, 1);
});

test('cachedFetch_storeHangs_fetchesAfterTheTimeout', async () => {
  const net = fakeFetch(), log = newLog();
  const r = await cachedFetch({ hashes: HASHES, get: () => new Promise(() => {}), fetchFn: net.fn, log, timeoutMs: 20 })('./a.bin');
  assert.equal(r.ok, true);
  assert.equal(net.calls.length, 1);
  assert.deepEqual(log.misses, ['./a.bin']);
});

test('cachedFetch_unknownUrl_plainFetch', async () => {
  const net = fakeFetch({ './c.bin': B }), log = newLog();
  let asked = 0;
  await cachedFetch({ hashes: HASHES, get: async () => { asked++; return null; }, fetchFn: net.fn, log })('./c.bin', { priority: 'low' });
  assert.equal(asked, 0);
  assert.deepEqual(net.calls, [['./c.bin', { priority: 'low' }]]);
  assert.deepEqual(log, { hits: [], misses: [] });
});

test('cachedFetch_storeAnswersButTheReadIsSlow_stillAHit', async () => {
  const net = fakeFetch(), log = newLog();
  const get = async (k) => { if (k === 'data:probe') return undefined; await new Promise((r) => setTimeout(r, 40)); return { hash: HASHES['./a.bin'].hash, buf: A.slice().buffer }; };
  await cachedFetch({ hashes: HASHES, get, fetchFn: net.fn, log, timeoutMs: 10 })('./a.bin');
  assert.equal(net.calls.length, 0);
  assert.deepEqual(log.hits, ['./a.bin']);
});

test('cachedFetch_readHangsAfterTheStoreAnswered_fetchesAfterTheReadTimeout', async () => {
  const net = fakeFetch(), log = newLog();
  const get = (k) => (k === 'data:probe' ? Promise.resolve(undefined) : new Promise(() => {}));
  await cachedFetch({ hashes: HASHES, get, fetchFn: net.fn, log, timeoutMs: 10, readTimeoutMs: 30 })('./a.bin');
  assert.equal(net.calls.length, 1);
  assert.deepEqual(log.misses, ['./a.bin']);
});

test('cachedFetch_storeAskedOnceForAllFiles', async () => {
  const net = fakeFetch(), log = newLog(), keys = [];
  const fetchA = cachedFetch({ hashes: HASHES, get: async (k) => { keys.push(k); return null; }, fetchFn: net.fn, log });
  await Promise.all([fetchA('./a.bin'), fetchA('./b.bin')]);
  assert.deepEqual(keys.filter((k) => k === 'data:probe').length, 1);
});

test('fillCache_matchingBytes_storedUnderTheKey', async () => {
  const net = fakeFetch(), sets = [];
  const stored = await fillCache({ urls: ['./a.bin'], hashes: HASHES, set: async (k, v) => { sets.push([k, v]); return true; }, fetchFn: net.fn, hashOf });
  assert.deepEqual(stored, ['./a.bin']);
  assert.deepEqual(net.calls, [['./a.bin', { cache: 'force-cache' }]]);
  assert.equal(sets.length, 1);
  assert.equal(sets[0][0], 'data:./a.bin');
  assert.equal(sets[0][1].hash, HASHES['./a.bin'].hash);
  assert.deepEqual(new Uint8Array(sets[0][1].buf), A);
});

test('fillCache_bytesOfAnotherDeploy_notStored', async () => {
  const net = fakeFetch({ './a.bin': bytes('alpha-BYTES') });   // same length, other content
  let sets = 0;
  const stored = await fillCache({ urls: ['./a.bin'], hashes: HASHES, set: async () => { sets++; return true; }, fetchFn: net.fn, hashOf });
  assert.deepEqual(stored, []);
  assert.equal(sets, 0);
});

test('fillCache_oneFails_theNextIsStillTried', async () => {
  const C = bytes('charlie'), hashes = { ...HASHES, './c.bin': { hash: fnv1a(C), size: C.byteLength } };
  const fetchFn = async (url) => { if (url === './a.bin') throw new Error('offline'); return netResponse(url === './b.bin' ? B : C); };
  const set = async (k) => k !== 'data:./b.bin';   // b: quota exceeded
  const stored = await fillCache({ urls: ['./a.bin', './b.bin', './c.bin'], hashes, set, fetchFn, hashOf });
  assert.deepEqual(stored, ['./c.bin']);
});

test('fillCache_oneAtATime', async () => {
  let open = 0, most = 0;
  const step = async () => { open++; most = Math.max(most, open); await new Promise((r) => setTimeout(r, 5)); };
  const fetchFn = async (url) => { await step(); open--; return netResponse(url === './a.bin' ? A : B); };
  const set = async () => { await step(); open--; return true; };
  const stored = await fillCache({ urls: ['./a.bin', './b.bin'], hashes: HASHES, set, fetchFn, hashOf });
  assert.deepEqual(stored, ['./a.bin', './b.bin']);
  assert.equal(most, 1);
});

test('dataCacheOn_queryWinsOverBlocked', () => {
  assert.equal(dataCacheOn({ search: '', blocked: false }), true);
  assert.equal(dataCacheOn({ search: '', blocked: true }), false);
  assert.equal(dataCacheOn({ search: '?datacache=0', blocked: false }), false);
  assert.equal(dataCacheOn({ search: '?gfx=light&datacache=1', blocked: true }), true);
});
