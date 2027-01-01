// PoC Zürich (#1590): the tunnels of the frame (data/tunnels.json, pipeline/tunnels_tlm.py) as an index the car, the terrain and
// the rail rule ask -- the floor under a car inside a tube, the tube's collision walls, the shapes the terrain is cut along, the
// floor of a portal's cutting, and how much of a polyline runs in one. Pure: no three.js, no DOM, so node --test can load it.
// #1940: the index also takes the baked portals (data/portals.json, zuerich-portals.js) -- without them every end stands in the open
// and the whole-slice page behaves as it did.
// #1984: a road tube running under a street keeps the street over it (KEEP) and is drawn with a lower ceiling (ceilingAt) instead
// of having a slot cut down to it, and an end that runs into another tube is a join, not a mouth (withJoins).
import { makeGrid, gridAdd, gridAddSegment, gridQuery, offsetPolyline } from '../../../world.js';
import { pointInRing } from './zuerich-geom.js';
import { toLocal, toWorld } from './zuerich-portals.js';
import { createRims, stripShapes } from './zuerich-portal-rim.js';

export const CEILING = Object.freeze({ road: 5.5, rail: 7 });   // m of clear height in a tube, by kind
export const COVER = 1.5;        // m of ground over a ceiling below which the terrain is cut away
export const MIN_CLEAR = 4;      // m: the lowest clear height a road tube is drawn with where the ground presses on it (#1984)
export const SLAB = 0.5;         // m of roof slab between a road tube's ceiling and the ground over it (#1984)
// m of ground over a floor from which the ground stays, by kind: a road tube under a street keeps the street and takes a lower
// ceiling instead -- 4.5 m is a real Swiss road tunnel's clear height plus its slab, and the depth of a cut-and-cover box is 5 to
// 7 m, so the old `ceiling + COVER` = 7 m opened a slot along every such tube. Rail keeps that rule: a rail tube is not drawn.
export const KEEP = Object.freeze({ road: MIN_CLEAR + SLAB, rail: CEILING.rail + COVER });
// #2773: a street underpass has far less over it than a tunnel -- 4 to 5 m from its floor to the square (the Bahnhofquai: 4.4 m) --
// so it is drawn lower and keeps the ground over it from less. Its axis ends at the real mouths and its ramps are street cuttings
// (zuerich-underpasses.js), so nothing of it reaches past its ends.
export const UNDERPASS = Object.freeze({ clear: 3.2, slab: 0.4, keep: 3.6 });
/** Whether TLM files a tunnel as a footpath's ("1m Weg", "2m Weg"). */
export const isFootpath = (tunnel) => / Weg$/.test(tunnel.cls ?? '');
// #2837: a footpath's tube under a street is as low as one is built and keeps the street over it from that little ground.
export const FOOTPATH = Object.freeze({ clear: 2.5, slab: 0.4, keep: 2.9 });
export const BELOW = 1.5;        // m under a floor a car still counts as in the tube
export const WALL_THICK = 0.6;   // m: the collision wall just outside the carriageway
export const MOUTH = 3;          // m the floor reaches out of a portal
// #2821: m from a mouth that stands in the open within which the drawn ground is no real ground: the 4 m grid smears the hill's edge over a
// cell's diagonal, 5.7 m, and TLM's mouth may itself lie a few metres behind that edge (the Schöneichtunnel's entry: 4 m). The slope hangs out
// over the road before the mouth and down into the opening behind it.
export const SMEAR = 8;
// #2821: m a lane of the motorway network may run on into a tube past the end of its road's ribbon (16 m at the Schöneichtunnel's entry)
const LANE_RUN = 20;
export const ROAD_SIDE = 4;      // m beside a cutting a road still lies on its floor, under the hill (see roadFloorAt)
// #2762: a road that never comes down to within this many metres of a mouth's floor runs over the tunnel, not into it
export const ON_THE_HILL = 3;
// #2762: the last metres of a road into an open mouth. The 4 m grid smears the hill over the mouth out to a triangle's diagonal in front
// of it, and an OSM way runs up to `over` m past TLM's mouth. There the road lies on the tunnel's floor, and within `lead` m in front of
// it no higher than `rise` per m over it, which is steeper than any street in the frame that dives into a tunnel.
export const APPROACH = Object.freeze({ lead: 14, over: 6, rise: 0.2, beside: 0.7 });
const HILL_LEAD = 24;      // m before a mouth over which the hill beside the road fades out of hillsBehind (#2834): a 3 m bank falls at 1:8
const KERB = 1;            // m past a mouth's opening a road's edge still belongs to its forecourt (#2821)
const LEVEL_FALL = 0.03;   // m per m a road's edge may stand over its centre line there
export const ROAD_LEAD = 8;      // m before a cutting a road's edge beside the cutting's width is kept down the same way

const CELL = 32;            // m: cell size of the segment, wall and shape grids
const SHAPE_PAD = 4;        // m a shape's box is grown by in the grid: the terrain asks at a triangle's centroid, up to that far in
const SHAPE_SPAN = 1e6;     // a cell (i, j) of the shape index as one number: i * SHAPE_SPAN + j
const NO_SHAPES = Object.freeze([]);
const WING_THICK = 0.4;     // m: the collision ring of a portal's wing wall
const WALL_CHUNK = 4;       // m: wall pieces are this long, so the piece inside a twin tube can be left out on its own
const JOIN_PROBE = 1;       // m past its own edge an end is probed at for the tube it runs into (see withJoins)
const TWIN_LEVEL = 0.5;     // m the floors of two joined road tubes of different names differ by at most where no wall stands between them (#2876)
const JOINT = 0.5;          // m between two joined ends (pipeline/tunnels_tlm.py)
const JOIN_LEVEL = 1.5;     // m the two floors may differ by where an end runs into another tube
const SHARE_STEP = 2;       // m between the samples undergroundShare counts
const SHARE_SLACK = 2;      // m a polyline may run beside a tube's edge and still count as inside it
const PARALLEL = 0.9;       // |cos| between a polyline and a tunnel axis that still counts as running along it

const ceilingOf = (kind) => CEILING[kind] ?? CEILING.road;
const keepOf = (kind) => KEEP[kind] ?? KEEP.road;
const shapeKey = (x, z) => Math.floor(x / CELL) * SHAPE_SPAN + Math.floor(z / CELL);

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
    hw: tunnel.w / 2, ceiling: ceilingOf(tunnel.kind), keep: tunnel.underpass ? UNDERPASS.keep : isFootpath(tunnel) ? FOOTPATH.keep : keepOf(tunnel.kind)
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

/**
 * The clear height a road tube is drawn with where the ground over its floor stands at `ground`: as much as fits under the roof
 * slab, at least MIN_CLEAR and never more than the tube's own ceiling. Where the ground is cut away (less than KEEP.road over the
 * floor) the tube stands in the open and keeps its full ceiling, and a rail tube is not drawn at all, so it keeps its own too.
 */
export function ceilingAt(tube, floor, ground) {
  if (tube.tunnel.underpass) return Math.min(tube.ceiling, Math.max(UNDERPASS.clear, ground - floor - UNDERPASS.slab));
  if (tube.tunnel.kind !== 'road' || ground < floor + tube.keep) return tube.ceiling;
  if (isFootpath(tube.tunnel)) return Math.min(tube.ceiling, ground - floor - FOOTPATH.slab);
  return Math.min(tube.ceiling, Math.max(MIN_CLEAR, ground - floor - SLAB));
}

/**
 * #2821: the clear height a road tube is drawn with over the arc lengths `ss` (a few close ones): ceilingAt under the lowest ground that stays
 * over its whole width there, not only over its axis. Where the hill falls off to one side the ground stayed 4.5 m over the floor beside a
 * ceiling of 5.5 m and hung into the tube: ground that stays beside ground that is cut away comes down to the very limit between them
 * (KEEP.road), so the tube takes its lowest ceiling. With no ground over any part it keeps its own, and so it does within SMEAR m of an open road
 * portal, where the ground stays from the full ceiling up only (tubeShapes). An underpass takes the ground over its axis (#2773).
 */
export function clearAlong(tube, ss, heightAt) {
  const road = tube.tunnel.kind === 'road' && !tube.tunnel.underpass;
  const across = road ? Math.ceil(tube.hw) : 0;
  let [clear, kept, cut] = [tube.ceiling, false, false];
  for (const s of ss) {
    if (nearSmear(tube, s)) continue;
    const floor = floorAlong(tube, s);
    const { x, z, ux, uz } = placeAlong(tube, s);
    for (let k = -across; k <= across; k++) {
      const lateral = across === 0 ? 0 : (tube.hw * k) / across;
      const ground = heightAt(x - uz * lateral, z + ux * lateral);
      if (ground < floor + tube.keep) cut = true;
      else kept = true;
      clear = Math.min(clear, ceilingAt(tube, floor, ground));
    }
  }
  return road && kept && cut ? (isFootpath(tube.tunnel) ? FOOTPATH.clear : MIN_CLEAR) : clear;
}

// Whether arc length `s` lies within SMEAR m behind an open road portal (hillRange).
const nearSmear = (tube, s) => Boolean((tube.smeared?.[0] && s <= SMEAR) || (tube.smeared?.[1] && s >= tube.lengths[tube.lengths.length - 1] - SMEAR));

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

// The distance from (x, z) to a tube's axis polyline.
export const axisGap = (line, x, z) => { const [nx, nz] = nearestOnLine(line, x, z); return Math.hypot(x - nx, z - nz); };

// The point of a polyline nearest (x, z).
function nearestOnLine(line, x, z) {
  let best = { gap: Infinity, point: [Infinity, Infinity] };
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const ex = line[i][0] - ax;
    const ez = line[i][1] - az;
    const span = ex * ex + ez * ez;
    const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / span));
    const point = [ax + ex * u, az + ez * u];
    const gap = Math.hypot(x - point[0], z - point[1]);
    if (gap < best.gap) best = { gap, point };
  }
  return best.point;
}

// The floor of a tube at the place on its axis nearest to (x, z).
function floorBeside(tube, x, z) {
  const { line, ys } = tube;
  let best = { gap: Infinity, floor: NaN };
  for (let i = 1; i < line.length; i++) {
    const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
    const span = (bx - ax) ** 2 + (bz - az) ** 2;
    const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / span));
    const gap = Math.hypot(x - (ax + (bx - ax) * u), z - (az + (bz - az) * u));
    if (gap < best.gap) best = { gap, floor: ys[i - 1] + (ys[i] - ys[i - 1]) * u };
  }
  return best.floor;
}

// Whether an end runs into another road tube rather than into the open: the point JOIN_PROBE m past the tube's own edge, straight
// out of the end, lies inside another road tube's footprint. A twin portal leaves both footprints there, a ramp merging into the
// main tube is still inside it.
// #2808: only on that tube's own level. The Schöneich entry 83 starts in the open 3.4 m over the motorway tube it runs beside; the
// floors of the real joins lie within 0.4 m.
function runsIntoATube(tube, end, roads) {
  const mouth = mouthOf(tube, end);
  const reach = tube.hw + JOIN_PROBE;
  const [x, z] = [mouth.x + mouth.ux * reach, mouth.z + mouth.uz * reach];
  return roads.some((other) => other !== tube && axisGap(other.line, x, z) <= other.hw && Math.abs(floorBeside(other, x, z) - mouth.floor) <= JOIN_LEVEL);
}

/**
 * The tunnels with the ends that are not mouths at all turned into joins (`false`). TLM files the ramps of an underground junction
 * as pieces that stop a couple of metres beside the tube they merge into, and the pipeline joins two pieces only when they meet
 * within half a metre (JOIN, pipeline/tunnels_tlm.py) -- so the Milchbuck ramps carried `portals: true` under the street and got a
 * portal wall with an arch across the merged carriageway (#1984).
 * The input is not mutated: an unchanged tunnel is returned by identity, a changed one as a shallow copy with new `portals`.
 */
export function withJoins(tunnels) {
  const roads = new Map(tunnels.filter((tunnel) => tunnel.kind === 'road' && tunnel.pts && tunnel.pts.length >= 2)
    .map((tunnel) => [tunnel, prepareTube(tunnel)]));
  const tubes = [...roads.values()];
  return tunnels.map((tunnel) => {
    const tube = roads.get(tunnel);
    if (!tube) return tunnel;
    const portals = tunnel.portals.map((portal, end) => (portal === true && runsIntoATube(tube, end, tubes) ? false : portal));
    return portals.some((portal, end) => portal !== tunnel.portals[end]) ? { ...tunnel, portals } : tunnel;
  });
}

/**
 * #2837: the tunnels without the stretch behind a mouth a street has closed (a `buried` portal whose end carries an `s`, the footpath tubes
 * of zuerich-portals.js): the tube starts under the hill, `s` m in, so that nothing is cut, walled or lined where the ground over it is
 * too low to cover it. #2876: and without the stretch in front of a hill portal whose cutting starts behind the streets that cross there (`from`).
 * The input is not mutated.
 */
function startUnderTheHill(tunnels, portals) {
  const closed = [...portals.filter((portal) => portal.cls === 'buried').flatMap((portal) => portal.ends).filter((end) => end.s > 0),
    ...portals.filter((portal) => portal.cls === 'hill').flatMap((portal) => portal.ends).filter((end) => end.from > 0).map((end) => ({ ...end, s: end.from, street: true }))];
  return closed.length === 0 ? tunnels : tunnels.map((tunnel) => closed.filter((end) => end.tunnel === tunnel.id).reduce(shortened, tunnel));
}

// `tunnel` without its first (`end` 0) or last (1) `s` m.
function shortened(tunnel, { end, s, street = false }) {
  const pts = end === 0 ? tunnel.pts : [...tunnel.pts].reverse();
  const tube = prepareTube({ ...tunnel, pts });
  const { x, z } = placeAlong(tube, s);
  const rest = [[x, z, floorAlong(tube, s)], ...pts.filter((_, k) => tube.lengths[k] > s)];
  const behind = street ? { behind: [0, 1].map((k) => k === end || Boolean(tunnel.behind?.[k])) } : {};
  return { ...tunnel, pts: end === 0 ? rest : rest.reverse(), ...behind };
}

// #2876: the pairs of names, as "one|other", of road tubes that are joined: an end of each that is no mouth (`portals` false) at one place.
function joinedNames(tubes) {
  const ends = tubes.filter((tube) => tube.tunnel.kind === 'road' && tube.tunnel.name)
    .flatMap((tube) => [0, 1].filter((end) => tube.tunnel.portals[end] === false).map((end) => ({ name: tube.tunnel.name, tube, mouth: mouthOf(tube, end) })));
  return new Set(ends.flatMap((one) => ends.filter((other) => other.tube !== one.tube && Math.hypot(other.mouth.x - one.mouth.x, other.mouth.z - one.mouth.z) <= JOINT)
    .map((other) => `${one.name}|${other.name}`)));
}

function segmentGrid(tubes) {
  const grid = makeGrid(CELL);
  for (const tube of tubes) {
    for (let i = 1; i < tube.line.length; i++) {
      const [ax, az] = tube.line[i - 1];
      const [bx, bz] = tube.line[i];
      const item = { tube, i, ax, az, bx, bz, s0: tube.lengths[i - 1], length: tube.lengths[i] - tube.lengths[i - 1] };
      gridAddSegment(grid, ax, az, bx, bz, tube.hw + SHARE_SLACK, item);
    }
  }
  return grid;
}


// Whether a place `along` a segment lies past the end of an underpass: its ramp's floor counts there, not the tube's. #2876: so does the street's ground
// before a tube that starts behind the streets in front of it (`behind` per end, startUnderTheHill).
const pastTheMouth = ({ tube, i }, along) => {
  const { underpass, behind } = tube.tunnel;
  return (i === 1 && along < 0 && Boolean(underpass || behind?.[0])) || (i === tube.line.length - 1 && along > 1 && Boolean(underpass || behind?.[1]));
};

// Where (x, z) lies on an axis segment: `gap` from the axis, `s` along the tunnel, the `floor` and the signed `edge` offset
// (positive left of the axis direction).
function hitOn(segment, x, z) {
  const ex = segment.bx - segment.ax;
  const ez = segment.bz - segment.az;
  const span = ex * ex + ez * ez;
  const along = span === 0 ? 0 : ((x - segment.ax) * ex + (z - segment.az) * ez) / span;
  const u = Math.max(0, Math.min(1, along));
  const gap = pastTheMouth(segment, along) ? Infinity : Math.hypot(x - (segment.ax + ex * u), z - (segment.az + ez * u));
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
    keep: tube.keep, floor: floorAlong(tube, (s0 + s1) / 2) };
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
 * The collision walls of one road tube: both sides in chunks of about WALL_CHUNK, plus an end wall where the tube leads nowhere
 * (isDeadEnd). A chunk whose middle lies in the footprint of another tube of the same name, or of one joined to it on the same level (#2876), is left out -- TLM draws a twin tube as two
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
      // #2876: between a hill portal's mouth and its face the road runs in the open cutting, where the wings are the walls (hillRange)
      if (tube.shell && ((s0 + s1) / 2 < tube.shell[0] || (s0 + s1) / 2 > tube.shell[1])) continue;
      for (const sign of [1, -1]) {
        const wall = sideWall(tube, i, s0, s1, sign);
        if (!insideTwin(wall.mid[0], wall.mid[1], tube)) walls.push(wall);
      }
    }
  }
  for (const end of [0, 1]) {
    if (isDeadEnd(tube, end)) walls.push(endWall(tube, end));
  }
  return walls;
}

/**
 * Whether an end of a tube leads nowhere: the frame box cut the tunnel there ("edge"), or the hill has closed over the mouth (a
 * buried portal). Such an end is walled up, for the car and for the eye -- the hill is drawn as a surface, so past it lies its
 * hollow inside.
 */
export const isDeadEnd = (tube, end) => tube.tunnel.portals[end] === 'edge' || (tube.tunnel.portals[end] === true && !tube.daylight[end]);

/** #2858: the stretches of wall between a hill portal's wings and the street cuttings' walls that carry them on, as two-point wings; `side` 0 left, 1 right. */
export const joinsOf = (portal) => (portal.joins ?? []).flatMap((end, side) => {
  const wing = portal.wings[side];
  return end === null ? [] : [Object.assign([wing[wing.length - 1], end], { side })];
});

// The ring 0.4 m thick a wing wall of a hill portal stands on, grown away from the cutting it fences.
function wingWall(portal, wing) {
  const [ax, az] = wing[0];
  const [bx, bz] = wing[wing.length - 1];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  const centre = portal.ring.reduce(([sx, sz], [x, z]) => [sx + x / portal.ring.length, sz + z / portal.ring.length], [0, 0]);
  const away = (ax - centre[0]) * -(bz - az) + (az - centre[1]) * (bx - ax) >= 0 ? 1 : -1;
  const nx = (away * -(bz - az) * WING_THICK) / length;
  const nz = (away * (bx - ax) * WING_THICK) / length;
  return { ring: [[ax, az], [bx, bz], [bx + nx, bz + nz], [ax + nx, az + nz]], floor: portal.floor };
}

// The end of a portal whose lane a lateral offset belongs to: the nearest one.
const laneOf = (portal, lat) => portal.ends.reduce((best, end) => (Math.abs(end.lat - lat) < Math.abs(best.lat - lat) ? end : best));

// A hill portal's cutting in its own frame: the depths it runs between and its two flaring sides at a depth, read back from the
// ring's corners (face left, face right, front right, front left), with the world box of everything roadFloorAt answers for.
function approachOf(portal) {
  const [faceLeft, faceRight, frontRight, frontLeft] = portal.ring.map(([x, z]) => toLocal(portal, x, z));
  const u = (d) => (d - faceLeft.d) / ((frontLeft.d - faceLeft.d) || 1);
  const sidesAt = (d) => [faceLeft.lat + (frontLeft.lat - faceLeft.lat) * u(d), faceRight.lat + (frontRight.lat - faceRight.lat) * u(d)];
  const [x0, z0, x1, z1] = ringBox(portal.ring);
  const pad = ROAD_SIDE + ROAD_LEAD;
  return { portal, front: frontLeft.d, face: faceLeft.d, sidesAt, box: [x0 - pad, z0 - pad, x1 + pad, z1 + pad] };
}

// The mouth of an open road portal in its own frame, with the world box of everything roadFloorAt answers for. An underpass has none:
// its ramps are cuttings with floors of their own (#2773).
function mouthApproachOf(portal) {
  const [left, right] = [portal.openings[0][0] - ROAD_SIDE, portal.openings[portal.openings.length - 1][1] + ROAD_SIDE];
  const corners = [[-APPROACH.lead, left], [-APPROACH.lead, right], [APPROACH.over, right], [APPROACH.over, left]].map(([d, lat]) => toWorld(portal, d, lat));
  return { portal, left, right, front: -APPROACH.lead, face: APPROACH.over, box: ringBox(corners) };
}

// How high a road lies at most `out` m in front of a mouth with the floor `floor` (negative: past the mouth, in the hill).
const approachLine = (floor, out) => floor + APPROACH.rise * Math.max(0, out);

/**
 * #2821: the ground a road comes down on at (x, z), `out` m in front of an open mouth (unit direction `ux`, `uz` out of the hill): the ground
 * as it is under approachLine, but within SMEAR m of the mouth, where the grid holds the hill's edge and not the road, straight from the
 * ground SMEAR m out, reached APPROACH.over m before the mouth, to the tunnel's floor. The Schöneichtunnel's road rose there and fell back to the floor.
 */
export function forecourtAt({ ux, uz, floor }, out, x, z, heightAt) {
  if (out >= SMEAR) return Math.min(heightAt(x, z), approachLine(floor, out));
  if (out <= 0) return Math.min(heightAt(x, z), floor);
  const further = Math.min(heightAt(x + ux * (SMEAR - out), z + uz * (SMEAR - out)), approachLine(floor, SMEAR));
  // the smear only ever raises the ground: where a road comes in from the side the ground further out may be the bank beside it
  return Math.min(floor + (further - floor) * Math.min(1, out / APPROACH.over), Math.max(heightAt(x, z), floor));
}

/** Every end of `portals` by its tunnel id and end, so a tube can ask what stands at its own ends. */
const portalsByEnd = (portals) => new Map(portals.flatMap((portal) =>
  portal.ends.map((end) => [`${end.tunnel}/${end.end}`, { portal, end }])));

/**
 * What the hill does to a tube: `shell` the arc range the hill covers (the ceiling and side walls start at a hill portal's face,
 * not at its mouth -- in between the road runs in the open cutting), `daylight` per end, true where the tube opens to the day, and
 * `smeared` per end, true at a baked open road portal (#2821, see tubeShapes), and `faces` per end, the portal in whose plane the shell ends: a hill portal at its face, an underpass's at its mouth (null at any other end).
 * An end no portal names stands in the open, so a frame without portal data behaves as it did before #1940.
 */
function hillRange(tube, byEnd) {
  const total = tube.lengths[tube.lengths.length - 1];
  const shell = [0, total];
  const daylight = [false, false];
  const faces = [null, null];
  const smeared = [false, false];
  for (const end of [0, 1]) {
    const found = byEnd.get(`${tube.tunnel.id}/${end}`);
    if (!found) {
      daylight[end] = tube.tunnel.portals[end] === true;
      continue;
    }
    daylight[end] = found.portal.cls !== 'buried';
    // #2773: an underpass's lining ends in the plane of its portal wall as well, or a slit stands open between the two
    if (found.portal.underpass) faces[end] = { ...found.portal, face: 0 };
    smeared[end] = found.portal.cls === 'open' && found.portal.kind === 'road' && !found.portal.underpass;
    if (found.portal.cls !== 'hill') continue;
    const arc = found.end.s - (found.end.from ?? 0);
    shell[end] = end === 0 ? arc : total - arc;
    faces[end] = found.portal;
  }
  return { shell, daylight, faces, smeared };
}

export const NO_DAYLIGHT = 99;   // the depth of a tube no daylight reaches: its lining is lit by its lamps alone everywhere

/**
 * How far a point at arc length `s` of a tube is from the nearest end of its shell that is open to daylight (#1940, #2858): what
 * the lining, the floor and the lane lines in a tube are lit by. 0 before the shell starts.
 */
export function depthAlong(tube, s) {
  const reaches = [];
  if (tube.daylight[0]) reaches.push(Math.max(0, s - tube.shell[0]));
  if (tube.daylight[1]) reaches.push(Math.max(0, tube.shell[1] - s));
  return reaches.length === 0 ? NO_DAYLIGHT : Math.min(...reaches);
}

// Whether an end of a tube stands in the open with no hill portal's cutting in front of it. An underpass's ends are not run out (#2773).
const isOpenEnd = (tube, end) => tube.daylight[end] && !tube.tunnel.underpass && tube.faces[end] === null;

/** The tube's axis with MOUTH m added beyond every end `openEnd` accepts (an underpass's ends stay), and the floor heights to match. */
export function runPast(tube, openEnd) {
  const pts = tube.line.map(([x, z]) => [x, z]);
  const ys = [...tube.ys];
  for (const end of [0, 1]) {
    if (tube.tunnel.underpass || !openEnd(end)) continue;
    const mouth = mouthOf(tube, end);
    const lip = [mouth.x + mouth.ux * MOUTH, mouth.z + mouth.uz * MOUTH];
    if (end === 0) {
      pts.unshift(lip);
      ys.unshift(mouth.floor);
    } else {
      pts.push(lip);
      ys.push(mouth.floor);
    }
  }
  return { pts, ys };
}

// The floor of the piece of tube between (ax, az, ya) and (bx, bz, yb) under the point, the ends counting for everything past them.
function floorOnPiece(a, b, ya, yb, x, z) {
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const span = ex * ex + ez * ez;
  const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / span));
  return ya + (yb - ya) * u;
}

// The stretches of a tube's axis the ground is cut along, each `{ a, b, ya, yb, beyond, near, rings }`: the axis's own segments, cut in two SMEAR m behind a mouth in the open (`near`), and in front of such a mouth the pieces up to MOUTH and SMEAR m (`beyond`).
function cutPieces(tube) {
  const total = tube.lengths[tube.lengths.length - 1];
  const open = tube.smeared;
  const behind = [SMEAR, total - SMEAR].filter((s, end) => open[end] && s > 0 && s < total && !tube.lengths.includes(s));
  const stops = [...tube.lengths, ...behind].sort((p, q) => p - q);
  const along = stops.map((s) => { const { x, z } = placeAlong(tube, s); return { p: [x, z], y: floorAlong(tube, s), s }; });
  const before = (end) => {
    if (!isOpenEnd(tube, end)) return [];
    const mouth = mouthOf(tube, end);
    return (open[end] ? [MOUTH, SMEAR] : [MOUTH]).map((reach) => (
      { p: [mouth.x + mouth.ux * reach, mouth.z + mouth.uz * reach], y: mouth.floor, out: open[end] ? mouth : null, reach }));
  };
  const run = [...before(0).reverse(), ...along, ...before(1)];
  const left = offsetPolyline(run.map(({ p }) => p), -tube.hw);
  const right = offsetPolyline(run.map(({ p }) => p), tube.hw);
  return run.slice(1).map((to, k) => {
    const from = run[k];
    const beyond = [from, to].filter(({ out }) => out).sort((p, q) => q.reach - p.reach)[0] ?? null;
    const near = beyond === null && from.s !== undefined && to.s !== undefined && nearSmear(tube, (from.s + to.s) / 2);
    return { a: from.p, b: to.p, ya: from.y, yb: to.y, beyond, near, rings: [[left[k], right[k], right[k + 1]], [left[k], right[k + 1], left[k + 1]]] };
  });
}

// How far the ground at (x, z, y) stands clear of a piece: negative where it shows in the tube or on the road into it.
function clearOf(tube, piece) {
  const { a, b, ya, yb, beyond, near } = piece;
  if (beyond) return () => -1;   // the tube's own floor and the forecourt lie there (zuerich-tunnel-mesh.js)
  const keep = near ? Math.max(tube.ceiling, tube.keep) : tube.keep;
  return (x, z, y) => y - floorOnPiece(a, b, ya, yb, x, z) - keep;
}

/**
 * The shapes the ground is cut along over one tube: its footprint between the mitred offsets, one segment at a time and split into
 * two triangles so every ring stays convex (zuerich-clip.js needs that). The ground drops where it would show inside the tube --
 * less than KEEP[kind] m over its floor.
 * #2821: around an open road portal the grid smears the hill's edge over SMEAR m either way. Behind the mouth the ground stays only from the
 * full ceiling up (the lining is the roof there), in front of it nothing stays: the forecourt lies there. A road tube's shape says with `clear(x, z, y)` how far the ground stands clear of it, so that a triangle
 * reaching through that limit is cut along it instead of being kept or dropped whole by its middle.
 */
function tubeShapes(tube) {
  const road = tube.tunnel.kind === 'road' && !tube.tunnel.underpass;
  return cutPieces(tube).flatMap((piece) => {
    const clear = clearOf(tube, piece);
    const drops = (x, z, y) => clear(x, z, y) < 0;
    return piece.rings.map((ring) => (road ? { ring, drops, clear } : { ring, drops }));
  });
}

// The shape filed under every cell its box, grown by SHAPE_PAD, touches: the terrain asks at a triangle's centroid, and the
// triangle reaches up to that far around it.
function addShapeCells(cells, shape) {
  const [x0, z0, x1, z1] = ringBox(shape.ring);
  for (let i = Math.floor((x0 - SHAPE_PAD) / CELL); i <= Math.floor((x1 + SHAPE_PAD) / CELL); i++) {
    for (let j = Math.floor((z0 - SHAPE_PAD) / CELL); j <= Math.floor((z1 + SHAPE_PAD) / CELL); j++) {
      const here = cells.get(i * SHAPE_SPAN + j);
      if (here) here.push(shape);
      else cells.set(i * SHAPE_SPAN + j, [shape]);
    }
  }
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
 * - `roadTubeFloorAt(x, z)` the floor of the road tube covering the point (nearest axis wins), else null
 * - `depthAt(x, z)` the metres from the nearest daylight end of the road tube covering the point (depthAlong), else 0
 * - `floorAt(x, z, y)` the floor of a road tube whose window (floor - BELOW .. floor + KEEP.road, the end open) holds `y`, else null; a rail
 *   tube is never ground, and `y = Infinity` (setPose) lands on the terrain above
 * - `wallsNear(x, z, r, y)` the collision rings of the road tubes and of the portals' wing walls around the point whose window holds `y`
 * - `shapesAt(x, z)` the shapes the terrain around the point is cut along, each `{ ring, drops(x, z, y) }`,
 *   a road tube's with `clear(x, z, y)` as well (tubeShapes)
 * - `rimAt(x, z, cx, cz)` the height of the ground on a hill portal's walls (#2858, zuerich-portal-rim.js), else null
 * - `cuttingFloorAt(x, z)` the lane floor inside a hill portal's cutting, else null
 * - `cuttingsUnder(ring, heightAt)` the rings of the cuttings a sidewalk passes over on the hill (#2858)
 * - `forecourtFloorAt(x, z, y, heightAt)` the ground right before an open road portal, where the terrain is cut away (#2821), else null
 * - `mouthFloorAt(x, z, heightAt)` the road's level before and just behind an open road portal (#2821), else null
 * - `roadFloorAt(x, z, terrain, road, heightAt)` the ground the ribbon of `road` lies on there: the lane floor in and beside a cutting
 *   and at an open mouth (#2762), else `terrain`; a road that runs over the portal on the hill keeps `terrain`
 * - `runFloorAt(x, z, road)` the floor of the tube a road's line runs on in past an open mouth (#2821), else null
 * - `hillsBehind(road, heightAt, reach)` per mouth the road runs into, how much of a point lies on the hill behind it, 0 to 1 (#2834)
 * - `hillsUnder(road, heightAt, reach)` the same per mouth the road passes over on the hill (#2834)
 * - `undergroundShare(pts, kind)` the share of the polyline's samples running along a tube of that kind
 * - `inTube(x, z, y)` whether the car is inside a road tube
 * - `tubes` the prepared tubes with their `shell`, `daylight` and `faces`, `portals` the baked portals
 * `tunnels` is the given array with its joins recognised (withJoins, #1984), which is what the mesh stage reads back.
 */
export function createTunnelIndex(given = [], portals = []) {
  const tunnels = startUnderTheHill(withJoins(given), portals);
  const byEnd = portalsByEnd(portals);
  const tubes = tunnels.filter((tunnel) => tunnel.pts && tunnel.pts.length >= 2).map(prepareTube);
  for (const tube of tubes) Object.assign(tube, hillRange(tube, byEnd));
  const grid = segmentGrid(tubes);
  // #2876: or of a tube that is joined to one of that name, on the same level: where the Milchbucktunnel's entry leaves the gallery of the Wasserwerkstrasse,
  // the walls of each stood across the other
  const joined = joinedNames(tubes);
  const insideTwin = (x, z, own) => hitsAt(grid, x, z).some((hit) => hit.tube !== own
    && ((hit.tunnel.name && hit.tunnel.name === own.tunnel.name) || (joined.has(`${own.tunnel.name}|${hit.tunnel.name}`) && hit.tunnel.kind === own.tunnel.kind && Math.abs(hit.floor - floorBeside(own, x, z)) <= TWIN_LEVEL)));
  const wallGrid = makeGrid(CELL);
  for (const tube of tubes.filter((t) => t.tunnel.kind === 'road')) {
    for (const wall of tubeWalls(tube, insideTwin)) gridAdd(wallGrid, ...ringBox(wall.ring), wall);
  }
  const cuttings = portals.filter((portal) => portal.cls === 'hill');
  for (const portal of cuttings) {
    for (const wing of [...portal.wings, ...joinsOf(portal)]) {
      const wall = wingWall(portal, wing);
      gridAdd(wallGrid, ...ringBox(wall.ring), wall);
    }
  }
  // The shapes by cell, in a Map of its own rather than world.js's grid: the terrain mesh asks shapesAt for every one of a tile's
  // 40'000 triangles and nearly all of them lie nowhere near a tunnel, so the answer has to be one lookup and no allocation.
  const shapeCells = new Map();
  for (const shape of [...tubes.flatMap((tube) => tubeShapes(tube)),
    ...cuttings.map((portal) => ({ ring: portal.ring, drops: () => true })), ...stripShapes(portals)]) {
    addShapeCells(shapeCells, shape);
  }
  const cuttingBoxes = cuttings.map((portal) => ({ portal, box: ringBox(portal.ring) }));
  const forecourts = tubes.filter((tube) => tube.tunnel.kind === 'road')
    .flatMap((tube) => [0, 1].filter((end) => tube.smeared[end]).map((end) => ({ tube, mouth: mouthOf(tube, end) })));
  const approaches = cuttings.map((portal) => approachOf(portal));
  const mouths = portals.filter((portal) => portal.cls === 'open' && portal.kind === 'road' && !portal.underpass && portal.openings)
    .map(mouthApproachOf);
  for (const mouth of mouths) {   // the box a road may run on in: its tubes' footprints
    const own = tubes.filter((tube) => mouth.portal.ends.some((end) => end.tunnel === tube.tunnel.id));
    const [x0, z0, x1, z1] = ringBox(own.flatMap((tube) => tube.line));
    const pad = Math.max(...own.map((tube) => tube.hw)) + ROAD_SIDE;
    mouth.reach = [x0 - pad, z0 - pad, x1 + pad, z1 + pad];
  }

  // #2762: whether a road runs over a portal on the hill instead of into it: wherever its line passes the portal the ground stands more
  // than ON_THE_HILL over the floor. Asked once per road and portal.
  const onHill = new WeakMap();
  function runsOver(approach, road, heightAt) {
    if (!road?.pts || !heightAt) return false;
    const known = onHill.get(road) ?? new Map();
    onHill.set(road, known);
    if (!known.has(approach)) {
      const pad = (road.w || 4) / 2;
      const beside = lineSamples(road.pts, SHARE_STEP).filter(({ x, z }) => x >= approach.box[0] - pad && x <= approach.box[2] + pad
        && z >= approach.box[1] - pad && z <= approach.box[3] + pad);
      const level = Math.min(...beside.map(({ x, z }) => heightAt(x, z) - laneOf(approach.portal, toLocal(approach.portal, x, z).lat).floor));
      known.set(approach, beside.length > 0 && level > ON_THE_HILL);
    }
    return known.get(approach);
  }

  // #2762: whether a road's line runs through an open mouth, not past it (the Wasserwerkstrasse on the bank beside its tunnel). OSM's line
  // may end a little beside TLM's opening: one that ends there leads into it all the same.
  const into = new WeakMap();
  function leadsInto(mouth, road) {
    if (!road.pts) return false;
    const known = into.get(road) ?? new Map();
    into.set(road, known);
    if (!known.has(mouth)) {
      const within = (x, z, slack) => {
        const { d, lat } = toLocal(mouth.portal, x, z);
        return d >= -ROAD_SIDE && d <= APPROACH.over && lat >= mouth.left + ROAD_SIDE - slack && lat <= mouth.right - ROAD_SIDE + slack;
      };
      known.set(mouth, lineSamples(road.pts, 1).some(({ x, z }) => within(x, z, 0))
        || [road.pts[0], road.pts[road.pts.length - 1]].some(([x, z]) => within(x, z, APPROACH.beside)));
    }
    return known.get(mouth);
  }

  // #2821: the road tube of an open mouth that a road runs on in to its very end, or null. TLM's mouth and OSM's need not agree: at the
  // Schöneichtunnel OSM's open way goes on 37 m into TLM's tube. That stretch is the tube's own carriageway, not a street on the hill over it --
  // as long as it never leaves the tube's footprint.
  const inside = new WeakMap();
  function tubeRunInto(mouth, road) {
    const known = inside.get(road) ?? new Map();
    inside.set(road, known);
    if (!known.has(mouth)) known.set(mouth, leadsInto(mouth, road) ? findTubeRun(mouth, road) : null);
    return known.get(mouth);
  }

  function findTubeRun(mouth, road) {
    const samples = [...lineSamples(road.pts, 1), { x: road.pts[road.pts.length - 1][0], z: road.pts[road.pts.length - 1][1] }]
      .map(({ x, z }) => ({ x, z, d: toLocal(mouth.portal, x, z).d }));
    const own = tubes.filter((tube) => mouth.portal.ends.some((end) => end.tunnel === tube.tunnel.id));
    for (const line of [samples, [...samples].reverse()]) {
      if (line[line.length - 1].d <= 0) continue;
      const enters = line.findLastIndex(({ d }) => d <= 0);
      if (enters < 0) continue;
      const run = line.slice(enters + 1);
      const tube = own.find((one) => run.every(({ x, z }) => axisGap(one.line, x, z) <= one.hw));
      if (tube) return tube;
    }
    return null;
  }

  // #2845: the mouths and approaches whose boxes reach a cell. roadFloorAt runs for every vertex of a tile's roads, sidewalks and
  // markings, and nearly all of them lie far from any portal: one lookup instead of every portal's box.
  const portalCells = new Map();
  const addPortalCells = (box, kind, item) => {
    for (let i = Math.floor(box[0] / CELL); i <= Math.floor(box[2] / CELL); i++) {
      for (let j = Math.floor(box[1] / CELL); j <= Math.floor(box[3] / CELL); j++) {
        const key = i * SHAPE_SPAN + j;
        if (!portalCells.has(key)) portalCells.set(key, { mouths: [], runs: [], approaches: [] });
        portalCells.get(key)[kind].push(item);
      }
    }
  };
  for (const mouth of mouths) {
    addPortalCells(mouth.box, 'mouths', mouth);
    addPortalCells(mouth.reach, 'runs', mouth);
  }
  for (const approach of approaches) addPortalCells(approach.box, 'approaches', approach);
  const portalsNear = (x, z) => portalCells.get(Math.floor(x / CELL) * SHAPE_SPAN + Math.floor(z / CELL)) ?? null;

  // The floor of the tube a road runs on in past an open mouth (tubeRunInto), as wide as its ribbon may lie there; null anywhere else.
  function runFloorAt(x, z, road) {
    if (!road?.pts) return null;
    for (const mouth of portalsNear(x, z)?.runs ?? NO_SHAPES) {
      if (x < mouth.reach[0] || x > mouth.reach[2] || z < mouth.reach[1] || z > mouth.reach[3] || toLocal(mouth.portal, x, z).d <= 0) continue;
      const tube = tubeRunInto(mouth, road);
      if (tube && axisGap(tube.line, x, z) <= tube.hw + ROAD_SIDE) return floorBeside(tube, x, z);
    }
    return null;
  }

  // #2834: whether a road runs through a hill portal's cutting into its opening: its line comes to the mouth between the tubes' walls, not on
  // the hill over it and not past it (the Wasserwerkstrasse beside the Milchbucktunnel's portal, to its own mouth).
  const through = new WeakMap();
  function runsThrough(approach, road, heightAt) {
    const known = through.get(road) ?? new Map();
    through.set(road, known);
    if (!known.has(approach)) {
      const { portal } = approach;
      const [left, right] = [portal.openings[0][0], portal.openings[portal.openings.length - 1][1]];
      known.set(approach, !runsOver(approach, road, heightAt) && lineSamples(road.pts, 1).some(({ x, z }) => {
        const { d, lat } = toLocal(portal, x, z);
        return d >= -ROAD_SIDE && d <= approach.face && lat >= left && lat <= right;
      }));
    }
    return known.get(approach);
  }

  /**
   * #2834: the mouths a road runs into, each as `(x, z) => share` within `reach` m of it: 1 behind the mouth's plane (a hill portal's: the
   * front of its cutting), where the ground is the hill over the tunnel whatever height the road before it has, falling to 0 over HILL_LEAD m
   * in front of it, so that a street up on the hill's edge beside the approach finds no step at the plane.
   */
  const hillAt = (portal, from, reach) => (x, z) => {
    const { d, lat } = toLocal(portal, x, z);
    return d - from > reach || Math.abs(lat) > reach ? 0 : Math.max(0, Math.min(1, 1 + (d - from) / HILL_LEAD));
  };

  function hillsBehind(road, heightAt, reach) {
    if (!road?.pts) return [];
    const behind = (portal, from) => hillAt(portal, from, reach);
    return [...mouths.filter((mouth) => leadsInto(mouth, road) && !runsOver(mouth, road, heightAt)).map(({ portal }) => behind(portal, 0)),
      ...approaches.filter((approach) => runsThrough(approach, road, heightAt)).map(({ portal, front }) => behind(portal, front))];
  }

  /** #2834: the same for the mouths a road passes over on the hill (runsOver). */
  function hillsUnder(road, heightAt, reach) {
    if (!road?.pts) return [];
    return [...mouths.filter((mouth) => runsOver(mouth, road, heightAt)).map(({ portal }) => hillAt(portal, 0, reach)),
      ...approaches.filter((approach) => runsOver(approach, road, heightAt)).map(({ portal, front }) => hillAt(portal, front, reach))];
  }

  // The lane a point of a cutting belongs to: the end whose lateral offset is nearest, which is the floor the apron lies at there.
  function cuttingFloorAt(x, z) {
    for (const { portal, box } of cuttingBoxes) {
      if (x < box[0] || x > box[2] || z < box[1] || z > box[3] || !pointInRing(x, z, portal.ring)) continue;
      return laneOf(portal, toLocal(portal, x, z).lat).floor;
    }
    return null;
  }

  // #2858: the cuttings of the hill portals that the sidewalk `ring` passes over up on the hill: wherever its outline lies near one but outside
  // it, the ground stands more than ON_THE_HILL over the floor. In the cutting it lay on the floor, and hung down from the hill through the opening.
  function cuttingsUnder(ring, heightAt) {
    const [x0, z0, x1, z1] = ringBox(ring);
    return approaches.filter(({ portal, box }) => {
      if (x1 < box[0] || x0 > box[2] || z1 < box[1] || z0 > box[3]) return false;
      const near = lineSamples([...ring, ring[0]], 1).filter(({ x, z }) => x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3]);
      const outside = near.filter(({ x, z }) => !pointInRing(x, z, portal.ring));
      return outside.length > 0 && outside.length < near.length && outside.every(({ x, z }) => heightAt(x, z) > portal.floor + ON_THE_HILL);
    }).map(({ portal }) => portal.ring);
  }

  // The forecourt's ground (forecourtAt) where (x, z) lies on it and `y` is no higher than what a road tube keeps free, else null (#2821).
  // It counts before the tube's own floor, which reaches half the tube's width round its end.
  function forecourtFloorAt(x, z, y, heightAt) {
    for (const { tube, mouth } of forecourts) {
      const out = (x - mouth.x) * mouth.ux + (z - mouth.z) * mouth.uz;
      if (out <= 0 || out >= SMEAR || Math.abs((z - mouth.z) * mouth.ux - (x - mouth.x) * mouth.uz) > tube.hw) continue;
      const ground = forecourtAt(mouth, out, x, z, heightAt);
      if (y >= ground - BELOW && y < ground + tube.keep) return ground;
    }
    return null;
  }

  // The road's level at an open road portal where no road's ribbon lies: the forecourt before the mouth, the tube's floor for LANE_RUN m behind it,
  // null anywhere else. A lane's paint, laid on the ground there, ran up the hill's smeared edge.
  function mouthFloorAt(x, z, heightAt) {
    for (const { tube, mouth } of forecourts) {
      const out = (x - mouth.x) * mouth.ux + (z - mouth.z) * mouth.uz;
      if (out >= SMEAR || out <= -LANE_RUN || Math.abs((z - mouth.z) * mouth.ux - (x - mouth.x) * mouth.uz) > tube.hw) continue;
      return out > 0 ? forecourtAt(mouth, out, x, z, heightAt) : floorBeside(tube, x, z);
    }
    return null;
  }

  // The ground a road ribbon lies on over `terrain`: the lane floor in a cutting, and beside it (and beside its width for ROAD_LEAD
  // before it) too where the hill stands higher. The approach road is wider than the cutting, and an edge left up on the hill made
  // the ribbon climb out of the cutting as a mound of road surface; kept level it runs on under the hill, where the wing wall and
  // the slope hide it. #2762: `road` (its `pts`) is the road that asks and `heightAt` the ground: a road that crosses the hill over
  // the portal keeps the ground it is on -- the Winterthurerstrasse dropped 15 m to the Milchbuck's floor. In front of an open mouth the
  // road comes down to the tunnel's floor (approachLine) instead of climbing the grid's smeared edge of the hill.
  function roadFloorAt(x, z, terrain, road = null, heightAt = null) {
    const near = portalsNear(x, z);
    if (near === null) return terrain;
    // whatever is no road (a track, a sidewalk) keeps the ground there: the hill over the mouth is as near as the street into it
    for (const mouth of road === null ? NO_SHAPES : near.mouths) {
      if (x < mouth.box[0] || x > mouth.box[2] || z < mouth.box[1] || z > mouth.box[3]) continue;
      const { d, lat } = toLocal(mouth.portal, x, z);
      if (d < mouth.front || d > mouth.face || lat < mouth.left || lat > mouth.right) continue;
      if (!leadsInto(mouth, road) || runsOver(mouth, road, heightAt)) continue;
      // a hill portal's cutting beside the mouth is paved at its own floor (the Milchbucktunnel's beside the Wasserwerkstrasse's)
      const { floor } = laneOf(mouth.portal, lat);
      if (heightAt === null) return cuttingFloorAt(x, z) ?? Math.min(terrain, approachLine(floor, -d));
      const [ux, uz] = mouth.portal.out;
      const groundAt = (px, pz) => (px === x && pz === z ? terrain : heightAt(px, pz));
      const cutting = cuttingFloorAt(x, z);
      if (cutting !== null) return cutting;
      const own = forecourtAt({ ux, uz, floor }, -d, x, z, groundAt);
      if (-d >= SMEAR || lat < mouth.left + ROAD_SIDE - KERB || lat > mouth.right - ROAD_SIDE + KERB) return own;
      // on the forecourt the road lies level across: its edge does not climb the bank that stands beside it further out
      const [cx, cz] = nearestOnLine(road.pts, x, z);
      const centre = forecourtAt({ ux, uz, floor }, -toLocal(mouth.portal, cx, cz).d, cx, cz, heightAt);
      return Math.min(own, centre + LEVEL_FALL * Math.hypot(x - cx, z - cz));
    }
    const run = runFloorAt(x, z, road);
    if (run !== null) return run;
    for (const approach of near.approaches) {
      if (x < approach.box[0] || x > approach.box[2] || z < approach.box[1] || z > approach.box[3]) continue;
      if (runsOver(approach, road, heightAt)) continue;
      const { d, lat } = toLocal(approach.portal, x, z);
      if (d < approach.front - ROAD_LEAD || d > approach.face) continue;
      const [left, right] = approach.sidesAt(Math.max(d, approach.front));
      if (lat < left - ROAD_SIDE || lat > right + ROAD_SIDE) continue;
      const floor = laneOf(approach.portal, lat).floor;
      if (lat < left || lat > right) return Math.min(floor, terrain);
      return d < approach.front ? terrain : floor;
    }
    return terrain;
  }

  function at(x, z) {
    let best = null;
    for (const hit of hitsAt(grid, x, z)) {
      if (best === null || hit.gap < best.gap) best = hit;
    }
    return best === null ? null : { tunnel: best.tunnel, floor: best.floor, s: best.s, edge: best.edge };
  }

    // #2858: how deep in a road tube the point lies (depthAlong; the nearest axis wins), 0 where no road tube covers it.
  function depthAt(x, z) {
    const hits = hitsAt(grid, x, z).filter((hit) => hit.tunnel.kind === 'road').sort((a, b) => a.gap - b.gap);
    return hits.length > 0 ? depthAlong(hits[0].tube, hits[0].s) : 0;
  }

  // The nearest road tube's floor over the point, whatever rail tube runs nearer to it (the Schwamendingen tram under the Schöneich's entry).
  function roadTubeFloorAt(x, z) {
    const hits = hitsAt(grid, x, z).filter((hit) => hit.tunnel.kind === 'road').sort((a, b) => a.gap - b.gap);
    return hits.length > 0 ? hits[0].floor : null;
  }

  function floorAt(x, z, y) {
    let best = null;
    for (const hit of hitsAt(grid, x, z)) {
      if (hit.tunnel.kind !== 'road' || y < hit.floor - BELOW || y >= hit.floor + hit.tube.keep) continue;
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
    tubes,
    portals,
    insideTwin,
    at,
    floorAt,
    roadTubeFloorAt,
    depthAt,
    inTube: (x, z, y) => floorAt(x, z, y) !== null,
    wallsNear: (x, z, r, y) => [...gridQuery(wallGrid, x, z, r)]
      .filter((wall) => y >= wall.floor - BELOW && y < wall.floor + (wall.keep ?? KEEP.road)).map((wall) => wall.ring),
    shapesAt: (x, z) => shapeCells.get(shapeKey(x, z)) ?? NO_SHAPES,
    rimAt: createRims(portals),
    cuttingFloorAt,
    cuttingsUnder,
    forecourtFloorAt,
    mouthFloorAt,
    roadFloorAt,
    runFloorAt,
    hillsBehind,
    hillsUnder,
    undergroundShare(pts, kind) {
      const points = lineSamples(pts, SHARE_STEP);
      if (points.length === 0) return 0;
      const inside = points.filter((p) => alongTube(p.x, p.z, p.ux, p.uz, kind)).length;
      return inside / points.length;
    }
  };
}
