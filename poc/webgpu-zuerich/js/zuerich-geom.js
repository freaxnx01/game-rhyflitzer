// PoC Sisseln (#987): geometry data for the Sisseln slice -- terrain sampling, road ribbons, street-lamp placement
// and seeded scatter inside a polygon. Pure: no three.js, no DOM, so node --test can load it.

import { spend } from './zuerich-step-work.js';

// Street lamps stand along roads of class residential and above; service roads, tracks and paths stay dark.
const LAMP_CLASSES = new Set([
  'motorway', 'motorway_link',
  'trunk', 'trunk_link',
  'primary', 'primary_link',
  'secondary', 'secondary_link',
  'tertiary', 'tertiary_link',
  'unclassified',
  'residential',
  'living_street'
]);

// How far the lamp post stands off the edge of the carriageway.
const LAMP_VERGE = 1.2;

// Classes no car drives on, so no lamp stands on their ribbon either (#2057 moved the set here from the patrol checks,
// so placement and patrol share one rule).
export const UNDRIVABLE = new Set(['footway', 'steps', 'path', 'cycleway']);

// m a lamp foot may stand inside a road ribbon: more and it stands on the road (post foot radius 0.13 m, #1870). The
// patrol's THRESHOLDS.lamp reads the same constant, so there is one number for the check and the placement (#2057).
export const LAMP_ON_ROAD = 0.3;

// m between lamp posts along a lit road (zuerich-roads.js).
export const LAMP_SPACING = 30;

// Lamps on a bridge stand on its parapet line, on the deck; the pseudo road is as wide as the lamp offset puts them there.
const LAMP_OFFSET_ROOM = 2 * 1.2;

/** `roads` with a bridge road's `pts`/`w` swapped for its deck piece, so lampSpots places its lamps there instead of on the
 * ground; a road whose deck is a paved area (bridges.areaFor) is dropped -- a square, not a ribbon to walk lamps along. */
export function lampRoads(roads, bridges) {
  return roads.filter((road) => !bridges.areaFor(road)).map((road) => {
    const piece = bridges.pieceFor(road);
    return piece ? { ...road, pts: piece.pts, w: Math.max(road.w - LAMP_OFFSET_ROOM, 0) } : road;
  });
}

// m from (x, z) to the nearest point of the polyline `pts` ([x, z] pairs).
function distanceToPolyline(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

/**
 * #2057: how deep `spot` stands inside the drawn ribbon of a drivable ground road of `roads` -- the worst of
 * `max(w || 4, 2.5) / 2 - distance to the centre line`, the same width rule roadRibbon draws with, so the distance
 * to the centre line is the ribbon test without building the ribbon. A bridge (a deck, not the ground) and UNDRIVABLE
 * classes do not count. `{ depth, road }` of the road that reaches deepest, or null beside every such road. The
 * patrol's checkLamp measures with it and lampSpots drops spots by it, so placement and patrol cannot drift apart.
 */
export function lampDepth(spot, roads) {
  let worst = null;
  for (const road of roads) {
    if (road.bridge || UNDRIVABLE.has(road.cls)) continue;
    const half = Math.max(road.w || 4, 2.5) / 2;
    const depth = half - distanceToPolyline(spot.x, spot.z, road.pts);
    if (!worst || depth > worst.depth) worst = { depth, road };
  }
  return worst;
}

/**
 * Terrain height from a parsed MMH1 grid (`parseMmh` in worlds.js), clamped at the edges: linear on the two triangles of each
 * data cell, split as THREE.PlaneGeometry splits a cell (the diagonal from its (i, j + 1) to its (i + 1, j) corner). That is the
 * surface zuerich-terrain.js draws, so what stands on heightAt stands on the drawn ground (#1541: bilinear was up to 1.7 m off it).
 */
export function heightAt(terrain, x, z) {
  const { hdr, data } = terrain;
  const gx = Math.min(Math.max((x - hdr.x0) / hdr.step, 0), hdr.w - 1);
  const gz = Math.min(Math.max((z - hdr.z0) / hdr.step, 0), hdr.h - 1);
  const i = Math.min(Math.floor(gx), hdr.w - 2);
  const j = Math.min(Math.floor(gz), hdr.h - 2);
  const u = gx - i;
  const v = gz - j;
  const h00 = data[j * hdr.w + i];
  const h10 = data[j * hdr.w + i + 1];
  const h01 = data[(j + 1) * hdr.w + i];
  if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
  const h11 = data[(j + 1) * hdr.w + i + 1];
  return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}

// m: a road ribbon gets a vertex pair at least this often, so it follows the 4 m terrain triangles instead of cutting through a
// hump between two far-apart OSM points (#1541: Münstergasse lay 1.7 m under the drawn ground).
const RIBBON_STEP = 2;

// m: a ground road ribbon gets a row of vertices at least this often across its width, so crowned ground cannot show through
// its middle (#2741: the Stampfenbachstrasse showed 1 cm of terrain mid-carriageway).
const RIBBON_STRIP = 3;

/** #2741: the strips a ribbon of `width` m needs across, so a row of vertices stands at least every RIBBON_STRIP m (at least 1). */
export function ribbonStrips(width) {
  return Math.max(1, Math.ceil(width / RIBBON_STRIP - 1e-9));   // the -1e-9: a road of exactly 3, 6, 9 ... m gets no extra row from float rounding
}

// The polyline with points added so no piece is longer than `step`. #1877: exported for the road bed.
export function densified(line, step) {
  const out = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= parts; k++) out.push([ax + ((bx - ax) * k) / parts, az + ((bz - az) * k) / parts]);
  }
  return out;
}

function withoutRepeats(pts) {
  const out = [];
  for (const point of pts) {
    const last = out[out.length - 1];
    if (last && last[0] === point[0] && last[1] === point[1]) continue;
    out.push(point);
  }
  return out;
}

// The outward normal at point i: the average of the neighbouring segment normals, so joints do not pinch. #2378: the bike
// lanes move their centre line along the same normals (zuerich-bike-lane-marks.js offsetLine).
export function ribbonNormals(pts) {
  const normals = [];
  for (let i = 0; i < pts.length; i++) {
    const before = pts[Math.max(i - 1, 0)];
    const after = pts[Math.min(i + 1, pts.length - 1)];
    const dx = after[0] - before[0];
    const dz = after[1] - before[1];
    const length = Math.hypot(dx, dz) || 1;
    normals.push([-dz / length, dx / length]);
  }
  return normals;
}

// The normal of a ribbon's end that is cut across `through` (the direction the road runs through the joint) instead of its own
// last piece, stretched so the ribbon keeps its width.
function mitredNormal(own, through) {
  const across = [-through[1], through[0]];
  const share = Math.max(across[0] * own[0] + across[1] * own[1], 0.5);
  return [across[0] / share, across[1] / share];
}

/**
 * A flat ribbon along a polyline: `strips + 1` vertices per point (at least every RIBBON_STEP metres along, in `strips` rows at
 * least every RIBBON_STRIP metres across, #2741), y left at 0 for the caller to lift onto the terrain. `strips` 1 is the
 * two-vertex ribbon of the edges alone.
 * `u` runs 0 -> 1 across the ribbon and `v` in metres along it, which is what the wet-road material expects.
 * #2809: `joins` = { start, end } gives the direction ([dx, dz], a unit vector) the road runs through its first or last point
 * together with the road that continues it there (ribbonJoins of zuerich-carriageways.js): the ribbon is then cut across that
 * direction instead of its own, so the two ribbons meet in one line and no wedge of ground opens between them at a bend.
 */
export function roadRibbon(pts, width, strips = 1, joins = null) {
  const unique = withoutRepeats(pts);
  if (unique.length < 2) return { positions: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint32Array(0) };
  const line = densified(unique, RIBBON_STEP);

  const normals = ribbonNormals(line);
  if (joins?.start) normals[0] = mitredNormal(normals[0], joins.start);
  if (joins?.end) normals[normals.length - 1] = mitredNormal(normals[normals.length - 1], joins.end);
  const across = strips + 1;
  const positions = new Float32Array(line.length * across * 3);
  const uvs = new Float32Array(line.length * across * 2);
  const indices = new Uint32Array((line.length - 1) * strips * 6);

  let along = 0;
  for (let i = 0; i < line.length; i++) {
    if (i > 0) along += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    const [nx, nz] = normals[i];
    for (let k = 0; k <= strips; k++) {
      const offset = width / 2 - (width * k) / strips;   // +width/2 at the +normal edge, -width/2 at the -normal one
      const v = i * across + k;
      positions[v * 3] = line[i][0] + nx * offset;
      positions[v * 3 + 2] = line[i][1] + nz * offset;
      uvs[v * 2] = k / strips;
      uvs[v * 2 + 1] = along;
    }
  }
  for (let i = 0; i < line.length - 1; i++) {
    for (let k = 0; k < strips; k++) {
      const a = i * across + k;
      const b = a + across;
      indices.set([a, b, a + 1, a + 1, b, b + 1], (i * strips + k) * 6);
    }
  }
  return { positions, uvs, indices };
}

// The lamp spot `t` of the way into the segment that ends at line[i], `offset` out along the interpolated normal.
function lampSpotAt(line, normals, i, t, offset) {
  const nx = normals[i - 1][0] + (normals[i][0] - normals[i - 1][0]) * t;
  const nz = normals[i - 1][1] + (normals[i][1] - normals[i - 1][1]) * t;
  const length = Math.hypot(nx, nz) || 1;
  return {
    x: line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t + (nx / length) * offset,
    z: line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t + (nz / length) * offset
  };
}

// One lit road's spots, every `spacing` metres and one at its start, kept where `keep` says (#2057: keep drops a spot
// that would stand on another road's ribbon).
function lampSpotsAlong(road, spacing, keep) {
  const line = withoutRepeats(road.pts);
  if (line.length < 2) return [];
  const normals = ribbonNormals(line);
  const offset = (road.w || 5) / 2 + LAMP_VERGE;
  const spots = [];
  let walked = 0;
  let nextLamp = 0;
  for (let i = 0; i < line.length; i++) {
    const segment = i > 0 ? Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]) : 0;
    while (i > 0 && nextLamp <= walked + segment) {
      const spot = lampSpotAt(line, normals, i, (nextLamp - walked) / segment, offset);
      if (keep(spot)) spots.push(spot);
      nextLamp += spacing;
    }
    if (i === 0) {
      const spot = { x: line[0][0] + normals[0][0] * offset, z: line[0][1] + normals[0][1] * offset };
      if (keep(spot)) spots.push(spot);
      nextLamp = spacing;
    }
    walked += segment;
  }
  return spots;
}

/**
 * Lamp posts every `spacing` metres along the lit road classes, standing just off the carriageway. #2057: a spot whose
 * foot would stand deeper than LAMP_ON_ROAD inside the ribbon of a drivable ground road of `nearRoads(x, z)` (default:
 * `roads` itself) is not placed -- almost all of those are a lamp beside road A landing on road B at a junction, and a
 * missing lamp at a junction is invisible. A lamp of a bridge road is never dropped: it stands on the deck, and a
 * ground road under it is no blocker (A3).
 */
export function lampSpots(roads, spacing = 30, nearRoads = () => roads) {
  const spots = [];
  for (const road of roads) {
    if (!LAMP_CLASSES.has(road.cls)) continue;
    const keep = road.bridge ? () => true
      : (spot) => (lampDepth(spot, nearRoads(spot.x, spot.z))?.depth ?? -Infinity) <= LAMP_ON_ROAD;
    spots.push(...lampSpotsAlong(road, spacing, keep));
  }
  return spots;
}

/** The `n` lamp posts nearest (x, z), nearest first: only these get a real point light. */
export function pickLampLights(spots, x, z, n = 16) {
  return [...spots]
    .sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2))
    .slice(0, n);
}

/** #1551: the ring edges pointInRing has tested since `edges` was last set to 0: the ground colouring's unit of work (step-work `edge`). */
export const ringWork = { edges: 0 };

/** Even-odd ray cast; points exactly on an edge may fall either way, which is fine for scattering trees. */
export function pointInRing(x, z, ring) {
  ringWork.edges += ring.length;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    // indexed, not destructured: array destructuring runs the iterator protocol, which costs microseconds per point until the
    // function is optimised (a vertex in a 600-point ring took ~9 ms in the GPU browser's first colouring steps)
    const pi = ring[i];
    const pj = ring[j];
    const xi = pi[0], zi = pi[1], xj = pj[0], zj = pj[1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// mulberry32: a small, fast PRNG, so the same seed always scatters the same forest.
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `density` points per square metre of the ring's bounding box, keeping only those inside the ring. */
export function scatterInRing(ring, density, seed) {
  const steps = scatterInRingSteps(ring, density, seed);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

// #1551 Task 20b: tries between two checks of the step budget
const SCATTER_CHUNK = 256;

/** scatterInRing as a generator (#1551 Task 20b): it yields once a step is full, each try counting the ring's edges it tests. */
export function* scatterInRingSteps(ring, density, seed) {
  if (ring.length < 3) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const tries = Math.round((maxX - minX) * (maxZ - minZ) * density);
  const random = seededRandom(seed);
  const points = [];
  for (let i = 0; i < tries; i++) {
    const x = minX + random() * (maxX - minX);
    const z = minZ + random() * (maxZ - minZ);
    if (pointInRing(x, z, ring)) points.push({ x, z });
    if ((i + 1) % SCATTER_CHUNK === 0 && spend('edge', SCATTER_CHUNK * ring.length)) yield;
  }
  return points;
}

const NO_ITEMS = Object.freeze([]);

/**
 * #1551: the items of the one grid cell that holds (x, z), as the array the grid keeps ([] off every item). gridQuery(grid, x, z, 0)
 * answers the same in a fresh Set: the ground colouring asks per terrain vertex (some 16 000 vertices, three lookups each) and the
 * garbage of those Sets made single colouring steps take 20-100 ms in the GPU browser. The last cell is remembered on the grid, so the
 * grid must be complete before it is asked (the ground's indexes are).
 */
export function gridCellItems(grid, x, z) {
  const i = Math.floor(x / grid.cell);
  const j = Math.floor(z / grid.cell);
  const last = (grid.lastCell ??= { i: NaN, j: NaN, items: NO_ITEMS });   // the ground's vertices walk along rows: the next one is nearly always in the cell of the one before
  if (last.i === i && last.j === j) return last.items;
  last.i = i;
  last.j = j;
  last.items = grid.m.get(`${i},${j}`) ?? NO_ITEMS;
  return last.items;
}
