// #2472: the Zürich metre grid's road-edge gap -- how far the road edge stands over the ground beside it, the main game's
// ground grid (#2422, groundgap.js) ported to the Zürich PoC. The pure parts (classification, stats, the samples along a
// road ribbon's edges, the post transforms and the storage) live here, node-tested; the instanced mesh and the wiring are
// createRoadGapPosts and main.js. Thresholds and colours are taken over from #2422 unchanged (A1).
import { roadRibbon } from './zuerich-geom.js';
import { ROAD_LIFT } from './zuerich-crossing-mesh.js';

export const GAP_OK = 0.1, GAP_WARN = 0.3;   // m: up to 10 cm the edge sits on the ground, up to 30 cm it is a step, beyond it floats

// green: on the ground; yellow: a step; red: floating; blue: the ground stands over the road edge
export function gapColor(gap) {
  if (gap < -GAP_OK) return [0.2, 0.5, 1];
  if (gap <= GAP_OK) return [0.2, 0.9, 0.2];
  return gap <= GAP_WARN ? [1, 0.85, 0.1] : [1, 0.15, 0.1];
}

export function gapStats(edges, carX, carZ) {
  if (!edges.length) return { n: 0, mean: null, max: null, near: null };
  let sum = 0, max = -Infinity, near = null, best = Infinity;
  for (const e of edges) {
    sum += e.gap; max = Math.max(max, e.gap);
    const d = Math.hypot(e.x - carX, e.z - carZ);
    if (d < best) { best = d; near = e.gap; }
  }
  return { n: edges.length, mean: sum / edges.length, max, near };
}

export function gapLine(s) {
  if (!s.n) return 'gap — no road edge near';
  return `gap near ${s.near.toFixed(2)} m · mean ${s.mean.toFixed(2)} · max ${s.max.toFixed(2)} · n ${s.n}`;
}

// m outside the edge the ground is sampled, along the ribbon's cross direction -- patrol checkRoad's convention: what the page
// draws beside the road decides whether the edge floats (#1535)
const EDGE_OUT = 0.5;
// m between the samples along a road ribbon edge (the ribbon's own RIBBON_STEP, zuerich-geom.js)
const EDGE_STEP = 2;
// how many posts the single instanced mesh can draw
const POST_CAP = 3000;
// m wide a post is
const POST_WIDTH = 0.12;

/**
 * A sample every `step` m along both edges of every ground road's ribbon (bridges are skipped: a deck has no ground beside
 * it), each { x, z, top, ground, gap }: the edge's height as the ribbon draws it (its vertices' ground + ROAD_LIFT, straight
 * between them, as patrol checkRoad interpolates) against the ground `EDGE_OUT` m outside the edge, along this edge minus
 * the other one. Samples beyond `r` of (cx, cz) are dropped; at most `cap` remain, the nearest first.
 */
export function roadEdgeSamples(roads, cx, cz, r, ground, step = EDGE_STEP, cap = POST_CAP) {
  const out = [];
  for (const road of roads) {
    if (road.bridge) continue;
    const { positions } = roadRibbon(road.pts, Math.max(road.w || 4, 2.5));
    if (positions.length === 0) continue;
    const count = positions.length / 6;
    for (const [edge, other] of [[0, 3], [3, 0]]) {   // the two vertices of every cross-section, x and z at +0 and +2
      let walked = 0;
      let nextAt = 0;
      for (let i = 1; i < count; i++) {
        const ax = positions[(i - 1) * 6 + edge], az = positions[(i - 1) * 6 + edge + 2];
        const bx = positions[i * 6 + edge], bz = positions[i * 6 + edge + 2];
        const segment = Math.hypot(bx - ax, bz - az);
        while (nextAt <= walked + segment + 1e-9) {
          const u = segment === 0 ? 0 : (nextAt - walked) / segment;
          const x = ax + (bx - ax) * u;
          const z = az + (bz - az) * u;
          const top = ground(ax, az) + (ground(bx, bz) - ground(ax, az)) * u + ROAD_LIFT;
          const oax = positions[(i - 1) * 6 + other], oaz = positions[(i - 1) * 6 + other + 2];
          const obx = positions[i * 6 + other], obz = positions[i * 6 + other + 2];
          const ox = x - (oax + (obx - oax) * u);
          const oz = z - (oaz + (obz - oaz) * u);
          const length = Math.hypot(ox, oz) || 1;
          const beside = ground(x + (ox / length) * EDGE_OUT, z + (oz / length) * EDGE_OUT);
          out.push({ x, z, top, ground: beside, gap: top - beside });
          nextAt += step;
        }
        walked += segment;
      }
    }
  }
  const kept = out.filter((s) => Math.hypot(s.x - cx, s.z - cz) <= r);
  kept.sort((a, b) => (a.x - cx) ** 2 + (a.z - cz) ** 2 - ((b.x - cx) ** 2 + (b.z - cz) ** 2));
  return kept.slice(0, cap);
}

/**
 * One post per sample for a unit box that spans y 0..1: from the lower of road top and ground to `rise` m over the higher,
 * `POST_WIDTH` m wide, in the gap's colour. The matrices are THREE's column-major 4x4 floats (scale + translate), the
 * colours its per-instance RGB triples.
 */
export function stiltTransforms(edges, rise = 0.3) {
  const matrices = new Float32Array(edges.length * 16);
  const colors = new Float32Array(edges.length * 3);
  edges.forEach((e, i) => {
    const lo = Math.min(e.top, e.ground);
    const hi = Math.max(e.top, e.ground) + rise;
    matrices.set([POST_WIDTH, 0, 0, 0, 0, hi - lo, 0, 0, 0, 0, POST_WIDTH, 0, e.x, lo, e.z, 1], i * 16);
    colors.set(gapColor(e.gap), i * 3);
  });
  return { matrices, colors };
}
