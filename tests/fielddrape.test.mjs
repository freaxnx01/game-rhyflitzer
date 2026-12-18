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
