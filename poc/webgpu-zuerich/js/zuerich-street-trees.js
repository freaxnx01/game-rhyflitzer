// #1900: the street trees of the city register (Stadt Zürich Baumkataster + Bauminventar, CC0), baked
// into per-tile sidecars (pipeline/trees_zuerich.py, TRE1) and loaded with their tile. This is the pure
// half: a register row's shape, the per-tile budget and the OSM park trees that give way where a drawn
// register tree stands. No three.js, no DOM, so node --test can load it.
import { makeGrid, gridAdd, gridItems } from '../../../world.js';

/** At most this many register trees drawn per tile: the sidecar's priority-ordered prefix (a tile can hold more). */
export const TILE_STREET_TREE_BUDGET = 500;

/** The LOD tier of the street trees' crowns (treegeo.js): 'coarse' (20-triangle crowns) since the GPU measurement of PR#2433: 'fine' cost ~20 ms per frame at the Limmatquai start. */
export const STREET_TREE_TIER = 'coarse';

/** m: a mapped OSM park tree (osm: true) with a drawn register tree this close gives way (the register wins). */
export const PARK_DUP_MAPPED = 5;

/** m: a scattered park tree (a guess) with a drawn register tree this close gives way (about the 14 m scatter spacing). */
export const PARK_DUP_SCATTER = 12;

const PARK_DUP_CELL = 16;   // m: the dedupe grid's cells, a bit over the widest reach

/**
 * A register tree's shape from its sidecar row values: the crown proportions of the game's own species
 * (treegeo.js SPECIES_SHAPE -- deciduous 0.30, spruce 0.22 of the height as the bare trunk), `trunkScale`
 * the drawn trunk's height (the crown's foot plus a share of its height, as the park trees' trunk) and
 * `blobRadius` the soft ground blob, 1.25 of the crown's radius.
 */
export function streetTreeShape({ height, crown, kind }) {
  const crownBase = (kind === 1 ? 0.22 : 0.30) * height;
  const crownHeight = height - crownBase;
  const crownRadius = crown / 2;
  return {
    crownBase,
    crownHeight,
    crownRadius,
    trunkScale: crownBase + 0.3 * crownHeight,
    blobRadius: 1.25 * crownRadius
  };
}

/**
 * The register rows a tile draws: the first TILE_STREET_TREE_BUDGET of `tile.data.streetTrees` (the
 * sidecar is priority-ordered, so the prefix keeps the surveyed trees and thins the tail evenly), all of
 * them when there are fewer, none without data. Never mutates its input.
 */
export function streetTreeRows(tile) {
  const rows = tile?.data?.streetTrees;
  return Array.isArray(rows) ? rows.slice(0, TILE_STREET_TREE_BUDGET) : [];
}

/**
 * The OSM park trees that stay although the tile draws register trees: a mapped one (`osm: true`) gives
 * way when a drawn row lies within PARK_DUP_MAPPED, a scattered one within PARK_DUP_SCATTER (the register
 * tree stands at the real spot with the real species and size). Without rows every park tree stays. The
 * rows sit in a cell grid (world.js), so a park tree only checks the rows near it.
 */
export function dedupeParkTrees(parkTrees, rows) {
  const grid = makeGrid(PARK_DUP_CELL);
  for (const row of rows) gridAdd(grid, row[0], row[1], row[0], row[1], row);
  return parkTrees.filter((tree) => {
    const reach = tree.osm ? PARK_DUP_MAPPED : PARK_DUP_SCATTER;
    return !gridItems(grid, tree.x, tree.z, reach).some((row) =>
      Math.hypot(row[0] - tree.x, row[1] - tree.z) <= reach);
  });
}
