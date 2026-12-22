/* #1807: the Hochrhein's height model (#1802): the measured heightmap (.mmh), the made-up hills of the hand-traced
   layout, the 16 m terrain mesh drawn over them and the 1 m cut / 4 m fit patches laid into that mesh.
   Pure: no three.js, no DOM. game.js's world build fills the patch registries this returns; every height a game
   system asks for comes out of here through WV. */
import { terrainGrid, patchH } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const hash = (ix, iz) => { let n = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); n = n ^ (n >>> 16); return (n >>> 0) / 4294967295; };
function vnoise(x, z) { const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz; const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz); const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1); return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sz; }
// exported as well as used by the made-up hills: the heuristic forest line in game.js scatters its trees on it
export const fbm = (x, z) => (vnoise(x, z) + 0.5 * vnoise(x * 2.1 + 7, z * 2.1 + 3) + 0.25 * vnoise(x * 4.3 + 11, z * 4.3 + 5)) / 1.75;

/**
 * The Hochrhein's terrain: Rhine valley floor, Sisseln terrace, Fricktal hills south, Schwarzwald north.
 * @param {object} deps
 * @param {object|null} deps.sdf       the layout's water distance field; its extent lays out the mesh grid
 * @param {object|null} deps.real      the measured terrain (`{ hdr, data }` of a parsed .mmh), null until one loads
 * @param {boolean} deps.hasLayout     an OSM layout is loaded (game.js's `L`), as against the hand-traced one
 * @param {boolean} deps.handFallback  this region is hand-traced, so the made-up hills are its ground
 * @param {function(number, number): number} deps.riverDist  m to the water edge, negative inside
 * @param {number} deps.scale          m per pixel of the hand-traced plan, for the made-up hills
 * @param {number} [deps.fitN]         #2146: the fit lattice density per 16 m cell, 2 in the light graphics profile
 * @returns {object} the grid, the patch registries the world build fills, and the heights
 */
export function createTerrain({ sdf, real, hasLayout, handFallback, riverDist, scale, fitN = 4 }) {
  function realH(x, z) { const { hdr, data } = real; const fx = (x - hdr.x0) / hdr.step, fz = (z - hdr.z0) / hdr.step; const i = clamp(Math.floor(fx), 0, hdr.w - 2), j = clamp(Math.floor(fz), 0, hdr.h - 2); const tx = clamp(fx - i, 0, 1), tz = clamp(fz - j, 0, 1); const a = data[j * hdr.w + i], b = data[j * hdr.w + i + 1], c = data[(j + 1) * hdr.w + i], d = data[(j + 1) * hdr.w + i + 1]; return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz; }
  // The ground is drawn as a grid mesh (16 m cells); terrainH returns exactly that mesh surface, so the car, roads, fields and
  // buildings sit on what is drawn. baseH is the underlying height model, sampled only at the grid vertices.
  const TGRID = terrainGrid(sdf);
  function meshH(x, z) {
    const G = TGRID; const fx = (x - G.x0) / G.dx, fz = (z - G.z0) / G.dz; if (fx < 0 || fz < 0 || fx > G.nx || fz > G.nz) return baseH(x, z);
    if (!G.h) { G.h = new Float32Array((G.nx + 1) * (G.nz + 1)); for (let j = 0; j <= G.nz; j++) for (let i = 0; i <= G.nx; i++) G.h[j * (G.nx + 1) + i] = baseH(G.x0 + i * G.dx, G.z0 + j * G.dz); }
    // same split as THREE.PlaneGeometry: triangles (a,b,d) and (b,c,d) with a = (i,j), b = (i,j+1), c = (i+1,j+1), d = (i+1,j)
    const i = Math.min(Math.floor(fx), G.nx - 1), j = Math.min(Math.floor(fz), G.nz - 1), u = fx - i, v = fz - j, W1 = G.nx + 1; const ha = G.h[j * W1 + i], hb = G.h[(j + 1) * W1 + i], hc = G.h[(j + 1) * W1 + i + 1], hd = G.h[j * W1 + i + 1];
    return u + v <= 1 ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
  }
  // #2186: terrainH's hottest read is "is there a patch at cell (i, j)?", 33.66 M times a load; a Map keyed on the
  // string 'i,j' spent most of that building the string and hashing it. IndexedCells keeps a parallel array `at`
  // (cell number i + j * (nx + 1) -> the patch or undefined), kept in step by set/delete/clear; every other Map
  // operation (get/has/keys/size/iteration) is inherited unchanged, so outside code (game.js) needs no change.
  class IndexedCells extends Map {
    constructor(nx, nz) { super(); this.at = new Array((nx + 1) * (nz + 1)); this.nx1 = nx + 1; }
    set(key, value) { const n = this.cellOf(key); if (n !== null) this.at[n] = value; return super.set(key, value); }
    delete(key) { const n = this.cellOf(key); if (n !== null) this.at[n] = undefined; return super.delete(key); }
    clear() { this.at.fill(undefined); return super.clear(); }
    cellOf(key) { const c = key.indexOf(','); if (c < 0) return null; const i = +key.slice(0, c), j = +key.slice(c + 1); return j * this.nx1 + i; }
  }
  // #76: 16 m cells under a road cut are replaced by a CUT_N x CUT_N patch (1 m cells, so a trough wall's step stays behind its
  // face) (key 'i,j' -> heights, row-major (CUT_N+1)^2);
  // terrainH returns the patch surface there, with the mesh's own triangle split, so everything sits on what is drawn.
  const CUT_N = 16, CUT_CELLS = new IndexedCells(TGRID.nx, TGRID.nz), CUT_BASE = new Map(), CUT_FLIPS = new Map();
  // #1152: terrain fitted to the road profiles, FIT_N x FIT_N patches per 16 m cell (key 'i,j' -> heights, row-major (FIT_N+1)^2)
  const FIT_N = fitN, FIT_CELLS = new IndexedCells(TGRID.nx, TGRID.nz);
  function terrainH(x, z) {
    const G = TGRID, fx = (x - G.x0) / G.dx, fz = (z - G.z0) / G.dz;
    if ((CUT_CELLS.size || FIT_CELLS.size) && fx >= 0 && fz >= 0 && fx <= G.nx && fz <= G.nz) {
      const i = Math.min(Math.floor(fx), G.nx - 1), j = Math.min(Math.floor(fz), G.nz - 1), n = j * CUT_CELLS.nx1 + i, p = CUT_CELLS.at[n];
      if (p) return patchH(p, CUT_N, fx - i, fz - j, CUT_FLIPS.get(i + ',' + j));
      const q = FIT_CELLS.at[n]; if (q) return patchH(q, FIT_N, fx - i, fz - j);   // #1152: the fit beside a profiled road
    }
    return meshH(x, z);
  }
  // #1247: the ground before the #1152 fit -- a 1 m patch (CUT_CELLS) or the mesh: the m buildFit fits from. A yield ramp's
  // road blends to this, not to terrainH: blended with the fitted ground G = m + w·Δ it lies w·(G − y) under it on a crest
  function unfittedH(x, z) {
    const G = TGRID, fx = (x - G.x0) / G.dx, fz = (z - G.z0) / G.dz;
    if (CUT_CELLS.size && fx >= 0 && fz >= 0 && fx <= G.nx && fz <= G.nz) {
      const i = Math.min(Math.floor(fx), G.nx - 1), j = Math.min(Math.floor(fz), G.nz - 1), key = i + ',' + j, p = CUT_BASE.get(key) ?? CUT_CELLS.get(key);
      if (p) return patchH(p, CUT_N, fx - i, fz - j, CUT_FLIPS.get(key));
    }
    return meshH(x, z);
  }
  function baseH(x, z) {
    if (real) return hasLayout ? realH(x, z) : Math.max(0, realH(x, z)) * sm((riverDist(x, z) + 5) / 30);
    if (hasLayout && !handFallback) return 0;   // #127: the made-up hills are the Rhine valley; elsewhere flat until the .mmh loads
    const px = x / scale + 960, py = z / scale + 500; let h = 0;
    h += 14 * sm((px - 1455) / 70) * sm((py - 300) / 80);          // Sisseln terrace: the Hauptstrasse climbs into the village
    h += 150 * sm((py - 920) / 700);                                  // Fricktal hills south of the A3
    h += 200 * sm((110 - py) / 600);                                  // Schwarzwald / Hotzenwald north of the B34
    h += 60 * sm((140 - px) / 350) + 70 * sm((px - 1880) / 300);      // rising ground west of Bad Säckingen and east of Sisseln
    const n = fbm(x * 0.0018, z * 0.0018) - 0.45; h += n * (3 + 45 * sm(h / 60));
    return h * sm((riverDist(x, z) - 40) / (sdf ? 80 : 160));         // flat towards the water; the SDF is clamped at 120 m, so blend shorter there
  }
  return { grid: TGRID, CUT_N, FIT_N, cutCells: CUT_CELLS, cutBase: CUT_BASE, cutFlips: CUT_FLIPS, fitCells: FIT_CELLS, realH, baseH, meshH, terrainH, unfittedH };
}
