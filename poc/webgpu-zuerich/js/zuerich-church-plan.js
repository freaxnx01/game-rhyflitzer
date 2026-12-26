// #1717: tile homing and the triangle budget of the church set (assets/landmarks/churches/index.json). Pure: no
// three.js, no DOM -- the download itself is churchTileFetch's two injected callbacks.
import { TILE, tileOf, tileId as tileIdOf, parseTileId } from './zuerich-tile-grid.js';

export const BUDGET = Object.freeze({ perModel: 12000, total: 300000, block: 60000 });

/** The tile a church homes to from its model bounds' centre (x/z), when its index entry carries no explicit `tile`. */
export function homeTile(bounds, grid = TILE) {
  const x = (bounds.min[0] + bounds.max[0]) / 2;
  const z = (bounds.min[2] + bounds.max[2]) / 2;
  const tile = tileOf(x, z, grid);
  return tile ? tileIdOf(tile.i, tile.j) : null;
}

/** [id, entry] pairs of churchIndex.landmarks homed on `tileId`: its own `tile` field wins, else homeTile(entry.bounds). */
export function churchesOfTile(churchIndex, tileId) {
  return Object.entries(churchIndex.landmarks ?? {}).filter(([, entry]) => (entry.tile ?? homeTile(entry.bounds)) === tileId);
}

function trianglesByTile(churchIndex) {
  const byTile = new Map();
  for (const [, entry] of Object.entries(churchIndex.landmarks ?? {})) {
    const tile = entry.tile ?? homeTile(entry.bounds);
    if (tile == null) continue;
    byTile.set(tile, (byTile.get(tile) ?? 0) + (entry.triangles ?? 0));
  }
  return byTile;
}

/** Per-model and total triangles of the church set, and the worst 3x3 block of tiles (BUDGET.block is checked against it). */
export function budgetReport(churchIndex) {
  const entries = Object.values(churchIndex.landmarks ?? {});
  const perModelMax = entries.reduce((max, entry) => Math.max(max, entry.triangles ?? 0), 0);
  const total = entries.reduce((sum, entry) => sum + (entry.triangles ?? 0), 0);
  const byTile = trianglesByTile(churchIndex);
  let worstBlock = { tile: null, triangles: 0 };
  for (const tile of byTile.keys()) {
    const { i, j } = parseTileId(tile);
    let sum = 0;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) sum += byTile.get(tileIdOf(i + di, j + dj)) ?? 0;
    }
    if (sum > worstBlock.triangles) worstBlock = { tile, triangles: sum };
  }
  return { perModelMax, total, worstBlock };
}

/**
 * Wraps a tile fetch (`fetchFiles(tileId)`, as zuerich-tile-fetch.js) so it also loads the churches homed on that tile
 * with `loadGlb(file)`: a church whose GLB fails to load is `null` in the result, the tile itself still resolves.
 */
export function churchTileFetch(fetchFiles, loadGlb, churchIndex) {
  return async (tileId) => {
    const files = await fetchFiles(tileId);
    const churches = new Map();
    await Promise.all(churchesOfTile(churchIndex, tileId).map(async ([id, entry]) => {
      churches.set(id, await loadGlb(entry.file).catch(() => null));
    }));
    return { ...files, churches };
  };
}

/** A tile's churches finished loading: status follows each result, and missingLandmarks gains or LOSES the id (a later good load clears an earlier failure). */
export function settleChurchTile(status, missing, churches) {
  for (const [churchId, gltf] of churches) {
    status.set(churchId, gltf ? 'loaded' : 'missing');
    if (gltf) missing.delete(churchId);
    else missing.add(churchId);
  }
}

/** The tile's own fetch/build failed: no group exists, so dispose() never runs -- put its churches back to 'idle' here. */
export function failChurchTile(status, churchIndex, tileId) {
  for (const [churchId] of churchesOfTile(churchIndex, tileId)) status.set(churchId, 'idle');
}
