/* #1809: the Hochrhein's water (#1802): the layout's water distance field and water polygons, or the hand-traced
   river polyline where there is no layout -- the distance to the water edge and the open water surface.
   Pure: no three.js, no DOM. The ground mesh carves the river bed from these, and every game system that asks how
   far the water is or how high it stands comes out of here through WV. */
import { sdfSampler, waterIndex, waterSurface } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// a copy of game.js's own helper, as in hochrhein-surfaces.js: the hand river's distance needs it, and world.js does
// not export one
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; const t = clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1); return Math.hypot(px - ax - dx * t, pz - az - dz * t); }

/**
 * The Hochrhein's water: the Rhine, the Fridolinsinsel channels and the draped centre-line streams.
 * @param {object} deps
 * @param {object|null} deps.layout  the OSM layout (game.js's `L`); its `sdf` and `water` are the water itself
 * @param {object|null} deps.real    the measured terrain, null until one loads: without it the polygons have no level
 * @param {object|null} deps.river   the hand-traced river (`{ hw, pts }`), the water where there is no layout
 * @param {function(): boolean} deps.isSurface  the surface level is the active one -- read on every call
 * @param {function(number, number): number} deps.streamH    a draped stream's height, -Infinity off one
 * @param {function(number, number): number} deps.roadSurfH  a road ribbon's height, -Infinity off one
 * @returns {object} the distance field, the water index and the two queries over them
 */
export function createWater({ layout, real, river, isSurface, streamH, roadSurfH }) {
  const SDF = layout ? sdfSampler(layout.sdf) : null, WATER = layout ? waterIndex(layout.water) : null;
  function riverDist(x, z) { if (SDF) return SDF(x, z); let m = 1e9; for (let i = 0; i < river.pts.length - 1; i++) m = Math.min(m, segDist(x, z, ...river.pts[i], ...river.pts[i + 1])); return m - river.hw; }
  // #336: the water at (x, z) whether or not a deck spans it -- the ground mesh carves the bed under a bridge with this
  function openWaterAt(x, z) { if (!isSurface()) return null; const wl = waterSurface(riverDist(x, z), layout && real ? WATER.levelAt(x, z) : 0); if (wl !== null || !layout) return wl; const sh = streamH(x, z); return sh > -Infinity && roadSurfH(x, z) === -Infinity ? sh : null; }
  return { sdf: SDF, index: WATER, riverDist, openWaterAt };
}
