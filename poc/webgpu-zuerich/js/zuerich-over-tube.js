// #2072: a building whose wall would reach into a cut-away road tube (the terrain over it is cut away, zuerich-tunnels.js
// tubeShapes) is clipped instead of dropped: its wall foot is lifted to the tube's drawn top. Pure: no three.js, no DOM.
// #2108: the lift is per point -- only the vertices over the tube stand on its top, the rest keep the building's plinth.
import { footprintSamples } from './zuerich-building-facts.js';
import { ceilingAt, prepareTube } from './zuerich-tunnels.js';

/**
 * The drawn top of the road tube at one point (`floor + ceilingAt(tube, floor, ground(x, z))`, the roof slab included),
 * or null outside every road-tube corridor (no tunnel index: null everywhere). `tubes` caches the prepared tubes by id
 * across the samples of one caller. The tube's hollow interior (floor to its drawn ceiling) is there whether or not the
 * hill over it happens to be cut away: a wall foot that dips into it is visible to a car driving through the tube even
 * where the hill outside still stands over it (measured in the browser, #2072: a `ground < floor + keep` gate here left
 * the Milchbuck buildings' walls unclipped, since their footprint only grazes the tube's edge where the terrain is a
 * metre or two short of actually dropping). Only road tubes count: a rail tube is not drawn (#2072 A5).
 */
export function tubeTopAt(x, z, ground, tunnels, tubes = new Map()) {
  if (!tunnels) return null;
  const hit = tunnels.at(x, z);
  if (!hit || hit.tunnel.kind !== 'road') return null;
  let tube = tubes.get(hit.tunnel.id);
  if (!tube) {
    tube = prepareTube(hit.tunnel);
    tubes.set(hit.tunnel.id, tube);
  }
  return hit.floor + ceilingAt(tube, hit.floor, ground(x, z));
}

/**
 * The highest drawn top of a road tube under `ring`'s footprint, or null where no footprint sample lies over a road
 * tube at all. `ground(x, z)` is the terrain, `tunnels` the tunnel index (zuerich-tunnels.js createTunnelIndex), or a
 * falsy value for a view without one.
 */
export function tubeTopUnder(ring, ground, tunnels) {
  if (!tunnels) return null;
  const tubes = new Map();
  let top = null;
  for (const [x, z] of footprintSamples(ring)) {
    const roofTop = tubeTopAt(x, z, ground, tunnels, tubes);
    if (roofTop === null) continue;
    if (top === null || roofTop > top) top = roofTop;
  }
  return top;
}

/**
 * #2108: the wall foot at one point: the tube's drawn top where that is higher (`clipFoot`), the building's plinth
 * elsewhere -- or a constant plinth for a view without a tunnel index (the whole-slice page, tests).
 */
export function footAtOf(plinth, ground, tunnels) {
  if (!tunnels) return () => plinth;
  const tubes = new Map();
  const footAt = (x, z) => clipFoot(plinth, tubeTopAt(x, z, ground, tunnels, tubes));
  footAt.over = (x, z) => tubeTopAt(x, z, ground, tunnels, tubes) !== null;
  return footAt;
}

/**
 * #2108: the top points of one wall edge (`topOf(from, to)`: { x, z, y }), refined to a point at most `step` m apart
 * (x, z and y linear between two neighbours) when the edge runs over a tube and its foot has to step with it, else
 * returned unchanged: no extra columns for the walls that never touch a corridor.
 */
export function wallColumns(top, overTube, step, footAt = null) {
  if (!overTube || top.length === 0) return top;
  const out = [];
  for (let i = 1; i < top.length; i++) {
    const a = top[i - 1];
    const b = top[i];
    const parts = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 0; k < parts; k++) {
      const u = k / parts;
      out.push(interpolate(a, b, u));
    }
  }
  out.push(top[top.length - 1]);
  return footAt?.over ? withInnerColumns(withEdgeSteps(out, footAt.over), footAt) : out;
}

const interpolate = (a, b, u) => ({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, y: a.y + (b.y - a.y) * u });

const INNER_STEP = 0.1;   // m between the columns inside a corridor, where the tube's roof curves down to its edge
const CLIFF = 0.3;  // m of foot between two inner columns 0.1 m apart that is a step, not a slope
const SCAN_STEP = 0.1;  // m: the finest corridor sliver that is still found
const EDGE_TOLERANCE = 0.05;  // m: how closely a corridor edge is pinned down

/**
 * #2108: where two neighbouring columns lie on different sides of a road-tube corridor (`footAt.over(x, z)`), the bottom edge
 * must not ramp between a tube-top column and a plinth column. A pair of coincident columns is put on the corridor edge
 * (found by bisection to EDGE_TOLERANCE): the first carries the foot of the side it comes from, the second the foot of
 * the side it goes to, so the bottom steps vertically. `footX`/`footZ` on such a column is the point the caller asks
 * the foot at -- a point just inside that side, since the edge itself is neither.
 */
function withEdgeSteps(columns, over) {
  const out = [columns[0]];
  for (let i = 1; i < columns.length; i++) {
    const a = columns[i - 1];
    const b = columns[i];
    out.push(...stepsBetween(a, b, over), b);
  }
  return out;
}

/**
 * Inside a corridor the foot follows the tube's roof, which falls steeply towards the corridor edge: a column every
 * INNER_STEP keeps the straight bottom edge between two columns on it (to a few cm, measured on the Milchbuck tube).
 */
function withInnerColumns(columns, footAt) {
  const probeX = (p) => p.footX ?? p.x;
  const probeZ = (p) => p.footZ ?? p.z;
  const over = (p) => footAt.over(probeX(p), probeZ(p));
  const out = [columns[0]];
  for (let i = 1; i < columns.length; i++) {
    const a = columns[i - 1];
    const b = columns[i];
    const parts = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / INNER_STEP);
    if (parts > 1 && over(a) && over(b)) for (let k = 1; k < parts; k++) out.push(interpolate(a, b, k / parts));
    out.push(b);
  }
  return withCliffSteps(out, footAt);
}

/** A foot that jumps more than CLIFF between two inner columns (the roof's steep edge) steps vertically, midway between them. */
function withCliffSteps(columns, footAt) {
  const out = [columns[0]];
  for (let i = 1; i < columns.length; i++) {
    const a = columns[i - 1];
    const b = columns[i];
    const same = a.x === b.x && a.z === b.z;
    const jump = Math.abs(footAt(b.footX ?? b.x, b.footZ ?? b.z) - footAt(a.footX ?? a.x, a.footZ ?? a.z));
    if (!same && jump > CLIFF && footAt.over(a.footX ?? a.x, a.footZ ?? a.z) && footAt.over(b.footX ?? b.x, b.footZ ?? b.z)) {
      const mid = interpolate(a, b, 0.5);
      out.push({ ...mid, footX: a.footX ?? a.x, footZ: a.footZ ?? a.z }, { ...mid, footX: b.footX ?? b.x, footZ: b.footZ ?? b.z });
    }
    out.push(b);
  }
  return out;
}

/** The step pairs between two columns: a sliver of corridor narrower than a column spacing is found by scanning at SCAN_STEP. */
function stepsBetween(a, b, over) {
  const parts = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / SCAN_STEP));
  const steps = [];
  let previous = a;
  let previousOver = over(a.x, a.z);
  for (let k = 1; k <= parts; k++) {
    const point = k === parts ? b : interpolate(a, b, k / parts);
    const pointOver = over(point.x, point.z);
    if (pointOver !== previousOver) steps.push(...stepPair(previous, point, over));
    previous = point;
    previousOver = pointOver;
  }
  return steps;
}

function stepPair(a, b, over) {
  const aOver = over(a.x, a.z);
  let near = 0;  // parameter of a point on a's side
  let far = 1;   // parameter of a point on b's side
  while ((far - near) * Math.hypot(b.x - a.x, b.z - a.z) > EDGE_TOLERANCE) {
    const mid = (near + far) / 2;
    const m = interpolate(a, b, mid);
    if (over(m.x, m.z) === aOver) near = mid; else far = mid;
  }
  const nearPoint = interpolate(a, b, near);
  const farPoint = interpolate(a, b, far);
  const edge = interpolate(a, b, (near + far) / 2);
  return [
    { ...edge, footX: nearPoint.x, footZ: nearPoint.z },
    { ...edge, footX: farPoint.x, footZ: farPoint.z }
  ];
}

/** A wall foot lifted to the tube's top where that is higher, else unchanged. `top === null` (no tube underneath) leaves it be. */
export const clipFoot = (foot, top) => (top === null ? foot : Math.max(foot, top));
