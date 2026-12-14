// #1338: the SWISSIMAGE yards of a generated world -- which swisstopo WMTS tiles to show on the ground near
// buildings, and the mesh each tile is draped as. Pure: no DOM, no THREE; game.js streams and draws.
// The game is linear in LV95 (x = E - E0, z = E0's N minus N), so the LV95 tile matrix needs no projection:
// E = origin.E + x, N = origin.N - z. Tile matrix 2056/27: top-left (2420000, 1350000), 64 m per tile (0.25 m/px).

export const ORTHO = Object.freeze({
  zoom: 27, tile: 64, left: 2420000, top: 1350000,
  near: 12, far: 25,       // m from the nearest building: full photo up to near, none from far (smoothstep between)
  loadR: 300, dropR: 450,  // m from the camera: a tile's centre must come within loadR, ready ones past dropR go
  maxLive: 160, maxInflight: 6, cells: 16,
});

export const orthoKey = (col, row) => `${col},${row}`;   // not tileKey: world.js's own key is for its grids

export function tileUrl(col, row) {
  return `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/2056/${ORTHO.zoom}/${col}/${row}.jpeg`;
}

// null unless the world carries a usable LV95 origin (older or hand-edited zips, the bundled worlds)
export function orthoOrigin(world) {
  const o = world && world.origin;
  if (!o || !Number.isFinite(o.E) || !Number.isFinite(o.N)) return null;
  return { E: o.E, N: o.N };
}

export function tileOf(origin, x, z) {
  const E = origin.E + x, N = origin.N - z;
  return { col: Math.floor((E - ORTHO.left) / ORTHO.tile), row: Math.floor((ORTHO.top - N) / ORTHO.tile) };
}

// the game square of a tile; z0 is its north edge (z grows south)
export function tileBounds(origin, col, row) {
  const x0 = ORTHO.left + col * ORTHO.tile - origin.E;
  const z0 = origin.N - (ORTHO.top - row * ORTHO.tile);
  return { x0, z0, x1: x0 + ORTHO.tile, z1: z0 + ORTHO.tile };
}

const tileCentre = (origin, col, row) => {
  const b = tileBounds(origin, col, row);
  return [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2];
};

const distTo = (x, z, p) => Math.hypot(p[0] - x, p[1] - z);

// every tile a building's bounding box, padded by far, really touches -- with its rings, for the mesh weights
export function yardTiles(origin, buildings) {
  const yard = new Map();
  for (const b of buildings) {
    const ring = b && b.ring;
    if (!Array.isArray(ring) || ring.length < 3) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of ring) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    x0 -= ORTHO.far; z0 -= ORTHO.far; x1 += ORTHO.far; z1 += ORTHO.far;
    const a = tileOf(origin, x0, z0), c = tileOf(origin, x1, z1);
    for (let col = a.col; col <= c.col; col++) for (let row = a.row; row <= c.row; row++) {
      const t = tileBounds(origin, col, row);
      if (x0 >= t.x1 || t.x0 >= x1 || z0 >= t.z1 || t.z0 >= z1) continue;   // the padded box only touches corners
      const key = orthoKey(col, row);
      let e = yard.get(key);
      if (!e) yard.set(key, e = { col, row, rings: [] });
      e.rings.push(ring);
    }
  }
  return yard;
}

// the yard tiles whose centre lies within radius of (x, z), nearest first
export function wantedTiles(yard, origin, x, z, radius = ORTHO.loadR) {
  const out = [];
  for (const [key, t] of yard) {
    const d = distTo(x, z, tileCentre(origin, t.col, t.row));
    if (d <= radius) out.push([key, d]);
  }
  out.sort((a, b) => a[1] - b[1]);
  return out.map(([key]) => key);
}

// what to fetch and what to dispose: load is bounded by the fetches in flight and the live cap; a failed tile is
// never retried this session; only ready tiles past dropR are dropped (a loading one finishes and is judged then)
export function streamPlan(states, yard, origin, x, z) {
  let inflight = 0, live = 0;
  for (const s of states.values()) { if (s === 'loading') { inflight++; live++; } else if (s === 'ready') live++; }
  const cap = Math.max(0, Math.min(ORTHO.maxInflight - inflight, ORTHO.maxLive - live));
  const load = [];
  for (const key of wantedTiles(yard, origin, x, z)) {
    if (states.has(key)) continue;
    if (load.length >= cap) break;
    load.push(key);
  }
  const drop = [];
  for (const [key, s] of states) {
    if (s !== 'ready') continue;
    const [col, row] = key.split(',').map(Number);
    if (distTo(x, z, tileCentre(origin, col, row)) > ORTHO.dropR) drop.push(key);
  }
  return { load, drop };
}

export function yardWeight(d) {
  if (d <= ORTHO.near) return 1;
  if (d >= ORTHO.far) return 0;
  const t = (d - ORTHO.near) / (ORTHO.far - ORTHO.near);
  return 1 - t * t * (3 - 2 * t);
}

function insideRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// 0 inside a ring, else the distance to the nearest ring edge (rings closed implicitly, as the world file stores them)
export function nearestBuildingDist(x, z, rings) {
  let best = Infinity;
  for (const ring of rings) {
    if (insideRing(x, z, ring)) return 0;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      const t = L2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  }
  return best;
}

// one tile as a draped mesh: (n+1)^2 vertices row-major from the north-west corner, uv v flipped (row 0 is north),
// both triangles wound face-up, and per-vertex yard weight w = yardWeight(nearestBuildingDist) for the alpha fade
export function tileGrid(origin, col, row, rings, n = ORTHO.cells) {
  const b = tileBounds(origin, col, row), dx = (b.x1 - b.x0) / n, dz = (b.z1 - b.z0) / n;
  const pts = [], uv = [], tris = [], w = new Float32Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    pts.push([b.x0 + i * dx, b.z0 + j * dz]);
    uv.push(i / n, 1 - j / n);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i;
    tris.push([a, a + n + 1, a + 1], [a + 1, a + n + 1, a + n + 2]);
  }
  for (let k = 0; k < pts.length; k++) w[k] = yardWeight(nearestBuildingDist(pts[k][0], pts[k][1], rings));
  return { pts, uv, tris, w };
}
