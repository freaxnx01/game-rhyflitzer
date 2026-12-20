import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROAD_BAKE_VERSION, roadBakeKey, encodeRoadBake, decodeRoadBake } from '../roadbake.js';

const KEYS = [{ key: 'white0.10.1', spec: { color: 'white', dash: 0.1, gap: 0.1 } }, { key: 'yellow0.30.1', spec: { color: 'yellow', dash: 0.3, gap: 0.1 } }];

function marks() {
  return [
    { keyIndex: 0, modern: false, tileLen: 0.2, dist: [0, 0.41, 0.83], left: [[10, 20], [10.4, 20.3], [10.8, 20.6]], right: [[11, 20], [11.4, 20.3], [11.8, 20.6]], hl: [5.0, 5.02, 5.05], hr: [5.01, 5.03, 5.06] },
    { keyIndex: 1, modern: true, tileLen: 0.4, dist: [0, 2.5], left: [[600, 10], [602, 11]], right: [[601, 10], [603, 11]], hl: [8.2, 8.1], hr: [8.3, 8.15] },
  ];
}
function discs() {
  return [
    { x: 100, z: 200, r: 5, modern: false, yRef: 10, y: [10, 10.01, 9.99, 10.02, 9.98] },
    { x: -50, z: 300, r: 3.5, modern: true, yRef: 12.3, y: [12.3, 12.31, 12.28, 12.33] },
  ];
}
// #2240 (A2, Task 2): ribbons are in roadIndex order (array index = roadIndex), not tiled -- buildRoadSurfaces
// already answers heightsFor(r, roadIndex, frame) by that same index, so no separate order field is needed.
function ribbons() {
  return [
    { n: 3, hl: Float32Array.of(5.0, 5.0199999, 5.05), hr: Float32Array.of(5.01, 5.03, 5.06) },
    { n: 2, hl: Float32Array.of(8.2, 8.1), hr: Float32Array.of(8.3, 8.15) },
  ];
}

test('roadBakeKey: chains the terrain bake key with the road bake version', () => {
  assert.equal(roadBakeKey('abcd-1234-n2-v1'), `abcd-1234-n2-v1-r${ROAD_BAKE_VERSION}`);
});

test('encodeRoadBake/decodeRoadBake: round-trips 2 marking records + 2 disc records', () => {
  const encoded = encodeRoadBake({ terrainKey: 'abcd-1234-n2-v1', profile: 'light', keys: KEYS, marks: marks(), discs: discs() });
  assert.ok(encoded instanceof Uint8Array);
  const { header, marks: gotMarks, discs: gotDiscs } = decodeRoadBake(encoded);

  assert.equal(header.terrainKey, 'abcd-1234-n2-v1');
  assert.equal(header.key, roadBakeKey('abcd-1234-n2-v1'));
  assert.equal(header.version, ROAD_BAKE_VERSION);
  assert.deepEqual(header.keys, KEYS);

  assert.equal(gotMarks.length, 2);
  assert.deepEqual(gotMarks.map((m) => m.order), [0, 1]);
  const srcMarks = marks();
  for (let i = 0; i < 2; i++) {
    assert.equal(gotMarks[i].keyIndex, srcMarks[i].keyIndex);
    assert.equal(gotMarks[i].modern, srcMarks[i].modern);
    assert.ok(Math.abs(gotMarks[i].tileLen - srcMarks[i].tileLen) <= 0.005);
    for (let k = 0; k < srcMarks[i].left.length; k++) {
      assert.ok(Math.abs(gotMarks[i].left[k][0] - srcMarks[i].left[k][0]) <= 0.005);
      assert.ok(Math.abs(gotMarks[i].left[k][1] - srcMarks[i].left[k][1]) <= 0.005);
      assert.ok(Math.abs(gotMarks[i].right[k][0] - srcMarks[i].right[k][0]) <= 0.005);
      assert.ok(Math.abs(gotMarks[i].right[k][1] - srcMarks[i].right[k][1]) <= 0.005);
      assert.ok(Math.abs(gotMarks[i].hl[k] - srcMarks[i].hl[k]) <= 0.005);
      assert.ok(Math.abs(gotMarks[i].hr[k] - srcMarks[i].hr[k]) <= 0.005);
      assert.ok(Math.abs(gotMarks[i].dist[k] - srcMarks[i].dist[k]) <= 0.001);
    }
  }

  assert.equal(gotDiscs.length, 2);
  assert.deepEqual(gotDiscs.map((d) => d.order), [0, 1]);
  const srcDiscs = discs();
  for (let i = 0; i < 2; i++) {
    assert.equal(gotDiscs[i].modern, srcDiscs[i].modern);
    assert.ok(Math.abs(gotDiscs[i].x - srcDiscs[i].x) <= 0.005);
    assert.ok(Math.abs(gotDiscs[i].z - srcDiscs[i].z) <= 0.005);
    assert.ok(Math.abs(gotDiscs[i].r - srcDiscs[i].r) <= 0.005);
    for (let k = 0; k < srcDiscs[i].y.length; k++) assert.ok(Math.abs(gotDiscs[i].y[k] - srcDiscs[i].y[k]) <= 0.005);
  }
});

// a real marking run has up to ~1000 samples; each delta is rounded to the cm, so it must be taken against the previous
// *decoded* sample -- against the exact one the rounding errors add up along the run (1.7 m on the full bake's longest run)
test('encodeRoadBake/decodeRoadBake: a long run does not drift (every sample within 0.5 cm, dist within 0.5 mm)', () => {
  const n = 1500, step = 4.0049, run = { keyIndex: 0, modern: false, tileLen: 0.2, left: [], right: [], hl: [], hr: [], dist: [] };
  for (let k = 0; k < n; k++) { run.left.push([10 + k * step, 20 + k * 0.0049]); run.right.push([11 + k * step, 20.0049 * k]); run.hl.push(5 + k * 0.0049); run.hr.push(5.0149 + k * 0.0049); run.dist.push(k * step); }
  const { marks: [got] } = decodeRoadBake(encodeRoadBake({ terrainKey: 'abcd-1234-n2-v1', profile: 'light', keys: KEYS, marks: [run], discs: [] }));
  for (let k = 0; k < n; k++) {
    for (const [a, b] of [[got.left[k][0], run.left[k][0]], [got.left[k][1], run.left[k][1]], [got.right[k][0], run.right[k][0]], [got.right[k][1], run.right[k][1]], [got.hl[k], run.hl[k]], [got.hr[k], run.hr[k]]]) assert.ok(Math.abs(a - b) <= 0.005 + 1e-9, `sample ${k}: ${a} vs ${b}`);
    assert.ok(Math.abs(got.dist[k] - run.dist[k]) <= 0.0005 + 1e-9, `dist ${k}: ${got.dist[k]} vs ${run.dist[k]}`);
  }
});

test('encodeRoadBake/decodeRoadBake (#2240 A2, Task 2): round-trips the ribbons section exactly, as float32', () => {
  const encoded = encodeRoadBake({ terrainKey: 'abcd-1234-n2-v1', profile: 'light', keys: KEYS, marks: [], discs: [], ribbons: ribbons() });
  const { header, ribbons: got } = decodeRoadBake(encoded);
  assert.equal(header.ribbons.count, 2);
  const want = ribbons();
  assert.equal(got.length, 2);
  for (let i = 0; i < 2; i++) {
    assert.equal(got[i].n, want[i].n);
    assert.ok(got[i].hl instanceof Float32Array);
    assert.ok(got[i].hr instanceof Float32Array);
    assert.deepEqual(Array.from(got[i].hl), Array.from(want[i].hl));
    assert.deepEqual(Array.from(got[i].hr), Array.from(want[i].hr));
  }
});

test('encodeRoadBake/decodeRoadBake (#2200): round-trips the rails and bounds sections exactly, between ribbons and marks', () => {
  const rails = [{ n: 2, hl: Float32Array.of(301.25, 301.5), hr: Float32Array.of(301.3, 301.55) }];
  const bounds = [{ n: 3, hl: Float32Array.of(290, 290.5, 291), hr: Float32Array.of(290.1, 290.6, 291.1) }];
  const got = decodeRoadBake(encodeRoadBake({ terrainKey: 'k', profile: 'light', keys: KEYS, marks: marks(), discs: discs(), ribbons: ribbons(), rails, bounds }));
  assert.equal(got.header.rails.count, 1);
  assert.equal(got.header.bounds.count, 1);
  assert.deepEqual(Array.from(got.bounds[0].hr), Array.from(bounds[0].hr));
  assert.equal(got.rails[0].n, 2);
  assert.deepEqual(Array.from(got.rails[0].hl), Array.from(rails[0].hl));
  assert.deepEqual(Array.from(got.rails[0].hr), Array.from(rails[0].hr));
  assert.equal(got.ribbons.length, 2);
  assert.equal(got.marks.length, 2);
  assert.equal(got.discs.length, 2);
});

test('encodeRoadBake: ribbons defaults to empty when omitted (marks/discs-only callers unaffected)', () => {
  const encoded = encodeRoadBake({ terrainKey: 'k', profile: 'light', keys: KEYS, marks: marks(), discs: discs() });
  const { header, ribbons } = decodeRoadBake(encoded);
  assert.equal(header.ribbons.count, 0);
  assert.deepEqual(ribbons, []);
});

test('decodeRoadBake (#2240 A2, Task 2): an RPB1 (version 1) buffer is rejected like a bad magic -- the whole roads bake falls back live', () => {
  const header = { format: 'RPB1', version: 1, key: 'k-r1', terrainKey: 'k', profile: 'light', keys: [], tile: 500, marks: { tiles: [], count: 0 }, discs: { tiles: [], count: 0 } };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const u8 = new Uint8Array(8 + headerBytes.length);
  u8.set(new TextEncoder().encode('RPB1'), 0);
  new DataView(u8.buffer).setUint32(4, headerBytes.length, true);
  u8.set(headerBytes, 8);
  assert.throws(() => decodeRoadBake(u8), /bad version/);
});

test('decodeRoadBake: a version mismatch throws', () => {
  const header = { format: 'RPB1', version: ROAD_BAKE_VERSION + 1, key: 'k-r99', terrainKey: 'k', profile: 'light', keys: [], tile: 500, marks: { tiles: [], count: 0 }, discs: { tiles: [], count: 0 } };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const u8 = new Uint8Array(8 + headerBytes.length);
  u8.set(new TextEncoder().encode('RPB1'), 0);
  new DataView(u8.buffer).setUint32(4, headerBytes.length, true);
  u8.set(headerBytes, 8);
  assert.throws(() => decodeRoadBake(u8), /bad version/);
});

test('decodeRoadBake: a bad magic byte throws', () => {
  const encoded = encodeRoadBake({ terrainKey: 'k', profile: 'light', keys: [], marks: [], discs: [] });
  const bad = encoded.slice(); bad[0] = bad[0] ^ 0xff;
  assert.throws(() => decodeRoadBake(bad));
});

test('encodeRoadBake: a mark delta exceeding int16 range throws (fail fast, like fieldbake.js toCm)', () => {
  const bad = [{ keyIndex: 0, modern: false, tileLen: 0.2, dist: [0, 1], left: [[0, 0], [1000, 0]], right: [[1, 0], [1001, 0]], hl: [5, 5], hr: [5, 5] }];
  assert.throws(() => encodeRoadBake({ terrainKey: 'k', profile: 'light', keys: KEYS, marks: bad, discs: [] }), /int16 range/);
});

test('encodeRoadBake: a disc offset exceeding int16 range throws', () => {
  const bad = [{ x: 0, z: 0, r: 5, modern: false, yRef: 10, y: [10, 1000] }];
  assert.throws(() => encodeRoadBake({ terrainKey: 'k', profile: 'light', keys: [], marks: [], discs: bad }), /int16 range/);
});
