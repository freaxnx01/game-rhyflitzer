import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringArrays, ringIndexArray } from '../ringdisc.js';

// #2200: ringdisc.js writes RingGeometry(0, r, seg, 3) + rotateX(-PI / 2) + translate(x, 0, z) straight into typed arrays
test('ringArrays: (seg + 1) * 4 vertices, the centre ring at (x, z), the outer ring r out, uv 0..1 across the disc', () => {
  const { pos, uv, count } = ringArrays(100, -40, 6, 14);
  assert.equal(count, 60);
  assert.equal(pos.length, 180);
  for (let k = 0; k < 15; k++) { assert.equal(pos[k * 3], 100); assert.equal(pos[k * 3 + 2], -40); assert.equal(uv[k * 2], 0.5); }
  for (let k = 45; k < 60; k++) assert.ok(Math.abs(Math.hypot(pos[k * 3] - 100, pos[k * 3 + 2] + 40) - 6) < 1e-4);
  assert.ok(Math.abs(pos[45 * 3 + 2] + 40) < 1e-4);   // theta 0: +x, z unchanged
  assert.ok(Math.abs(pos[(45 + 7) * 3] - 94.1) < 0.1);   // theta ~ PI: -x
  assert.ok(pos[(45 + 3) * 3 + 2] < -40);   // theta ~ PI / 2: the ring's +y turned to -z by rotateX(-PI / 2)
});
test('ringIndexArray: two triangles per quad, 3 rings of seg quads, shared per seg', () => {
  const idx = ringIndexArray(14);
  assert.equal(idx.length, 3 * 14 * 6);
  assert.deepEqual(Array.from(idx.slice(0, 6)), [0, 15, 1, 15, 16, 1]);
  assert.equal(ringIndexArray(14), idx);
});
