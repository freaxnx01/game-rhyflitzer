// #1578: the baked traffic data of the Zürich PoC (data/traffic.json, TRF1, pipeline/traffic_osm.py) parsed and cut into
// the tiles. The page gets one global file and buckets it once: a tile draws what lies in its own box. A broken or missing
// document is not an error -- it gives an empty world and the page draws no signals. Pure: no three.js, no DOM.
import { tileOf, tileId } from './zuerich-tile-grid.js';

const finite = (...values) => values.every((value) => Number.isFinite(value));
const isRow = (row, length) => Array.isArray(row) && row.length >= length;

export const EMPTY_TRAFFIC = Object.freeze({ junctions: [], sets: [], heads: [], stopLines: [] });

/** The rows of `list` that `read` turns into a record; the broken ones are dropped. */
function rowsOf(list, length, read) {
  if (!Array.isArray(list)) return [];
  return list.filter((row) => isRow(row, length)).map(read).filter(Boolean);
}

/**
 * `doc` (TRF1: `sets` [id, x, z, kind, group] (the group id gives the shared signal offset), `heads` [set, x, z, th, axis, ped, deck], `stopLines` [x, z, th, w], `junctions` [x, z, r])
 * as records. Entries with a non-finite number, a head of an unknown set or a bad axis are dropped; anything that is
 * not a document gives the empty world.
 */
export function parseTraffic(doc) {
  if (!doc || typeof doc !== 'object') return EMPTY_TRAFFIC;
  const sets = rowsOf(doc.sets, 4, ([id, x, z, kind, group]) => (
    finite(id, x, z) && (kind === 0 || kind === 1) ? { id, x, z, kind, group: Number.isFinite(group) ? group : id } : null));
  const known = new Set(sets.map((set) => set.id));
  const heads = rowsOf(doc.heads, 7, ([set, x, z, th, axis, ped, deck]) => (
    finite(set, x, z, th) && known.has(set) && (axis === 0 || axis === 1) ? { set, x, z, th, axis, ped: ped === 1, deck: deck === 1 } : null));
  const stopLines = rowsOf(doc.stopLines, 4, ([x, z, th, w]) => (finite(x, z, th, w) && w > 0 ? { x, z, th, w } : null));
  const junctions = rowsOf(doc.junctions, 3, ([x, z, r]) => (finite(x, z, r) && r > 0 ? { x, z, r } : null));
  return { junctions, sets, heads, stopLines };
}

/** The sets by id. */
export function setsById(parsed) {
  return new Map(parsed.sets.map((set) => [set.id, set]));
}

/** The parsed traffic cut by tile: Map<tileId, { discs, heads, stopLines }> of the tiles holding something; a point off the grid is dropped. */
export function bucketTraffic(parsed, grid) {
  const buckets = new Map();
  const bucketAt = (x, z) => {
    const cell = tileOf(x, z, grid);
    if (!cell) return null;
    const id = tileId(cell.i, cell.j);
    if (!buckets.has(id)) buckets.set(id, { discs: [], heads: [], stopLines: [] });
    return buckets.get(id);
  };
  for (const disc of parsed.junctions) bucketAt(disc.x, disc.z)?.discs.push(disc);
  for (const head of parsed.heads) bucketAt(head.x, head.z)?.heads.push(head);
  for (const line of parsed.stopLines) bucketAt(line.x, line.z)?.stopLines.push(line);
  return buckets;
}

export const EMPTY_BUCKET = Object.freeze({ discs: Object.freeze([]), heads: Object.freeze([]), stopLines: Object.freeze([]) });
