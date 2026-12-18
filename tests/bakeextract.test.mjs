// #2210: bake step 1 — terrainpatch.js extracted verbatim from game.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { terrainPatches } from '../terrainpatch.js';

test('terrainpatch.js: imports no three.js and touches no DOM', () => {
  const src = readFileSync(new URL('../terrainpatch.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from 'three|\bwindow\.|\bdocument\.|localStorage/);
});

test('terrainPatches_SealFitEdges_CopiesFitEdgeOntoNeighbouringCutCell', () => {
  const CUT_N = 2, FIT_N = 1, CUT_CELLS = new Map([['0,0', new Float32Array(9)]]), FIT_CELLS = new Map([['1,0', new Float32Array([5, 5, 7, 7])]]);
  terrainPatches({ CUT_N, FIT_N, CUT_CELLS, FIT_CELLS }).sealFitEdges();
  const p = CUT_CELLS.get('0,0');
  assert.deepEqual([p[2], p[5], p[8]], [5, 6, 7]);   // the cell's east column = the fit cell's west edge
  assert.equal(p[0], 0);
});
