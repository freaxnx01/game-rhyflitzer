// ortho.js (#1338): which swisstopo SWISSIMAGE tiles a generated world shows on the ground near its houses, and how one
// is laid out as a draped mesh. Pure: no DOM, no THREE, no fetch -- game.js owns the textures and the scene graph.
//
// The tiles come from the WMTS LV95 tile matrix, so no projection is needed: a generated world carries its origin in
// LV95 (pipeline/osm.py writes origin.E/N), and game x = E - origin.E, z = origin.N - N is linear in it.
//
//   SWISSIMAGE (c) swisstopo, Open Government Data, attribution required (About tab, CREDITS.md).

export const ORTHO = Object.freeze({
  zoom: 27,            // 0.25 m/px, 64 m per tile -- zoom 28 is 6x the tiles for detail a driver never sees
  tile: 64,            // m per tile at that zoom
  left: 2420000,       // LV95 E of the tile matrix' west edge
  top: 1350000,        // LV95 N of its north edge
  near: 12,            // m from the nearest building: the photo is fully opaque up to here
  far: 25,             // and gone from here on, smoothstep between -- past it the normal grass shows
  loadR: 300,          // m around the camera a yard tile is fetched
  dropR: 450,          // and past which a loaded one is disposed again (hysteresis: no thrashing on the border)
  cells: 16,           // cells a side of a tile's drape mesh (4 m each)
  maxLive: 160,        // tiles kept on the GPU at once
  maxInflight: 6,      // fetches in flight
});

const URL_BASE = `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/2056/${ORTHO.zoom}`;

// `tileKey` is world.js' own (terrain cells); the orthophoto tiles get their own name to keep the two apart.
export function orthoKey(col, row) { return `${col},${row}`; }

export function tileUrl(col, row) { return `${URL_BASE}/${col}/${row}.jpeg`; }

/** The LV95 origin of a generated world, or null when the world file has none (an older or hand-edited zip). */
export function orthoOrigin(world) {
  const o = world?.origin;
  if (!o || !Number.isFinite(o.E) || !Number.isFinite(o.N)) return null;
  return { E: o.E, N: o.N };
}

export function tileOf(origin, x, z) {
  return { col: Math.floor((origin.E + x - ORTHO.left) / ORTHO.tile), row: Math.floor((ORTHO.top - (origin.N - z)) / ORTHO.tile) };
}

/** A tile's game-coordinate box; `z0` is its northern edge (row 0 of the image), `z1` its southern one. */
export function tileBounds(origin, col, row) {
  const x0 = ORTHO.left + col * ORTHO.tile - origin.E, z0 = origin.N - (ORTHO.top - row * ORTHO.tile);
  return { x0, z0, x1: x0 + ORTHO.tile, z1: z0 + ORTHO.tile };
}

function tileCentreDist(origin, col, row, x, z) {
  const b = tileBounds(origin, col, row);
  return Math.hypot((b.x0 + b.x1) / 2 - x, (b.z0 + b.z1) / 2 - z);
}

function keyTile(key) { const [col, row] = key.split(',').map(Number); return { col, row }; }

/**
 * The tiles worth showing at all: one entry per tile a building's footprint comes within `far` of, carrying the rings
 * near it so the fade can be measured on the tile's own mesh. A building without a ring (a plain rect) is skipped.
 */
export function yardTiles(origin, buildings) {
  const yard = new Map();
  for (const b of buildings || []) {
    const ring = b?.ring;
    if (!ring || ring.length < 3) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const a = tileOf(origin, x0 - ORTHO.far, z0 - ORTHO.far), c = tileOf(origin, x1 + ORTHO.far, z1 + ORTHO.far);
    for (let col = a.col; col <= c.col; col++) for (let row = a.row; row <= c.row; row++) {
      const key = orthoKey(col, row);
      if (!yard.has(key)) yard.set(key, { col, row, rings: [] });
      yard.get(key).rings.push(ring);
    }
  }
  return yard;
}

/** The yard tiles whose centre is within `radius` of (x, z), nearest first. */
export function wantedTiles(yard, origin, x, z, radius = ORTHO.loadR) {
  const near = [];
  for (const [key, t] of yard) {
    const d = tileCentreDist(origin, t.col, t.row, x, z);
    if (d <= radius) near.push([key, d]);
  }
  return near.sort((a, b) => a[1] - b[1]).map(([key]) => key);
}

/**
 * What to fetch and what to throw away this tick. `states` maps a tile key to 'loading', 'ready' or 'failed'; a failed
 * tile is never retried in this session (swisstopo unreachable must not become a retry storm), and the fetch and
 * memory budgets together cap how many loads start at once.
 */
export function streamPlan(states, yard, origin, x, z) {
  const wanted = wantedTiles(yard, origin, x, z);
  let inflight = 0, live = 0;
  const drop = [];
  for (const [key, state] of states) {
    if (state === 'loading') { inflight++; live++; }
    if (state !== 'ready') continue;
    live++;
    const t = keyTile(key);
    if (tileCentreDist(origin, t.col, t.row, x, z) > ORTHO.dropR) drop.push(key);
  }
  const budget = Math.max(0, Math.min(ORTHO.maxInflight - inflight, ORTHO.maxLive - live));
  return { load: wanted.filter((key) => !states.has(key)).slice(0, budget), drop };
}

/** 1 up to `near` m from the nearest building, 0 from `far` m on, a smoothstep between. */
export function yardWeight(d) {
  const t = Math.max(0, Math.min(1, (d - ORTHO.near) / (ORTHO.far - ORTHO.near)));
  return 1 - t * t * (3 - 2 * t);
}

function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function edgeDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}

/** 0 inside any ring, else the distance to the nearest ring edge; Infinity when there is no building at all. */
export function nearestBuildingDist(x, z, rings) {
  let best = Infinity;
  for (const ring of rings) {
    if (inRing(x, z, ring)) return 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const d = edgeDist(x, z, ring[j][0], ring[j][1], ring[i][0], ring[i][1]);
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * One tile's drape grid: (n + 1)^2 vertices row-major from the north-west corner, the image's uv across it (v flipped,
 * so row 0 reads the image's top), two up-facing triangles per cell, and the fade weight per vertex.
 */
export function tileGrid(origin, col, row, rings, n = ORTHO.cells) {
  const b = tileBounds(origin, col, row), step = ORTHO.tile / n;
  const pts = [], uv = [], tris = [], w = new Float32Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = b.x0 + i * step, z = b.z0 + j * step, k = j * (n + 1) + i;
    pts.push([x, z]);
    uv.push(i / n, 1 - j / n);
    w[k] = yardWeight(nearestBuildingDist(x, z, rings));
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i;
    tris.push([a, a + n + 1, a + 1], [a + 1, a + n + 1, a + n + 2]);
  }
  return { pts, uv, tris, w };
}
