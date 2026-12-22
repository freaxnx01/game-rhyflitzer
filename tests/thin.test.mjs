// #2203: pure position-hash thinning for the light graphics profile -- no DOM, consumes no random numbers, so
// every light load and every light multiplayer peer sees the identical kept set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitHash, keepAt, thinList, THIN_SALT } from '../thin.js';

test('unitHash: in [0, 1), stable for equal input, differs for another salt', () => {
  for (let i = 0; i < 200; i++) { const u = unitHash(i * 3.7, -i * 1.3, 11); assert.ok(u >= 0 && u < 1); }
  assert.equal(unitHash(12.34, -56.78, 5), unitHash(12.34, -56.78, 5));
  assert.notEqual(unitHash(12.34, -56.78, 5), unitHash(12.34, -56.78, 6));
});

test('keepAt: keep >= 1 is always true without hashing; a 0.5 grid keeps 45-55%', () => {
  assert.equal(keepAt(123.456, -789.012, 1, 3), true);
  assert.equal(keepAt(1e9, -1e9, 1, 3), true);   // never hashes a position for keep >= 1
  let kept = 0, total = 0;
  for (let x = 0; x < 200; x += 3) for (let z = 0; z < 200; z += 3) { total++; if (keepAt(x, z, 0.5, 9)) kept++; }
  const frac = kept / total;
  assert.ok(frac >= 0.45 && frac <= 0.55, `kept ${frac}`);
});

test('thinList: keep >= 1 returns the same array object; keep < 1 keeps a stable subset, order preserved', () => {
  const list = Array.from({ length: 500 }, (_, i) => [i % 30, Math.floor(i / 30) * 3]);
  assert.equal(thinList(list, 1, 1), list);
  const a = thinList(list, 0.5, 7), b = thinList(list, 0.5, 7);
  assert.ok(a.length > 0 && a.length < list.length);
  assert.deepEqual(a, b);
  const idx = a.map((t) => list.indexOf(t));
  assert.deepEqual(idx, [...idx].sort((p, q) => p - q), 'original order preserved');
});

test('thinList: a custom xz accessor reads the position from another shape', () => {
  const list = [{ x: 1, z: 1 }, { x: 50, z: 50 }, { x: 99, z: 2 }];
  const out = thinList(list, 0.5, 4, (t) => [t.x, t.z]);
  assert.ok(out.every((t) => list.includes(t)));
});

test('THIN_SALT: one distinct salt per thinned class', () => {
  const salts = Object.values(THIN_SALT);
  assert.equal(new Set(salts).size, salts.length);
});
