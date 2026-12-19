import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_BAKE_VERSION, encodeFieldBake, decodeFieldBake } from '../fieldbake.js';

const near = (a, b, eps = 0.005) => { assert.equal(a.length, b.length); for (let k = 0; k < a.length; k++) assert.ok(Math.abs(a[k] - b[k]) <= eps, `index ${k}: ${a[k]} vs ${b[k]}`); };

test('encodeFieldBake/decodeFieldBake: round trips 3 records over 2 tiles within 0.005 m', () => {
  const records = [
    { list: 0, index: 0, cx: 10, cz: 10, y: Float32Array.from([10.01, 10.12, 10.23]), pts: [[1, 2], [3, 4], [5, 6]], tris: [[0, 1, 2]] },
    { list: 0, index: 1, cx: 520, cz: 10, y: Float32Array.from([11.5, 11.6, 11.7, 11.8]), pts: [[0, 0], [1, 0], [1, 1], [0, 1]], tris: [[0, 1, 2], [0, 2, 3]] },
    { list: 1, index: 0, cx: 10, cz: 10, y: Float32Array.from([9.9, 10.0]), pts: [[-1, -2], [-3, -4]], tris: [] },
  ];
  const encoded = encodeFieldBake({ terrainKey: 'abcd-1234-n2-v1', profile: 'light', records });
  assert.ok(encoded instanceof Uint8Array);
  const { header, lists } = decodeFieldBake(encoded);

  assert.equal(header.terrainKey, 'abcd-1234-n2-v1');
  assert.equal(header.version, FIELD_BAKE_VERSION);
  assert.deepEqual(header.counts, [2, 1]);
  assert.equal(header.tiles.length, 2);

  assert.equal(lists[0].size, 2); assert.equal(lists[1].size, 1);
  near(lists[0].get(0).y, records[0].y);
  near(lists[0].get(1).y, records[1].y);
  near(lists[1].get(0).y, records[2].y);

  const r0 = lists[0].get(0);
  assert.ok(r0.pts instanceof Float32Array); assert.ok(r0.tris instanceof Uint32Array);
  assert.equal(r0.pts.length, records[0].pts.length * 2);
  for (let k = 0; k < records[0].pts.length; k++) { assert.equal(r0.pts[k * 2], Math.fround(records[0].pts[k][0])); assert.equal(r0.pts[k * 2 + 1], Math.fround(records[0].pts[k][1])); }
  assert.deepEqual(Array.from(r0.tris), [0, 1, 2]);

  const r1 = lists[1].get(0);   // n = 2 points, no triangles
  assert.equal(r1.pts.length, 4); assert.equal(r1.tris.length, 0);
});

test('encodeFieldBake/decodeFieldBake: a parcel with n = 0 (no triangles) survives', () => {
  const records = [{ list: 0, index: 3, cx: 0, cz: 0, y: new Float32Array(0), pts: [], tris: [] }];
  const encoded = encodeFieldBake({ terrainKey: 'k', profile: 'light', records });
  const { lists } = decodeFieldBake(encoded);
  assert.equal(lists[0].get(3).y.length, 0);
  assert.equal(lists[0].get(3).pts.length, 0);
  assert.equal(lists[0].get(3).tris.length, 0);
});

test('decodeFieldBake: an FPB1 (pre-topology) buffer is rejected the same way as a bad magic', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([1, 2]), pts: [[0, 0], [1, 1]], tris: [] }];
  const encoded = encodeFieldBake({ terrainKey: 'k', profile: 'light', records });
  const fpb1 = encoded.slice();
  fpb1.set(new TextEncoder().encode('FPB1'), 0);
  assert.throws(() => decodeFieldBake(fpb1), /bad magic/);
  const bad = encoded.slice(); bad[0] = bad[0] ^ 0xff;
  assert.throws(() => decodeFieldBake(bad), /bad magic/);
});

test('decodeFieldBake: a truncated buffer throws', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([1, 2, 3]), pts: [[0, 0], [1, 0], [1, 1]], tris: [[0, 1, 2]] }];
  const encoded = encodeFieldBake({ terrainKey: 'k', profile: 'light', records });
  assert.throws(() => decodeFieldBake(encoded.slice(0, encoded.length - 4)));
});

test('encodeFieldBake: a non-finite value throws', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([1, NaN, 3]), pts: [[0, 0], [1, 0], [1, 1]], tris: [] }];
  assert.throws(() => encodeFieldBake({ terrainKey: 'k', profile: 'light', records }));
});

test('encodeFieldBake: an offset outside int16 range throws', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([0, 1000]), pts: [[0, 0], [1, 1]], tris: [] }];
  assert.throws(() => encodeFieldBake({ terrainKey: 'k', profile: 'light', records }));
});
