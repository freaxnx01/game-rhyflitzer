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
