// #2210: bake step 1 — terrainpatch.js and fielddrape.js extracted verbatim from game.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { terrainPatches } from '../terrainpatch.js';
import { drapeField, FIELD_LIFT } from '../fielddrape.js';

test('bake step 1 (#2210): the extracted modules import no three.js and touch no DOM', () => {
  for (const f of ['terrainpatch.js', 'fielddrape.js']) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /from 'three|\bwindow\.|\bdocument\.|localStorage/, f);
  }
});

test('terrainPatches_SealFitEdges_CopiesFitEdgeOntoNeighbouringCutCell', () => {
  const CUT_N = 2, FIT_N = 1, CUT_CELLS = new Map([['0,0', new Float32Array(9)]]), FIT_CELLS = new Map([['1,0', new Float32Array([5, 5, 7, 7])]]);
  terrainPatches({ CUT_N, FIT_N, CUT_CELLS, FIT_CELLS }).sealFitEdges();
  const p = CUT_CELLS.get('0,0');
  assert.deepEqual([p[2], p[5], p[8]], [5, 6, 7]);   // the cell's east column = the fit cell's west edge
  assert.equal(p[0], 0);
});

test('drapeField_FlatSquare_LiesFieldLiftOverGroundFaceUp', () => {
  const f = { ring: [[0, 0], [10, 0], [10, 10], [0, 10]] }, triangulate = () => [[0, 1, 2], [0, 2, 3]];
  const d = drapeField(f, { triangulate, terrainH: () => 3, depotRect: null, refine: false });
  assert.ok(d.draped.length >= 2);
  for (const t of d.draped) { for (const [, y] of t) assert.equal(y, 3 + FIELD_LIFT); assert.equal(t.ids.length, 3); }
  assert.deepEqual([d.cx, d.cz], [5, 5]);
});

test('drapeField_DepotRectCoversTheSquare_ReturnsNull', () => {
  const f = { ring: [[0, 0], [10, 0], [10, 10], [0, 10]] }, triangulate = () => [[0, 1, 2], [0, 2, 3]];
  assert.equal(drapeField(f, { triangulate, terrainH: () => 3, depotRect: { x0: -5, x1: 15, z0: -5, z1: 15 }, refine: false }), null);
});
