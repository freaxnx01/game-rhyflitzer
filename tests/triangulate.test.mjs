import { test } from 'node:test';
import assert from 'node:assert/strict';
import { triangulateRing } from '../triangulate.js';

test('triangulateRing: a square gives 2 triangles', () => {
  const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const tris = triangulateRing(square);
  assert.equal(tris.length, 2);
  for (const t of tris) assert.equal(t.length, 3);
});

test('triangulateRing: a closed square (last point repeats the first) gives the same result as the open one', () => {
  const open = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const closed = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  assert.deepEqual(triangulateRing(closed), triangulateRing(open));
});

test('triangulateRing: a square with a square hole gives 8 triangles, all indices valid', () => {
  const ring = [[0, 0], [4, 0], [4, 4], [0, 4]];
  const hole = [[1, 1], [1, 3], [3, 3], [3, 1]];
  const tris = triangulateRing(ring, [hole]);
  assert.equal(tris.length, 8);
  for (const [a, b, c] of tris) for (const i of [a, b, c]) assert.ok(i >= 0 && i < 8);
});

test('triangulateRing: never mutates its inputs', () => {
  const ring = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  const before = JSON.stringify(ring);
  triangulateRing(ring);
  assert.equal(JSON.stringify(ring), before);
});
