// #1551: the WorldView answers the car, flight and beam the same as a brute-force scan of the slice: the buildings near a
// point, the road edge nearest it, and the roads around it. The tiled view (later) implements the same shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sliceWorld, SLICE } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';

const world = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url)));
const slice = sliceWorld(world);
const view = viewFromSlice(slice);

const REACH = 40;   // m: zuerich-driveworld.js's nearestRoad only looks this far for a road

// 500 points over the slice, the same on every run (mulberry32).
function seededPoints(count, seed) {
  let a = seed;
  const random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Array.from({ length: count }, () => [
    SLICE.x0 + random() * (SLICE.x1 - SLICE.x0),
    SLICE.z0 + random() * (SLICE.z1 - SLICE.z0)
  ]);
}
const POINTS = seededPoints(500, 1551);

function segmentDistance(x, z, [ax, az], [bx, bz]) {
  const ex = bx - ax;
  const ez = bz - az;
  const len2 = ex * ex + ez * ez;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / len2));
  return Math.hypot(x - (ax + ex * t), z - (az + ez * t));
}

function ringDistance(x, z, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) best = Math.min(best, segmentDistance(x, z, ring[i], ring[(i + 1) % ring.length]));
  return best;
}

function polylineDistance(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, segmentDistance(x, z, pts[i - 1], pts[i]));
  return best;
}

test('viewFromSlice_buildingsNear_equalsBruteForce', () => {
  let hits = 0;
  for (const [x, z] of POINTS) {
    const expected = slice.buildings
      .filter((b) => pointInRing(x, z, b.ring) || ringDistance(x, z, b.ring) <= 10)
      .map((b) => b.id)
      .sort((a, b) => a - b);
    const got = view.buildingsNear(x, z, 10).map((b) => b.id).sort((a, b) => a - b);
    assert.deepEqual(got, expected, `buildings near (${x.toFixed(1)}, ${z.toFixed(1)})`);
    hits += expected.length;
  }
  assert.ok(hits > 200, `the points meet buildings (${hits})`);
});

test('viewFromSlice_nearestRoad_equalsBruteForce', () => {
  let compared = 0;
  for (const [x, z] of POINTS) {
    let best = null;
    for (const road of slice.roads) {
      for (let i = 1; i < road.pts.length; i++) {
        const distance = segmentDistance(x, z, road.pts[i - 1], road.pts[i]);
        const gap = distance - road.w / 2;
        if (!best || gap < best.gap) best = { gap, distance, bridges: new Set([Boolean(road.bridge)]) };
        else if (Math.abs(gap - best.gap) < 1e-9) best.bridges.add(Boolean(road.bridge));   // a tie: either flag is right
      }
    }
    const got = view.nearestRoad(x, z);
    if (best.distance > REACH) {
      assert.ok(got.gap >= best.gap - 1e-6, `no nearer road than the nearest at (${x.toFixed(1)}, ${z.toFixed(1)})`);
      continue;
    }
    assert.ok(Math.abs(got.gap - best.gap) <= 1e-6, `gap at (${x.toFixed(1)}, ${z.toFixed(1)}): ${got.gap} vs ${best.gap}`);
    assert.ok(best.bridges.has(got.bridge), `bridge flag at (${x.toFixed(1)}, ${z.toFixed(1)})`);
    compared++;
  }
  assert.ok(compared > 400, `most points lie near a road (${compared})`);
});

test('viewFromSlice_roadsNear_holdsEveryRoadWithinTheRadius', () => {
  for (const [x, z] of POINTS.slice(0, 100)) {
    const got = new Set(view.roadsNear(x, z, 200));
    for (const road of slice.roads) {
      if (polylineDistance(x, z, road.pts) <= 200) assert.ok(got.has(road), `road ${road.id} near (${x.toFixed(1)}, ${z.toFixed(1)})`);
    }
  }
});

test('viewFromSlice_waterRingsNear_equalsBruteForce', () => {
  const rings = slice.water.flatMap((body) => body.rings);
  let wet = 0;
  for (const [x, z] of POINTS) {
    const expected = rings.filter((ring) => pointInRing(x, z, ring) || ringDistance(x, z, ring) <= 10);
    const got = view.waterRingsNear(x, z, 10);
    assert.equal(got.length, expected.length, `water rings near (${x.toFixed(1)}, ${z.toFixed(1)})`);
    assert.ok(expected.every((ring) => got.includes(ring)));
    if (rings.some((ring) => pointInRing(x, z, ring))) wet++;
  }
  assert.ok(wet > 10, `some points lie in the water (${wet})`);
});

test('viewFromSlice_noTerrain_heightZero', () => {
  assert.equal(view.heightAt(0, 0), 0);
  assert.equal(view.heightAt(-800, 700), 0);
  assert.equal(view.bridges.groundAt(0, 0, Infinity), 0);
  assert.equal(view.bridges.surfaceAt(0, 0, 0), null);
  assert.deepEqual(view.bridges.wallsNear(0, 0, 10, 0), []);
  assert.deepEqual(view.box, SLICE);
});
