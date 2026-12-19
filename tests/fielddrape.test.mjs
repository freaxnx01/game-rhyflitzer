import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldTopology, liftField, drapedFrom, drapeField, drapeFieldBaked } from '../fielddrape.js';
import { triangulateRing } from '../triangulate.js';

const terrainH = () => 5;   // flat ground
const f = { ring: [[0, 0], [10, 0], [10, 10], [0, 10]], holes: [] };
const opts = { triangulate: triangulateRing, terrainH, depotRect: null, refine: false };

test('drapeField equals drapedFrom(fieldTopology, liftField) composed by hand', () => {
  const { pts, tris } = fieldTopology(f, opts);
  const y = liftField(pts, tris, terrainH);
  assert.deepEqual(drapeField(f, opts), drapedFrom(f, pts, tris, y));
});

test('drapeFieldBaked with the matching baked y gives the same draped as drapeField, and live: false', () => {
  const { pts, tris } = fieldTopology(f, opts);
  const y = liftField(pts, tris, terrainH);
  const { d, live } = drapeFieldBaked(f, y, opts);
  assert.equal(live, false);
  assert.deepEqual(d, drapeField(f, opts));
});

test('drapeFieldBaked with a short y falls back to drapeField live, and live: true', () => {
  const { d, live } = drapeFieldBaked(f, new Float32Array(1), opts);
  assert.equal(live, true);
  assert.deepEqual(d, drapeField(f, opts));
});

test('drapeFieldBaked with no topology (e.g. an empty ring) returns { d: null, live: false }', () => {
  const empty = { ring: [], holes: [] };
  assert.deepEqual(drapeFieldBaked(empty, null, opts), { d: null, live: false });
});

test('drapeFieldBaked with a matching baked topo skips fieldTopology and gives the same draped as drapeField', () => {
  const { pts, tris } = fieldTopology(f, opts);
  const y = liftField(pts, tris, terrainH);
  // a bogus triangulate: if the baked topo were ignored, this would blow up or change the result
  const trap = { ...opts, triangulate: () => { throw new Error('fieldTopology should not run when a matching topo is given'); } };
  const { d, live } = drapeFieldBaked(f, y, trap, { pts, tris });
  assert.equal(live, false);
  assert.deepEqual(d, drapeField(f, opts));
});

test('drapeFieldBaked with a baked topo whose point count no longer matches y falls back to a live fieldTopology', () => {
  const { pts, tris } = fieldTopology(f, opts);
  const y = liftField(pts, tris, terrainH);
  const staleTopo = { pts: pts.slice(0, -1), tris };   // one point short: stale data drift
  const { d, live } = drapeFieldBaked(f, y, opts, staleTopo);
  assert.equal(live, false);   // the recomputed topology's point count still matches y, so the baked y is reused
  assert.deepEqual(d, drapeField(f, opts));
});
