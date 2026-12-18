import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_BAKE_VERSION, encodeFieldBake, decodeFieldBake } from '../fieldbake.js';

const near = (a, b, eps = 0.005) => { assert.equal(a.length, b.length); for (let k = 0; k < a.length; k++) assert.ok(Math.abs(a[k] - b[k]) <= eps, `index ${k}: ${a[k]} vs ${b[k]}`); };

test('encodeFieldBake/decodeFieldBake: round trips 3 records over 2 tiles within 0.005 m', () => {
  const records = [
    { list: 0, index: 0, cx: 10, cz: 10, y: Float32Array.from([10.01, 10.12, 10.23]) },
    { list: 0, index: 1, cx: 520, cz: 10, y: Float32Array.from([11.5, 11.6, 11.7, 11.8]) },
    { list: 1, index: 0, cx: 10, cz: 10, y: Float32Array.from([9.9, 10.0]) },
  ];
  const encoded = encodeFieldBake({ terrainKey: 'abcd-1234-n2-v1', profile: 'light', records });
  assert.ok(encoded instanceof Uint8Array);
  const { header, lists } = decodeFieldBake(encoded);

  assert.equal(header.terrainKey, 'abcd-1234-n2-v1');
  assert.equal(header.version, FIELD_BAKE_VERSION);
  assert.deepEqual(header.counts, [2, 1]);
  assert.equal(header.tiles.length, 2);

  assert.equal(lists[0].size, 2); assert.equal(lists[1].size, 1);
  near(lists[0].get(0), records[0].y);
  near(lists[0].get(1), records[1].y);
  near(lists[1].get(0), records[2].y);
});

test('encodeFieldBake/decodeFieldBake: a parcel with n = 0 (no triangles) survives', () => {
  const records = [{ list: 0, index: 3, cx: 0, cz: 0, y: new Float32Array(0) }];
  const encoded = encodeFieldBake({ terrainKey: 'k', profile: 'light', records });
  const { lists } = decodeFieldBake(encoded);
  assert.equal(lists[0].get(3).length, 0);
});

test('decodeFieldBake: a flipped magic byte throws', () => {
  const encoded = encodeFieldBake({ terrainKey: 'k', profile: 'light', records: [] });
  const bad = encoded.slice(); bad[0] = bad[0] ^ 0xff;
  assert.throws(() => decodeFieldBake(bad));
});

test('decodeFieldBake: a truncated buffer throws', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([1, 2, 3]) }];
  const encoded = encodeFieldBake({ terrainKey: 'k', profile: 'light', records });
  assert.throws(() => decodeFieldBake(encoded.slice(0, encoded.length - 4)));
});

test('encodeFieldBake: a non-finite value throws', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([1, NaN, 3]) }];
  assert.throws(() => encodeFieldBake({ terrainKey: 'k', profile: 'light', records }));
});

test('encodeFieldBake: an offset outside int16 range throws', () => {
  const records = [{ list: 0, index: 0, cx: 0, cz: 0, y: Float32Array.from([0, 1000]) }];
  assert.throws(() => encodeFieldBake({ terrainKey: 'k', profile: 'light', records }));
});
