import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weldTris } from '../world.js';

const tri = (a, b, c, ids) => Object.assign([a, b, c], ids ? { ids } : {});
const A = [0, 1, 0], B = [4, 2, 0], C = [0, 3, 4], D = [4, 4, 4];

test('weldTris (#2147): corners with the same id share one vertex, triangles keep order and winding', () => {
  const { pos, index } = weldTris([tri(A, B, C, [0, 1, 2]), tri(B, D, C, [1, 3, 2])]);
  assert.equal(pos.length / 3, 4);
  assert.deepEqual(index, [0, 1, 2, 1, 3, 2]);
  assert.deepEqual(pos.slice(0, 3), A);
  assert.deepEqual(index.map((v) => pos.slice(v * 3, v * 3 + 3)), [A, B, C, B, D, C]);
});

test('weldTris (#2147): a triangle without ids (a band cut) gets its own vertices', () => {
  const { pos, index } = weldTris([tri(A, B, C, [0, 1, 2]), tri(B, D, C)]);
  assert.equal(pos.length / 3, 6);
  assert.deepEqual(index, [0, 1, 2, 3, 4, 5]);
});

test('weldTris (#2147): no triangles, no vertices', () => {
  assert.deepEqual(weldTris([]), { pos: [], index: [] });
});
