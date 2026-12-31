// PoC Zürich (#2853): the free-standing roofs of the frame -- OSM `building=roof`, which the world build skips: the Bellevue
// rotunda, tram and bus shelters, petrol station canopies, platform and bicycle roofs. This module decides which of the raw
// roofs (pipeline/roofs_osm.py) are drawn, how high, and on which posts, and sorts them into tiles. Pure: no three.js, no DOM,
// no file I/O (tools/open-roofs.mjs reads and writes).
//
// A roof is left out where something else already stands for it or would be cut by it: a building or landmark covering it (a
// station hall, a courtyard glazing), a bridge deck over or under it, a street cutting, an upper level, a bigger roof over the
// same place -- and when nothing would hold it up. It is raised where a carriageway or a tram way runs below.
import { pointInRing, UNDRIVABLE } from './zuerich-geom.js';
import { tileOf, tileId } from './zuerich-tile-grid.js';

/** The kinds, as pipeline/roofs_osm.py numbers them. */
export const KIND = Object.freeze({ plain: 0, stop: 1, fuel: 2, platform: 3, bike: 4 });
/** A named look beside the kind's own: the Bellevue's thin, wide roofs on mushroom columns (Hermann Herter, 1938). */
export const LOOK = Object.freeze({ herter: 1 });

/** m, top of the roof over the ground, by kind: what a roof without a usable height tag or surface measurement gets. */
export const DEFAULT_HEIGHT = Object.freeze([3, 3.4, 5, 4.5, 2.3]);
const HERTER_HEIGHT = 4;                                // m: between the two Bellevue roofs the surface model measured (4.4 and 3.8)
const MIN_HEIGHT = 2;                                   // m: lower than this is a measurement of something else
const MAX_HEIGHT = Object.freeze([12, 7, 9, 12, 4.5]);  // m, by kind: higher is a tree crown or a neighbour's wall

export const MIN_AREA = 8;        // m2: smaller is a door canopy
export const MAX_AREA = 10000;   // m2: bigger is a station hall's roof over a whole track field, no slab on posts
export const ROAD_CLEAR = 4.6;    // m: a roof over a street's carriageway is at least this high
export const CAR_CLEAR = 2.6;     // m: over a service road or a pedestrian zone a car still passes
export const TRAM_CLEAR = 5.6;    // m: over a tram way the roof clears the pantograph
export const RAIL_CLEAR = 6.5;    // m: over a railway track it clears the catenary
const COVERED = 0.4;              // share of a roof inside buildings from which a building stands for it
const AT_DECK = 0.2;              // share of a roof in a bridge's or cutting's corridor from which it is left out
const IN_ROOF = 0.6;              // share of a roof inside a bigger kept one from which it is a duplicate
const OVER = 0.1;                 // share of a roof over a carriageway or tram way from which it is raised
const TRAM_HALF = 1.2;            // m: half the width of a tram
const RAIL_HALF = 1.5;            // m: half the width of a train
const SUPPORT_REACH = 1;          // m: a wall this close to a roof without posts holds it
const NEAR = 30;                  // m beyond the roof's own reach its surroundings are asked for

const POST_ROAD_CLEAR = 0.3;      // m: a post stands this far off a carriageway's edge
const POST_TRAM_CLEAR = 1.7;      // m: and this far off a tram way's middle
const POST_RAIL_CLEAR = 2;        // m: and this far off a railway track's
const NARROW = 3.2;               // m: a roof narrower than this stands on one row of posts
const ROW_INSET = 0.4;            // m: the two rows of a wide roof stand this far inside its long edges
const END_INSET = 0.6;            // m: the first and last post of a row stand this far inside the roof's ends
const POST_SPACING = 6;           // m: the widest gap between two posts of a row
const ROW_SPACING = 14;           // m: the widest gap between two rows: a hall's roof gets rows inside as well
const NARROW_SPACING = 4;
const FUEL_SPACING = 9;           // a petrol station's canopy stands on few columns, well inside its edge
const FUEL_ROW_INSET = 0.25;      // share of the canopy's width
const FUEL_END_INSET = 0.15;      // share of its length
const HERTER_INSET = 3.2;         // m: the columns of a Herter roof stand this far inside its edge
const HERTER_SPACING = 11;        // m between them, about
const HERTER_ROW_SPACING = 8;     // m between the columns of a long Herter roof's single row
const HERTER_ROW_WIDTH = 9;       // m: a Herter roof narrower than this has one row of columns

const round1 = (v) => Math.round(v * 10) / 10;

function signedArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return sum / 2;
}

/** The area of a ring in m2, whatever its winding. */
export const ringArea = (ring) => Math.abs(signedArea(ring));

/** The centre of area of a ring `[x, z]`; the mean of its points for a ring without area. */
export function ringCentroid(ring) {
  const area = signedArea(ring);
  if (Math.abs(area) < 1e-9) return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  let x = 0;
  let z = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const cross = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    x += (ring[j][0] + ring[i][0]) * cross;
    z += (ring[j][1] + ring[i][1]) * cross;
  }
  return [x / (6 * area), z / (6 * area)];
}

function boxOf(ring) {
  const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const [x, z] of ring) {
    box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x);
    box.z0 = Math.min(box.z0, z); box.z1 = Math.max(box.z1, z);
  }
  return box;
}

// How far round a roof's centre its surroundings are asked for.
function reachOf(ring) {
  const box = boxOf(ring);
  return Math.hypot(box.x1 - box.x0, box.z1 - box.z0) / 2 + NEAR;
}

const inRoof = (x, z, ring, holes = []) => pointInRing(x, z, ring) && !holes.some((hole) => pointInRing(x, z, hole));

/**
 * About 120 points on a square grid inside `ring` and outside its `holes` (never closer than 0.4 m, never wider than 3 m): what
 * the shares below are counted on. A sliver the grid misses gives its centre.
 */
export function samplesIn(ring, holes = []) {
  const step = Math.min(3, Math.max(0.4, Math.sqrt(ringArea(ring) / 120)));
  const box = boxOf(ring);
  const samples = [];
  for (let z = box.z0 + step / 2; z < box.z1; z += step) {
    for (let x = box.x0 + step / 2; x < box.x1; x += step) if (inRoof(x, z, ring, holes)) samples.push([x, z]);
  }
  return samples.length > 0 ? samples : [ringCentroid(ring)];
}

/**
 * The smallest rectangle round `ring` that lies along one of its edges: `{ cx, cz, ux, uz, length, width }`, (ux, uz) the unit
 * vector of its long side.
 */
export function boundingRect(ring) {
  let best = null;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const dx = ring[i][0] - ring[j][0];
    const dz = ring[i][1] - ring[j][1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uz = dz / len;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of ring) {
      const a = x * ux + z * uz;
      const b = -x * uz + z * ux;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (best && area >= best.area) continue;
    const ca = (a0 + a1) / 2;
    const cb = (b0 + b1) / 2;
    const long = a1 - a0 >= b1 - b0;
    best = {
      area, cx: ca * ux - cb * uz, cz: ca * uz + cb * ux,
      ux: long ? ux : -uz, uz: long ? uz : ux, length: Math.max(a1 - a0, b1 - b0), width: Math.min(a1 - a0, b1 - b0)
    };
  }
  const { area, ...rect } = best;
  return rect;
}

/**
 * `ring` with every edge moved `d` m inwards and the corners where the moved edges meet, in the ring's own order. Meant for the
 * rounded, convex outlines of the Herter roofs: a concave ring comes out with folds.
 */
export function insetRing(ring, d) {
  const sign = signedArea(ring) > 0 ? 1 : -1;
  const n = ring.length;
  const edges = ring.map((p, i) => {
    const q = ring[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = (-(q[1] - p[1]) / len) * sign;
    const nz = ((q[0] - p[0]) / len) * sign;
    return { px: p[0] + nx * d, pz: p[1] + nz * d, dx: q[0] - p[0], dz: q[1] - p[1] };
  });
  return ring.map((p, i) => {
    const a = edges[(i + n - 1) % n];
    const b = edges[i];
    const denom = a.dx * b.dz - a.dz * b.dx;
    if (Math.abs(denom) < 1e-9) return [b.px, b.pz];
    const t = ((b.px - a.px) * b.dz - (b.pz - a.pz) * b.dx) / denom;
    return [a.px + a.dx * t, a.pz + a.dz * t];
  });
}

/**
 * The height of the roof's top over the ground: its own `h` (an OSM tag or the surface model) when plausible for its kind --
 * the real roof clears whatever runs below it; else the kind's default, at least ROAD_CLEAR over a street (`overRoad`),
 * CAR_CLEAR over a service road (`overDrive`) and RAIL_CLEAR over a railway track (`overRail`). Over a tram way (`overTram`)
 * it always clears the pantograph: there a low measurement is an outline drawn too wide.
 */
export function roofHeight(roof, { overRoad = false, overDrive = false, overTram = false, overRail = false } = {}) {
  const plausible = roof.h >= MIN_HEIGHT && roof.h <= MAX_HEIGHT[roof.k];
  const standard = roof.look === LOOK.herter ? HERTER_HEIGHT : DEFAULT_HEIGHT[roof.k];
  const own = plausible ? roof.h : Math.max(standard, overRoad ? ROAD_CLEAR : 0, overDrive ? CAR_CLEAR : 0, overRail ? RAIL_CLEAR : 0);
  return Math.max(own, overTram ? TRAM_CLEAR : 0);
}

function distanceToLine(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0], az = pts[i - 1][1];
    const dx = pts[i][0] - ax, dz = pts[i][1] - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

const distanceToRing = (x, z, ring) => distanceToLine(x, z, [...ring, ring[0]]);

const share = (samples, test) => samples.filter(([x, z]) => test(x, z)).length / samples.length;

// The roads a car drives on at ground level: a tunnel's tube (layer < 0) and a deck (its own check) are not under the roof.
const carriageways = (roads) => roads.filter((road) => !UNDRIVABLE.has(road.cls) && road.cls !== 'steps' && (road.layer ?? 0) === 0 && !road.bridge);
const SLOW = new Set(['service', 'pedestrian', 'living_street']);

function rowAlong(rect, offset, inset, spacing) {
  const span = Math.max(0, rect.length - 2 * inset);
  const count = Math.max(2, Math.ceil(span / spacing) + 1);
  return Array.from({ length: count }, (_, k) => {
    const along = -span / 2 + (span * k) / (count - 1);
    return [rect.cx + rect.ux * along - rect.uz * offset, rect.cz + rect.uz * along + rect.ux * offset];
  });
}

function alongRing(ring, spacing) {
  const closed = [...ring, ring[0]];
  const lengths = closed.slice(1).map((p, i) => Math.hypot(p[0] - closed[i][0], p[1] - closed[i][1]));
  const total = lengths.reduce((sum, len) => sum + len, 0);
  const count = Math.max(3, Math.round(total / spacing));
  const spots = [];
  let edge = 0;
  let before = 0;
  for (let k = 0; k < count; k++) {
    const at = (total * (k + 0.5)) / count;
    while (before + lengths[edge] < at) before += lengths[edge++];
    const t = (at - before) / lengths[edge];
    spots.push([closed[edge][0] + (closed[edge + 1][0] - closed[edge][0]) * t, closed[edge][1] + (closed[edge + 1][1] - closed[edge][1]) * t]);
  }
  return spots;
}

function candidates(roof) {
  const rect = boundingRect(roof.ring);
  if (roof.look === LOOK.herter) {
    if (rect.width < HERTER_ROW_WIDTH) return rowAlong(rect, 0, Math.min(HERTER_INSET, rect.length / 4), HERTER_ROW_SPACING);
    return alongRing(insetRing(roof.ring, HERTER_INSET), HERTER_SPACING);
  }
  if (rect.width < NARROW) return rowAlong(rect, 0, Math.min(END_INSET, rect.length / 4), NARROW_SPACING);
  const fuel = roof.k === KIND.fuel;
  const side = rect.width / 2 - (fuel ? rect.width * FUEL_ROW_INSET : ROW_INSET);
  const inset = fuel ? rect.length * FUEL_END_INSET : END_INSET;
  const rows = Math.max(2, Math.ceil((2 * side) / ROW_SPACING) + 1);
  return Array.from({ length: rows }, (_, k) => rowAlong(rect, -side + (2 * side * k) / (rows - 1), inset, fuel ? FUEL_SPACING : POST_SPACING)).flat();
}

/**
 * Where the roof's posts stand, `[[x, z], ...]` rounded to 0.1 m: one row along the middle of a narrow roof, rows along the
 * long edges of a wide one (a petrol station's well inside, a hall's also between them), the columns of a Herter roof on a ring inside its edge. A spot
 * outside the roof, in a hole (the kiosk stands there), in a building (its wall carries the roof), on a carriageway, on a tram
 * way or on a railway track gets no post.
 */
export function postSpots(roof, world) {
  const [cx, cz] = ringCentroid(roof.ring);
  const reach = reachOf(roof.ring);
  const buildings = world.buildingsNear(cx, cz, reach);
  const roads = carriageways(world.roadsNear(cx, cz, reach));
  const tram = world.tramNear(cx, cz, reach);
  const rail = world.railNear(cx, cz, reach);
  return candidates(roof).map(([x, z]) => [round1(x), round1(z)]).filter(([x, z]) =>
    inRoof(x, z, roof.ring, roof.holes)
    && !buildings.some((building) => pointInRing(x, z, building.ring))
    && !roads.some((road) => distanceToLine(x, z, road.pts) < road.w / 2 + POST_ROAD_CLEAR)
    && !tram.some((way) => distanceToLine(x, z, way) < POST_TRAM_CLEAR)
    && !rail.some((track) => distanceToLine(x, z, track) < POST_RAIL_CLEAR));
}

// Whether a wall stands at the roof's edge: a corner or the middle of an edge in a building or within SUPPORT_REACH of its outline.
function leansOnBuilding(ring, buildings) {
  const spots = ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length];
    return [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]];
  });
  return buildings.some((building) => spots.some(([x, z]) => pointInRing(x, z, building.ring) || distanceToRing(x, z, building.ring) < SUPPORT_REACH));
}

// Why one raw roof is left out (a key of `dropped`), or the roof as it is drawn.
function placeOne(raw, world, kept) {
  if (ringArea(raw.ring) < MIN_AREA) return 'small';
  if (ringArea(raw.ring) > MAX_AREA) return 'hall';
  if ((raw.layer ?? 0) >= 2) return 'upperLevel';
  const [cx, cz] = ringCentroid(raw.ring);
  const reach = reachOf(raw.ring);
  const samples = samplesIn(raw.ring, raw.holes);
  const buildings = world.buildingsNear(cx, cz, reach);
  if (share(samples, (x, z) => buildings.some((building) => pointInRing(x, z, building.ring))) >= COVERED) return 'onBuilding';
  const inCorridor = (lines) => share(samples, (x, z) => lines.some((line) => distanceToLine(x, z, line.pts) <= line.hw)) >= AT_DECK;
  if (inCorridor(world.bridgesNear(cx, cz, reach))) return 'atBridge';
  if (inCorridor(world.cuttingsNear(cx, cz, reach))) return 'inCutting';
  if (kept.some((other) => share(samples, (x, z) => inRoof(x, z, other.ring, other.holes)) >= IN_ROOF)) return 'inRoof';

  const roads = carriageways(world.roadsNear(cx, cz, reach));
  const over = (list) => list.length > 0 && share(samples, (x, z) => list.some((road) => distanceToLine(x, z, road.pts) < road.w / 2 - 0.3)) >= OVER;
  const tram = world.tramNear(cx, cz, reach);
  const rail = world.railNear(cx, cz, reach);
  const overLines = (lines, half) => lines.length > 0 && share(samples, (x, z) => lines.some((line) => distanceToLine(x, z, line) < half)) >= OVER;
  const roof = { id: raw.id, k: raw.k, ring: raw.ring };
  if (raw.holes?.length) roof.holes = raw.holes;
  if (world.looks[raw.id]) roof.look = world.looks[raw.id];
  roof.h = roofHeight({ ...roof, h: raw.h }, {
    overRoad: over(roads.filter((road) => !SLOW.has(road.cls))),
    overDrive: over(roads.filter((road) => SLOW.has(road.cls))),
    overTram: overLines(tram, TRAM_HALF),
    overRail: overLines(rail, RAIL_HALF)
  });
  roof.posts = postSpots(roof, world);
  if (roof.posts.length === 0 && !leansOnBuilding(raw.ring, buildings)) return 'noSupport';
  return roof;
}

/**
 * The roofs to draw out of the `raw` list (pipeline/roofs_osm.py: `{ id, k, ring, holes?, h?, layer? }`): `{ roofs: [{ id, k, h,
 * ring, holes?, look?, posts }], dropped: { reason: count } }`, sorted by id. `world` answers for a roof's surroundings:
 * `buildingsNear`, `roadsNear`, `bridgesNear` and `cuttingsNear` (corridors `{ pts, hw }`), `tramNear` and `railNear` (the tram ways' and
 * the railway tracks' points), each `(x, z, r)`, and `looks` (`{ id: LOOK }`, the roofs with a named look).
 */
export function placeRoofs(raw, world) {
  const byArea = [...raw].sort((a, b) => ringArea(b.ring) - ringArea(a.ring) || (a.id < b.id ? -1 : 1));
  const roofs = [];
  const dropped = {};
  for (const one of byArea) {
    const placed = placeOne(one, world, roofs);
    if (typeof placed === 'string') dropped[placed] = (dropped[placed] ?? 0) + 1;
    else roofs.push(placed);
  }
  roofs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { roofs, dropped };
}

/** A roof as the data file holds it: `{ id, k, h, s? (look), r (ring, flat), o? (holes, flat each), p? (posts, flat) }`. */
export function compactRoof(roof) {
  const row = { id: roof.id, k: roof.k, h: roof.h };
  if (roof.look) row.s = roof.look;
  row.r = roof.ring.flat();
  if (roof.holes?.length) row.o = roof.holes.map((hole) => hole.flat());
  if (roof.posts?.length) row.p = roof.posts.flat();
  return row;
}

/** `{ tiles: { id: [compact roof, ...] }, outside }`: each roof in the tile of `grid` its centre of area lies in. */
export function roofsByTile(roofs, grid) {
  const tiles = {};
  let outside = 0;
  for (const roof of roofs) {
    const tile = tileOf(...ringCentroid(roof.ring), grid);
    if (!tile) { outside++; continue; }
    (tiles[tileId(tile.i, tile.j)] ??= []).push(compactRoof(roof));
  }
  return { tiles, outside };
}

const pairsOf = (flat) => Array.from({ length: flat.length / 2 }, (_, k) => [flat[2 * k], flat[2 * k + 1]]);

/**
 * A tile's street lamp rows (`[x, z, ...]`, tools/street-lamps.mjs) without those whose point lies under one of `roofs` (rows
 * of data/open-roofs.json): the city's light points under a shelter are ceiling lights, and a 7 m post there would stand
 * through the slab. The very `rows` when there is nothing to drop from (no rows, or no roofs).
 */
export function lampsClearOfRoofs(rows, roofs) {
  if (!rows || roofs.length === 0) return rows;
  const under = underRoofs(roofs);
  return rows.filter((row) => !under(row[0], row[1]));
}

/** `(x, z) => boolean`: whether the point lies under one of `roofs` (rows of data/open-roofs.json), a hole in a roof left out. */
export function underRoofs(roofs) {
  const shapes = roofs.map((roof) => {
    const ring = pairsOf(roof.r);
    return { ring, holes: (roof.o ?? []).map(pairsOf), box: boxOf(ring) };
  });
  return (x, z) => shapes.some(({ ring, holes, box }) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1 && inRoof(x, z, ring, holes));
}
