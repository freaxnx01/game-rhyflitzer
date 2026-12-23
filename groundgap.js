// Debug ground grid: where the drawn ground sits under the road edges. Pure -- the caller passes the height functions
// h = { surf(x, z) (finite on a road ribbon), top(x, z) (the road's top), ground(x, z) (the drawn terrain),
// beside?(x, z, top) (what a car leaving the ribbon there drives onto: a bridge deck the ribbon runs into, else the ground) }.
export const GAP_OK = 0.1, GAP_WARN = 0.3;   // m: up to 10 cm the edge sits on the ground, up to 30 cm it is a step, beyond it floats

// green: on the ground; yellow: a step; red: floating; blue: the ground stands over the road edge
export function gapColor(gap) {
  if (gap < -GAP_OK) return [0.2, 0.5, 1];
  if (gap <= GAP_OK) return [0.2, 0.9, 0.2];
  return gap <= GAP_WARN ? [1, 0.85, 0.1] : [1, 0.15, 0.1];
}

// every point on a road ribbon with a 4-neighbour off it, one entry per such neighbour: gap = road top here minus the
// ground there (as tests/test_light_road_ground.py measures it)
export function edgeGaps(cx, cz, r, step, h) {
  const out = [];
  for (let x = cx - r; x <= cx + r + 1e-9; x += step) for (let z = cz - r; z <= cz + r + 1e-9; z += step) {
    if (!Number.isFinite(h.surf(x, z))) continue;
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      if (Number.isFinite(h.surf(x + dx, z + dz))) continue;
      const top = h.top(x, z), ground = h.beside ? h.beside(x + dx, z + dz, top) : h.ground(x + dx, z + dz);
      out.push({ x, z, top, ground, gap: top - ground });
    }
  }
  return out;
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

// a square wire lattice draped over the ground: lines every `step` m, snapped to world multiples of step so it does not
// swim as the car moves; flat [x0, y0, z0, x1, y1, z1, ...] segment pairs, lifted by `lift` against z-fighting
export function gridSegments(cx, cz, r, step, ground, lift = 0.05) {
  const n = Math.round(r / step), sx = Math.round(cx / step) * step, sz = Math.round(cz / step) * step, out = [];
  const at = (x, z) => [x, ground(x, z) + lift, z];
  for (let i = -n; i <= n; i++) for (let j = -n; j < n; j++) {
    const x = sx + i * step, z = sz + i * step;
    out.push(...at(x, sz + j * step), ...at(x, sz + (j + 1) * step));   // along z on the line x
    out.push(...at(sx + j * step, z), ...at(sx + (j + 1) * step, z));   // along x on the line z
  }
  return new Float32Array(out);
}

// one vertical post per edge from the lower of road and ground to `rise` m over the higher, coloured by its gap
export function stiltSegments(edges, rise = 0.3) {
  const pos = new Float32Array(edges.length * 6), col = new Float32Array(edges.length * 6);
  edges.forEach((e, i) => {
    const lo = Math.min(e.top, e.ground), hi = Math.max(e.top, e.ground) + rise, c = gapColor(e.gap);
    pos.set([e.x, lo, e.z, e.x, hi, e.z], i * 6); col.set([...c, ...c], i * 6);
  });
  return { pos, col };
}

export function gapLine(s) {
  if (!s.n) return 'gap — no road edge near';
  return `gap near ${s.near.toFixed(2)} m · mean ${s.mean.toFixed(2)} · max ${s.max.toFixed(2)} · n ${s.n}`;
}
