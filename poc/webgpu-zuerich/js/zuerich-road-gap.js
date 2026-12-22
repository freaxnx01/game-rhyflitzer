// #2472: the Zürich metre grid's road-edge gap -- how far the road edge stands over the ground beside it, the main game's
// ground grid (#2422, groundgap.js) ported to the Zürich PoC. The pure parts (classification, stats, the samples along a
// road ribbon's edges, the post transforms and the storage) live here, node-tested; the instanced mesh and the wiring are
// createRoadGapPosts and main.js. Thresholds and colours are taken over from #2422 unchanged (A1).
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
