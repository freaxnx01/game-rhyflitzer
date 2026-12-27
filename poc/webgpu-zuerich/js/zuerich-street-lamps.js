// #1903: the Stadt Zürich street-light points (CC0, ewz_brennstelle_p) turned into frame coordinates and classified
// against the committed tile roads and buildings -- a post beside the carriageway, or a luminaire hung on a span
// wire over it. Pure: no three.js, no DOM, no fetch (tools/street-lamps.mjs does the network and file I/O).
import { pointInRing, lampDepth, LAMP_ON_ROAD } from './zuerich-geom.js';
import { tileOf, tileId } from './zuerich-tile-grid.js';
import { drawnHeight } from './zuerich-building-facts.js';

// Classes no car drives on, so a lamp over one is never drawn hanging (A6: `pedestrian` is not in this set --
// Bahnhofstrasse and Niederdorf have real wire lamps).
const EXCLUDED_CLS = new Set(['footway', 'path', 'cycleway', 'steps', 'track', 'bridleway', 'corridor', 'platform']);

// m: a lamp whose carriageway distance is under hw - HANG_INSET hangs on a span wire instead of standing as a post.
export const HANG_INSET = 0.5;
// m: a post pushed off the ribbon stands this far beyond its edge.
export const POST_CLEARANCE = 0.4;
// m: the span wire reaches this far past the ribbon edge on each side.
export const WIRE_REACH = 1.0;
// m: how far a lamp searches for the carriageway it belongs to -- #2725 reuses the same reach for a wire end's
// facade/mast search, so one number bounds both.
export const LAMP_SEARCH = 25;
// m: a real lamp hanging on a span wire over the carriageway stands this high, the wire itself a little above it
// (zuerich-roads.js). A facade shorter than this plus a margin cannot carry the wire (#2725).
export const HANG_HEIGHT = 6.5;
// m: a facade below this height is skipped as a wire end -- eaves too low to clear the wire.
const MIN_FACADE_HEIGHT = HANG_HEIGHT + 0.5;
// m: a mast searching for clear ground steps outwards by this much at a time.
const MAST_STEP = 0.5;
const RAY_EPS = 1e-6;

const round1 = (v) => Math.round(v * 10) / 10;
const round4 = (v) => Math.round(v * 10000) / 10000;

const byXThenZ = (a, b) => a[0] - b[0] || a[1] - b[1];

// #2725 Task 2: how `applyLamps` tallies every hanging lamp's two wire ends for its report.
const ZERO_ENDS = Object.freeze({ facade: 0, mast: 0, noPlace: 0 });
const tallyEnd = (ends, h, noPlace) => ({
  facade: ends.facade + (h === 1 ? 1 : 0),
  mast: ends.mast + (h === 0 && !noPlace ? 1 : 0),
  noPlace: ends.noPlace + (h === 0 && noPlace ? 1 : 0)
});
const addEnds = (a, b) => ({ facade: a.facade + b.facade, mast: a.mast + b.mast, noPlace: a.noPlace + b.noPlace });

const cross = (ax, az, bx, bz) => ax * bz - az * bx;

// The positive distances t (lamp to ring edge) where the ray from (x, z) in direction (dirX, dirZ) (unit length)
// crosses an edge of `ring`, unsorted.
function rayRingHits(x, z, dirX, dirZ, ring) {
  const hits = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const [bx, bz] = ring[i];
    const sx = bx - ax;
    const sz = bz - az;
    const denom = cross(dirX, dirZ, sx, sz);
    if (Math.abs(denom) < RAY_EPS) continue;
    const qx = ax - x;
    const qz = az - z;
    const t = cross(qx, qz, sx, sz) / denom;
    const u = cross(qx, qz, dirX, dirZ) / denom;
    if (t > RAY_EPS && u >= 0 && u <= 1) hits.push(t);
  }
  return hits;
}

// The nearest facade `buildings` offers the ray from (x, z) in direction (dirX, dirZ), within LAMP_SEARCH: a
// building whose drawnHeight is under MIN_FACADE_HEIGHT is too low to carry the wire, so the ray is cast past it
// to the next hit instead (its own far wall, or another building further out). Null past every building.
function facadeHit(x, z, dirX, dirZ, buildings) {
  const hits = [];
  for (const building of buildings) {
    for (const t of rayRingHits(x, z, dirX, dirZ, building.ring)) {
      if (t <= LAMP_SEARCH) hits.push([t, building]);
    }
  }
  hits.sort((p, q) => p[0] - q[0]);
  for (const [t, building] of hits) if (drawnHeight(building) >= MIN_FACADE_HEIGHT) return t;
  return null;
}

// Whether (x, z) is no clear place for a mast: inside a building, or deeper than LAMP_ON_ROAD in a ground
// carriageway (a tunnel's `layer < 0` tube is no carriageway up here).
function blocked(x, z, roads, buildings) {
  if (buildings.some((building) => pointInRing(x, z, building.ring))) return true;
  const groundRoads = roads.filter((road) => (road.layer ?? 0) >= 0);
  return (lampDepth({ x, z }, groundRoads)?.depth ?? -Infinity) > LAMP_ON_ROAD;
}

// One wire end, `reach` the carriageway-edge-plus-WIRE_REACH default distance from the lamp in direction (dirX,
// dirZ): a facade within LAMP_SEARCH shortens or lengthens the wire to meet it (`h` 1, `noPlace` false); failing
// that, a mast at `reach`, stepped outwards by MAST_STEP while blocked, up to LAMP_SEARCH (`h` 0, `noPlace`
// false); if no clear spot turns up by then, the mast keeps `reach` regardless, `noPlace` true (#2725 Task 2: the
// apply report counts these separately from a clear mast).
function oneEnd(x, z, dirX, dirZ, reach, roads, buildings) {
  const facade = facadeHit(x, z, dirX, dirZ, buildings);
  if (facade !== null) return [facade, 1, false];
  let s = reach;
  while (s <= LAMP_SEARCH && blocked(x + dirX * s, z + dirZ * s, roads, buildings)) s += MAST_STEP;
  return s <= LAMP_SEARCH ? [s, 0, false] : [reach, 0, true];
}

// The two ends of a hanging lamp's span wire, with the facade/mast/noPlace detail `wireEnds` trims for its plain
// 4-tuple contract: `{ e0, h0, noPlace0, e1, h1, noPlace1 }`, signed distances along the wire direction
// `(-sin a, cos a)` (`e0 < 0 < e1`). `half`/`off` are the lamp row's carriageway-based wire: `oneEnd`'s default
// `reach` on each side absent a facade or a clear mast spot (see wireEnds for how that maps to `-off -+ half`).
function detailedEnds(x, z, a, half, off, roads, buildings) {
  const dirX = -Math.sin(a);
  const dirZ = Math.cos(a);
  const [t0, h0, noPlace0] = oneEnd(x, z, -dirX, -dirZ, half + off, roads, buildings);
  const [t1, h1, noPlace1] = oneEnd(x, z, dirX, dirZ, half - off, roads, buildings);
  return { e0: round1(-t0), h0, noPlace0, e1: round1(t1), h1, noPlace1 };
}

/**
 * #2725: the two ends of a hanging lamp's span wire -- `[e0, h0, e1, h1]`, signed distances from the lamp (x, z)
 * along the wire direction `(-sin a, cos a)` (`e0 < 0 < e1`), `h` 1 where the end is a facade, 0 a mast. `half`
 * and `off` are the lamp's row fields: the carriageway-based wire (as drawn before #2725) ran from `-off - half`
 * to `-off + half` in this same coordinate, which is `oneEnd`'s default `reach` on each side absent a facade or a
 * blocked mast spot.
 */
export function wireEnds(x, z, a, half, off, roads, buildings) {
  const d = detailedEnds(x, z, a, half, off, roads, buildings);
  return [d.e0, d.h0, d.e1, d.h1];
}

/**
 * The city's WFS GeoJSON turned into frame points: `x = E - origin.E`, `z = -(N - origin.N)`, rounded to 0.1 m,
 * sorted by x then z. A point outside `frame` is dropped. `{ lamps: [[x, z], ...], dropped: { outside } }`.
 */
export function lampsInFrame(geojson, origin, frame) {
  const lamps = [];
  let outside = 0;
  for (const feature of geojson.features) {
    const [E, N] = feature.geometry.coordinates;
    const x = round1(E - origin.E);
    const z = round1(-(N - origin.N));
    if (x < frame.x0 || x > frame.x1 || z < frame.z0 || z > frame.z1) {
      outside++;
      continue;
    }
    lamps.push([x, z]);
  }
  lamps.sort(byXThenZ);
  return { lamps, dropped: { outside } };
}

// The nearest point of an eligible road (cls not in EXCLUDED_CLS, layer >= 0) to (x, z), within LAMP_SEARCH: the
// road, the distance, the foot point and the segment's direction vector (unnormalised, for atan2). Null beside
// every such road.
function nearestRoadPoint(x, z, roads) {
  let best = null;
  for (const road of roads) {
    if (EXCLUDED_CLS.has(road.cls) || (road.layer ?? 0) < 0) continue;
    const pts = road.pts;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz;
      const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
      const fx = ax + dx * t;
      const fz = az + dz * t;
      const distance = Math.hypot(x - fx, z - fz);
      if (!best || distance < best.distance) best = { distance, road, fx, fz, dx, dz };
    }
  }
  return best && best.distance <= LAMP_SEARCH ? best : null;
}

// One point classified against `roads`/`buildings`: `{ dropped: true }` inside a building, else `{ dropped: false,
// row: [x, z, kind, a, half] }`.
function placeOne(x, z, roads, buildings) {
  const result = classifyOne(x, z, roads, buildings);
  if (result.dropped || result.row[2] === 1) return result;
  // PR#2677: a post is classified against its nearest road only, so at a junction it can still stand on another
  // road's carriageway; drop it by the procedural grid's own rule (LAMP_ON_ROAD). A hanging lamp is over the road
  // on purpose.
  const [px, pz] = result.row;
  const groundRoads = roads.filter((road) => (road.layer ?? 0) >= 0);   // a tunnel tube is no carriageway up here
  return (lampDepth({ x: px, z: pz }, groundRoads)?.depth ?? -Infinity) > LAMP_ON_ROAD ? { dropped: 'onRoad' } : result;
}

function classifyOne(x, z, roads, buildings) {
  if (buildings.some((building) => pointInRing(x, z, building.ring))) return { dropped: 'inBuilding' };
  const nearest = nearestRoadPoint(x, z, roads);
  if (!nearest) return { dropped: false, row: [round1(x), round1(z), 0, 0, 0], ends: ZERO_ENDS };
  const { distance: d, fx, fz, dx, dz, road } = nearest;
  const hw = Math.max(road.w || 4, 2.5) / 2;
  const a = round4(Math.atan2(dz, dx));
  if (d < hw - HANG_INSET) {
    // the wire spans the carriageway (+ WIRE_REACH each side), centred on the road: `off` is the lamp's signed offset
    // from the centre line along the wire direction (-sin a, cos a). #2725: each end then reaches for a facade or a
    // clear mast instead of hanging at that carriageway-based default.
    const rx = round1(x);
    const rz = round1(z);
    const off = round1((x - fx) * -Math.sin(a) + (z - fz) * Math.cos(a)) + 0;
    const half = round1(hw + WIRE_REACH);
    const { e0, h0, noPlace0, e1, h1, noPlace1 } = detailedEnds(rx, rz, a, half, off, roads, buildings);
    const ends = tallyEnd(tallyEnd(ZERO_ENDS, h0, noPlace0), h1, noPlace1);
    return { dropped: false, row: [rx, rz, 1, a, half, off, e0, h0, e1, h1], ends };
  }
  if (d < hw + POST_CLEARANCE) {
    const reach = hw + POST_CLEARANCE;
    const px = fx + ((x - fx) / d) * reach;
    const pz = fz + ((z - fz) / d) * reach;
    return { dropped: false, row: [round1(px), round1(pz), 0, a, 0], ends: ZERO_ENDS };
  }
  return { dropped: false, row: [round1(x), round1(z), 0, a, 0], ends: ZERO_ENDS };
}

/**
 * `points` ([x, z] pairs) classified against `roads` and `buildings`: `{ placed: [[x, z, kind, a, half], ...]
 * (sorted by x then z), dropped: { inBuilding, onRoad }, ends: { facade, mast, noPlace } }`. `kind` 1 is hanging
 * (on a span wire): `half` its carriageway-based half-length and `off` its offset from the road's centre line
 * along the wire direction `(-sin a, cos a)` (both kept for old readers), then `e0, h0, e1, h1` (wireEnds) the
 * wire's actual ends and whether each is a facade (1) or a mast (0). `kind` 0 is a post (`half` always 0, no
 * further fields). `ends` tallies every hanging lamp's two wire ends across the whole batch (#2725 Task 2:
 * `noPlace` a mast end still blocked after searching LAMP_SEARCH).
 */
export function placeLamps(points, roads, buildings) {
  const placed = [];
  const dropped = { inBuilding: 0, onRoad: 0 };
  let ends = ZERO_ENDS;
  for (const [x, z] of points) {
    const result = placeOne(x, z, roads, buildings);
    if (result.dropped) dropped[result.dropped]++;
    else {
      placed.push(result.row);
      ends = addEnds(ends, result.ends);
    }
  }
  placed.sort(byXThenZ);
  return { placed, dropped, ends };
}

// Every tile reachable from (i, j)'s 3 x 3 neighbourhood, present in `tilesById`: their roads and buildings combined.
// Exported for the #2725 data test, which re-checks a committed lamp's wire ends against the exact roads/buildings
// it was classified against.
export function neighbourhood(i, j, tilesById, grid) {
  const roads = [];
  const buildings = [];
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= grid.cols || nj >= grid.rows) continue;
      const tile = tilesById.get(tileId(ni, nj));
      if (!tile) continue;
      roads.push(...(tile.roads ?? []));
      buildings.push(...(tile.buildings ?? []));
    }
  }
  return { roads, buildings };
}

/**
 * `points` cut into the tiles of `grid`: each point is placed against the roads and buildings of the 3 x 3
 * neighbourhood of the tile it falls in, then assigned to the tile its *placed* position falls in (a post pushed
 * across a tile edge lands in the neighbour tile, placed against that neighbour's road). A point whose home tile,
 * or whose placed tile, is missing from `tilesById` contributes nothing. `{ byTile: Map<id, rows> (each sorted by
 * x then z), dropped: { inBuilding, onRoad }, ends: { facade, mast, noPlace } }` (`onRoad`: a post deeper than
 * LAMP_ON_ROAD in a drivable ribbon; `ends` as placeLamps, #2725 Task 2).
 */
export function lampsForTiles(points, tilesById, grid) {
  const byTile = new Map();
  const dropped = { inBuilding: 0, onRoad: 0 };
  let ends = ZERO_ENDS;
  for (const [x, z] of points) {
    const home = tileOf(x, z, grid);
    if (!home) continue;
    const { roads, buildings } = neighbourhood(home.i, home.j, tilesById, grid);
    const result = placeOne(x, z, roads, buildings);
    if (result.dropped) {
      dropped[result.dropped]++;
      continue;
    }
    const [px, pz] = result.row;
    const target = tileOf(px, pz, grid);
    if (!target) continue;
    const id = tileId(target.i, target.j);
    if (!tilesById.has(id)) continue;
    if (!byTile.has(id)) byTile.set(id, []);
    byTile.get(id).push(result.row);
    ends = addEnds(ends, result.ends);
  }
  for (const rows of byTile.values()) rows.sort(byXThenZ);
  return { byTile, dropped, ends };
}

/**
 * The `points` ([x, z]) that lie outside every road tunnel of `tunnels` (data/tunnels.json records: `kind`, `w`,
 * `pts` [[x, z, y], ...]): a lamp inside a road tube has no ground the tiles know, and placed on the terrain it would
 * stand on the hill over the tube. Rail tunnels are kept out of the test (their lamps are not street lights anyway).
 */
export function outsideRoadTunnels(points, tunnels) {
  const tubes = tunnels.filter((tunnel) => tunnel.kind === 'road').map((tunnel) => ({ half: Number(tunnel.w) / 2, pts: tunnel.pts }));
  return points.filter(([x, z]) => !tubes.some((tube) => nearPolyline(x, z, tube.pts, tube.half)));
}

function nearPolyline(x, z, pts, reach) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
    if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) <= reach) return true;
  }
  return false;
}
