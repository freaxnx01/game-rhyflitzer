import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topologyFrom, fieldTopology, refineLight, surfaceLive, surfaceBaked, liftField, drapedFrom, drapeField, drapeFieldBaked } from '../fielddrape.js';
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

// a meadow on a flat top that breaks off into a steep river bank: the ground falls 6 m between z = 20 and z = 26
const bankH = (x, z) => 20 - Math.min(6, Math.max(0, z - 20));
const bankField = { ring: [[0, 0], [40, 0], [40, 40], [0, 40]], holes: [] };
const bankOpts = { ...opts, terrainH: bankH };
// the most a triangle's plane stands over the ground, sampled inside it
function worstGap({ pts, tris, y }) {
  let worst = 0;
  for (const [a, b, c] of tris) for (let u = 0; u <= 12; u++) for (let v = 0; v <= 12 - u; v++) {
    const s = u / 12, q = v / 12, o = 1 - s - q;
    const x = o * pts[a][0] + s * pts[b][0] + q * pts[c][0], z = o * pts[a][1] + s * pts[b][1] + q * pts[c][1];
    worst = Math.max(worst, o * y[a] + s * y[b] + q * y[c] - bankH(x, z));
  }
  return worst;
}

test('surfaceLive in the light profile does not float a meadow over a river bank', () => {
  const { pts, tris } = fieldTopology(bankField, bankOpts);
  assert.ok(worstGap({ pts, tris, y: liftField(pts, tris, bankH) }) > 3, 'the unrefined parcel must show the defect');
  assert.ok(worstGap(surfaceLive(bankField, bankOpts)) < 2);
});

test('surfaceBaked replays the baked splits to exactly the live light surface, without asking the terrain', () => {
  const live = surfaceLive(bankField, bankOpts);
  const topo = fieldTopology(bankField, bankOpts);
  const { splits } = refineLight(topo.pts, topo.tris, bankH);
  assert.ok(splits.length > 0);
  const trap = { ...bankOpts, terrainH: () => { throw new Error('terrainH should not run on the baked path'); } };
  const baked = surfaceBaked(bankField, live.y, trap, opts.triangulate(bankField.ring, []), splits);
  assert.equal(baked.live, false);
  assert.deepEqual(baked.s, live);
});
