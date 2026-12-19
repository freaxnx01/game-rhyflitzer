import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topologyFrom, fieldTopology, liftField, drapedFrom, drapeField, drapeFieldBaked } from '../fielddrape.js';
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

const holey = { ring: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [[[30, 30], [30, 60], [60, 60], [60, 30]]] };

test('topologyFrom(f, coarse) equals fieldTopology for a parcel with a hole and one cut by a depotRect', () => {
  const depotRect = { x0: 40, z0: -5, x1: 70, z1: 25 };
  for (const [fx, o] of [[f, opts], [holey, opts], [holey, { ...opts, depotRect }]]) {
    const coarse = o.triangulate(fx.ring, fx.holes || []);
    assert.deepEqual(topologyFrom(fx, coarse, o), fieldTopology(fx, o));
  }
});

test('topologyFrom(f, []) is null', () => {
  assert.equal(topologyFrom(f, [], opts), null);
});

test('drapeFieldBaked with baked coarse triangles skips triangulate and equals drapeFieldBaked without', () => {
  const { pts, tris } = fieldTopology(holey, opts);
  const y = liftField(pts, tris, terrainH);
  const coarse = opts.triangulate(holey.ring, holey.holes);
  const trap = { ...opts, triangulate: () => { throw new Error('triangulate should not run when coarse is given'); } };
  const r = drapeFieldBaked(holey, y, trap, coarse);
  assert.equal(r.live, false);
  assert.deepEqual(r.d, drapeFieldBaked(holey, y, opts).d);
});

test('drapeFieldBaked with coarse whose point count no longer matches y falls back to a live drape', () => {
  const coarse = opts.triangulate(f.ring, f.holes);
  const { d, live } = drapeFieldBaked(f, new Float32Array(1), opts, coarse);
  assert.equal(live, true);
  assert.deepEqual(d, drapeField(f, opts));
});
