// PoC Zürich (#1553): the railway of the slice -- which of world.json's track polylines are drawn, the height each one runs
// at, and the geometry along it: one merged ballast bed, sleepers and two rails. Pure: no three.js, no DOM, so node --test can
// load it. The look is the game's rail ribbon (game.js TEX.rail: ballast, sleepers across, two rails), built as geometry.
import {
  makeGrid, gridAdd, gridAddSegment, gridQuery, densify, dropRepeats, offsetPolyline, polylineLength, profileY, TLM_RAIL_TOP
} from '../../../world.js';
import { heightAt, pointInRing, gridCellItems } from './zuerich-geom.js';
import { SLICE } from './zuerich-slice.js';
import { tileId, tileOf } from './zuerich-tile-grid.js';
import { spend, spendPair } from './zuerich-step-work.js';

export const TRACK = {
  step: 2,            // m: a track gets a sample at least this often, as a road ribbon does, so it follows the 4 m terrain triangles
  gauge: 1.435,       // m between the rail centres
  railWidth: 0.1,
  railHeight: 0.15,
  sleeper: { length: 2.6, width: 0.26, height: 0.12, spacing: 0.65 },
  bedHalf: 2.4,       // m: the ballast reaches this far from a centre line, so tracks up to 4.8 m apart share one bed
  bedCrown: 1.5,      // m from a centre line the bed lies level at the track's seat; from there it falls to the ground at its edge
  bedLift: 0.03,      // m over the terrain: under the road ribbons (0.06), as the game's rail ribbon
  bedCell: 2,         // m: the bed's grid, half the terrain's, on the terrain's own lines
  slab: 1.2,          // m: the deck under a raised stretch (the game's UNDERPASS.deck)
  chunk: 100,         // m: sleepers and rails are drawn in square chunks this wide, so those out of view or out of reach are skipped
  detailReach: 120,   // m from the eye: further away a sleeper is its top face and a rail its head (the sides are a pixel high)
  sideFadeFrom: 60,   // m from the eye (#1784): the sides of the sleepers and rails thin out from here and are gone at detailReach
  sleeperReach: 300,  // m from the eye: further away a sleeper is a few pixels in the haze, and is not drawn
  bedChunk: 250       // m: the chunks of the bed (drawn whole at any distance)
};

const COVER_STEP = 1;         // m: a track is sampled this often for what lies over it
const COVERED_SHARE = 1 / 3;  // of its length under houses or open water: a tunnel, not a surface track
const LINK_MAX = 150;         // m: a run of track this short with no way into the open network is underground with its tunnels
const JOIN = 0.25;            // m: two polylines share a point when a vertex of one lies this close to an end of the other
const EDGE = 1;               // m: an end this close to the slice edge runs on outside, it is not a dead end
const SPAN_SHOULDER = 3;      // samples: a span over water starts this far back on the bank (the bed is carved into the 4 m grid)
const PIN_GRADE = 0.04;       // a track leaves a bridge end's height by at most this much per metre
const SMOOTH = 3;             // passes: the seat is smoothed over this many samples (6 m) either side
const RAISED = 0.5;           // m over the terrain from which a stretch needs a slab under it
const EDGE_BISECTIONS = 10;   // the bed's edge is found to 3 mm along a grid edge
const SLAB_SINK = 0.02;       // m: the slab top lies under the seat, which the bed covers

function boxOf(points) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of points) {
    x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
  }
  return [x0, z0, x1, z1];
}

/** `inside(x, z)`: whether the point lies in one of the rings. */
function ringIndex(rings) {
  const grid = makeGrid(32);
  for (const ring of rings) gridAdd(grid, ...boxOf(ring), ring);
  return (x, z) => {
    for (const ring of gridQuery(grid, x, z, 0)) if (pointInRing(x, z, ring)) return true;
    return false;
  };
}

function segmentsCross(a, b, c, d) {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-12) return false;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

// Roads a train cannot cross in the open: on the ground, not a bridge over the track. The slice has no level crossing.
const isGroundRoad = (road) => !road.bridge && (road.layer ?? 0) === 0;

function groundRoadIndex(roads) {
  const grid = makeGrid(32);
  for (const road of roads.filter(isGroundRoad)) {
    for (let i = 1; i < road.pts.length; i++) gridAddSegment(grid, ...road.pts[i - 1], ...road.pts[i], 0, [road.pts[i - 1], road.pts[i]]);
  }
  return grid;
}

function crossesRoad(pts, grid) {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const reach = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
    for (const [c, d] of gridQuery(grid, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, reach)) if (segmentsCross(a, b, c, d)) return true;
  }
  return false;
}

function coveredShare(pts, isCovered) {
  const samples = densify(pts, COVER_STEP);
  return samples.filter(([x, z]) => isCovered(x, z)).length / samples.length;
}

const pointKey = ([x, z]) => `${Math.round(x / JOIN)},${Math.round(z / JOIN)}`;

// For every end of every polyline: the other polylines with a vertex on it (a switch lies on an inner vertex of the main track).
function joinsOf(lines) {
  const at = new Map();
  lines.forEach((pts, index) => {
    for (const point of pts) {
      const key = pointKey(point);
      if (!at.has(key)) at.set(key, new Set());
      at.get(key).add(index);
    }
  });
  const ends = (pts) => (pts.length ? [pts[0], pts[pts.length - 1]] : []);
  return lines.map((pts, index) => ends(pts).map((end) => [...at.get(pointKey(end))].filter((other) => other !== index)));
}

// The tracks not yet known to be underground, grouped into runs that join each other end to end (indices; an index past
// `rail` is one of the `open` polylines).
function openRuns(rail, open, under) {
  const lines = [...rail.map((pts) => pts || []), ...open];
  const joins = joinsOf(lines);
  const neighbours = lines.map(() => new Set());
  joins.forEach((ends, index) => {
    for (const other of ends.flat()) {
      neighbours[index].add(other);
      neighbours[other].add(index);
    }
  });
  const isOpen = (index) => lines[index].length > 0 && !under.has(index);
  const seen = new Set();
  const runs = [];
  lines.forEach((_, start) => {
    if (seen.has(start) || !isOpen(start)) return;
    const run = [start];
    seen.add(start);
    for (let k = 0; k < run.length; k++) {
      for (const other of neighbours[run[k]]) {
        if (seen.has(other) || !isOpen(other)) continue;
        seen.add(other);
        run.push(other);
      }
    }
    runs.push(run);
  });
  return runs;
}

const onEdge = ([x, z], box) => Math.min(x - box.x0, box.x1 - x, z - box.z0, box.z1 - z) <= EDGE;

/**
 * The track polylines that run underground: Map(index -> reason). world.json keeps every `railway=rail` way that is not a bridge
 * and drops its `tunnel` and `layer` tags, so the tunnels are told from what lies on top of them:
 * - 'road': the track crosses a road that lies on the ground (not a bridge). No railway of the slice has a level crossing.
 * - 'covered': a third or more of its length lies under houses or open water, or it ends in open water (a track over a river
 *   is a bridge, and the bridges are their own polylines: one that stops in the river runs under it).
 * - 'link': a run of joined tracks, at most LINK_MAX metres of them, that meets nothing in the open: its ends join underground
 *   tracks only, or nothing (a cross passage, the stub tracks of an underground station). A longer run closed in by tunnels
 *   stays: Stadelhofen lies in the open between two.
 * `open` are polylines that are never underground (the rail bridges): a run that joins one, or reaches the slice edge, is no link.
 */
export function undergroundRail(rail, { roads = [], buildings = [], water = [], open = [], box = SLICE }) {
  const roadGrid = groundRoadIndex(roads);
  const inHouse = ringIndex(buildings.map((building) => building.ring));
  const inWater = ringIndex(water.flatMap((body) => body.rings));
  const under = new Map();
  const endsInWater = (pts) => inWater(...pts[0]) || inWater(...pts[pts.length - 1]);
  rail.forEach((pts, index) => {
    if (!pts) return;
    if (crossesRoad(pts, roadGrid)) under.set(index, 'road');
    else if (endsInWater(pts) || coveredShare(pts, (x, z) => inHouse(x, z) || inWater(x, z)) >= COVERED_SHARE) under.set(index, 'covered');
  });

  for (const run of openRuns(rail, open, under)) {
    const closedIn = run.every((index) => index < rail.length && !onEdge(rail[index][0], box) && !onEdge(rail[index][rail[index].length - 1], box));
    const metres = run.reduce((sum, index) => sum + (index < rail.length ? polylineLength(rail[index]) : 0), 0);
    if (closedIn && metres <= LINK_MAX) for (const index of run) under.set(index, 'link');
  }
  return under;
}

// The polyline with every piece cut into equal parts no longer than `step` (as roadRibbon does): no short leftover piece, which
// the smoothing would weigh like a whole step.
function evenSamples(line, step) {
  const out = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step - 1e-9));
    for (let k = 1; k < parts; k++) out.push([ax + ((bx - ax) * k) / parts, az + ((bz - az) * k) / parts]);
    out.push(line[i]);
  }
  return out;
}

function arcLengths(pts) {
  const t = [0];
  for (let i = 1; i < pts.length; i++) t.push(t[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return t;
}

// Every sample over water, and SPAN_SHOULDER samples of bank on either side of it.
function spanFlags(pts, inWater) {
  const wet = pts.map(([x, z]) => inWater(x, z));
  return wet.map((_, i) => wet.slice(Math.max(0, i - SPAN_SHOULDER), i + SPAN_SHOULDER + 1).some(Boolean));
}

// Over a span the track runs straight from the bank before it to the bank after it; a span at a track's end holds the one bank.
function bridgeSpans(ys, span, t) {
  for (let i = 0; i < ys.length; i++) {
    if (!span[i]) continue;
    let end = i;
    while (end + 1 < ys.length && span[end + 1]) end++;
    const before = i > 0 ? i - 1 : null;
    const after = end + 1 < ys.length ? end + 1 : null;
    if (before !== null || after !== null) {
      const from = before ?? after, to = after ?? before;
      for (let k = i; k <= end; k++) ys[k] = ys[from] + (ys[to] - ys[from]) * (to === from ? 0 : (t[k] - t[from]) / (t[to] - t[from]));
    }
    i = end;
  }
}

// An end pinned to a bridge deck leaves the deck's height at PIN_GRADE at most, until the ground is reached.
function pinEnd(ys, t, pin, fromStart) {
  const last = ys.length - 1;
  for (let k = 0; k <= last; k++) {
    const i = fromStart ? k : last - k;
    const run = Math.abs(t[i] - t[fromStart ? 0 : last]);
    const pinned = pin + Math.min(Math.max(ys[i] - pin, -PIN_GRADE * run), PIN_GRADE * run);
    if (pinned === ys[i]) return;
    ys[i] = pinned;
  }
}

// The samples of all tracks as one network: samples on the same spot (a switch, two polylines end to end) are one node, and
// each node knows the samples before and after it. { nodeOf: per track per sample, heights, neighbours }.
function sampleNetwork(tracks) {
  const ids = new Map();
  const heights = [];
  const neighbours = [];
  const nodeOf = tracks.map((track) => track.pts.map(([x, z], i) => {
    const key = `${x.toFixed(2)},${z.toFixed(2)}`;
    if (!ids.has(key)) {
      ids.set(key, heights.length);
      heights.push(-Infinity);
      neighbours.push(new Set());
    }
    const id = ids.get(key);
    heights[id] = Math.max(heights[id], track.heights[i]);
    return id;
  }));
  for (const nodes of nodeOf) {
    for (let i = 1; i < nodes.length; i++) {
      if (nodes[i] === nodes[i - 1]) continue;
      neighbours[nodes[i]].add(nodes[i - 1]);
      neighbours[nodes[i - 1]].add(nodes[i]);
    }
  }
  return { nodeOf, heights, neighbours };
}

// One pass over the network: every node becomes `pick` of itself and its neighbours.
const relaxed = (values, neighbours, pick) => values.map((v, i) => pick([v, ...[...neighbours[i]].map((k) => values[k])]));
const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;

/**
 * The terrain along a track is the 4 m height data sample by sample: steps at platform edges, bumps of a few decimetres. A rail
 * laid on that waves. The seat is the terrain's upper envelope instead (a closing: SMOOTH passes of the highest, then SMOOTH of
 * the lowest -- it fills the dips between bumps and keeps a steady slope), then averaged. It is done on the network, not track
 * by track, so two tracks that meet have one height where they meet.
 */
function smoothSeats(network) {
  let values = network.heights;
  for (const pick of [(v) => Math.max(...v), (v) => Math.min(...v), mean]) {
    for (let pass = 0; pass < SMOOTH; pass++) values = relaxed(values, network.neighbours, pick);
  }
  return values;
}

// A track's samples (one every TRACK.step), the terrain under them, and its height where a span over water is laid across.
function sampleTrack(line, { groundAt, inWater }) {
  const pts = evenSamples(dropRepeats(line), TRACK.step);
  const t = arcLengths(pts);
  const terrain = pts.map(([x, z]) => groundAt(x, z));
  const span = spanFlags(pts, inWater);
  const heights = [...terrain];
  bridgeSpans(heights, span, t);
  return { pts, t, terrain, span, heights };
}

/**
 * The tracks on the ground, seated: each { pts, ys, raised, hidden }. `pts` is the polyline with a sample every TRACK.step, `ys`
 * the height of its seat (what the sleepers lie on): the drawn terrain smoothed along the network, a level span over water, and
 * the deck height where an end meets a rail bridge (`pinsOf(line)`: [start, end], null for a free end). `raised` marks the
 * samples well over the terrain (a slab carries them), `hidden` those in a house.
 */
export function seatTracks(lines, { groundAt, inWater, inHouse, pinsOf = () => [null, null] }) {
  const sampled = lines.map((line) => sampleTrack(line, { groundAt, inWater }));
  const network = sampleNetwork(sampled);
  const seats = smoothSeats(network);
  return sampled.map((track, index) => {
    const ys = network.nodeOf[index].map((node) => seats[node]);
    const pins = pinsOf(lines[index]);
    if (pins[0] !== null) pinEnd(ys, track.t, pins[0], true);
    if (pins[1] !== null) pinEnd(ys, track.t, pins[1], false);
    return {
      pts: track.pts,
      ys,
      raised: ys.map((y, i) => track.span[i] || y - track.terrain[i] > RAISED),
      hidden: track.pts.map(([x, z]) => inHouse(x, z))
    };
  });
}

// A rail bridge: the measured heights are the top of the rail (the game's TLM_RAIL_TOP over the deck), the whole of it is a deck.
function seatBridge(bridge, groundAt) {
  const line = dropRepeats(bridge.pts);
  const pts = evenSamples(line, TRACK.step);
  const length = polylineLength(line);
  const measured = Array.isArray(bridge.tlm) && bridge.tlm.length >= 2;
  const ends = [groundAt(...line[0]), groundAt(...line[line.length - 1])];
  const seatAt = (t) => (measured ? profileY(bridge.tlm, t) - TLM_RAIL_TOP : ends[0] + (ends[1] - ends[0]) * (length ? t / length : 0));
  return { pts, ys: arcLengths(pts).map(seatAt), raised: pts.map(() => true), hidden: pts.map(() => false) };
}

// The deck height a track end meets: that of the bridge end it lies on, or null.
function pinFor(end, bridges) {
  for (const bridge of bridges) {
    const last = bridge.pts.length - 1;
    if (Math.hypot(bridge.pts[0][0] - end[0], bridge.pts[0][1] - end[1]) <= 2 * JOIN) return bridge.ys[0];
    if (Math.hypot(bridge.pts[last][0] - end[0], bridge.pts[last][1] - end[1]) <= 2 * JOIN) return bridge.ys[last];
  }
  return null;
}

const sameLine = (a, b) => a.length === b.length && a.every((point, i) => point[0] === b[i][0] && point[1] === b[i][1]);

// world.json holds a few tracks twice, point for point (two platform tracks of the HB): the indices of the later copies.
function duplicateLines(lines) {
  const copies = new Set();
  lines.forEach((pts, index) => {
    const reversed = [...pts].reverse();
    if (lines.slice(0, index).some((earlier) => sameLine(earlier, pts) || sameLine(earlier, reversed))) copies.add(index);
  });
  return copies;
}

/**
 * The railway the PoC draws, from the world file: `tracks` (the surface tracks and the rail bridges, each { kind, index, pts,
 * ys, raised, hidden }), `underground` (Map(index -> reason) of the polylines left out), `lines` (the drawn tracks as { pts },
 * for the pavement) and `stats`. `slice.water` must be prepared (the beds carved) before this samples the terrain.
 */
export function prepareRail(world, slice, terrain) {
  const rail = (world.rail || []).map((pts) => dropRepeats(pts));
  const skipped = duplicateLines(rail);
  rail.forEach((pts, index) => { if (pts.length < 2) skipped.add(index); });
  const railBridges = (world.railBridges || []).filter((bridge) => dropRepeats(bridge.pts).length >= 2);
  const groundAt = (x, z) => heightAt(terrain, x, z);
  const cover = { roads: world.roads || [], buildings: world.buildings || [], water: slice.water || [] };
  const candidates = rail.map((pts, index) => (skipped.has(index) ? null : pts));
  const underground = undergroundRail(candidates, { ...cover, open: railBridges.map((bridge) => bridge.pts) });
  const ctx = { groundAt, inWater: ringIndex(cover.water.flatMap((body) => body.rings)), inHouse: ringIndex(cover.buildings.map((b) => b.ring)) };

  const bridges = railBridges.map((bridge, index) => ({ kind: 'bridge', index, ...seatBridge(bridge, groundAt) }));
  const drawn = rail.map((_, index) => index).filter((index) => !underground.has(index) && !skipped.has(index));
  const pinsOf = (pts) => [pinFor(pts[0], bridges), pinFor(pts[pts.length - 1], bridges)];
  const ground = seatTracks(drawn.map((index) => rail[index]), { ...ctx, pinsOf }).map((seated, k) => ({ kind: 'ground', index: drawn[k], ...seated }));
  const tracks = [...ground, ...bridges];

  const reasons = { road: 0, covered: 0, link: 0 };
  for (const reason of underground.values()) reasons[reason]++;
  const metres = (lines) => Math.round(lines.reduce((sum, pts) => sum + polylineLength(pts), 0));
  return {
    tracks,
    underground,
    lines: tracks.map((track) => ({ pts: track.pts })),
    stats: {
      polylines: rail.length,
      drawn: ground.length,
      underground: underground.size,
      duplicates: skipped.size,
      reasons,
      bridges: bridges.length,
      drawnMetres: metres(tracks.map((track) => track.pts)),
      undergroundMetres: metres(rail.filter((_, index) => underground.has(index)))
    }
  };
}

/**
 * A run { pts, ys, at } (at: arc length of its start on the track) cut to the track's own stretch `own`, so two tiles that overlap
 * by the bed's reach never both draw a rail or a slab: the run, or the part of it inside, ends interpolated; null if none is inside.
 */
function ownRun(track, run) {
  const s0 = track.s0 ?? 0;
  const from = (track.own?.[0] ?? -Infinity) - s0, to = (track.own?.[1] ?? Infinity) - s0;
  const arcs = arcLengths(run.pts).map((arc) => arc + run.at);
  if (from <= arcs[0] && to >= arcs[arcs.length - 1]) return run;
  const pts = [], ys = [];
  const add = (p, y) => { pts.push(p); ys.push(y); };
  for (let i = 1; i < run.pts.length; i++) {
    const a = Math.max(arcs[i - 1], from), b = Math.min(arcs[i], to);
    if (b - a <= CUT_EPS) continue;
    const span = arcs[i] - arcs[i - 1];
    const at = (arc) => { const k = (arc - arcs[i - 1]) / span; return [[run.pts[i - 1][0] + (run.pts[i][0] - run.pts[i - 1][0]) * k, run.pts[i - 1][1] + (run.pts[i][1] - run.pts[i - 1][1]) * k], run.ys[i - 1] + (run.ys[i] - run.ys[i - 1]) * k]; };
    if (!pts.length) add(...at(a));
    add(...at(b));
  }
  return pts.length >= 2 ? { pts, ys, at: Math.max(arcs[0], from) } : null;
}

// The stretches of a track that are drawn: runs of samples outside houses, each { pts, ys, at } (at: arc length of its start).
function drawnRuns(track) {
  const runs = [];
  const arcs = arcLengths(track.pts);
  let run = null;
  track.pts.forEach((point, i) => {
    if (track.hidden[i]) {
      run = null;
      return;
    }
    if (!run) runs.push(run = { pts: [], ys: [], at: arcs[i] });
    run.pts.push(point);
    run.ys.push(track.ys[i]);
  });
  return runs.filter((r) => r.pts.length >= 2);
}

/**
 * A sleeper every `spacing` metres along the drawn stretches: { x, y, z, yaw }, y on the seat, yaw the track's direction. A track
 * cut out of a longer one (cutRail) has `s0`, the arc length of its start on the original, and `runS0`, where the drawn stretch it
 * starts in began: the spacing then continues as on the original. Only sleepers inside `own` ([from, to) in original arc length)
 * are emitted, so two tiles that overlap by the bed's reach never both draw one.
 */
export function sleeperSpots(track, spacing = TRACK.sleeper.spacing) {
  const spots = [];
  const s0 = track.s0 ?? 0;
  // #1551: an open end is ±Infinity, or null once the track went through a tile's JSON
  const ownFrom = track.own?.[0] ?? -Infinity;
  const ownTo = track.own?.[1] ?? Infinity;
  let first = true;
  for (const run of drawnRuns(track)) {
    // the first stretch of a cut track began before its first point, `lead` metres back
    const lead = first && !track.hidden[0] ? s0 - (track.runS0 ?? s0) : 0;
    first = false;
    let next = spacing / 2 + Math.max(0, Math.ceil((lead - spacing / 2) / spacing)) * spacing - lead;
    let walked = 0;
    for (let i = 1; i < run.pts.length; i++) {
      const [ax, az] = run.pts[i - 1];
      const [bx, bz] = run.pts[i];
      const length = Math.hypot(bx - ax, bz - az);
      for (; next <= walked + length; next += spacing) {
        const k = (next - walked) / length;
        const arc = s0 + run.at + next;
        if (arc < ownFrom || arc >= ownTo) continue;
        spots.push({ x: ax + (bx - ax) * k, y: run.ys[i - 1] + (run.ys[i] - run.ys[i - 1]) * k, z: az + (bz - az) * k, yaw: Math.atan2(bz - az, bx - ax) });
      }
      walked += length;
    }
  }
  return spots;
}

const CUT_EPS = 1e-9;

// The arc-length intervals of a polyline (arcs: cumulative lengths) that lie inside a box, by clipping each segment.
function insideIntervals(pts, arcs, box) {
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const dx = pts[i][0] - ax, dz = pts[i][1] - az;
    let lo = 0, hi = 1;
    for (const [p, q] of [[-dx, ax - box.x0], [dx, box.x1 - ax], [-dz, az - box.z0], [dz, box.z1 - az]]) {
      if (p === 0) {
        if (q < 0) hi = -1;
      } else if (p < 0) lo = Math.max(lo, q / p);
      else hi = Math.min(hi, q / p);
    }
    if (lo > hi) continue;
    const length = arcs[i] - arcs[i - 1];
    const from = arcs[i - 1] + lo * length, to = arcs[i - 1] + hi * length;
    const last = out[out.length - 1];
    if (last && from - last[1] < CUT_EPS) last[1] = to;
    else out.push([from, to]);
  }
  return out.filter(([from, to]) => to - from > CUT_EPS);
}

// The part of a seated ground track between arc lengths a and b, its cut ends interpolated. A cut end is hidden when the segment
// it lies on touches a hidden sample (the original draws nothing there either) and raised when it touches a raised one.
function subTrack(track, arcs, a, b) {
  const { pts, ys, raised, hidden } = track;
  const point = (arc) => {
    let i = 1;
    while (i < pts.length - 1 && arcs[i] < arc) i++;
    const k = arcs[i] === arcs[i - 1] ? 0 : (arc - arcs[i - 1]) / (arcs[i] - arcs[i - 1]);
    const at = (v) => v[i - 1] + (v[i] - v[i - 1]) * k;
    if (k <= CUT_EPS) return { i: i - 1, pt: pts[i - 1], y: ys[i - 1], raised: raised[i - 1], hidden: hidden[i - 1], exact: true };
    if (k >= 1 - CUT_EPS) return { i, pt: pts[i], y: ys[i], raised: raised[i], hidden: hidden[i], exact: true };
    return { i: i - 1, pt: [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k], y: at(ys), raised: raised[i - 1] || raised[i], hidden: hidden[i - 1] || hidden[i], exact: false };
  };
  const start = point(a), end = point(b);
  const inner = [];
  for (let i = 0; i < pts.length; i++) if (arcs[i] > a + CUT_EPS && arcs[i] < b - CUT_EPS) inner.push(i);
  const keep = (e) => ({ pt: e.pt, y: e.y, raised: e.raised, hidden: e.hidden });
  const all = [keep(start), ...inner.map((i) => ({ pt: pts[i], y: ys[i], raised: raised[i], hidden: hidden[i] })), keep(end)];
  let runStart = a;
  if (!start.hidden) {
    let j = start.i;
    while (j > 0 && !hidden[j - 1]) j--;
    runStart = arcs[j];
  }
  return {
    kind: 'ground',
    index: track.index,
    pts: all.map((e) => e.pt),
    ys: all.map((e) => e.y),
    raised: all.map((e) => e.raised),
    hidden: all.map((e) => e.hidden),
    s0: a,
    runS0: runStart
  };
}

// A ground track's pieces for one tile: one per stretch inside the tile box, cut at the box grown by `reach`, with `own` = the
// arc-length interval of the stretch itself.
function piecesFor(track, arcs, box, reach) {
  const grown = { x0: box.x0 - reach, x1: box.x1 + reach, z0: box.z0 - reach, z1: box.z1 + reach };
  const wide = insideIntervals(track.pts, arcs, grown);
  const total = arcs[arcs.length - 1];
  return insideIntervals(track.pts, arcs, box).map(([from, to]) => {
    const [a, b] = wide.find(([wa, wb]) => wa <= from + CUT_EPS && to <= wb + CUT_EPS);
    const piece = subTrack(track, arcs, a, b);
    piece.own = [from <= CUT_EPS ? -Infinity : from, to >= total - CUT_EPS ? Infinity : to];
    piece.ownMetres = to - from;
    return piece;
  });
}

function midpointOf(pts) {
  const arcs = arcLengths(pts);
  const half = arcs[arcs.length - 1] / 2;
  let i = 1;
  while (i < pts.length - 1 && arcs[i] < half) i++;
  const k = arcs[i] === arcs[i - 1] ? 0 : (half - arcs[i - 1]) / (arcs[i] - arcs[i - 1]);
  return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
}

/**
 * The prepared rail cut into tiles: Map(tile id -> { tracks, lines, stats }), only tiles that hold some. Ground tracks are clipped
 * to the tile box grown by `reach` (arrays interpolated at the cut) and carry `s0`, `runS0` and `own` (see sleeperSpots), so the
 * sleepers continue across a cut; a bridge track is kept whole in the tile of its midpoint. Per-tile stats: { drawn, bridges,
 * drawnMetres } (drawnMetres: the length of the tile's own stretches, so the tiles add up to the slice's).
 */
export function cutRail(prepared, grid, reach = TRACK.bedHalf + 1) {
  const tiles = new Map();
  const tileFor = (i, j) => {
    const id = tileId(i, j);
    if (!tiles.has(id)) tiles.set(id, { tracks: [], lines: [], stats: { drawn: 0, bridges: 0, drawnMetres: 0 } });
    return tiles.get(id);
  };
  for (const track of prepared.tracks) {
    if (track.kind === 'bridge') {
      const home = tileOf(...midpointOf(track.pts), grid);
      if (!home) continue;
      const tile = tileFor(home.i, home.j);
      tile.tracks.push(track);
      tile.stats.bridges++;
      tile.stats.drawnMetres += polylineLength(track.pts);
      continue;
    }
    const arcs = arcLengths(track.pts);
    for (let j = 0; j < grid.rows; j++) {
      for (let i = 0; i < grid.cols; i++) {
        const box = { x0: grid.x0 + i * grid.size, x1: grid.x0 + (i + 1) * grid.size, z0: grid.z0 + j * grid.size, z1: grid.z0 + (j + 1) * grid.size };
        const pieces = piecesFor(track, arcs, box, reach);
        if (!pieces.length) continue;
        const tile = tileFor(i, j);
        for (const piece of pieces) {
          tile.tracks.push(piece);
          tile.stats.drawn++;
          tile.stats.drawnMetres += piece.ownMetres;
        }
      }
    }
  }
  for (const tile of tiles.values()) {
    tile.lines = tile.tracks.map((track) => ({ pts: track.pts }));
    tile.stats.drawnMetres = Math.round(tile.stats.drawnMetres * 10) / 10;
  }
  return tiles;
}

// Two rows of vertices -> a quad strip, wound so that a strip whose second row lies to the right of the first faces up.
function strip(rowA, rowB, out) {
  const base = out.positions.length / 3;
  for (const row of [rowA, rowB]) for (const p of row) out.positions.push(p[0], p[1], p[2]);
  const n = rowA.length;
  for (let i = 0; i < n - 1; i++) {
    const a0 = base + i, a1 = base + i + 1, b0 = base + n + i, b1 = base + n + i + 1;
    out.indices.push(a0, a1, b0, a1, b1, b0);
  }
}

// The drawn runs of a track on its own stretch (railRuns: each run whole; railRunPieces: cut into pieces of at most `size` points
// that share their end points), each with `xz(offset)`: offsetPolyline of the piece, computed once per offset (the webs and heads of
// both rails share four offsets). A piece's offsets are those of the whole run: a vertex's mitre reads only its two neighbours,
// which the piece borrows from the run for the offset (#1551 Task 20b: a 600-point track is built in steps, not in one).
function railRuns(track) {
  const pieces = [];
  for (const run of drawnRuns(track).map((r) => ownRun(track, r)).filter(Boolean)) {
    if (run.pts.length > 1) pieces.push(runPiece(run, 0, run.pts.length - 1));
  }
  return pieces;
}

/** The pieces of railRuns one run at a time (a generator: the runs of a long track are cut as they are laid out, not all first). */
function* railRunPieces(track, size) {
  for (const drawn of drawnRuns(track)) {
    const run = ownRun(track, drawn);
    if (!run) continue;
    const last = run.pts.length - 1;
    for (let k0 = 0; k0 < last; k0 += size) yield runPiece(run, k0, Math.min(last, k0 + size));
  }
}

const roundMm = (v) => Math.round(v * 1000) / 1000 + 0;

/**
 * offsetPolyline(pts, offset) (world.js) for the `count` points from `start` on, as x, z pairs in one Float64Array: the same numbers,
 * without the arrays offsetPolyline makes per point (#1551: the rails' offsets were a large share of a rail yard's garbage).
 */
function offsetRow(pts, offset, start, count) {
  const n = pts.length;
  const out = new Float64Array(count * 2);
  for (let i = start; i < start + count; i++) {
    const p = pts[i];
    let ax = 0, az = 0, bx = 0, bz = 0;
    const hasA = i > 0, hasB = i < n - 1;
    if (hasA) {
      const q = pts[i - 1], dx = p[0] - q[0], dz = p[1] - q[1], l = Math.hypot(dx, dz) || 1;
      ax = -dz / l; az = dx / l;
    }
    if (hasB) {
      const q = pts[i + 1], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1;
      bx = -dz / l; bz = dx / l;
    }
    let mx = hasA && hasB ? ax + bx : (hasA ? ax : bx);
    let mz = hasA && hasB ? az + bz : (hasA ? az : bz);
    const l = Math.hypot(mx, mz) || 1;
    mx /= l; mz /= l;
    const k = hasA && hasB ? 1 / Math.max(0.35, mx * ax + mz * az) : 1;
    out[(i - start) * 2] = roundMm(p[0] + mx * offset * k);
    out[(i - start) * 2 + 1] = roundMm(p[1] + mz * offset * k);
  }
  return out;
}

function runPiece(run, k0, k1) {
  const from = Math.max(0, k0 - 1);
  const around = run.pts.slice(from, k1 + 2);
  const rows = new Map();
  const xz = (offset) => {
    if (!rows.has(offset)) rows.set(offset, offsetRow(around, offset, k0 - from, k1 - k0 + 1));
    return rows.get(offset);
  };
  return { ys: run.ys.slice(k0, k1 + 1), points: k1 - k0 + 1, xz };
}

const railEdges = (side) => [side * TRACK.gauge / 2 - TRACK.railWidth / 2, side * TRACK.gauge / 2 + TRACK.railWidth / 2];

// strip() for two rows given as offset rows (x, z pairs) of `run`, lifted by `liftA` and `liftB` over the run's heights, written
// into `out` from `at` on ({ vertex, index }: plain arrays grow from their ends, typed arrays are filled in place).
function runStrip(run, rowA, liftA, rowB, liftB, out, at) {
  const n = run.points;
  const base = at.vertex;
  const positions = out.positions, indices = out.indices;
  let p = base * 3;
  for (let i = 0; i < n; i++) { positions[p++] = rowA[i * 2]; positions[p++] = run.ys[i] + liftA; positions[p++] = rowA[i * 2 + 1]; }
  for (let i = 0; i < n; i++) { positions[p++] = rowB[i * 2]; positions[p++] = run.ys[i] + liftB; positions[p++] = rowB[i * 2 + 1]; }
  let k = at.index;
  for (let i = 0; i < n - 1; i++) {
    const a0 = base + i, a1 = base + i + 1, b0 = base + n + i, b1 = base + n + i + 1;
    indices[k++] = a0; indices[k++] = a1; indices[k++] = b0; indices[k++] = a1; indices[k++] = b1; indices[k++] = b0;
  }
  at.vertex += 2 * n;
  at.index = k;
}

const endOf = (out) => ({ vertex: out.positions.length / 3, index: out.indices.length });

// The rails' strips per track point and per piece: full (two rails, a head and two webs each) and heads (the two heads).
const FULL_STRIPS = 6;
const HEAD_STRIPS = 2;

// A piece's surface with room for `strips` strips: typed arrays (their numbers lie outside the JS heap, so the collector does not
// copy them while the tile builds; #1551: plain arrays per piece were a rail yard's largest live garbage).
const pieceSurface = (piece, strips) => ({
  positions: new Float64Array(strips * 2 * piece.points * 3),
  indices: new Uint32Array(strips * 6 * (piece.points - 1))
});

function addRailStrips(run, out, at = endOf(out)) {
  const foot = TRACK.bedLift + TRACK.sleeper.height;
  const head = foot + TRACK.railHeight;
  for (const side of [-1, 1]) {
    const [left, right] = railEdges(side);
    const l = run.xz(left), r = run.xz(right);
    runStrip(run, l, foot, l, head, out, at);     // the web on the left
    runStrip(run, l, head, r, head, out, at);     // the head
    runStrip(run, r, head, r, foot, out, at);     // the web on the right
  }
  return out;
}

function addRailHeads(run, out, at = endOf(out)) {
  const head = TRACK.bedLift + TRACK.sleeper.height + TRACK.railHeight;
  for (const side of [-1, 1]) {
    const [left, right] = railEdges(side);
    runStrip(run, run.xz(left), head, run.xz(right), head, out, at);
  }
  return out;
}

/** The two rails of a track along its drawn stretches, each a head and two webs: { positions, indices } as plain arrays. */
export function railStrips(track, out = { positions: [], indices: [] }) {
  for (const run of railRuns(track)) addRailStrips(run, out);
  return out;
}

/** The rails from afar: the heads alone, where railStrips draws them. { positions, indices } as plain arrays. */
export function railHeads(track, out = { positions: [], indices: [] }) {
  for (const run of railRuns(track)) addRailHeads(run, out);
  return out;
}

// Track points per piece of railStripsAndHeadsSteps
export const RAIL_PIECE = 16;

/**
 * railStrips and railHeads at once, sharing the offset polylines: a generator that adds one { positions, indices } per piece of
 * RAIL_PIECE points to `parts.full` and `parts.heads` (small typed arrays of the exact size: appending to one big array made the browser copy it as it
 * grew, up to 4 ms at a time), hands `spend` each piece's points (zuerich-step-work.js) and yields when it says the step is full.
 */
export function* railStripsAndHeadsSteps(track, parts, spend) {
  if (spend(track.pts.length / 8)) yield;   // cutting the track into its drawn runs, a fraction of laying them out
  for (const piece of railRunPieces(track, RAIL_PIECE)) {
    parts.full.push(addRailStrips(piece, pieceSurface(piece, FULL_STRIPS), { vertex: 0, index: 0 }));
    parts.heads.push(addRailHeads(piece, pieceSurface(piece, HEAD_STRIPS), { vertex: 0, index: 0 }));
    if (spend(piece.points)) yield;
  }
}

// The drawn track segments in a grid, built a track at a time (a generator): { near(x, z), tested }. near is the nearest
// segment within reach as { d, y, raised }, or null; it reads the point's one grid cell (as gridQuery with radius 0, without its
// Set) and adds the segments it tested to `tested`, the bed's unit of work (#1551 Task 20b).
function* segmentIndexSteps(tracks, reach) {
  const grid = makeGrid(16);
  for (const track of tracks) {
    for (let i = 1; i < track.pts.length; i++) {
      if (track.hidden[i - 1] || track.hidden[i]) continue;
      const [ax, az] = track.pts[i - 1];
      const [bx, bz] = track.pts[i];
      gridAddSegment(grid, ax, az, bx, bz, reach, { ax, az, bx, bz, ya: track.ys[i - 1], yb: track.ys[i], raised: track.raised[i - 1] || track.raised[i] });
    }
    if (spend('point', track.pts.length)) yield;
  }
  const index = { tested: 0, near: null };
  // The answer is one object that every call fills in again (callers read it at once): the bed asks about ten times per clipped
  // edge, and a record per call was the bed's garbage. The grid cell of the last call is remembered (the bed's points come in runs).
  const hit = { d: 0, y: 0, raised: false };
  index.near = (x, z) => {
    const segments = gridCellItems(grid, x, z);
    index.tested += segments.length;
    let bestD = Infinity;
    for (const s of segments) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, len2 = dx * dx + dz * dz;
      const u = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / len2));
      const ex = x - (s.ax + dx * u), ez = z - (s.az + dz * u);
      const d = Math.sqrt(ex * ex + ez * ez);
      if (d <= reach && d < bestD) {
        bestD = d;
        hit.d = d;
        hit.y = s.ya + (s.yb - s.ya) * u;
        hit.raised = s.raised;
      }
    }
    return bestD === Infinity ? null : hit;
  };
  return index;
}

// A bed grid cell (or corner) (i, j) as one number: string keys made the bed's garbage collections take milliseconds at a time.
const CELL_ROW = 65536;
const CELL_OFFSET = 32768;
const bedKey = (i, j) => (i + CELL_OFFSET) * CELL_ROW + (j + CELL_OFFSET);
const bedCellI = (key) => Math.floor(key / CELL_ROW) - CELL_OFFSET;
const bedCellJ = (key) => (key % CELL_ROW) - CELL_OFFSET;

// The grid cells a track's drawn segments can reach, as bedKey numbers; a generator that yields between segments once a step is
// full (each segment a point, each new cell a cell).
function* bedCellSteps(tracks, origin, reach) {
  const cell = TRACK.bedCell;
  const cells = new Set();
  for (const track of tracks) {
    for (let k = 1; k < track.pts.length; k++) {
      if (track.hidden[k - 1] || track.hidden[k]) continue;
      const before = cells.size;
      const [x0, z0, x1, z1] = boxOf([track.pts[k - 1], track.pts[k]]);
      for (let i = Math.floor((x0 - reach - origin.x0) / cell); i <= Math.floor((x1 + reach - origin.x0) / cell); i++) {
        for (let j = Math.floor((z0 - reach - origin.z0) / cell); j <= Math.floor((z1 + reach - origin.z0) / cell); j++) cells.add(bedKey(i, j));
      }
      if (spendPair('point', 1, 'cell', cells.size - before)) yield;
    }
  }
  return cells;
}

// The segments tested since the last report (the bed's unit of work), and the count starts again.
function takeTested(segments) {
  const tested = segments.tested;
  segments.tested = 0;
  return tested;
}

function cellInBox(origin, i, j, box) {
  const x = origin.x0 + (i + 0.5) * TRACK.bedCell, z = origin.z0 + (j + 0.5) * TRACK.bedCell;
  return x >= box.x0 && x < box.x1 && z >= box.z0 && z < box.z1;
}

/**
 * The ballast bed of all tracks as ONE surface: { positions, indices }. Every point within TRACK.bedHalf of a drawn centre line
 * is ballast once, however many tracks are near it, so parallel tracks and switches share the bed and nothing z-fights. It is cut
 * out of a TRACK.bedCell grid on the terrain's own lines (`origin`: the terrain header's x0 / z0), in the terrain's own triangles
 * (marching triangles on the distance to the nearest track), so with every vertex at least TRACK.bedLift over the ground the
 * whole of it is: the drawn ground never shows through. Under a track it lies level at the seat, at its edge on the ground.
 * With `box` ({ x0, x1, z0, z1 }, on the grid's lines) only the cells whose centre lies in the half-open box are emitted: the bed of
 * one tile, which the other tiles' beds complete exactly.
 */
export const bedSurface = (tracks, groundAt, origin, box = null) => finishSteps(bedSurfaceSteps(tracks, groundAt, origin, box));

function finishSteps(steps) {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

// A typed array that grows as numbers are added (#1551: the bed's numbers live outside the JS heap while the tile builds, so the
// collector does not copy them over and over): add(value), length, and done() the exact array.
function growingArray(Type, capacity = 4096) {
  let data = new Type(capacity);
  let length = 0;
  return {
    get length() { return length; },
    add(value) {
      if (length === data.length) {
        const bigger = new Type(data.length * 2);
        bigger.set(data);
        data = bigger;
      }
      data[length++] = value;
    },
    done: () => data.slice(0, length)
  };
}

/**
 * bedSurface as a generator (#1551: the streamer may stop between steps) that returns the surface. It yields between grid cells
 * once a step is full (zuerich-step-work.js): a cell counts once, and every track segment its distance tests read counts.
 */
export function* bedSurfaceSteps(tracks, groundAt, origin, box = null) {
  const cell = TRACK.bedCell;
  const reach = TRACK.bedHalf + 2 * cell;
  const segments = yield* segmentIndexSteps(tracks, reach);
  const near = segments.near;
  const positions = growingArray(Float64Array);
  const indices = growingArray(Uint32Array);
  const vertexIds = new Map();   // corner vertices by bedKey
  const edgeIds = new Map();     // crossing vertices by edgeKey (a number: a string per call was garbage)
  const corners = new Map();

  // How far inside the bed a point lies (negative: outside).
  const insideAt = (x, z) => TRACK.bedHalf - (near(x, z)?.d ?? reach);

  function corner(i, j) {
    const key = bedKey(i, j);
    let c = corners.get(key);
    if (!c) {
      const x = origin.x0 + i * cell, z = origin.z0 + j * cell;
      corners.set(key, c = { key, i, j, x, z, inside: insideAt(x, z) });
    }
    return c;
  }

  // The bed at a point: level at the nearest track's seat on its crown, falling to the ground over the shoulder -- never under
  // the ground, which would show through. On a raised stretch it is the deck: level right to its edge.
  function bedHeight(x, z) {
    const ground = groundAt(x, z);
    const hit = near(x, z);
    if (!hit) return ground;
    if (hit.raised) return Math.max(ground, hit.y);
    const shoulder = Math.min(1, Math.max(0, (hit.d - TRACK.bedCrown) / (TRACK.bedHalf - TRACK.bedCrown)));
    return Math.max(ground, hit.y + (ground - hit.y) * shoulder);
  }

  function vertex(ids, key, x, z) {
    let id = ids.get(key);
    if (id === undefined) {
      id = positions.length / 3;
      positions.add(x);
      positions.add(bedHeight(x, z) + TRACK.bedLift);
      positions.add(z);
      ids.set(key, id);
    }
    return id;
  }

  const cornerVertex = (c) => vertex(vertexIds, c.key, c.x, c.z);
  // a grid edge by its lower corner and the step to the other one (the nine steps of a corner's neighbourhood)
  const edgeKey = (a, b) => {
    const from = a.key < b.key ? a : b, to = a.key < b.key ? b : a;
    return from.key * 9 + (to.i - from.i + 1) * 3 + (to.j - from.j + 1);
  };

  // Where the bed's edge crosses the grid edge a -> b (a inside, b outside): bisected on the distance itself, which is not
  // linear along the edge where a second track's bed comes close.
  function edgeVertex(a, b) {
    const key = edgeKey(a, b);
    if (edgeIds.has(key)) return edgeIds.get(key);
    let lo = 0, hi = 1;
    for (let step = 0; step < EDGE_BISECTIONS; step++) {
      const mid = (lo + hi) / 2;
      if (insideAt(a.x + (b.x - a.x) * mid, a.z + (b.z - a.z) * mid) >= 0) lo = mid;
      else hi = mid;
    }
    return vertex(edgeIds, key, a.x + (b.x - a.x) * lo, a.z + (b.z - a.z) * lo);
  }

  // One edge a -> b of a terrain triangle, clipped to the bed: a if it is inside, then the crossing if the edge leaves or enters it.
  function clipEdge(a, b, ring) {
    if (a.inside >= 0) ring.push(cornerVertex(a));
    if ((a.inside >= 0) !== (b.inside >= 0)) ring.push(a.inside >= 0 ? edgeVertex(a, b) : edgeVertex(b, a));
  }

  // The clipped triangle's ring as a fan of triangles.
  function fan(ring) {
    for (let k = 2; k < ring.length; k++) {
      if (ring[0] === ring[k - 1] || ring[k - 1] === ring[k] || ring[0] === ring[k]) continue;
      indices.add(ring[0]);
      indices.add(ring[k - 1]);
      indices.add(ring[k]);
    }
  }

  // One cell's two terrain triangles (the split of zuerich-terrain.js: (a, b, d) and (b, c, d)), each clipped to the bed: the corners
  // inside it and the crossings on its edges, in order. An edge's crossing is ten distance tests, and in a dense yard each of those
  // reads every segment of its cell, so the work is reported after each edge. The triangle and its ring are reused (no garbage per cell).
  const tri = [null, null, null];
  const ring = [];
  for (const key of yield* bedCellSteps(tracks, origin, TRACK.bedHalf)) {
    const i = bedCellI(key), j = bedCellJ(key);
    if (box && !cellInBox(origin, i, j, box)) continue;
    segments.tested = 0;
    const a = corner(i, j), b = corner(i, j + 1), c = corner(i + 1, j + 1), d = corner(i + 1, j);
    // in a dense yard one cell's distance tests (4 corners, up to 6 bisected edges) fill several steps: reported after the corners
    // and after each edge of the two triangles
    if (spendPair('cell', 1, 'segment', takeTested(segments))) yield;
    if (Math.max(a.inside, b.inside, c.inside, d.inside) < 0) continue;
    for (let t = 0; t < 2; t++) {
      tri[0] = t === 0 ? a : b;
      tri[1] = t === 0 ? b : c;
      tri[2] = d;
      ring.length = 0;
      for (let k = 0; k < 3; k++) {
        clipEdge(tri[k], tri[(k + 1) % 3], ring);
        if (spend('segment', takeTested(segments))) yield;
      }
      fan(ring);
    }
  }
  return { positions: new Float32Array(positions.done()), indices: indices.done() };
}

// The stretches of a track that are off the terrain, with one sample of ground on either side: runs of { pts, ys }.
function raisedRuns(track) {
  const runs = [];
  const arcs = arcLengths(track.pts);
  for (let i = 0; i < track.pts.length; i++) {
    if (!track.raised[i] || track.hidden[i]) continue;
    let end = i;
    while (end + 1 < track.pts.length && track.raised[end + 1] && !track.hidden[end + 1]) end++;
    const from = Math.max(0, i - 1), to = Math.min(track.pts.length - 1, end + 1);
    if (to > from) runs.push({ pts: track.pts.slice(from, to + 1), ys: track.ys.slice(from, to + 1), at: arcs[from] });
    i = end;
  }
  return runs;
}

/**
 * The slab under every raised stretch (a span over water, a rail bridge, the run onto one): a box as wide as the bed and
 * TRACK.slab thick, its top just under the seat. { positions, indices } as plain arrays.
 */
export function deckSlabs(tracks, out = { positions: [], indices: [] }) {
  const half = TRACK.bedHalf;
  for (const track of tracks) {
    for (const run of raisedRuns(track).map((r) => ownRun(track, r)).filter(Boolean)) {
      const row = (offset, drop) => offsetPolyline(run.pts, offset).map((p, i) => [p[0], run.ys[i] - drop, p[1]]);
      strip(row(-half, SLAB_SINK), row(half, SLAB_SINK), out);     // top
      strip(row(half, TRACK.slab), row(-half, TRACK.slab), out);   // underside
      strip(row(-half, TRACK.slab), row(-half, SLAB_SINK), out);   // the left face
      strip(row(half, SLAB_SINK), row(half, TRACK.slab), out);     // the right face
    }
  }
  return out;
}

// A chunk cell (i, j) as one number for the maps, and as the `i,j` name the chunks carry (#1551: a name per sleeper or triangle was garbage).
const chunkKey = (i, j) => (i + CELL_OFFSET) * CELL_ROW + (j + CELL_OFFSET);

// #1551 Task 20b: sleepers or triangles handled between two checks of the step budget
const CHUNK = 512;

/**
 * The sleepers sorted into square cells `size` wide: [{ cell, spots, centre: [x, y, z], radius }], centre and radius the sphere that
 * holds every sleeper of the chunk, for the renderer's culling and for chunkInReach.
 */
export const chunkSpots = (spots, size = TRACK.chunk) => finishSteps(chunkSpotSteps(spots, size));

/** chunkSpots as a generator: it yields once a step is full (zuerich-step-work.js, each sleeper counted when sorted and when measured). */
export function* chunkSpotSteps(spots, size = TRACK.chunk) {
  const cells = new Map();
  for (let start = 0; start < spots.length; start += CHUNK) {
    const end = Math.min(spots.length, start + CHUNK);
    for (let k = start; k < end; k++) {
      const spot = spots[k];
      const i = Math.floor(spot.x / size), j = Math.floor(spot.z / size);
      const key = chunkKey(i, j);
      let cell = cells.get(key);
      if (!cell) cells.set(key, cell = { cell: `${i},${j}`, spots: [] });
      cell.spots.push(spot);
    }
    if (spend('sleeper', end - start)) yield;
  }
  const chunks = [];
  for (const { cell, spots: inCell } of cells.values()) {
    const mid = (pick) => (Math.min(...inCell.map(pick)) + Math.max(...inCell.map(pick))) / 2;
    const centre = [mid((spot) => spot.x), mid((spot) => spot.y), mid((spot) => spot.z)];
    const far = Math.max(...inCell.map((spot) => Math.hypot(spot.x - centre[0], spot.y - centre[1], spot.z - centre[2])));
    chunks.push({ cell, spots: inCell, centre, radius: far + TRACK.sleeper.length / 2 });
    if (spend('sleeper', inCell.length)) yield;
  }
  return chunks;
}

/**
 * #1784: the share of a sleeper's or rail's side faces drawn at `distance` metres from the eye: 1 up to TRACK.sideFadeFrom, 0 from
 * TRACK.detailReach, smoothstep between. A chunk turns to its far version (no sides) only once all of it lies past detailReach, so
 * the swap changes nothing on screen. Seen from the air, many sub-pixel sides darken a track as a whole: when a chunk swapped
 * outright, the tracks ahead of a flying camera darkened 100 m at a time. The shader (zuerich-rail-mesh.js) mirrors this.
 */
export function sideShare(distance) {
  const t = Math.min(1, Math.max(0, (distance - TRACK.sideFadeFrom) / (TRACK.detailReach - TRACK.sideFadeFrom)));
  return 1 - t * t * (3 - 2 * t);
}

/** Is any of the chunk within `reach` metres of the eye [x, y, z]? */
export function chunkInReach(chunk, eye, reach = TRACK.sleeperReach) {
  return Math.hypot(chunk.centre[0] - eye[0], chunk.centre[1] - eye[1], chunk.centre[2] - eye[2]) - chunk.radius <= reach;
}

/**
 * A surface { positions, indices } cut into one surface { cell, positions, indices } per square cell `size` wide, each triangle
 * in the cell its centre lies in, each chunk with its own vertices. The triangles are the same; the renderer can skip the chunks out of view.
 */
export const chunkSurface = (surface, size = TRACK.chunk) => finishSteps(chunkSurfaceSteps(surface, size));

/**
 * chunkSurface as a generator: it yields once a step is full (zuerich-step-work.js, CHUNK triangles at a time). `surface` may also
 * be a list of surfaces: they are chunked as the one surface they make end to end.
 */
export function* chunkSurfaceSteps(surface, size = TRACK.chunk) {
  const cells = new Map();
  let base = 0;
  for (const { positions, indices } of Array.isArray(surface) ? surface : [surface]) {
    for (let start = 0; start < indices.length; start += 3 * CHUNK) {
      const end = Math.min(indices.length, start + 3 * CHUNK);
      for (let t = start; t < end; t += 3) {
        const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
        const i = Math.floor((positions[a] + positions[b] + positions[c]) / 3 / size);
        const j = Math.floor((positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3 / size);
        const key = chunkKey(i, j);
        let cell = cells.get(key);
        if (!cell) cells.set(key, cell = { cell: `${i},${j}`, positions: growingArray(Float64Array, 768), indices: growingArray(Uint32Array, 768), local: new Map() });
        addChunkVertex(cell, base, indices[t], positions);
        addChunkVertex(cell, base, indices[t + 1], positions);
        addChunkVertex(cell, base, indices[t + 2], positions);
      }
      if (spend('triangle', (end - start) / 3)) yield;
    }
    base += positions.length / 3;
  }
  return [...cells.values()].map(({ cell, positions: own, indices: triangles }) => ({ cell, positions: own.done(), indices: triangles.done() }));
}

// A vertex of the surface (`index`, in the surface that starts at `base`) in the chunk: copied the first time, then shared.
function addChunkVertex(cell, base, index, positions) {
  let local = cell.local.get(base + index);
  if (local === undefined) {
    local = cell.positions.length / 3;
    cell.local.set(base + index, local);
    cell.positions.add(positions[index * 3]);
    cell.positions.add(positions[index * 3 + 1]);
    cell.positions.add(positions[index * 3 + 2]);
  }
  cell.indices.add(local);
}
