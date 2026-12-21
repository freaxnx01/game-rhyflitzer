/* #1808: the Hochrhein's drawn surfaces (#1802): the road ribbons, the centre-line streams and the junction discs the
   world build drapes over the terrain, the heights they answer, and the roundabouts drawn so far.
   Pure: no three.js, no DOM. game.js's world build fills the registries this returns; every surface height a game
   system asks for comes out of here through WV. */
import { makeGrid, gridAddSegment, gridQuery, blendSurfaces, ringHeightAt } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// a copy of game.js's own helper: the module has to answer streamNameAt without it, and an import of that name would
// collide with the declaration the world build still needs
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; const t = clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1); return Math.hypot(px - ax - dx * t, pz - az - dz * t); }

/**
 * The surfaces drawn over the Hochrhein's terrain: road ribbons, centre-line streams, junction discs, roundabouts.
 * @param {object} deps
 * @param {function(number, number): number} deps.terrainH  the drawn terrain, for roadTopH
 * @param {function(): boolean} deps.eraOn  1952 is on, so a modern strip or disc is not there -- read on every call
 * @returns {object} the registries the world build fills and the heights they answer
 */
export function createSurfaces({ terrainH, eraOn }) {
  // roundabouts drawn so far: groundH lifts the car onto the cobble apron (radius 11.6, top 0.375 m) instead of sinking into it
  const KREISEL = [];
  // drawn road surfaces (draped roads, the kreisel ring): the car drives on these, not on the terrain under them
  const SURF_GRID = makeGrid(32);
  const STREAM_GRID = makeGrid(32);   // centre-line streams (the Sissle): water draped on the ground, see streamH
  // #2200: q is surfH's visit stamp (see below), set on the item itself so a query allocates no Set
  function registerSurface(sf, grid = SURF_GRID) { for (let i = 0; i < sf.pts.length - 1; i++) gridAddSegment(grid, ...sf.pts[i], ...sf.pts[i + 1], sf.hw + 1, { sf, i, q: 0 }); return sf; }
  // interpolated with the strip's own split into triangles (A,B,C) and (A,C,D), A/B = left/right at i, D/C at i + 1
  function roadSurfH(x, z) { return surfH(SURF_GRID, x, z); }
  // #227: the ground a car on a road actually drives on -- the drawn ribbon where there is one (it lies up to 0.3 m over the bare
  // terrain on a bank), the terrain elsewhere. A bridge end is seated on this, not on the terrain under it.
  const roadTopH = (x, z) => Math.max(terrainH(x, z), roadSurfH(x, z));
  // #273: junction and road-end discs (roadPlain): drawn coarser than the roads under them, so the car drives on the drawn disc
  const DISC_GRID = makeGrid(32);
  function discSurfH(x, z) { let h = -Infinity; for (const d of gridQuery(DISC_GRID, x, z, 0)) if (!(d.modern && eraOn()) && ((x - d.x) ** 2 + (z - d.z) ** 2 <= d.r * d.r)) h = Math.max(h, ringHeightAt(d.verts, d.index, x, z)); return h; }
  function streamH(x, z) { return surfH(STREAM_GRID, x, z); }
  function streamNameAt(x, z) { for (const { sf, i } of gridQuery(STREAM_GRID, x, z, 1)) { if (sf.name && segDist(x, z, ...sf.pts[i], ...sf.pts[i + 1]) <= sf.hw) return sf.name; } return ''; }
  // #273: where along segment i of pts (x, z) projects, 0 at its start and 1 at its end
  function segS(pts, i, x, z) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az; return ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1); }
  // a point past a segment's end and before the next one's start (the outer side of a bend, or a joint itself in rounding) lies on
  // the strip's mitred corner: it takes the joint's heights
  // hits (a debug collector, #1152): every strip this reads and its height there, so a test can tell a road's own ribbon from one drawn over it
  // #2200: gridQuery(grid, x, z, 1)'s walk without its Set -- the same cells in the same order, each item taken at its first
  // sighting (stamped with this query's number), so the strips reach blendSurfaces in the order they always did
  let stamp = 0;
  function surfH(grid, x, z, hits = null) {
    const near = [], c = grid.cell, q = ++stamp;
    for (let ci = Math.floor((x - 1) / c); ci <= Math.floor((x + 1) / c); ci++) for (let cj = Math.floor((z - 1) / c); cj <= Math.floor((z + 1) / c); cj++) {
      const a = grid.m.get(ci + ',' + cj); if (!a) continue;
      for (const it of a) { if (it.q === q) continue; it.q = q; surfHit(it.sf, it.i, x, z, near, hits); }
    }
    return blendSurfaces(near);
  }
  function surfHit(sf, i, x, z, near, hits) { if (sf.modern && eraOn()) return; const [ax, az] = sf.pts[i], [bx, bz] = sf.pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; if (!L2) return; const s = ((x - ax) * dx + (z - az) * dz) / L2; if (s < 0 ? !(i > 0 && segS(sf.pts, i - 1, x, z) > 1) : s > 1 && !(i < sf.pts.length - 2 && segS(sf.pts, i + 1, x, z) < 0)) return; const t = clamp(s, 0, 1), side = ((x - ax) * -dz + (z - az) * dx) / Math.sqrt(L2); if (Math.abs(side) > sf.hw + 0.3 || (sf.lim && (side < -Math.max(sf.lim.l[i], sf.lim.l[i + 1]) - 0.3 || side > Math.max(sf.lim.r[i], sf.lim.r[i + 1]) + 0.3))) return; const f = clamp((side / sf.hw + 1) / 2, 0, 1), hA = sf.hl[i], hB = sf.hr[i], hC = sf.hr[i + 1], hD = sf.hl[i + 1]; const v = f >= t ? hA + (hB - hA) * (f - t) + (hC - hA) * t : hA + (hC - hA) * f + (hD - hA) * (t - f); if (hits) hits.push({ sf, h: v }); const reach = Math.min(sf.hw, sf.lim ? (side < 0 ? Math.max(sf.lim.l[i], sf.lim.l[i + 1]) : Math.max(sf.lim.r[i], sf.lim.r[i + 1])) : sf.hw), len = Math.sqrt(L2); near.push({ h: v, room: Math.min(reach + 0.3 - Math.abs(side), i === 0 ? s * len : Infinity, i === sf.pts.length - 2 ? (1 - s) * len : Infinity) }); }
  return { kreisel: KREISEL, surfGrid: SURF_GRID, streamGrid: STREAM_GRID, discGrid: DISC_GRID, registerSurface, surfH, roadSurfH, roadTopH, discSurfH, streamH, streamNameAt, segS };
}
