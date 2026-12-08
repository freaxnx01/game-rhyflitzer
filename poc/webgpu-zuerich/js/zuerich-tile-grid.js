// #1551: the Zürich PoC's tile grid and load plan. Pure: no three.js, no DOM.
// World x grows east, z grows south. A tile "i_j" has i counted west to east, j north to south.
// A box is { x0, x1, z0, z1 } in world metres. A grid is { x0, z0, size, cols, rows }.

/** The whole Zürich frame: 17 x 13 tiles of 500 m. */
export const TILE = Object.freeze({ x0: -4376, z0: -2628, size: 500, cols: 17, rows: 13 });

/**
 * The grid of today's small fixture slice (tests/fixtures/poc-zuerich). Its bbox is 2250 m square, centred on the
 * origin, so the world frame is x, z in [-1125, 1125]. Derivation: the TILE lattice lines (x = -4376 + 500 i,
 * z = -2628 + 500 j) that enclose that frame are x -1376 .. 1624 (TILE columns 6..12) and z -1128 .. 1372 (TILE
 * rows 3..7). The grid starts at the first of those lines and is re-indexed from 0, so ids are local: 0_0 .. 6_4.
 */
export const FIXTURE_GRID = Object.freeze({ x0: -1376, z0: -1128, size: 500, cols: 7, rows: 5 });

export function tileId(i, j) {
  return `${i}_${j}`;
}

export function parseTileId(id) {
  const [i, j] = String(id).split('_').map(Number);
  return { i, j };
}

export function tileCell(i, j, grid = TILE) {
  return j * grid.cols + i;
}

export function tileBox(i, j, grid = TILE) {
  const x0 = grid.x0 + i * grid.size;
  const z0 = grid.z0 + j * grid.size;
  return { x0, x1: x0 + grid.size, z0, z1: z0 + grid.size };
}

/** The tile whose half-open box [x0, x1) x [z0, z1) holds the point, or null outside the grid. */
export function tileOf(x, z, grid = TILE) {
  const i = Math.floor((x - grid.x0) / grid.size);
  const j = Math.floor((z - grid.z0) / grid.size);
  if (i < 0 || j < 0 || i >= grid.cols || j >= grid.rows) return null;
  return { i, j };
}

/** Every tile whose closed box contains the point: 1 inside, 2 on an edge, 4 on a corner. */
export function tilesAt(x, z, grid = TILE) {
  const fi = (x - grid.x0) / grid.size;
  const fj = (z - grid.z0) / grid.size;
  const is = fi === Math.floor(fi) ? [fi - 1, fi] : [Math.floor(fi)];
  const js = fj === Math.floor(fj) ? [fj - 1, fj] : [Math.floor(fj)];
  const out = [];
  for (const j of js) {
    for (const i of is) {
      if (i >= 0 && j >= 0 && i < grid.cols && j < grid.rows) out.push({ i, j });
    }
  }
  return out;
}

/** Distance from the point to the nearest point of the box; 0 inside. */
export function boxDistance(box, x, z) {
  const dx = Math.max(box.x0 - x, 0, x - box.x1);
  const dz = Math.max(box.z0 - z, 0, z - box.z1);
  return Math.hypot(dx, dz);
}

function readMetres(search, key) {
  const value = new URLSearchParams(search || '').get(key);
  const n = Number(value);
  return value !== null && value !== '' && Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Load and unload distances for the tiles and for the buildings layer. Unload is always load + 300 m (hysteresis).
 * ?rt= sets the tile load distance, ?rb= the buildings one (default: the tile distance, or 1000 m with `fallback`
 * on desktop). ?r= is the patrol radius and is ignored here.
 */
export function viewDistances(search, isCoarsePointer, fallback = false) {
  const base = isCoarsePointer ? 1000 : 1500;
  const load = readMetres(search, 'rt') ?? base;
  const rb = readMetres(search, 'rb');
  const buildingsLoad = rb ?? (fallback && !isCoarsePointer && readMetres(search, 'rt') === null ? 1000 : load);
  return { load, unload: load + 300, buildingsLoad, buildingsUnload: buildingsLoad + 300 };
}

/** Where the car will be in `seconds`, so tiles load before it gets there. */
export function focusAhead(pos, vel, seconds = 2) {
  return { x: pos.x + vel.x * seconds, z: pos.z + vel.z * seconds };
}

/**
 * Which tiles to start loading (within `load`, neither loaded nor pending; nearest first) and which loaded tiles to
 * drop (beyond `unload`; farthest first).
 */
export function planLoads({ focus, loaded, pending, load, unload, grid = TILE }) {
  const add = [];
  const remove = [];
  for (let j = 0; j < grid.rows; j++) {
    for (let i = 0; i < grid.cols; i++) {
      const id = tileId(i, j);
      const distance = boxDistance(tileBox(i, j, grid), focus.x, focus.z);
      if (loaded.has(id)) {
        if (distance > unload) remove.push({ id, distance });
      } else if (distance <= load && !pending.has(id)) {
        add.push({ id, distance });
      }
    }
  }
  return {
    add: add.sort((a, b) => a.distance - b.distance).map(t => t.id),
    remove: remove.sort((a, b) => b.distance - a.distance).map(t => t.id),
  };
}
