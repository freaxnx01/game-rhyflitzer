import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fnv1a, bakeKey, BAKE_VERSION, COARSE_FIT_VERSION, encodeTerrainBake, decodeTerrainBake, fineBakeKey, FINE_BAKE_VERSION, encodeFineBake, decodeFineBake } from '../terrainbake.js';

test('fnv1a: the known 32-bit FNV-1a hash of "a"', () => {
  assert.equal(fnv1a(new TextEncoder().encode('a')), 'e40c292c');
});

test('bakeKey: joins the two hashes, fitN and BAKE_VERSION', () => {
  assert.equal(bakeKey({ worldHash: 'aaaa', terrainHash: 'bbbb', fitN: 4 }), `aaaa-bbbb-n4-v${BAKE_VERSION}`);
});

test('bakeKey_coarseLattice_carriesTheCoarseFitVersion', () => {
  assert.equal(bakeKey({ worldHash: 'aaaa', terrainHash: 'bbbb', fitN: 2 }), `aaaa-bbbb-n2c${COARSE_FIT_VERSION}-v${BAKE_VERSION}`);
});

const GRID = { x0: 0, z0: 0, dx: 16, dz: 16 };

test('encodeTerrainBake/decodeTerrainBake: round trips two cut cells (one with base and flips) and one fit cell', () => {
  const CUT_N = 4, FIT_N = 2, cutLen = (CUT_N + 1) ** 2, fitLen = (FIT_N + 1) ** 2;
  const cut = new Map([
    ['0,0', { p: Float32Array.from({ length: cutLen }, (_, k) => 10 + k * 0.1), base: null, flips: null }],
    ['1,0', { p: Float32Array.from({ length: cutLen }, (_, k) => 20 - k * 0.1), base: Float32Array.from({ length: cutLen }, (_, k) => 19 - k * 0.1), flips: Uint8Array.from({ length: CUT_N * CUT_N }, (_, k) => k % 2) }],
  ]);
  const fit = new Map([['5,5', Float32Array.from({ length: fitLen }, (_, k) => 30 + k * 0.05)]]);
  const key = bakeKey({ worldHash: 'ab12cd34', terrainHash: 'ef56ab78', fitN: FIT_N });

  const encoded = encodeTerrainBake({ key, profile: 'full', fitN: FIT_N, CUT_N, grid: GRID, cut, fit });
  assert.ok(encoded instanceof Uint8Array);
  const decoded = decodeTerrainBake(encoded);

  assert.equal(decoded.header.key, key);
  assert.equal(decoded.header.CUT_N, CUT_N);
  assert.equal(decoded.header.fitN, FIT_N);
  assert.deepEqual(decoded.cut.map((c) => c.key).sort(), ['0,0', '1,0']);
  assert.deepEqual(decoded.fit.map((f) => f.key).sort(), ['5,5']);

  const near = (a, b, eps = 0.005) => { assert.equal(a.length, b.length); for (let k = 0; k < a.length; k++) assert.ok(Math.abs(a[k] - b[k]) <= eps, `index ${k}: ${a[k]} vs ${b[k]}`); };
  const c0 = decoded.cut.find((c) => c.key === '0,0'), c1 = decoded.cut.find((c) => c.key === '1,0'), f0 = decoded.fit.find((f) => f.key === '5,5');
  near(c0.p, cut.get('0,0').p); assert.equal(c0.base, null); assert.equal(c0.flips, null);
  near(c1.p, cut.get('1,0').p); near(c1.base, cut.get('1,0').base); assert.deepEqual(Array.from(c1.flips), Array.from(cut.get('1,0').flips));
  near(f0.p, fit.get('5,5'));
});

test('decodeTerrainBake: a flipped magic byte throws', () => {
  const encoded = encodeTerrainBake({ key: 'k', profile: 'full', fitN: 2, CUT_N: 4, grid: GRID, cut: new Map(), fit: new Map() });
  const bad = encoded.slice(); bad[0] = bad[0] ^ 0xff;
  assert.throws(() => decodeTerrainBake(bad));
});

test('decodeTerrainBake: a truncated buffer throws', () => {
  const CUT_N = 4, cutLen = (CUT_N + 1) ** 2;
  const cut = new Map([['0,0', { p: Float32Array.from({ length: cutLen }, () => 1), base: null, flips: null }]]);
  const encoded = encodeTerrainBake({ key: 'k', profile: 'full', fitN: 2, CUT_N, grid: GRID, cut, fit: new Map() });
  assert.throws(() => decodeTerrainBake(encoded.slice(0, encoded.length - 4)));
});

test('encodeTerrainBake: a non-finite value throws', () => {
  const CUT_N = 4, cutLen = (CUT_N + 1) ** 2;
  const p = Float32Array.from({ length: cutLen }, () => 1); p[3] = NaN;
  const cut = new Map([['0,0', { p, base: null, flips: null }]]);
  assert.throws(() => encodeTerrainBake({ key: 'k', profile: 'full', fitN: 2, CUT_N, grid: GRID, cut, fit: new Map() }));
});

// #2200: the fine bake (TFB1)
const fineCell = (v) => Float32Array.from({ length: 9 }, (_, k) => v + k * 0.1234567);
test('fineBakeKey_TerrainKey_ChainsFineVersion', () => {
  assert.equal(fineBakeKey('aa-bb-n2-v1'), `aa-bb-n2-v1-f${FINE_BAKE_VERSION}`);
});
test('encodeFineBake/decodeFineBake_TwoCalls_RoundTripExactPerCall', () => {
  const a = fineCell(10), b = fineCell(-3.3), c = fineCell(400.5);
  const fb = decodeFineBake(encodeFineBake({ key: 'k', profile: 'light', CUT_N: 2, calls: [[{ key: '1,2', p: a }, { key: '3,4', p: b }], [{ key: '1,2', p: c }]] }));
  assert.equal(fb.header.key, 'k');
  assert.deepEqual(Array.from(fb.get(0, '1,2')), Array.from(a));   // exact: float32 in, float32 out
  assert.deepEqual(Array.from(fb.get(0, '3,4')), Array.from(b));
  assert.deepEqual(Array.from(fb.get(1, '1,2')), Array.from(c));   // the same cell drawn again in a later call
  assert.equal(fb.get(1, '3,4'), undefined);
  assert.equal(fb.get(2, '1,2'), undefined);
  assert.notEqual(fb.get(0, '1,2'), fb.get(0, '1,2'));   // a fresh copy each time
});
test('decodeFineBake_TruncatedBody_Throws', () => {
  const u8 = encodeFineBake({ key: 'k', profile: 'light', CUT_N: 2, calls: [[{ key: '0,0', p: fineCell(1) }]] });
  assert.throws(() => decodeFineBake(u8.subarray(0, u8.byteLength - 1)), /length mismatch/);
});
test('encodeFineBake_WrongCellLength_Throws', () => {
  assert.throws(() => encodeFineBake({ key: 'k', profile: 'light', CUT_N: 2, calls: [[{ key: '0,0', p: new Float32Array(4) }]] }), /length mismatch/);
});
