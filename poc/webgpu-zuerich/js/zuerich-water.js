// PoC Zürich (#1511): the water bodies and the bed under them. The terrain (swissALTI3D) is the water surface itself over the
// Limmat and the lake, and a body's `level` is drawn at that same height, so the ground showed through the water or hid it
// (the lake as grass, the Limmat as brown ground with blue patches). As the game does (game.js groundVertex, underwater.js
// bedDepth), the ground inside the water is lowered to a bed under the surface. Pure: no three.js, no DOM.
import { makeGrid, gridAdd, gridAddSegment, gridQuery } from '../../../world.js';
import { bedDepth } from '../../../underwater.js';
import { pointInRing } from './zuerich-geom.js';

const TOUCH = 1;          // m: two pieces of one named water whose outlines come this close are one water
const LEVEL_STEP = 0.75;  // m: touching pieces of one water further apart than this from the group's first piece keep their own level (#1865)
const SHORE_DEPTH = 0.4;  // m: the bed lies at least this far under the surface, even at the shore (the mesh is coarser than the bank)
const ROAD_KEEP = 0.5;    // m past a road's half width the ground is left as it is

function boxOf(rings) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const ring of rings) {
    for (const [x, z] of ring) {
      x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    }
  }
  return { x0, z0, x1, z1 };
}

const boxesTouch = (a, b) => a.x0 <= b.x1 + TOUCH && b.x0 <= a.x1 + TOUCH && a.z0 <= b.z1 + TOUCH && b.z0 <= a.z1 + TOUCH;

function segmentGap(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const u = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + dx * u), pz - (az + dz * u));
}

function ringGap(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) best = Math.min(best, segmentGap(x, z, ...ring[j], ...ring[i]));
  return best;
}

function outlinesTouch(a, b) {
  if (!boxesTouch(a.box, b.box)) return false;
  return a.body.rings.some((ring) => ring.some(([x, z]) => b.body.rings.some((other) => ringGap(other, x, z) <= TOUCH)));
}

function median(values) {
  const sorted = [...values].sort((p, q) => p - q);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// A piece belongs to the group seeded by `seed` only while it touches the chain and lies within one step of the seed's level.
const joinsGroup = (items, seed, member, j) =>
  items[j].body.name === items[seed].body.name
  && Math.abs(items[j].body.level - items[seed].body.level) <= LEVEL_STEP
  && outlinesTouch(items[member], items[j]);

// The pieces of one named water that touch each other and lie within one step of the group's first piece, as groups of indices.
function touchingGroups(items) {
  const groups = [];
  const seen = new Set();
  for (let i = 0; i < items.length; i++) {
    if (seen.has(i) || !items[i].body.name) continue;
    const group = [i];
    seen.add(i);
    for (let k = 0; k < group.length; k++) {
      for (let j = 0; j < items.length; j++) {
        if (seen.has(j) || !joinsGroup(items, i, group[k], j)) continue;
        seen.add(j);
        group.push(j);
      }
    }
    groups.push(group);
  }
  return groups;
}

/**
 * The world cuts a river into 500 m tiles, each with its own level read off the terrain (the Limmat: 6.64 to 7.15 m), so the
 * surface stepped at every tile edge. Touching pieces of one named water get the median level of their reach: one level per flat
 * reach, with a step where the river falls more than LEVEL_STEP, as the game draws each chunk at its own level (game.js:1127).
 * Returns copies.
 */
export function levelWaterBodies(water) {
  const items = water.map((body) => ({ body, box: boxOf(body.rings) }));
  const levels = water.map((body) => body.level);
  for (const group of touchingGroups(items)) {
    const level = median(group.map((i) => water[i].level));
    for (const i of group) levels[i] = level;
  }
  return water.map((body, i) => ({ ...body, level: levels[i] }));
}

/** `keep(x, z)`: true on a ground road (not a bridge: the river runs under those) or in a building footprint. */
export function createKeepIndex(roads, buildings) {
  const grid = makeGrid(32);
  for (const road of roads) {
    if (road.bridge) continue;
    const half = Math.max(road.w || 4, 2.5) / 2 + ROAD_KEEP;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, az] = road.pts[i - 1];
      const [bx, bz] = road.pts[i];
      gridAddSegment(grid, ax, az, bx, bz, half, { kind: 'road', ax, az, bx, bz, half });
    }
  }
  for (const building of buildings) {
    const box = boxOf([building.ring]);
    gridAdd(grid, box.x0, box.z0, box.x1, box.z1, { kind: 'house', ring: building.ring });
  }
  return (x, z) => {
    for (const item of gridQuery(grid, x, z, 0)) {
      if (item.kind === 'road' ? segmentGap(x, z, item.ax, item.az, item.bx, item.bz) <= item.half : pointInRing(x, z, item.ring)) return true;
    }
    return false;
  };
}

function carveRing(terrain, ring, level, keep) {
  const { hdr, data } = terrain;
  const box = boxOf([ring]);
  const i0 = Math.max(0, Math.ceil((box.x0 - hdr.x0) / hdr.step));
  const i1 = Math.min(hdr.w - 1, Math.floor((box.x1 - hdr.x0) / hdr.step));
  const j0 = Math.max(0, Math.ceil((box.z0 - hdr.z0) / hdr.step));
  const j1 = Math.min(hdr.h - 1, Math.floor((box.z1 - hdr.z0) / hdr.step));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const x = hdr.x0 + i * hdr.step;
      const z = hdr.z0 + j * hdr.step;
      if (!pointInRing(x, z, ring) || keep(x, z)) continue;
      const bed = level - Math.max(SHORE_DEPTH, bedDepth(-ringGap(ring, x, z)));
      const k = j * hdr.w + i;
      if (data[k] > bed) data[k] = bed;
    }
  }
}

/**
 * Lowers the terrain grid in place inside every water ring to a bed under its level: bedDepth (the game's shelf, 0.3 m per metre
 * from the shore, at most 6 m) but at least SHORE_DEPTH. Lowers only, and never where `keep(x, z)` (roads, houses).
 */
export function carveWaterBeds(terrain, water, keep) {
  for (const body of water) {
    for (const ring of body.rings) carveRing(terrain, ring, body.level, keep);
  }
}

/** The level of the water body (x, z) lies in, or null on land. */
export function waterLevelAt(water, x, z) {
  const body = water.find((b) => b.rings.some((ring) => pointInRing(x, z, ring)));
  return body ? body.level : null;
}

/** The slice's water with one level per river, and the bed carved into the terrain under it. Call before anything samples the terrain. */
export function prepareWater(slice, terrain) {
  const water = levelWaterBodies(slice.water);
  carveWaterBeds(terrain, water, createKeepIndex(slice.roads, slice.buildings));
  return water;
}
