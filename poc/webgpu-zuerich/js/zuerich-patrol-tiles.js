// #1551: the patrol's link to the loaded tiles. `whenSettled` waits until a set of tiles is loaded or has failed (a failed tile
// stays coarse and the page goes on, as the teleport does). `createTileFeed` keeps the scanner (zuerich-patrol-checks.js) in step
// with the world: every tile that joins gets its entries, built in counted steps (one step per `step()` call, the patrol makes one
// per frame); every tile that leaves takes its entries -- and its roof batches -- with it. Pure: no three.js, no DOM.
import { createTileScanner, scanEntriesSteps, houseEntries } from './zuerich-patrol-checks.js';
import { tileOf, tileId } from './zuerich-tile-grid.js';

const STEP_WORK = 200;   // units of work (zuerich-patrol-checks.js scanEntriesSteps) per step

/** Resolves once every tile of `ids` is in the world or in `failed()` (ids of tiles that failed to load or build). */
export function whenSettled({ world, ids, failed = () => [], poll = 250 }) {
  const settled = () => ids.every((id) => world.tile(id) || failed().includes(id));
  if (settled()) return Promise.resolve();
  return new Promise((resolve) => {
    let timer = 0;
    let unsubscribe = () => {};
    const check = () => {
      if (!settled()) return;
      clearInterval(timer);
      unsubscribe();
      resolve();
    };
    unsubscribe = world.onChange(check);
    timer = setInterval(check, poll);
  });
}

const insideBox = (box, x, z) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1;

/**
 * The tile feed: { scanner, start(), stop(), step(), indexRoofs(), stats }. `houses()` is what zuerich-buildings.js drew,
 * `grid` the tile grid the houses are homed in. `step()` does one counted step of the tile being indexed (or starts the next
 * pending one) and returns the work it did; `indexRoofs()` adds the roofs of houses drawn after their tile was indexed.
 */
export function createTileFeed({ world, view = world, houses = () => [], facadeMode = () => 'procedural', radius, grid, perStep = STEP_WORK }) {
  let scanner = createTileScanner(radius);
  let unsubscribe = null;
  const pending = [];
  let job = null;                 // { id, steps }
  const seen = new Map();         // tile id -> ids of the houses whose roofs are indexed
  const roofKeys = new Map();     // tile id -> scanner keys of its roof batches
  let batches = 0;
  const stats = { tiles: 0, steps: 0, mostWork: 0 };

  function drop(id) {
    scanner.remove(id);
    for (const key of roofKeys.get(id) ?? []) scanner.remove(key);
    roofKeys.delete(id);
    seen.delete(id);
    if (job?.id === id) job = null;
    const at = pending.indexOf(id);
    if (at >= 0) pending.splice(at, 1);
  }

  function reset() {
    unsubscribe?.();
    unsubscribe = null;
    pending.length = 0;
    job = null;
    seen.clear();
    roofKeys.clear();
    scanner = createTileScanner(radius);
  }

  function finish(tile, entries, drawn) {
    scanner.set(tile.id, entries);
    seen.set(tile.id, new Set(drawn.map((house) => house.id)));
    stats.tiles++;
  }

  const feed = {
    get scanner() {
      return scanner;
    },
    stats,
    get pending() {
      return pending.length + (job ? 1 : 0);
    },
    start() {
      reset();
      pending.push(...world.loadedIds());
      unsubscribe = world.onChange(({ added, removed }) => {
        for (const id of removed) drop(id);
        for (const id of added) {
          drop(id);   // a tile that comes back is indexed afresh, its roofs too
          pending.push(id);
        }
      });
    },
    stop() {
      reset();
    },
    step() {
      if (!job) {
        const tile = world.tile(pending.shift());
        if (!tile) return 0;
        const drawn = houses().filter((house) => insideBox(tile.box, house.x, house.z));
        job = { id: tile.id, tile, drawn, steps: scanEntriesSteps(tile, view, drawn, facadeMode, perStep) };
      }
      const next = job.steps.next();
      const work = next.done ? 0 : next.value.work;
      stats.steps++;
      stats.mostWork = Math.max(stats.mostWork, work);
      if (next.done) {
        finish(job.tile, next.value, job.drawn);
        job = null;
      }
      return work;
    },
    indexRoofs() {
      const fresh = new Map();
      for (const house of houses()) {
        const cell = tileOf(house.x, house.z, grid);
        const id = cell && tileId(cell.i, cell.j);
        if (!id || !seen.has(id) || seen.get(id).has(house.id)) continue;   // its tile is not indexed yet, or the roof is
        seen.get(id).add(house.id);
        if (!fresh.has(id)) fresh.set(id, []);
        fresh.get(id).push(house);
      }
      for (const [id, drawn] of fresh) {
        const key = `roofs ${id} ${batches++}`;
        scanner.set(key, houseEntries(drawn, facadeMode).map((entry) => ({ ...entry, check: () => (view.detailAt(entry.x, entry.z) === null ? [] : entry.check()) })));
        roofKeys.set(id, [...(roofKeys.get(id) ?? []), key]);
      }
    }
  };
  return feed;
}
