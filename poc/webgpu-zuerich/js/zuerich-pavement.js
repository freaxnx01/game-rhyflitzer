// #1494: paved ground for the city. Until real OSM areas (#1488) say where pavement is, a ground point counts as paved
// when it lies within PAVE_RADIUS of a building footprint or a road centreline. Pure: no three.js, no DOM.
import { makeGrid, gridAddSegment, gridQuery } from '../../../world.js';

export const PAVE_RADIUS = 25;
const CELL = 32;

function distanceToSegment(px, pz, [ax, az, bx, bz]) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function addPolyline(grid, points, closed) {
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    gridAddSegment(grid, a[0], a[1], b[0], b[1], PAVE_RADIUS, [a[0], a[1], b[0], b[1]]);
  }
}

/** A spatial index of every building edge and road segment, each registered in the cells within PAVE_RADIUS of it. */
export function buildPavementIndex(buildings, roads) {
  const grid = makeGrid(CELL);
  for (const building of buildings) addPolyline(grid, building.ring, true);
  for (const road of roads) addPolyline(grid, road.pts, false);
  return grid;
}

/** Distance from (x, z) to the nearest building edge or road segment, or Infinity when none is within PAVE_RADIUS. */
export function distanceToPavementSource(grid, x, z) {
  let best = Infinity;
  for (const segment of gridQuery(grid, x, z, 0)) best = Math.min(best, distanceToSegment(x, z, segment));
  return best <= PAVE_RADIUS ? best : Infinity;
}

/** The rule: paved within PAVE_RADIUS of a building footprint or a road centreline, grass further away. */
export const isPaved = (grid, x, z) => distanceToPavementSource(grid, x, z) !== Infinity;
