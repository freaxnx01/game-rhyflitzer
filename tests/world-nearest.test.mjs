// #2186: nearestOnPolyline must stay bit-identical while its per-segment allocation and hypot go away, and while
// callers gain a box pre-reject. A seeded randomised equality test is the gate: Object.is on d, t, i against the
// old body, pasted here as `reference`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearestOnPolyline, polylineBox, outsideBox } from '../world.js';
import { mulberry32 } from '../delivery.js';

// the body nearestOnPolyline had before #2186 -- kept here only as the equality test's reference
function reference(pts, x, z) {
  let best = { d: Infinity, t: 0, i: 0 }, acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, L = Math.sqrt(L2);
    const u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
    const d = Math.hypot(x - ax - dx * u, z - az - dz * u);
    if (d < best.d) best = { d, t: acc + u * L, i };
    acc += L;
  }
  return best;
}

function randomPolyline(rng, n) {
  const pts = []; let x = (rng() - 0.5) * 2000, z = (rng() - 0.5) * 2000;
  for (let i = 0; i < n; i++) {
    pts.push([x, z]);
    if (rng() < 0.08) continue;   // repeated vertex: a zero-length segment
    const big = rng() < 0.02;
    const scale = big ? 1e6 : rng() < 0.05 ? 1e-6 : 50;
    x += (rng() - 0.5) * scale; z += (rng() - 0.5) * scale;
  }
  return pts;
}

test('nearestOnPolyline: matches the pre-#2186 body bit-for-bit over randomised polylines and points', () => {
  const rng = mulberry32(2186);
  for (let p = 0; p < 3000; p++) {
    const n = p === 0 ? 0 : p === 1 ? 1 : 2 + Math.floor(rng() * 299);
    const pts = randomPolyline(rng, n);
    for (let q = 0; q < 40; q++) {
      let x, z;
      const pick = rng();
      if (pts.length && pick < 0.3) { const v = pts[Math.floor(rng() * pts.length)]; x = v[0]; z = v[1]; }
      else if (pts.length > 1 && pick < 0.6) { const i = Math.floor(rng() * (pts.length - 1)), t = rng(); x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t; z = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t; }
      else { x = (rng() - 0.5) * 5000; z = (rng() - 0.5) * 5000; }
      const got = nearestOnPolyline(pts, x, z), want = reference(pts, x, z);
      assert.ok(Object.is(got.d, want.d), `d: ${got.d} vs ${want.d} (pts=${JSON.stringify(pts)}, x=${x}, z=${z})`);
      assert.ok(Object.is(got.t, want.t), `t: ${got.t} vs ${want.t} (pts=${JSON.stringify(pts)}, x=${x}, z=${z})`);
      assert.ok(Object.is(got.i, want.i), `i: ${got.i} vs ${want.i} (pts=${JSON.stringify(pts)}, x=${x}, z=${z})`);
    }
  }
});

test('nearestOnPolyline: an empty polyline is the identity best (d Infinity, t 0, i 0)', () => {
  assert.deepEqual(nearestOnPolyline([], 3, 4), { d: Infinity, t: 0, i: 0 });
});

// #2186: underLiftedDeck/onBank/inGuardBleed/presents.js's underDeck reject almost every query by box before the
// nearest-point search; the box must never reject a point the search would have accepted.
test('polylineBox/outsideBox: a point the box calls outside never has d <= reach', () => {
  const rng = mulberry32(917);
  for (let p = 0; p < 500; p++) {
    const pts = randomPolyline(rng, 2 + Math.floor(rng() * 20));
    if (pts.length < 2) continue;
    const reach = rng() * 50;
    const box = polylineBox(pts, reach);
    for (let q = 0; q < 20; q++) {
      const x = (rng() - 0.5) * 4000, z = (rng() - 0.5) * 4000;
      if (outsideBox(box, x, z)) assert.ok(nearestOnPolyline(pts, x, z).d > reach, `box said outside but d <= reach at ${x},${z}`);
    }
  }
});

test('polylineBox/outsideBox: a vertex, and a point exactly reach away from one, are never outside', () => {
  const pts = [[0, 0], [10, 0], [10, 10]], reach = 5;
  const box = polylineBox(pts, reach);
  assert.equal(outsideBox(box, 0, 0), false);
  assert.equal(outsideBox(box, 10, 10), false);
  assert.equal(outsideBox(box, 0, reach), false);
  assert.equal(outsideBox(box, -reach, 0), false);
});
