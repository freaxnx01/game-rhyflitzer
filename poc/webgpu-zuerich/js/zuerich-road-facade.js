// #2803: where a drivable road runs inside a building's footprint. OSM draws a way through a house for a passage, a garage hall, a courtyard
// path, and for a footprint that is a few metres off its line. The page draws the house solid and the car's capsule (r 1.0 m) cannot
// follow a line that runs deeper than that inside it: the car reaches the wall and stands, the autopilot reports `stuck`.
//
// Rules, general, no spot named (clearRoad, applied once per tile when it is loaded, tiled-world.js):
//  - a run inside a footprint less than FACADE.car deep is left alone: the car slides along the wall (the pedestrian zones' outlines lie on the walls);
//  - a deeper run (a dead end in the house, a garage hall, a line that crosses a thin house, a passage the data has no opening for) is cut out: the
//    road ends at the facade. The passage itself is a follow-up of #2803: a way to drive through, with a ceiling.
//    (A third rule, moving a line that only clips a footprint sideways out of it, was built and measured: on the frame's 48 pieces it never applied,
//    every deep run is a dead end or crosses the house, so it is not here.)
// Pure: no three.js, no DOM.
import { densified, pointInRing, ringWork } from './zuerich-geom.js';
import { finish } from './zuerich-surface.js';
import { spend, spendPair } from './zuerich-step-work.js';
import { isDrivable } from './zuerich-patrol-route.js';
import { BULLDOG } from '../../../bulldog.js';

export const FACADE = Object.freeze({
  step: 1,                           // m between the samples along a road line
  car: BULLDOG.collision.r,          // m a line may run inside a wall: the car's collision radius
  piece: 3,                          // m: the part of a cut road shorter than this is dropped
  tolerance: 0.03                    // m the rewritten line may leave the dense samples by (simplification)
});

/** Whether the car drives this road on the ground at layer 0 -- what the patrol's roadThroughBuilding looks at (not a bridge, tunnel or footway). */
export const drivesOnGround = (road) => isDrivable(road) && !road.bridge && !road.layer && !road.tlmUnder && (road.pts?.length ?? 0) >= 2;

// The distance in m from (x, z) to the nearest edge of the ring, and the nearest point.
export function nearestWall(x, z, ring) {
  let best = { distance: Infinity, x, z };
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const [bx, bz] = ring[i];
    const dx = bx - ax, dz = bz - az;
    const length2 = dx * dx + dz * dz;
    const along = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length2));
    const px = ax + dx * along, pz = az + dz * along;
    const distance = Math.hypot(x - px, z - pz);
    if (distance < best.distance) best = { distance, x: px, z: pz };
  }
  return best;
}

/**
 * The stretches of `samples` (a dense line, FACADE.step apart) that lie inside `ring`: each { first, last, from, to, length, depth,
 * deepest, startsInside, endsInside } -- sample indices, arc lengths, the deepest sample's distance from the wall and its index, and
 * whether the line starts or ends inside the footprint (a dead end in the house).
 */
export function runsOnSamples(samples, ring) {
  const runs = [];
  let arc = 0;
  let run = null;
  for (let i = 0; i < samples.length; i++) {
    if (i > 0) arc += Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]);
    if (!pointInRing(samples[i][0], samples[i][1], ring)) {
      run = null;
      continue;
    }
    const depth = nearestWall(samples[i][0], samples[i][1], ring).distance;
    if (!run) {
      run = { first: i, last: i, from: arc, to: arc, depth, deepest: i, startsInside: i === 0, endsInside: false };
      runs.push(run);
    }
    run.last = i;
    run.to = arc;
    if (depth > run.depth) Object.assign(run, { depth, deepest: i });
    run.endsInside = i === samples.length - 1;
  }
  for (const found of runs) found.length = found.to - found.from;
  return runs;
}

/** The runs of the polyline `pts` inside `ring` (see runsOnSamples). */
export const insideRuns = (pts, ring) => runsOnSamples(densified(pts, FACADE.step), ring);

function boxOf(pts) {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0];
    const z = pts[i][1];
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  }
  return [x0, z0, x1, z1];
}
const footprintBoxes = new WeakMap();   // the footprints' boxes, kept off the tile data
const footprintBox = (building) => {
  if (!footprintBoxes.has(building)) footprintBoxes.set(building, boxOf(building.ring));
  return footprintBoxes.get(building);
};
const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
// Whether the segment a-b has a point in the ring: an end inside, or a crossing of one of its edges. Cheap: the run test samples a line every
// metre, this only looks at its few segments, so a tile's hundred roads only get sampled where they touch a house.
function segmentTouches(a, b, ring) {
  if (pointInRing(a[0], a[1], ring) || pointInRing(b[0], b[1], ring)) return true;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const c = ring[j];
    const d = ring[i];
    const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  }
  return false;
}

// Whether the line `pts` touches the footprint at all.
function touches(pts, building) {
  const box = footprintBox(building);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (Math.max(a[0], b[0]) < box[0] || Math.min(a[0], b[0]) > box[2] || Math.max(a[1], b[1]) < box[1] || Math.min(a[1], b[1]) > box[3]) continue;
    if (segmentTouches(a, b, building.ring)) return true;
  }
  return false;
}

const lengthOf = (pts) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

// The point where the segment from the outside sample `a` to the inside sample `b` crosses the wall.
function crossing(a, b, ring) {
  let [outside, inside] = [a, b];
  for (let i = 0; i < 12; i++) {
    const mid = [(outside[0] + inside[0]) / 2, (outside[1] + inside[1]) / 2];
    if (pointInRing(mid[0], mid[1], ring)) inside = mid;
    else outside = mid;
  }
  return outside;
}

// Douglas-Peucker: the dense samples of a rewritten line back to the few points that carry its shape.
function simplified(pts, tolerance) {
  if (pts.length < 3) return pts;
  const [ax, az] = pts[0];
  const [bx, bz] = pts[pts.length - 1];
  const length = Math.hypot(bx - ax, bz - az);
  let worst = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = length === 0 ? Math.hypot(pts[i][0] - ax, pts[i][1] - az)
      : Math.abs((bx - ax) * (az - pts[i][1]) - (ax - pts[i][0]) * (bz - az)) / length;
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tolerance) return [pts[0], pts[pts.length - 1]];
  return [...simplified(pts.slice(0, at + 1), tolerance).slice(0, -1), ...simplified(pts.slice(at), tolerance)];
}

// A deep run cut out: what is left before and after it, ending at the facade.
function cutOut(samples, run, ring) {
  const pieces = [];
  const before = samples.slice(0, run.first);
  if (run.first > 0) pieces.push([...before, crossing(samples[run.first - 1], samples[run.first], ring)]);
  if (run.last < samples.length - 1) pieces.push([crossing(samples[run.last + 1], samples[run.last], ring), ...samples.slice(run.last + 1)]);
  return pieces;
}

// One building against one piece of line: [] (nothing left), [pts] or [before, after]; null when no run is deep enough to matter.
function fixPiece(pts, ring) {
  const samples = densified(pts, FACADE.step);
  const run = runsOnSamples(samples, ring).filter((found) => found.depth >= FACADE.car).sort((a, b) => b.depth - a.depth)[0];
  if (!run) return null;
  return cutOut(samples, run, ring).map((piece) => simplified(piece, FACADE.tolerance)).filter((piece) => lengthOf(piece) >= FACADE.piece);
}

// fixPiece until no run of the footprint is left on any piece (a line may cross one footprint twice), or null when none was.
function fixAll(pts, ring, turns = 8) {
  const first = fixPiece(pts, ring);
  if (!first) return null;
  if (turns === 0) return first;
  return first.flatMap((piece) => fixAll(piece, ring, turns - 1) ?? [piece]);
}

/**
 * `road` with every stretch the car cannot follow taken out of the footprints in `buildings` ({ ring }): the road itself when none
 * touches it, else the roads it became (none, one with a facade end, or the two ends of a cut). The pieces keep the road's id and attributes (the
 * tiler's own cuts do the same).
 */
export function clearRoad(road, buildings) {
  if (!drivesOnGround(road)) return [road];
  const box = boxOf(road.pts).map((v, i) => v + (i < 2 ? -1 : 1) * FACADE.car);
  let pieces = [road.pts];
  let changed = false;
  for (const building of buildings) {
    if (!overlaps(box, footprintBox(building)) || !touches(road.pts, building)) continue;
    pieces = pieces.flatMap((pts) => {
      const fixed = fixAll(pts, building.ring);
      if (fixed) changed = true;
      return fixed ?? [pts];
    });
  }
  return changed ? pieces.map((pts) => ({ ...road, pts })) : [road];
}

/** The roads of a tile with the stretches inside its buildings taken out (clearRoad); the array itself when nothing needed it. */
export const clearRoads = (roads, buildings) => finish(clearRoadsSteps(roads, buildings));

/** clearRoads as a generator that yields between roads (#2845: up to 50 ms in one step in the densest tiles). */
export function* clearRoadsSteps(roads, buildings) {
  let changed = false;
  const out = [];
  for (const building of buildings) {
    footprintBox(building);
    if (spend('point', building.ring.length)) yield;
  }
  for (const road of roads) {
    const before = ringWork.edges;
    const cleared = clearRoad(road, buildings);
    if (cleared.length !== 1 || cleared[0] !== road) changed = true;
    out.push(...cleared);
    if (spendPair('segment', buildings.length, 'edge', 4 * (ringWork.edges - before))) yield;
  }
  return changed ? out : roads;
}

/**
 * The patrol's measure (roadThroughBuilding): the deepest run of the road's line inside any of `buildings`, as { building, run } when
 * it is at least FACADE.car deep, or null. A road that is not a ground road the car drives is not looked at.
 */
export function deepestThrough(road, buildings) {
  if (!drivesOnGround(road)) return null;
  const box = boxOf(road.pts);
  let worst = null;
  for (const building of buildings) {
    if (!overlaps(box, footprintBox(building)) || !touches(road.pts, building)) continue;
    for (const run of insideRuns(road.pts, building.ring)) {
      if (run.depth >= FACADE.car && (!worst || run.depth > worst.run.depth)) worst = { building, run };
    }
  }
  return worst;
}

const CELL = 64;   // m: the footprint index of facadeClosures
const round1 = (v) => Math.round(v * 10) / 10;
const ptsOf = (table) => table.pts.map((p) => (Array.isArray(p) ? p : [p.x, p.z]));

/**
 * #2803: the traffic cars drive the baked lane network (zuerich-lanes.js), which has no footprints: a ground lane or junction curve whose line
 * runs FACADE.car or more inside a building would take its cars through the house wall. The closures (zuerich-lanes.js parseLanes) that
 * close them, by place: `{ x, z, r, level, [movements], reason }`, one per lane (at its middle) and one per curve (`movements: true`, at its middle).
 * `net` is a parsed network (the closures made by hand already applied), `buildings` every footprint of the frame ({ ring, id }).
 */
export function facadeClosures(net, buildings) {
  const closures = [];
  const cells = new Map();
  const cellsOf = (box) => {
    const out = [];
    for (let i = Math.floor(box[0] / CELL); i <= Math.floor(box[2] / CELL); i++) for (let j = Math.floor(box[1] / CELL); j <= Math.floor(box[3] / CELL); j++) out.push(`${i},${j}`);
    return out;
  };
  for (const building of buildings) {
    for (const key of cellsOf(footprintBox(building))) {
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(building);
    }
  }
  const through = (pts) => {
    const box = boxOf(pts);
    const near = new Set(cellsOf(box).flatMap((key) => cells.get(key) ?? []));
    return [...near].find((building) => overlaps(box, footprintBox(building)) && insideRuns(pts, building.ring).some((run) => run.depth >= FACADE.car));
  };
  for (let id = 0; id < net.laneCount; id++) {
    const lane = net.lane(id);
    if (lane.level !== 0 || lane.closed) continue;
    const rail = net.rail(id);
    const building = through(ptsOf(rail));
    if (!building) continue;
    const middle = net.posAt(id, rail.length / 2);
    closures.push({ x: round1(middle.x), z: round1(middle.z), r: 0.5, level: 0, reason: `lane runs inside building ${building.id} (#2803)` });
  }
  for (let id = 0; id < net.movementCount; id++) {
    const movement = net.movement(id);
    if (net.lane(movement.from).level !== 0 || !net.nextMovements(movement.from).includes(id)) continue;
    const curve = net.curve(id);
    const building = through(ptsOf(curve));
    if (!building) continue;
    const middle = net.movementPosAt(id, curve.length / 2);
    closures.push({ x: round1(middle.x), z: round1(middle.z), r: 0.5, level: 0, movements: true, reason: `junction curve runs inside building ${building.id} (#2803)` });
  }
  return closures;
}
