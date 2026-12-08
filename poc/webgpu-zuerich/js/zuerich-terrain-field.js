// #1551: the ground height over a tiled Zürich. Loaded tiles answer from their own 4 m heights (a tile answers its own edge
// lines even when the neighbour is not loaded, since neighbours share those lines); everywhere else the coarse 20 m grid
// answers, interpolated on the same triangles the coarse mesh draws (#1541). Also the pieces the tiler and the tile meshes
// need: cutting a tile's heights out of the frame, the coarse surface of a tile and how deep its skirt must reach.
// Heights are { hdr: {w, h, step, x0, z0}, data } (MMH1 field names). Pure: no three.js, no DOM.
import { heightAt } from './zuerich-geom.js';
import { terrainSurface } from './zuerich-terrain.js';
import { tileId, tilesAt } from './zuerich-tile-grid.js';

// m: a skirt reaches this far below the largest step between a tile's edge and the coarse ground beside it.
const SKIRT_MARGIN = 0.5;

function sampleIndex(origin, step, value) {
  const k = (value - origin) / step;
  if (!Number.isInteger(k)) throw new Error(`box edge ${value} is not on a sample line (origin ${origin}, step ${step})`);
  return k;
}

/** The samples of the closed box (both edge lines included) as heights of their own. */
export function cutTerrain(terrain, box) {
  const { hdr } = terrain;
  const i0 = sampleIndex(hdr.x0, hdr.step, box.x0);
  const i1 = sampleIndex(hdr.x0, hdr.step, box.x1);
  const j0 = sampleIndex(hdr.z0, hdr.step, box.z0);
  const j1 = sampleIndex(hdr.z0, hdr.step, box.z1);
  if (i0 < 0 || j0 < 0 || i1 >= hdr.w || j1 >= hdr.h || i1 <= i0 || j1 <= j0) throw new Error('box outside the terrain');
  const w = i1 - i0 + 1;
  const h = j1 - j0 + 1;
  const data = new Float32Array(w * h);
  for (let j = 0; j < h; j++) data.set(terrain.data.subarray((j0 + j) * hdr.w + i0, (j0 + j) * hdr.w + i1 + 1), j * w);
  return { hdr: { w, h, step: hdr.step, x0: box.x0, z0: box.z0 }, data };
}

/**
 * The ground height over the grid: `addTile(id, heights)` with parsed heights, `removeTile(id)`, `detailAt(x, z)` (the first
 * loaded tile of tilesAt, or null), `hasDetail(x, z)` and `heightAt(x, z)` (detail, else coarse).
 */
export function createTerrainField(coarse, grid) {
  const tiles = new Map();

  function detailAt(x, z) {
    for (const { i, j } of tilesAt(x, z, grid)) {
      const heights = tiles.get(tileId(i, j));
      if (heights) return heightAt(heights, x, z);
    }
    return null;
  }

  return {
    addTile(id, heights) { tiles.set(id, heights); },
    removeTile(id) { tiles.delete(id); },
    detailAt,
    hasDetail: (x, z) => detailAt(x, z) !== null,
    heightAt(x, z) {
      const detail = detailAt(x, z);
      return detail === null ? heightAt(coarse, x, z) : detail;
    },
  };
}

/** The coarse ground over `box`: one vertex on every 20 m line inside it (26 x 26 for an aligned 500 m tile). */
export function coarseSurface(coarse, box) {
  const { positions, indices, xs, zs } = terrainSurface(coarse, box);
  return { positions, indices, columns: xs.length, rows: zs.length };
}

/** How far a tile's skirt must reach down: the largest |detail - coarse| on the tile's edge samples, plus a margin. */
export function skirtDepth(tileHeights, coarse, box) {
  const { w, h, step } = tileHeights.hdr;
  let worst = 0;
  const check = (x, z) => {
    worst = Math.max(worst, Math.abs(heightAt(tileHeights, x, z) - heightAt(coarse, x, z)));
  };
  for (let i = 0; i < w; i++) {
    const x = Math.min(box.x0 + i * step, box.x1);
    check(x, box.z0);
    check(x, box.z1);
  }
  for (let j = 0; j < h; j++) {
    const z = Math.min(box.z0 + j * step, box.z1);
    check(box.x0, z);
    check(box.x1, z);
  }
  return worst + SKIRT_MARGIN;
}
