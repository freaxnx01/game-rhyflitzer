// PoC Zürich (#1940): a `heightAt(x, z)` over the committed 4 m tiles, for the node tool that bakes data/portals.json. A tile's
// ZTH1 file is read the first time a point falls into its box and kept; a point outside the frame reads NaN, so a portal rule
// never silently takes a clamped edge height for real ground. Pure: no three.js, no DOM.
import { parseZth } from './zuerich-zth.js';
import { heightAt } from './zuerich-geom.js';
import { tileOf, tileId } from './zuerich-tile-grid.js';

/**
 * `heightAt(x, z)` over the tiles of `index` (data/index.json), reading each tile through `readTile(id)` (an ArrayBuffer or
 * Uint8Array of its .zth, or null where the tile has none). NaN outside the grid or where the tile is missing.
 */
export function tileHeightAt(index, readTile) {
  const heights = new Map();
  const tileAt = (id) => {
    if (!heights.has(id)) {
      const bytes = readTile(id);
      heights.set(id, bytes ? parseZth(bytes) : null);
    }
    return heights.get(id);
  };
  return (x, z) => {
    const cell = tileOf(x, z, index.tile);
    if (!cell) return NaN;
    const terrain = tileAt(tileId(cell.i, cell.j));
    return terrain ? heightAt(terrain, x, z) : NaN;
  };
}
