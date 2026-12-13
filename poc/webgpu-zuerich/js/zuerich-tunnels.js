// PoC Zürich (#1590): the tunnels of the frame (data/tunnels.json, pipeline/tunnels_tlm.py) as an index the car, the terrain and
// the rail rule ask -- the floor under a car inside a tube, the tube's collision walls, where the terrain has to open over a tube,
// and how much of a polyline runs in one. Pure: no three.js, no DOM, so node --test can load it.
import { makeGrid, gridAdd, gridAddSegment, gridQuery } from '../../../world.js';

export const CEILING = Object.freeze({ road: 5.5, rail: 7 });   // m of clear height in a tube, by kind
export const COVER = 1.5;        // m of ground over a ceiling below which the terrain is cut away
export const BELOW = 1.5;        // m under a floor a car still counts as in the tube
export const WALL_THICK = 0.6;   // m: the collision wall just outside the carriageway
export const MOUTH = 3;          // m the floor reaches out of a portal

const CELL = 32;            // m: cell size of the segment and wall grids
const CUT_SPAN = 1e6;       // a cell (i, j) of the terrain cut's own index as one number: i * CUT_SPAN + j
const WALL_CHUNK = 4;       // m: wall pieces are this long, so the piece inside a twin tube can be left out on its own
const SHARE_STEP = 2;       // m between the samples undergroundShare counts
const SHARE_SLACK = 2;      // m a polyline may run beside a tube's edge and still count as inside it
const PARALLEL = 0.9;       // |cos| between a polyline and a tunnel axis that still counts as running along it

const ceilingOf = (kind) => CEILING[kind] ?? CEILING.road;
const cutKey = (x, z) => Math.floor(x / CELL) * CUT_SPAN + Math.floor(z / CELL);

function arcLengths(line) {
  const lengths = [0];
  for (let i = 1; i < line.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  }
  return lengths;
}

/**
 * A tunnel of the JSON prepared for the lookups and for the meshes (zuerich-tunnel-mesh.js): its axis in 2D, the floor height at
 * each vertex, the arc length there, half the carriageway's width and the clear height of its kind.
 */
export function prepareTube(tunnel) {
  const line = tunnel.pts.map(([x, z]) => [x, z]);
  return {
    tunnel, line, ys: tunnel.pts.map((p) => p[2]), lengths: arcLengths(line),
    hw: tunnel.w / 2, ceiling: ceilingOf(tunnel.kind)
  };
}

// The segment of a tube arc length `s` falls on: the index of the vertex it ends at, how far along it (0..1) and its length.
function segmentAt(tube, s) {
  const { lengths } = tube;
  let i = 1;
  while (i < lengths.length - 1 && lengths[i] < s) i++;
  const span = lengths[i] - lengths[i - 1] || 1;
  return { i, u: Math.max(0, Math.min(1, (s - lengths[i - 1]) / span)), span };
}

/** The floor height at arc length `s` along a tube, between the heights of the two vertices around it. */
export function floorAlong(tube, s) {
  const { i, u } = segmentAt(tube, s);
  return tube.ys[i - 1] + (tube.ys[i] - tube.ys[i - 1]) * u;
}

/**
 * The mouth of an end (0 = the first point of the axis, 1 = the last): where it is, the unit direction out of the tunnel, and the
 * floor there.
 */
export function mouthOf(tube, end) {
  const last = tube.line.length - 1;
  const tip = end === 0 ? tube.line[0] : tube.line[last];
  const inner = end === 0 ? tube.line[1] : tube.line[last - 1];
  const length = Math.hypot(tip[0] - inner[0], tip[1] - inner[1]) || 1;
  return { x: tip[0], z: tip[1], ux: (tip[0] - inner[0]) / length, uz: (tip[1] - inner[1]) / length,
    floor: end === 0 ? tube.ys[0] : tube.ys[last] };
}

/** The point at arc length `s` along a tube, with the unit direction of the segment it lies on. */
export function placeAlong(tube, s) {
  const { i, u, span } = segmentAt(tube, s);
  const [ax, az] = tube.line[i - 1];
  const [bx, bz] = tube.line[i];
  return { x: ax + (bx - ax) * u, z: az + (bz - az) * u, ux: (bx - ax) / span, uz: (bz - az) / span };
}

function segmentGrid(tubes) {
  const grid = makeGrid(CELL);
  for (const tube of tubes) {
    for (let i = 1; i < tube.line.length; i++) {
      const [ax, az] = tube.line[i - 1];
      const [bx, bz] = tube.line[i];
      const item = { tube, ax, az, bx, bz, s0: tube.lengths[i - 1], length: tube.lengths[i] - tube.lengths[i - 1] };
      gridAddSegment(grid, ax, az, bx, bz, tube.hw + SHARE_SLACK, item);
    }
  }
  return grid;
}

/**
 * The cells a tube's footprint touches, as the numeric keys cutKey makes: the terrain mesh asks cutsTerrain for every one of a
 * tile's 40'000 triangles, and nearly all of them lie nowhere near a tunnel. A key missing from this set spares such a triangle
 * the segment grid's query, which costs a Set and a string key per call.
 */
function cutCells(tubes) {
  const cells = new Set();
  for (const tube of tubes) {
    for (let i = 1; i < tube.line.length; i++) {
      const [ax, az] = tube.line[i - 1];
      const [bx, bz] = tube.line[i];
      const from = (lo, hi) => Math.floor((Math.min(lo, hi) - tube.hw) / CELL);
      const to = (lo, hi) => Math.floor((Math.max(lo, hi) + tube.hw) / CELL);
      for (let ci = from(ax, bx); ci <= to(ax, bx); ci++) {
        for (let cj = from(az, bz); cj <= to(az, bz); cj++) cells.add(ci * CUT_SPAN + cj);
      }
    }
  }
  return cells;
}

// Where (x, z) lies on an axis segment: `gap` from the axis, `s` along the tunnel, the `floor` and the signed `edge` offset
// (positive left of the axis direction).
function hitOn(segment, x, z) {
  const ex = segment.bx - segment.ax;
  const ez = segment.bz - segment.az;
  const span = ex * ex + ez * ez;
  const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - segment.ax) * ex + (z - segment.az) * ez) / span));
  const gap = Math.hypot(x - (segment.ax + ex * u), z - (segment.az + ez * u));
  const side = Math.sign(ex * (z - segment.az) - ez * (x - segment.ax)) || 1;
  const s = segment.s0 + u * segment.length;
  return { tube: segment.tube, tunnel: segment.tube.tunnel, gap, s, floor: floorAlong(segment.tube, s), edge: side * gap };
}

// The nearest hit per tube whose footprint (|offset| <= w/2) covers the point.
function hitsAt(grid, x, z) {
  const nearest = new Map();
  for (const segment of gridQuery(grid, x, z, 0)) {
    const hit = hitOn(segment, x, z);
    if (hit.gap > segment.tube.hw) continue;
    const seen = nearest.get(segment.tube);
    if (!seen || hit.gap < seen.gap) nearest.set(segment.tube, hit);
  }
  return [...nearest.values()];
}

const ringBox = (ring) => [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])),
  Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))];

// One side wall of the chunk of the axis segment between the arc lengths s0 and s1: a quad WALL_THICK thick, just outside w/2.
function sideWall(tube, i, s0, s1, sign) {
  const [ax, az] = tube.line[i - 1];
  const [bx, bz] = tube.line[i];
  const length = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / length;
  const uz = (bz - az) / length;
  const at = (s, offset) => [ax + ux * (s - tube.lengths[i - 1]) - uz * offset, az + uz * (s - tube.lengths[i - 1]) + ux * offset];
  const inner = tube.hw * sign;
  const outer = (tube.hw + WALL_THICK) * sign;
  return { ring: [at(s0, inner), at(s1, inner), at(s1, outer), at(s0, outer)], mid: at((s0 + s1) / 2, (inner + outer) / 2),
    floor: floorAlong(tube, (s0 + s1) / 2) };
}

// The wall that closes an end the frame box cut off ("edge"): a quad across the whole opening, reaching WALL_THICK inwards.
function endWall(tube, end) {
  const last = tube.line.length - 1;
  const tip = end === 0 ? tube.line[0] : tube.line[last];
  const next = end === 0 ? tube.line[1] : tube.line[last - 1];
  const length = Math.hypot(next[0] - tip[0], next[1] - tip[1]) || 1;
  const ux = (next[0] - tip[0]) / length;
  const uz = (next[1] - tip[1]) / length;
  const at = (side, depth) => [tip[0] - uz * side * tube.hw + ux * depth, tip[1] + ux * side * tube.hw + uz * depth];
  return { ring: [at(1, 0), at(-1, 0), at(-1, WALL_THICK), at(1, WALL_THICK)],
    floor: floorAlong(tube, end === 0 ? 0 : tube.lengths[last]) };
}

/**
 * The collision walls of one road tube: both sides in chunks of about WALL_CHUNK, plus an end wall where the frame box cut the
 * tunnel. A chunk whose middle lies in the footprint of another tube of the same name is left out -- TLM draws a twin tube as two
 * lines, and a wall between them would stand in the other carriageway.
 */
function tubeWalls(tube, insideTwin) {
  const walls = [];
  for (let i = 1; i < tube.line.length; i++) {
    const length = tube.lengths[i] - tube.lengths[i - 1];
    if (length === 0) continue;
    const chunks = Math.ceil(length / WALL_CHUNK);
    for (let c = 0; c < chunks; c++) {
      const s0 = tube.lengths[i - 1] + (length * c) / chunks;
      const s1 = tube.lengths[i - 1] + (length * (c + 1)) / chunks;
      for (const sign of [1, -1]) {
        const wall = sideWall(tube, i, s0, s1, sign);
        if (!insideTwin(wall.mid[0], wall.mid[1], tube)) walls.push(wall);
      }
    }
  }
  for (const end of [0, 1]) {
    if (tube.tunnel.portals[end] === 'edge') walls.push(endWall(tube, end));
  }
  return walls;
}

/** A sample { x, z, ux, uz } every `step` m along the polyline, with the direction of the piece it lies on. */
export function lineSamples(pts, step) {
  const lengths = arcLengths(pts);
  const total = lengths[lengths.length - 1];
  if (total === 0) return [];
  const out = [];
  for (let k = 0; k <= Math.floor(total / step); k++) {
    const s = k * step;
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < s) i++;
    const span = lengths[i] - lengths[i - 1] || 1;
    const u = Math.min(1, (s - lengths[i - 1]) / span);
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    out.push({ x: ax + (bx - ax) * u, z: az + (bz - az) * u, ux: (bx - ax) / span, uz: (bz - az) / span });
  }
  return out;
}

/**
 * The tunnels of the frame as an index:
 * - `at(x, z)` the tube covering the point (nearest axis wins) as `{ tunnel, floor, s, edge }`, else null
 * - `floorAt(x, z, y)` the floor of a road tube whose window (floor - BELOW .. floor + CEILING.road) holds `y`, else null; a rail
 *   tube is never ground, and `y = Infinity` (setPose) lands on the terrain above
 * - `wallsNear(x, z, r, y)` the collision rings of the road tubes around the point whose window holds `y`
 * - `cutsTerrain(x, z, terrainY)` true where the ground would show inside a tube or in front of its mouth
 * - `undergroundShare(pts, kind)` the share of the polyline's samples running along a tube of that kind
 * - `inTube(x, z, y)` whether the car is inside a road tube
 */
export function createTunnelIndex(tunnels = []) {
  const tubes = tunnels.filter((tunnel) => tunnel.pts && tunnel.pts.length >= 2).map(prepareTube);
  const grid = segmentGrid(tubes);
  const cut = cutCells(tubes);
  const insideTwin = (x, z, own) => hitsAt(grid, x, z).some(
    (hit) => hit.tube !== own && hit.tunnel.name && hit.tunnel.name === own.tunnel.name);
  const wallGrid = makeGrid(CELL);
  for (const tube of tubes.filter((t) => t.tunnel.kind === 'road')) {
    for (const wall of tubeWalls(tube, insideTwin)) gridAdd(wallGrid, ...ringBox(wall.ring), wall);
  }

  function at(x, z) {
    let best = null;
    for (const hit of hitsAt(grid, x, z)) {
      if (best === null || hit.gap < best.gap) best = hit;
    }
    return best === null ? null : { tunnel: best.tunnel, floor: best.floor, s: best.s, edge: best.edge };
  }

  function floorAt(x, z, y) {
    let best = null;
    for (const hit of hitsAt(grid, x, z)) {
      if (hit.tunnel.kind !== 'road' || y < hit.floor - BELOW || y > hit.floor + CEILING.road) continue;
      if (best === null || hit.floor > best) best = hit.floor;
    }
    return best;
  }

  function alongTube(x, z, ux, uz, kind) {
    for (const segment of gridQuery(grid, x, z, SHARE_SLACK)) {
      if (segment.tube.tunnel.kind !== kind) continue;
      const hit = hitOn(segment, x, z);
      if (hit.gap > segment.tube.hw + SHARE_SLACK) continue;
      const length = Math.hypot(segment.bx - segment.ax, segment.bz - segment.az) || 1;
      const cos = (ux * (segment.bx - segment.ax) + uz * (segment.bz - segment.az)) / length;
      if (Math.abs(cos) >= PARALLEL) return true;
    }
    return false;
  }

  return {
    tunnels,
    at,
    floorAt,
    inTube: (x, z, y) => floorAt(x, z, y) !== null,
    wallsNear: (x, z, r, y) => [...gridQuery(wallGrid, x, z, r)]
      .filter((wall) => y >= wall.floor - BELOW && y <= wall.floor + CEILING.road).map((wall) => wall.ring),
    cutsTerrain: (x, z, terrainY) => cut.has(cutKey(x, z))
      && hitsAt(grid, x, z).some((hit) => terrainY < hit.floor + hit.tube.ceiling + COVER),
    undergroundShare(pts, kind) {
      const points = lineSamples(pts, SHARE_STEP);
      if (points.length === 0) return 0;
      const inside = points.filter((p) => alongTube(p.x, p.z, p.ux, p.uz, kind)).length;
      return inside / points.length;
    }
  };
}
