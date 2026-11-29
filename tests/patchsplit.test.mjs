import { test } from 'node:test';
import assert from 'node:assert/strict';
import { triLerp, triLerpFlip, patchH, splitFlip } from '../world.js';

// #1265: a 1 m patch sub-cell can be split along either diagonal, so its triangles reach at most 1 m across a trough wall
// whatever the wall's direction (with one fixed diagonal up to 1.41 m: grass stood up in front of the Zürcherstrasse's walls)
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('triLerpFlip_matchesTheCornersAndSplitsAlongUEqualsV', () => {
  for (const [u, v, h] of [[0, 0, 1], [0, 1, 2], [1, 1, 3], [1, 0, 4]]) close(triLerpFlip(1, 2, 3, 4, u, v), h);
  close(triLerpFlip(0, 0, 0, 1, 0.5, 0.5), 0);     // on the a-c diagonal: the mean of a and c
  close(triLerpFlip(0, 0, 0, 1, 0.75, 0.25), 1 * 0.75 - 0.25 * 1);   // in a, d, c: a + (d - a) u + (c - d) v
  close(triLerp(0, 0, 0, 1, 0.5, 0.5), 0.5);       // the b-d diagonal of the same cell: the mean of b and d
});

test('patchH_takesEachSubCellsOwnDiagonal', () => {
  const p = new Float32Array([0, 1, 0, 0]);   // n = 1: a = 0, d = 1, b = 0, c = 0
  close(patchH(p, 1, 0.5, 0.5), 0.5);                          // b-d split: the mean of b and d
  close(patchH(p, 1, 0.5, 0.5, new Uint8Array([1])), 0);       // a-c split: the mean of a and c
  close(patchH(p, 1, 0.5, 0.5, new Uint8Array([0])), 0.5);
});

// the diagonal whose reach across the wall (|diagonal . normal| in sub-cell units) is the smaller one
const reach = (nx, nz, flip) => Math.max(Math.abs(nx), Math.abs(nz), Math.abs(flip ? nx + nz : nx - nz));
test('splitFlip_keepsTheReachAcrossTheWallWithinOneMetre', () => {
  for (let deg = 0; deg < 360; deg += 5) {
    const a = deg * Math.PI / 180, nx = Math.cos(a), nz = Math.sin(a);
    assert.ok(reach(nx, nz, splitFlip(nx, nz)) <= 1 + 1e-9, `${deg} deg`);
  }
  assert.equal(splitFlip(-0.29, 0.96), true);    // the Zürcherstrasse's south wall by the A3: 1.25 m with the b-d diagonal, 0.96 with a-c
  assert.equal(splitFlip(0.707, 0.707), false);  // a wall at 45 deg the other way keeps b-d (reach 0.71)
});
