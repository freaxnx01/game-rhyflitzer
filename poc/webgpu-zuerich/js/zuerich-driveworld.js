// PoC Zürich (#1485): what the drive loop asks of the world besides footprints -- how far the nearest road is, whether
// the car is on a bridge, and the edge of the slice. Pure: no three.js, no DOM, so node --test can load it.
import { makeGrid, gridAddSegment, gridQuery } from '../../../world.js';

export const REACH = 40;      // metres: roads further away than this do not count; the gap then reads as FAR
export const FAR = 1e6;
export const CELL = 32;

/** Every road segment of the slice, indexed by the cells it crosses. */
export function buildRoadGrid(roads) {
  const grid = makeGrid(CELL);
  for (const road of roads) {
    const half = road.w / 2;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, az] = road.pts[i - 1];
      const [bx, bz] = road.pts[i];
      gridAddSegment(grid, ax, az, bx, bz, half, { ax, az, bx, bz, half, bridge: Boolean(road.bridge) });
    }
  }
  return grid;
}

function gapToSegment(x, z, s) {
  const ex = s.bx - s.ax;
  const ez = s.bz - s.az;
  const len2 = ex * ex + ez * ez;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - s.ax) * ex + (z - s.az) * ez) / len2));
  return Math.hypot(x - (s.ax + ex * t), z - (s.az + ez * t)) - s.half;
}

/** The road edge nearest (x, z): `gap` metres from the carriageway edge (negative on it), `bridge` if it is a deck. */
export function nearestRoad(grid, x, z) {
  let best = { gap: FAR, bridge: false };
  for (const segment of gridQuery(grid, x, z, REACH)) {
    const gap = gapToSegment(x, z, segment);
    if (gap < best.gap) best = { gap, bridge: segment.bridge };
  }
  return best;
}

/** Keeps the car inside the box: the position is clamped and the speed into the wall dropped. */
export function keepInBox(P, box) {
  if (P.x < box.x0) { P.x = box.x0; P.vx = Math.max(P.vx, 0); }
  if (P.x > box.x1) { P.x = box.x1; P.vx = Math.min(P.vx, 0); }
  if (P.z < box.z0) { P.z = box.z0; P.vz = Math.max(P.vz, 0); }
  if (P.z > box.z1) { P.z = box.z1; P.vz = Math.min(P.vz, 0); }
}
