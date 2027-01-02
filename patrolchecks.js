// patrolchecks.js — #1698: what the patrol measures, ported from the Zürich PoC
// (poc/webgpu-zuerich/js/zuerich-patrol-checks.js) onto the game's own heights. Every check reads the world through
// accessors handed in (terrain, water, road and green surfaces, the ground under the car) and gives a finding
// { kind, id, x, z, value } where the world is off by more than its limit, else null.
// Pure: no DOM, no three.js, so node --test can import it. World metres, x east, z south, y up.
import { makeGrid, gridAdd, gridQuery } from './world.js';
import { scanProbes } from './groundscan.js';
import { GAP_OK, GAP_WARN, edgeGaps } from './groundgap.js';

/** The kinds in the order the panel counts them. `stuck` is reported by the driver, not measured, so it has no limit. */
export const PATROL_KINDS = ['house', 'water', 'deck', 'road', 'roadGap', 'fall', 'sunk', 'stuck'];

export const PATROL_LIMITS = {
  house: 0.5,      // m the house's base stands over the lowest terrain along the rect its walls are drawn on
  water: 0.3,      // m the terrain stands over the water surface
  deck: 0.4,       // m between a bridge deck's end and the road it meets
  road: 0.15,      // m green over road (2026-12-29: the nightly scan's 1 cm flagged ten invisible spots of 1-11 cm)
  roadGap: GAP_OK, // m the road's edge stands over the ground beside it (#2633: the debug ground grid's own limit)
  fall: 1,         // m the car drops between leaving the ground and landing
  sunk: 0.25,      // m the terrain stands over a corner of the car's body
};

export const PATROL_CELL = 24;        // m: two car events or water samples in one cell are one finding
const FOOT_STEP = 1;                  // m between the samples along a house's rect
const CAR_REACH = 2;                  // m from the car's centre to its nose and tail
const CAR_HALF_WIDTH = 0.9;           // m from the car's centre line to its flanks
const AIR_DROP = 0.05;                // m: a landing below the take-off height by less than this is level ground

/** The id that makes everything in one PATROL_CELL square one finding: the car's own events and the water samples. */
export const cellId = (x, z) => `${Math.floor(x / PATROL_CELL)},${Math.floor(z / PATROL_CELL)}`;

const finding = (kind, id, x, z, value) => ({ kind, id, x, z, value });

/**
 * A house standing on air: `osmBuildingDraw` puts its base at the lowest terrain over its OSM ring, but draws the
 * walls on the rect [cx, cz, w, d, rot] -- where the ground falls away outside the ring, the wall foot hangs over it.
 * `terrainAt` is the terrain height; the value is how far the base stands over the lowest terrain along the rect.
 */
export function checkHouse(b, terrainAt) {
  let base = Infinity;
  for (const [x, z] of b.ring) base = Math.min(base, terrainAt(x, z));
  let low = { y: Infinity, x: b.rect[0], z: b.rect[1] };
  for (const [x, z] of rectSamples(b.rect)) {
    const y = terrainAt(x, z);
    if (y < low.y) low = { y, x, z };
  }
  const value = base - low.y;
  return value > PATROL_LIMITS.house ? finding('house', b.id, low.x, low.z, value) : null;
}

// Points every FOOT_STEP metres along the four edges of a drawn rect [cx, cz, w, d, rot].
function rectSamples([cx, cz, w, d, rot]) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const at = (lx, lz) => [cx + lx * c - lz * s, cz + lx * s + lz * c];
  const corners = [at(-w / 2, -d / 2), at(w / 2, -d / 2), at(w / 2, d / 2), at(-w / 2, d / 2)];
  const out = [];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4];
    const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / FOOT_STEP));
    for (let k = 0; k < parts; k++) out.push([ax + ((bx - ax) * k) / parts, az + ((bz - az) * k) / parts]);
  }
  return out;
}

/**
 * Terrain showing through the water surface. `waterAt` null means no open water there, and a road surface over the
 * point (`roadAt` above -Infinity) means a bridge or a causeway, where the bed is not carved on purpose.
 */
export function checkWater(x, z, { terrainAt, waterAt, roadAt }) {
  const level = waterAt(x, z);
  if (level === null || roadAt(x, z) > -Infinity) return null;
  const value = terrainAt(x, z) - level;
  return value > PATROL_LIMITS.water ? finding('water', cellId(x, z), x, z, value) : null;
}

/** A bridge deck's end standing over the road disc it meets (`end.drop`, from the game's deck-end disc drops). */
export function checkDeck(end) {
  return Math.abs(end.drop) > PATROL_LIMITS.deck ? finding('deck', end.id, end.x, end.z, end.drop) : null;
}

/** #1248's road-vs-green test at one probe: the green surface drawn over the road surface swallows the road. */
export function checkRoadProbe(p, roadAt, greenAt) {
  const [spot] = scanProbes([p], roadAt, greenAt, PATROL_LIMITS.road).spots;
  return spot ? finding('road', `${p.n || p.cls}@${cellId(p.x, p.z)}`, p.x, p.z, spot.d) : null;
}

/**
 * #2633: the road floating over the ground, one finding per PATROL_CELL square. The cell is measured whole, once:
 * `edgeGaps` over its centre with the ground grid's own step, the samples outside the cell dropped, and the largest
 * positive gap (a carriageway standing over the ground; the ground over the road is `road`, not this) is the value.
 * `heights` is groundgap.js's `{ surf, top, ground, beside? }`.
 */
export function checkRoadGap(cell, heights) {
  let worst = null;
  for (const e of edgeGaps(cell.x, cell.z, PATROL_CELL / 2, 0.5, heights)) {
    if (cellId(e.x, e.z) !== cell.id || e.gap <= 0) continue;
    if (!worst || e.gap > worst.gap) worst = e;
  }
  return worst && worst.gap > PATROL_LIMITS.roadGap ? finding('roadGap', cell.id, worst.x, worst.z, worst.gap) : null;
}

/** A `roadGap` value's severity: an error above the ground grid's warning limit, else a warning. */
export const gapSeverity = (value) => (value > GAP_WARN ? 'error' : 'warning');

/** #2633: only a `roadGap` warning stays local -- every other finding, and a `roadGap` error, reaches the service. */
export const isReportable = (f) => f.kind !== 'roadGap' || gapSeverity(f.value) === 'error';

/** The centres of every PATROL_CELL square whose centre lies within `reach` of ({ cx, cz }): the roadGap cells. */
export function gapCells({ cx, cz }, reach) {
  const out = [], half = PATROL_CELL / 2;
  for (let i = Math.floor((cx - reach) / PATROL_CELL); i <= Math.ceil((cx + reach) / PATROL_CELL); i++) {
    for (let j = Math.floor((cz - reach) / PATROL_CELL); j <= Math.ceil((cz + reach) / PATROL_CELL); j++) {
      const x = i * PATROL_CELL + half, z = j * PATROL_CELL + half;
      if (Math.hypot(x - cx, z - cz) <= reach) out.push({ x, z, id: cellId(x, z) });
    }
  }
  return out;
}

/**
 * The car's body partly in the ground: its four corners (CAR_REACH ahead and behind, CAR_HALF_WIDTH to each side),
 * lifted along the body by its pitch as the game tilts it, against the ground under them. The value is the depth of
 * the deepest corner. `car` is { x, z, y, th, pitch }.
 */
export function checkCarBody({ x, z, y, th, pitch = 0 }, groundAt) {
  const fx = Math.cos(th), fz = Math.sin(th);
  let worst = { value: -Infinity, x, z };
  for (const along of [-CAR_REACH, CAR_REACH]) {
    for (const across of [-CAR_HALF_WIDTH, CAR_HALF_WIDTH]) {
      const cx = x + fx * along - fz * across, cz = z + fz * along + fx * across;   // the right-hand side is (-sin th, cos th)
      const value = groundAt(cx, cz) - (y + along * Math.tan(pitch));
      if (value > worst.value) worst = { value, x: cx, z: cz };
    }
  }
  return worst.value > PATROL_LIMITS.sunk ? finding('sunk', cellId(x, z), x, z, worst.value) : null;
}

/**
 * Watches the car leave the ground and land again: `step({ x, z, y, air })` keeps the highest y while `air` is true
 * and gives a `fall` finding on the frame it lands more than PATROL_LIMITS.fall below that. The game decides what
 * counts as airborne (it knows the deck or terrain under the wheels), the watch only remembers the height.
 */
export function createFallWatch() {
  let top = null;
  return {
    step({ x, z, y, air }) {
      if (air) { top = top === null ? y : Math.max(top, y); return null; }
      if (top === null) return null;
      const drop = top - y;
      top = null;
      return drop > PATROL_LIMITS.fall + AIR_DROP ? finding('fall', cellId(x, z), x, z, drop) : null;
    },
  };
}

/** The car got nowhere although the patrol drove (`autoStep` status `stuck`): a finding at its spot. */
export function stuckFinding({ x, z }) {
  return finding('stuck', cellId(x, z), x, z, 0);
}

/**
 * The findings of this and every earlier patrol: `add` keeps the first per kind and id (true when it was new),
 * `list()` is newest first, `counts()` one number per kind. `initial` is a restored list, newest first.
 */
export function createFindings(initial = []) {
  const items = [], seen = new Set();
  const keep = (f) => { const key = `${f.kind}:${f.id}`; if (seen.has(key)) return false; seen.add(key); items.push({ ...f, key }); return true; };
  for (const f of [...initial].reverse()) keep(f);
  return {
    add: keep,
    list: () => [...items].reverse(),
    counts: () => {
      const counts = Object.fromEntries(PATROL_KINDS.map((kind) => [kind, 0]));
      for (const f of items) counts[f.kind] = (counts[f.kind] ?? 0) + 1;
      return counts;
    },
  };
}

/** Things to check where they stand, each visited once: `near(x, z, visit)` calls `visit` for every entry that has not
 * been visited yet and is within `radius` of (x, z). The order is the order of `entries`, so a run is repeatable. */
export function createScanner(entries, radius) {
  const grid = makeGrid(32);
  entries.forEach((entry, index) => gridAdd(grid, entry.x, entry.z, entry.x, entry.z, index));
  const visited = new Set();
  return {
    near(x, z, visit) {
      const found = [...gridQuery(grid, x, z, radius)]
        .filter((index) => !visited.has(index) && Math.hypot(entries[index].x - x, entries[index].z - z) <= radius)
        .sort((a, b) => a - b);
      for (const index of found) { visited.add(index); visit(entries[index]); }
    },
  };
}
