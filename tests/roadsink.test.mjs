// #1293: test_smoke.py::test_wheels_do_not_sink_into_the_road[osm] in Node -- the road ribbons as they are drawn, against the ground the
// car drives on, at the same sampled points (junction discs left out: they are raised over the ribbons and answered by discSurfH).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHochrheinNode } from '../pipeline/hochrhein-node.mjs';
import { ribbonFrame, ribbonHeights, ribbonFinish } from '../hochrhein-roadbuild.js';
import { sampled, trisHeightAt } from '../world.js';

const CELL = 8, key = (i, j) => i + ',' + j;
const { HDATA, HW, RB } = await loadHochrheinNode({ fitN: 2, baked: true, roads: true });
const roads = HDATA.layout.roads.filter((r) => !r.bridge);

function drawnRibbon(r) {
  const profile = RB.onProfile(r) ? RB.roadHeightFn(r) : null, hAt = (p, t) => (profile ? profile(p, t) : HW.terrain.terrainH(p[0], p[1])) + 0.04;
  const frame = ribbonFrame(r.pts, r.w / 2, true, RB.roadClipFn(r)), { hl, hr } = ribbonHeights(frame, hAt, true);
  return ribbonFinish(frame, hl, hr, r.w / 2, 8).pos;
}

function drawnGrid() {
  const grid = new Map();
  for (const r of roads) if (!r.modern) {
    const pos = drawnRibbon(r);
    for (let k = 0; k < pos.length; k += 9) {
      const tri = pos.subarray(k, k + 9), xs = [tri[0], tri[3], tri[6]], zs = [tri[2], tri[5], tri[8]];
      for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++) for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++) {
        if (!grid.has(key(i, j))) grid.set(key(i, j), []);
        grid.get(key(i, j)).push(tri);
      }
    }
  }
  return grid;
}

function roadPoints() {
  const pts = [];
  for (const r of roads) for (let i = 0; i < r.pts.length - 1; i++) {
    const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1], len = Math.hypot(x1 - x0, z1 - z0) || 1, nx = -(z1 - z0) / len, nz = (x1 - x0) / len;
    for (const [t, o] of [[0, 0], [0.5, 0], [0.4, 0.7], [0.6, -0.7]]) pts.push([x0 + (x1 - x0) * t + nx * o * r.w / 2, z0 + (z1 - z0) * t + nz * o * r.w / 2]);
  }
  return pts;
}

test('the car drives on the highest drawn road ribbon, at most 8 cm under it (#1293)', () => {
  const grid = drawnGrid(), sunk = []; let done = 0;
  for (const [x, z] of roadPoints()) {
    if (!sampled(x, z, 10) || HW.bridges.onBridge(x, z, 1e4) || HW.view.waterLevelAt(x, z, 1e4) !== null) continue;
    const drawn = Math.max(-Infinity, ...(grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []).map((tri) => trisHeightAt(tri, x, z)));
    if (drawn === -Infinity) continue;
    done++;
    const depth = drawn - HW.view.groundAt(x, z, drawn);
    if (depth >= 0.08) sunk.push({ at: [Math.round(x), Math.round(z)], depth });
  }
  assert.ok(done > 3000, `only ${done} points on a drawn road`);
  assert.deepEqual(sunk, []);
});
