// #2741: a road ribbon with vertices only at its edges is a chord across the road, so crowned ground shows through its middle.
// Rows of vertices at least every 3 m across keep it on the ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roadRibbon, ribbonStrips } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

test('ribbonStrips_width_isARowAtLeastEvery3m', () => {
  const widths = [2.5, 3, 4, 5.5, 6, 7, 9, 11.1, 14];
  assert.deepEqual(widths.map(ribbonStrips), [1, 1, 2, 2, 2, 3, 3, 4, 5]);
});

test('roadRibbon_withStrips_spacesTheRowsEvenlyAcross', () => {
  const { positions, uvs, indices } = roadRibbon([[0, 0], [2, 0]], 9, 3);
  const z = Array.from({ length: 8 }, (_, v) => positions[v * 3 + 2]);
  assert.deepEqual(z, [4.5, 1.5, -1.5, -4.5, 4.5, 1.5, -1.5, -4.5]);
  const u = Array.from({ length: 8 }, (_, v) => uvs[v * 2]);
  u.forEach((value, v) => assert.ok(Math.abs(value - (v % 4) / 3) < 1e-6, `u ${value} at vertex ${v}`));
  assert.equal(indices.length, 3 * 6);
});

test('roadRibbon_withStrips_everyTriangleFacesUpAndTheAreaIsTheRoads', () => {
  const { positions: p, indices } = roadRibbon([[0, 0], [10, 0], [20, 0]], 11, 4);
  let area = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    const up = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
    assert.ok(up > 0, `triangle ${t / 3} faces down`);
    area += up / 2;
  }
  assert.ok(Math.abs(area - 220) < 1e-3, `area ${area}`);
});

test('roadRibbon_withoutStrips_isTheTwoRowRibbon', () => {
  const pts = [[0, 0], [5, 1], [9, 4]];
  assert.deepEqual(roadRibbon(pts, 11), roadRibbon(pts, 11, 1));
  assert.equal(roadRibbon([[0, 0], [2, 0]], 11).positions.length, 4 * 3);
});

test('roadRibbon_withStrips_degenerateLines_stayClean', () => {
  assert.equal(roadRibbon([[0, 0]], 11, 4).positions.length, 0);
  const repeated = roadRibbon([[0, 0], [0, 0], [2, 0]], 11, 4);
  assert.equal(repeated.positions.length, 2 * 5 * 3);
  assert.ok(repeated.positions.every(Number.isFinite));
});
