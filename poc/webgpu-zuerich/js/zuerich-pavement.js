// #1494: paved ground for the city. Until real OSM areas (#1488) say where pavement is, a ground point counts as paved
// when it lies within PAVE_RADIUS of a building footprint or a road centreline. Pure: no three.js, no DOM.
import { makeGrid, gridAddSegment, gridQuery } from '../../../world.js';
import { gridCellItems } from './zuerich-geom.js';

export const PAVE_RADIUS = 25;
const CELL = 32;

function distanceToSegment(px, pz, segment) {
  const ax = segment[0], az = segment[1], bx = segment[2], bz = segment[3];   // indexed: destructuring an array runs the iterator protocol
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** Adds one polyline (a building outline with `closed`) to a pavement index, so an index can be built a few sources at a time. */
export function addPavementLine(grid, points, closed) {
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    gridAddSegment(grid, a[0], a[1], b[0], b[1], PAVE_RADIUS, [a[0], a[1], b[0], b[1]]);
  }
}

/** A spatial index of every building edge and road segment, each registered in the cells within PAVE_RADIUS of it. */
export function buildPavementIndex(buildings, roads) {
  const grid = emptyPavementIndex();
  for (const building of buildings) addPavementLine(grid, building.ring, true);
  for (const road of roads) addPavementLine(grid, road.pts, false);
  return grid;
}

export const emptyPavementIndex = () => makeGrid(CELL);

/** Distance from (x, z) to the nearest building edge or road segment, or Infinity when none is within PAVE_RADIUS. */
export function distanceToPavementSource(grid, x, z) {
  let best = Infinity;
  for (const segment of gridQuery(grid, x, z, 0)) best = Math.min(best, distanceToSegment(x, z, segment));
  return best <= PAVE_RADIUS ? best : Infinity;
}

/**
 * The rule: paved within PAVE_RADIUS of a building footprint or a road centreline, grass further away. The same answer as
 * distanceToPavementSource(...) !== Infinity, but it reads the point's one cell and stops at the first source in reach: it runs
 * for every ground vertex of a tile (#1551: within the streamer's few milliseconds per frame), so the cell comes from gridCellItems
 * (no key string per vertex): the grid must be complete before it is asked.
 */
export function isPaved(grid, x, z) {
  const segments = gridCellItems(grid, x, z);
  for (let k = 0; k < segments.length; k++) if (distanceToSegment(x, z, segments[k]) <= PAVE_RADIUS) return true;   // indexed: for-of made an iterator result per item in cold code
  return false;
}
