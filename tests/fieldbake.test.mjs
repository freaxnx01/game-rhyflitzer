import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_BAKE_VERSION, encodeFieldBake, decodeFieldBake } from '../fieldbake.js';

const near = (a, b, eps = 0.005) => { assert.equal(a.length, b.length); for (let k = 0; k < a.length; k++) assert.ok(Math.abs(a[k] - b[k]) <= eps, `index ${k}: ${a[k]} vs ${b[k]}`); };

test('encodeFieldBake/decodeFieldBake: round trips 3 records over 2 tiles within 0.005 m', () => {
  const records = [
    { list: 0, index: 0, cx: 10, cz: 10, y: Float32Array.from([10.01, 10.12, 10.23]), coarse: [[0, 1, 2]] },
    { list: 0, index: 1, cx: 520, cz: 10, y: Float32Array.from([11.5, 11.6, 11.7, 11.8]), coarse: [[0, 1, 2], [0, 2, 3]] },
    { list: 1, index: 0, cx: 10, cz: 10, y: Float32Array.from([9.9, 10.0]), coarse: [] },
  ];
  const encoded = encodeFieldBake({ terrainKey: 'abcd-1234-n2-v1', profile: 'light', records });
  assert.ok(encoded instanceof Uint8Array);
  const { header, lists } = decodeFieldBake(encoded);

  assert.equal(header.terrainKey, 'abcd-1234-n2-v1');
  assert.equal(header.version, FIELD_BAKE_VERSION);
  assert.equal(FIELD_BAKE_VERSION, 4);
  assert.deepEqual(header.counts, [2, 1]);
  assert.equal(header.tiles.length, 2);

  assert.equal(lists[0].size, 2); assert.equal(lists[1].size, 1);
  near(lists[0].get(0).y, records[0].y);
  near(lists[0].get(1).y, records[1].y);
  near(lists[1].get(0).y, records[2].y);

  const r0 = lists[0].get(0);
  assert.ok(r0.coarse instanceof Uint16Array);
  assert.deepEqual(Array.from(r0.coarse), [0, 1, 2]);
  assert.deepEqual(Array.from(lists[0].get(1).coarse), [0, 1, 2, 0, 2, 3]);
  assert.equal(lists[1].get(0).coarse.length, 0);
});

test('encodeFieldBake/decodeFieldBake: a parcel with n = 0 (no triangles) survives', () => {
  const records = [{ list: 0, index: 3, cx: 0, cz: 0, y: new Float32Array(0), coarse: [] }];
  const encoded = encodeFieldBake({ terrainKey: 'k', profile: 'light', records });
  const { lists } = decodeFieldBake(encoded);
  assert.equal(lists[0].get(3).y.length, 0);
  assert.equal(lists[0].get(3).coarse.length, 0);
});

test('decodeFieldBake: an FPB2 (pre-coarse) buffer is rejected the same way as a bad magic', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([1, 2]), coarse: [] }];
  const encoded = encodeFieldBake({ terrainKey: 'k', profile: 'light', records });
  const fpb1 = encoded.slice();
  fpb1.set(new TextEncoder().encode('FPB2'), 0);
  assert.throws(() => decodeFieldBake(fpb1), /bad magic/);
  const bad = encoded.slice(); bad[0] = bad[0] ^ 0xff;
  assert.throws(() => decodeFieldBake(bad), /bad magic/);
});

test('decodeFieldBake: a truncated buffer throws', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([1, 2, 3]), coarse: [[0, 1, 2]] }];
  const encoded = encodeFieldBake({ terrainKey: 'k', profile: 'light', records });
  assert.throws(() => decodeFieldBake(encoded.slice(0, encoded.length - 4)));
});

test('encodeFieldBake: a non-finite value throws', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([1, NaN, 3]), coarse: [] }];
  assert.throws(() => encodeFieldBake({ terrainKey: 'k', profile: 'light', records }));
});

test('encodeFieldBake: an offset outside int16 range throws', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([0, 1000]), coarse: [] }];
  assert.throws(() => encodeFieldBake({ terrainKey: 'k', profile: 'light', records }));
});

test('encodeFieldBake: a coarse index above 65535 throws, naming uint16', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([1, 2, 3]), coarse: [[0, 1, 65536]] }];
  assert.throws(() => encodeFieldBake({ terrainKey: 'k', profile: 'light', records }), /uint16/);
});

test('encodeFieldBake/decodeFieldBake: the splits per pass survive, a parcel without any gets none', () => {
  const y = Float32Array.from([1, 2, 3]), splits = [[[0, 1]], [[1, 3], [2, 3]]];
  const records = [
    { list: 0, index: 0, cx: 0, cz: 0, y, coarse: [[0, 1, 2]], splits },
    { list: 0, index: 1, cx: 0, cz: 0, y, coarse: [[0, 1, 2]] },
  ];
  const { lists } = decodeFieldBake(encodeFieldBake({ terrainKey: 'k', profile: 'light', records }));
  assert.deepEqual(lists[0].get(0).splits, splits);
  assert.deepEqual(lists[0].get(1).splits, []);
  assert.deepEqual(Array.from(lists[0].get(1).coarse), [0, 1, 2]);
});

test('encodeFieldBake: a split index above 65535 throws, naming uint16', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([1]), coarse: [], splits: [[[0, 65536]]] }];
  assert.throws(() => encodeFieldBake({ terrainKey: 'k', profile: 'light', records }), /uint16/);
});
