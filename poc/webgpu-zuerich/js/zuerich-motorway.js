// PoC Zürich (#2809): what makes a motorway look like one, planned from the lane network alone (data/lanes.json through
// zuerich-lanes.js) -- the white lines, the hatched gore of an exit or entry, and the steel guard rails. Nothing here knows a
// place: every line follows a lane's edge, every rail the paved edge of its carriageway, and where the data moves (#2808: the
// carriageways' positions, widths and lanes) the plan moves with it. Pure: no three.js, no DOM (zuerich-motorway-mesh.js draws it).
//
// A carriageway is the lanes of one direction of one edge of the bake's class 0 (motorway, trunk and their links). Its lane
// boundaries are the lines: the outer two solid (Randlinie), the inner ones dashed (Leitlinie). At a node the boundaries are
// joined to the carriageway that continues it (the straightest successor with the most lanes), so no line breaks where the lane
// network has a junction. A ramp is whatever else joins or leaves there.
//
// Sources of the dimensions (the README's "Motorway look" section has the links and what could not be verified):
// - SSV Art. 73 and 76: Leitlinien are interrupted, Randlinien continuous, both white.
// - Leitlinie on motorways 6 m stroke / 12 m gap, 15 cm wide: the issue's brief; VSS SN 640 854a, which sets it, is not freely
//   readable (Austria's Bodenmarkierungsverordnung gives the same 6 m / 12 m / 15 cm for its motorways).
// - Randlinie wider than the Leitlinie: ASTRA 15002 (6.2.1) asks for the Leitlinie's width only where a hard shoulder is opened
//   to traffic, so the ordinary one is wider; 20 cm is assumed.
// - Wide short-dashed line along entry and exit lanes and the hatched gore (Sperrfläche): the forms are the brief's and ASTRA
//   15002's figures 6.3 and 6.4; their 30 cm, 3 m / 3 m and the bars' size are assumed.
// - Guard rail: profile A, top edge 750 mm, posts 2.00 m or 4.00 m apart (ASTRA 11005 as quoted by the Tiefbauamt Thurgau's
//   sheets 281.211 and its checklist).
import { spend } from './zuerich-step-work.js';
import { LEVEL, CLASS } from './zuerich-lanes.js';
import { laneWidth, laneOffset, offsetPolyline, trimPolyline, nearestOnPolyline, withTable, pointAtLength, wrap } from './zuerich-lane-geom.js';
import { SMOOTH, rounded, offsetVarying, connector, uniform, spread, smoothstep, startHeading, endHeading } from './zuerich-smooth-line.js';

export const LINE = Object.freeze({ EDGE: 'edge', LANE: 'lane', RAMP: 'ramp', GORE: 'gore' });

/** m: the painted lines. `dash` 0 is a solid line; `step` is the longest piece between two points of a planned line. */
export const MARKING = Object.freeze({
  lane: Object.freeze({ width: 0.15, dash: 6, gap: 12 }),
  edge: Object.freeze({ width: 0.2, dash: 0, gap: 0 }),
  ramp: Object.freeze({ width: 0.3, dash: 3, gap: 3 }),
  gore: Object.freeze({ width: 0.5, dash: 0, gap: 0, period: 3, lean: 1, minGap: 1, maxGap: 9, reach: 90 }),
  step: 2,
  rampLane: 300,     // m of an entry or exit lane that carry the wide dashed line
  taper: 30,         // a line that must step aside at a node does so over this many times the step, in an S ...
  taperMax: 80       // ... but over no more than this, m
});

/** m: the guard rails. */
export const RAIL = Object.freeze({
  height: 0.75,      // top edge over the road
  beam: 0.31,        // the W beam's height
  depth: 0.08,       // how far its two waves stand out towards the traffic
  post: 4,           // post spacing drawn (profile A stands on posts 2 m or 4 m apart)
  step: 2,           // a rail is planned, tested and collided with in pieces this long
  inset: 0.3,        // inside the paved edge
  // The paved strips beside the lanes of a carriageway whose width in the lane network is its lanes' alone (#2808: the tiles'
  // roads are then drawn with `cw`, pipeline/carriageways.py LEFT and RIGHT): the margin at the median and the hard shoulder.
  inner: 0.25,
  shoulder: 2.5,
  clear: 0.6,        // at least this far outside the outermost lane's edge
  laneClear: 0.3,    // never closer than this to the edge of any lane or junction movement
  goreClear: 1.5,    // nor this close beside another carriageway of the same direction (the wedge of a gore stays open)
  endClear: 2,       // taken off a rail's end where it stops for a lane or a ramp
  minRun: 8          // shorter pieces are left out
});

const SAME_WAY = Math.PI / 3;      // two carriageways within this heading run the same way (a ramp), else against each other
const END_SLACK = 0.5;             // m: a point that projects onto the very end of a line lies beyond it, not beside it
const THROUGH_TURN = 0.6;          // rad: a successor turning more than this is a ramp when a straighter one exists
const JUNCTION_CELL = 100;         // m: the grid of the junctions whose movements a rail must stay clear of
const SIDE_PROBE = 25;             // m along a ramp where its side of the carriageway is read
const TAPER_FROM = 1e-3;           // m: a smaller step between two carriageways is none
const TAPER_HOPS = 8;              // carriageways a taper is followed through at most (short ones between two nodes)
const NODE_ROOM = 0.4;             // the share of a carriageway's length a node's rounding may take from it
const STRIP_UNDER = 0.6;           // m: how far a strip of taper asphalt reaches under the drawn road
const STRIP_FROM = 0.01;           // m: asphalt is added where the edge stands at least this far outside the drawn road's

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const inBox = (box, x, z) => x >= box.x0 && x < box.x1 && z >= box.z0 && z < box.z1;

/**
 * The painted share (0..1) of a line of `type` at arc length `s`, seen through a footprint `footprint` m long (0: the exact
 * pattern). The marking shader's twin: a footprint of many periods gives the pattern's mean, so far dashes fade into an even
 * grey line instead of flickering.
 */
export function dashCoverage(type, s, footprint = 0) {
  const { dash, gap } = MARKING[type];
  if (dash === 0) return 1;
  const period = dash + gap;
  const painted = (x) => Math.floor(x / period) * dash + Math.min(x - Math.floor(x / period) * period, dash);
  if (footprint <= 0) return s - Math.floor(s / period) * period < dash ? 1 : 0;
  return (painted(s + footprint / 2) - painted(s - footprint / 2)) / footprint;
}

/** `pts` with a point at least every `step` m, each as [x, z, s] (s the arc length from `s0`). */
function resample(pts, step, s0 = 0) {
  const out = [];
  let run = s0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const seg = Math.hypot(bx - ax, bz - az);
    if (seg < 1e-9) continue;
    const parts = Math.max(1, Math.ceil(seg / step - 1e-9));
    for (let k = out.length === 0 ? 0 : 1; k <= parts; k++) out.push([ax + (bx - ax) * k / parts, az + (bz - az) * k / parts, run + seg * k / parts]);
    run += seg;
  }
  return out;
}

/** The part of `pts` between arc lengths `from` and `to`. */
function slice(pts, from, to) {
  const out = [];
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = dist(a, b);
    if (seg < 1e-9) continue;
    const lo = run;
    const hi = run + seg;
    run = hi;
    if (hi <= from || lo >= to) continue;
    const t0 = Math.max(0, (from - lo) / seg);
    const t1 = Math.min(1, (to - lo) / seg);
    if (out.length === 0) out.push([a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0]);
    out.push([a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]);
  }
  return out;
}

/** Whether (x, z) lies within `reach` of the polyline `pts`: nearestOnPolyline's question without its answer (no object, first hit ends it). */
function within(pts, x, z, reach) {
  const limit = reach * reach;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0];
    const az = pts[i - 1][1];
    const dx = pts[i][0] - ax;
    const dz = pts[i][1] - az;
    const seg2 = dx * dx + dz * dz;
    const t = seg2 > 1e-12 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / seg2)) : 0;
    const ex = x - (ax + dx * t);
    const ez = z - (az + dz * t);
    if (ex * ex + ez * ez < limit) return true;
  }
  return false;
}

const lengthOf = (pts) => pts.slice(1).reduce((sum, p, i) => sum + dist(p, pts[i]), 0);

/**
 * The motorway plan of a lane network (`parseLanes`): `plan()` the whole frame's, `inBox(box)` one tile's (each piece is
 * drawn by the tile holding its middle), both `{ lines, rails, gores }`:
 * - line `{ type (LINE.*), width, level, edge, s0, pts: [[x, z], ...] }` -- `s0` the arc length of the first point along the
 *   carriageway, the phase of the dashes (dashCoverage)
 * - rail `{ side: 'left' | 'right', level, edge, pts }` -- the beam's line, a point at least every RAIL.step
 * - gore `{ level, bars: [{ type: LINE.GORE, width, pts: [[x, z], [x, z]] }] }`
 * `laneAt(x, z, level, clear)` names the lane or junction movement of that level whose width plus `clear` holds the point
 * (the rails' rule and the test's), `foreignLaneAt(x, z, level, edge)` a lane of another edge the point lies in.
 * `tapers(box)` gives the strips of asphalt under the tapers: `{ level, edge, inner, outer }`, two lines with as many points.
 * `light` (the light profile) leaves the gores' hatching out. A tile build steps through `meeting(box)`, `pieces(c, box)` and
 * `rails(box)` instead of `inBox`: a carriageway's plan is made on first use and kept.
 */
export function createMotorway(net, { light = false } = {}) {
  const carriageways = [];
  const byKey = new Map();
  const keyOf = (edge, forward) => edge * 2 + (forward ? 1 : 0);
  const widths = new Map();

  // The width of the lanes of `lane`'s direction of its edge.
  function laneWidthOf(lane) {
    const key = keyOf(lane.edge, lane.forward);
    if (!widths.has(key)) {
      const all = net.lanesOfEdge(lane.edge).map((id) => net.lane(id));
      const mine = all.filter((other) => other.forward === lane.forward).length;
      widths.set(key, laneWidth(net.edge(lane.edge).w, mine, all.length - mine));
    }
    return widths.get(key);
  }

  for (let edgeId = 0; edgeId < net.edgeCount; edgeId++) {
    const edge = net.edge(edgeId);
    if (edge.cls !== CLASS.MOTORWAY) continue;
    const all = net.lanesOfEdge(edgeId).map((id) => net.lane(id));
    for (const forward of [true, false]) {
      const lanes = all.filter((lane) => lane.forward === forward).sort((a, b) => a.index - b.index);
      if (lanes.length === 0) continue;
      const lw = laneWidthOf(lanes[0]);
      const twoWay = all.length > lanes.length;
      const [nThis, nOther] = forward ? [edge.nF, edge.nB] : [edge.nB, edge.nF];
      // the lanes' edges as offsets from the centre line (zuerich-lanes.js lays the lanes' rails the same way)
      const offs = lanes.map((lane) => laneOffset(lane.index, nThis, nOther, edge.w) - lw / 2);
      offs.push(offs[offs.length - 1] + lw);
      const centre = forward ? edge.pts : edge.pts.slice().reverse();
      const spare = (edge.w - lanes.length * lw) / 2;
      const margins = spare > 0.05 || twoWay ? { left: Math.max(0, spare), right: Math.max(0, spare) } : { left: RAIL.inner, right: RAIL.shoulder };
      // The centre line cut at the junctions as the lanes are (`trimmed`, `length` m): `sigma0` is where it starts along the
      // whole centre line, `full` that line's length. A corner is rounded no further off than `dev`: the narrower margin, so a
      // rounded edge line stays on the asphalt.
      const full = lengthOf(centre);
      const [trimStart, trimEnd] = forward ? edge.trim : [edge.trim[1], edge.trim[0]];
      const sigma0 = full - trimStart - trimEnd < 0.2 ? Math.max(0, full / 2 - 0.1) : trimStart;
      const trimmed = trimPolyline(centre, trimStart, trimEnd);
      const dev = Math.min(SMOOTH.dev, Math.max(0.15, Math.min(margins.left, margins.right) - 0.1));
      const carriageway = {
        index: carriageways.length, edge: edgeId, forward, level: edge.level, w: edge.w, n: lanes.length, twoWay,
        lw, lanes, offs, margins, dev, trimmed, full, sigma0, length: lengthOf(trimmed), startTh: startHeading(trimmed), endTh: endHeading(trimmed),
        // the lanes' edges as the lanes have them: bounds[k] left of lane k, bounds[n] right of the last
        bounds: offs.map((offset) => offsetPolyline(trimmed, offset)),
        centre, succ: new Set(), pred: new Set(), through: null, from: null, built: null, strands: new Map()
      };
      byKey.set(keyOf(edgeId, forward), carriageway);
      carriageways.push(carriageway);
    }
  }

  for (const c of carriageways) {
    for (const lane of c.lanes) {
      for (const movementId of net.nextMovements(lane.id)) {
        const to = net.lane(net.movement(movementId).to);
        const d = byKey.get(keyOf(to.edge, to.forward));
        if (!d || d === c) continue;
        c.succ.add(d);
        d.pred.add(c);
      }
    }
  }
  // The carriageway that continues `c` among `candidates`: the one with the most lanes of those not turning away, then the straightest.
  const mainOf = (candidates, turnOf) => {
    const list = [...candidates];
    if (list.length === 0) return null;
    const straight = list.filter((d) => turnOf(d) <= THROUGH_TURN);
    const pool = straight.length > 0 ? straight : list;
    return pool.reduce((best, d) => (d.n > best.n || (d.n === best.n && turnOf(d) < turnOf(best)) ? d : best));
  };
  for (const c of carriageways) {
    const next = mainOf(c.succ, (d) => Math.abs(wrap(d.startTh - c.endTh)));
    if (next && mainOf(next.pred, (p) => Math.abs(wrap(next.startTh - p.endTh))) === c) {
      c.through = next;
      next.from = c;
    }
  }

  const tables = new WeakMap();
  const tableOf = (pts) => {
    if (!tables.has(pts)) tables.set(pts, withTable(pts));
    return tables.get(pts);
  };
  const pointAlong = (pts, s) => {
    const p = pointAtLength(tableOf(pts), s);
    return [p.x, p.z];
  };
  // 'right' or 'left': on which side of the travel direction `th` at `origin` the point lies.
  const sideOf = (origin, th, point) => ((point[0] - origin[0]) * -Math.sin(th) + (point[1] - origin[1]) * Math.cos(th) >= 0 ? 'right' : 'left');
  const middleOf = (c, s) => pointAlong(c.bounds[0], s).map((v, k) => (v + pointAlong(c.bounds[c.n], s)[k]) / 2);

  /** The ramps at the end of `c` ({ ramp, side }): what leaves it there, and what joins the carriageway that continues it. */
  function rampsAtEnd(c) {
    if (c.endRamps) return c.endRamps;
    const node = middleOf(c, c.length);
    const out = [];
    for (const d of c.succ) if (d !== c.through) out.push({ ramp: d, side: sideOf(node, c.endTh, middleOf(d, Math.min(SIDE_PROBE, d.length))), leaves: true });
    for (const p of c.through?.pred ?? []) if (p !== c) out.push({ ramp: p, side: sideOf(node, c.endTh, middleOf(p, Math.max(0, p.length - SIDE_PROBE))), leaves: false });
    c.endRamps = out;
    return out;
  }

  // ---- the lanes and movements a rail or an edge line must stay off

  const movementCells = new Map();
  let movementsIndexed = false;
  function indexMovements() {
    movementsIndexed = true;
    for (let index = 0; index < net.junctionCount; index++) {
      const junction = net.junction(index);
      const key = `${Math.floor(junction.x / JUNCTION_CELL)},${Math.floor(junction.z / JUNCTION_CELL)}`;
      if (!movementCells.has(key)) movementCells.set(key, []);
      movementCells.get(key).push({ index, curves: null });
    }
  }
  function curvesOf(entry) {
    entry.curves ??= net.junction(entry.index).movements.map((id) => {
      const from = net.lane(net.movement(id).from);
      const pts = net.curve(id).pts;
      const xs = pts.map((p) => p[0]);
      const zs = pts.map((p) => p[1]);
      return { id, pts, level: from.level, half: laneWidthOf(from) / 2, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
    });
    return entry.curves;
  }
  function movementAt(x, z, level, clear) {
    if (!movementsIndexed) indexMovements();
    const ci = Math.floor(x / JUNCTION_CELL);
    const cj = Math.floor(z / JUNCTION_CELL);
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (const entry of movementCells.get(`${i},${j}`) ?? []) {
          for (const curve of curvesOf(entry)) {
            const reach = curve.half + clear;
            if (curve.level !== level || x < curve.x0 - reach || x > curve.x1 + reach || z < curve.z0 - reach || z > curve.z1 + reach) continue;
            if (nearestOnPolyline(curve.pts, x, z).d < reach) return curve.id;
          }
        }
      }
    }
    return null;
  }
  // The movement curves of `level` whose boxes come within `reach` of `box`.
  function movementsIn(box, level, reach) {
    if (!movementsIndexed) indexMovements();
    const found = [];
    for (let i = Math.floor((box.x0 - reach) / JUNCTION_CELL) - 1; i <= Math.floor((box.x1 + reach) / JUNCTION_CELL) + 1; i++) {
      for (let j = Math.floor((box.z0 - reach) / JUNCTION_CELL) - 1; j <= Math.floor((box.z1 + reach) / JUNCTION_CELL) + 1; j++) {
        for (const entry of movementCells.get(`${i},${j}`) ?? []) {
          for (const curve of curvesOf(entry)) {
            if (curve.level === level && curve.x0 - reach <= box.x1 && curve.x1 + reach >= box.x0 && curve.z0 - reach <= box.z1 && curve.z1 + reach >= box.z0) found.push(curve);
          }
        }
      }
    }
    return found;
  }
  const LANE_REACH = 4;   // m: half the widest lane plus the widest clearance asked
  function laneAt(x, z, level, clear = RAIL.laneClear) {
    for (const hit of net.lanesNear(x, z, LANE_REACH, level)) {
      if (hit.d < laneWidthOf(net.lane(hit.lane)) / 2 + clear) return `lane ${hit.lane}`;
    }
    const movement = movementAt(x, z, level, clear);
    return movement === null ? null : `movement ${movement}`;
  }
  /** A lane of another edge that (x, z) lies in, beside it (not beyond its end); null if none. */
  function foreignLaneAt(x, z, level, edge) {
    for (const hit of net.lanesNear(x, z, LANE_REACH, level)) {
      const lane = net.lane(hit.lane);
      if (lane.edge === edge || hit.s < END_SLACK || hit.s > lane.length - END_SLACK) continue;
      if (hit.d < laneWidthOf(lane) / 2 - 0.1) return hit.lane;
    }
    return null;
  }
  // Whether a rail point of `c` running along `th` stands on the paved width of another motorway carriageway, or in the wedge beside
  // one that runs the same way (a ramp leaving or joining): the mouth of a ramp stays open, and so does an overlapping median.
  function onOtherPavement(scope, x, z, th, side, own) {
    for (const other of scope.edges) {
      const reach = other.w / 2 + other.widest + RAIL.goreClear;
      if (own.has(other.id) || offBox(other.box, x, z, reach) || !within(other.pts, x, z, reach)) continue;
      const hit = nearestOnPolyline(other.pts, x, z);
      if (hit.s < END_SLACK || hit.s > other.table.length - END_SLACK) continue;
      if (hit.d < other.w / 2 - 0.05) return true;
      const at = pointAtLength(other.table, hit.s);
      const otherTh = other.forward ? at.th : at.th + Math.PI;
      const paved = other.w / 2 + other.beside[sideOf([at.x, at.z], otherTh, [x, z])];
      if (hit.d < paved - 0.05) return true;
      // the wedge: the other carriageway runs the same way and lies on the rail's own side (the rail would stand between the two)
      if (hit.d < paved + RAIL.goreClear && Math.abs(wrap(otherTh - th)) < SAME_WAY && sideOf([x, z], th, [at.x, at.z]) !== side) return true;
    }
    return false;
  }

  // ---- the same questions asked a thousand times along one carriageway: against the lanes and edges that come near it at all

  const NEAR_STEP = 24;    // m between the stations the neighbourhood is gathered at
  const NEAR_REACH = 34;   // m round a station
  const boxOf = (pts) => pts.reduce((box, [x, z]) => ({ x0: Math.min(box.x0, x), x1: Math.max(box.x1, x), z0: Math.min(box.z0, z), z1: Math.max(box.z1, z) }),
    { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
  const offBox = (box, x, z, reach) => x < box.x0 - reach || x > box.x1 + reach || z < box.z0 - reach || z > box.z1 + reach;
  // A motorway edge as the pavement a rail may not stand on: its width round its line, and what is paved beside that
  // (`beside` by the side of its travel direction: nothing where the width holds the margins, as on a two-way edge).
  function pavementOf(id, edge) {
    const forward = byKey.has(keyOf(id, true));
    const one = byKey.get(keyOf(id, forward));
    const margins = one.margins;
    const beside = !one.twoWay && (one.w - one.n * one.lw) / 2 <= 0.05 ? margins : { left: 0, right: 0 };
    return { id, level: edge.level, w: edge.w, pts: edge.pts, table: withTable(edge.pts), box: boxOf(edge.pts), forward, beside, widest: Math.max(beside.left, beside.right) };
  }
  function neighbourhood(c) {
    if (c.near) return c.near;
    const ids = new Set([c.edge]);
    // the carriageway itself and the first stretch of what follows it (a node's lines and rails reach on to the next one's start)
    const stations = [...resample(c.centre, NEAR_STEP), ...[...c.succ].flatMap((d) => resample(slice(d.centre, 0, 3 * NEAR_STEP), NEAR_STEP))];
    for (const [x, z] of stations) for (const id of net.edgesNear(x, z, NEAR_REACH)) ids.add(id);
    const lanes = [];
    const edges = [];
    for (const id of ids) {
      const edge = net.edge(id);
      for (const laneId of net.lanesOfEdge(id)) {
        const lane = net.lane(laneId);
        const pts = net.rail(laneId).pts;
        lanes.push({ id: laneId, edge: id, level: lane.level, half: laneWidthOf(lane) / 2, length: lane.length, pts, box: boxOf(pts) });
      }
      if (edge.cls === CLASS.MOTORWAY) edges.push(pavementOf(id, edge));
    }
    c.near = { lanes, edges };
    return c.near;
  }
  const SCOPE = 24;        // points of a line tested against one scope
  const SCOPE_REACH = 10;  // m: the widest pavement half and clearance a test asks round a point
  // What can matter to the points `pts` of a line of `c`: the lanes, motorway edges and movement curves of its level near them.
  function scopeOf(c, pts) {
    const box = boxOf(pts);
    const near = neighbourhood(c);
    const meetsScope = (other) => other.level === c.level && other.box.x0 - SCOPE_REACH <= box.x1 && other.box.x1 + SCOPE_REACH >= box.x0
      && other.box.z0 - SCOPE_REACH <= box.z1 && other.box.z1 + SCOPE_REACH >= box.z0;
    return { lanes: near.lanes.filter(meetsScope), edges: near.edges.filter(meetsScope), curves: movementsIn(box, c.level, SCOPE_REACH) };
  }
  // `test(scope, point, index)` for every point of `pts`, the scope renewed every SCOPE points.
  function* mapScoped(c, pts, test) {
    const out = [];
    for (let start = 0; start < pts.length; start += SCOPE) {
      const chunk = pts.slice(start, start + SCOPE);
      const scope = scopeOf(c, chunk);
      if (spend('scope', 4)) yield;
      for (let i = 0; i < chunk.length; i++) out.push(test(scope, chunk[i], start + i));
      if (spend('scope', 1)) yield;
    }
    return out;
  }
  // laneAt, within a scope
  function laneIn(scope, x, z, clear = RAIL.laneClear) {
    for (const lane of scope.lanes) {
      if (offBox(lane.box, x, z, lane.half + clear)) continue;
      if (within(lane.pts, x, z, lane.half + clear)) return `lane ${lane.id}`;
    }
    for (const curve of scope.curves) {
      const reach = curve.half + clear;
      if (x < curve.x0 - reach || x > curve.x1 + reach || z < curve.z0 - reach || z > curve.z1 + reach) continue;
      if (within(curve.pts, x, z, reach)) return `movement ${curve.id}`;
    }
    return null;
  }
  // foreignLaneAt, within a scope
  function foreignLaneIn(scope, c, x, z) {
    for (const lane of scope.lanes) {
      if (lane.edge === c.edge || offBox(lane.box, x, z, lane.half) || !within(lane.pts, x, z, lane.half)) continue;
      const hit = nearestOnPolyline(lane.pts, x, z);
      if (hit.d < lane.half - 0.1 && hit.s >= END_SLACK && hit.s <= lane.length - END_SLACK) return lane.id;
    }
    return null;
  }

  // ---- one carriageway's pieces

  // ---- strands: the lines that run along a carriageway and on into the next one

  // A strand is a line beside a carriageway's centre: a lane's edge (its key the boundary's number), a rail or the edge of the
  // asphalt (`rail:left`, `paved:right`, ...). Each kind says how far right of the centre it lies (`offset`), which strand
  // continues it (`next`) and which it continues (`prev`), and on which side of the lanes it lies (`side`; null between lanes).
  const sideOfBound = (c, k) => (k === 0 ? 'left' : k === c.n ? 'right' : null);
  const pairOf = (c, d, k) => pairsTo(c, d).find(([kc]) => kc === k)?.[1] ?? null;
  const pairBack = (c, d, kd) => pairsTo(c, d).find(([, k]) => k === kd)?.[0] ?? null;
  const strandOf = (c, key) => (c === null || key === null ? null : { c, key });
  // Whether a ramp leaves or joins at the end of `c` on `side`: the lanes' edge then does not run on into the next carriageway's
  // (the lane more or less is the ramp's; the wide dashed line crosses its mouth).
  const rampBeside = (c, side) => side !== null && rampsAtEnd(c).some((entry) => entry.side === side);
  const lineStrand = {
    offset: (c, k) => c.offs[k],
    side: sideOfBound,
    next: (c, k) => (c.through && !rampBeside(c, sideOfBound(c, k)) ? strandOf(c.through, pairOf(c, c.through, k)) : null),
    prev: (c, k) => (c.from && !rampBeside(c.from, sideOfBound(c, k)) ? strandOf(c.from, pairBack(c.from, c, k)) : null)
  };
  const sideKey = (key) => key.slice(key.indexOf(':') + 1);
  const edgeOffset = (c, side, beside) => (side === 'right' ? c.offs[c.n] + beside : c.offs[0] - beside);
  // the asphalt's edge follows the carriageway that continues this one, on the ground (a deck and a tube have their own width)
  const pavedMate = (c, d, side) => (d && !c.twoWay && !d.twoWay && c.level === LEVEL.GROUND && d.level === LEVEL.GROUND && !rampBeside(c, side) ? d : null);
  const pavedStrand = {
    offset: (c, key) => edgeOffset(c, sideKey(key), c.margins[sideKey(key)]),
    side: (c, key) => sideKey(key),
    next: (c, key) => strandOf(pavedMate(c, c.through, sideKey(key)), key),
    prev: (c, key) => strandOf(c.from && pavedMate(c.from, c, sideKey(key)) ? c.from : null, key)
  };
  const hasRail = (c, side) => c.level === LEVEL.GROUND && !(side === 'left' && c.twoWay);
  // a rail keeps its place on the asphalt: it steps aside where the asphalt's edge does (a rail that swings out along a ramp
  // is joined to the ramp's by a curve, railJobs)
  const railStrand = {
    offset: (c, key) => edgeOffset(c, sideKey(key), Math.max(RAIL.clear, c.margins[sideKey(key)] - RAIL.inset)),
    side: (c, key) => sideKey(key),
    next: (c, key) => pavedStrand.next(c, key),
    prev: (c, key) => pavedStrand.prev(c, key)
  };
  const kindOf = (key) => (typeof key === 'number' ? lineStrand : key.startsWith('rail') ? railStrand : pavedStrand);
  const same = (strand, c, key) => Boolean(strand) && strand.c === c && strand.key === key;

  // One step aside at a node, `at` m along the strand's carriageway (its reference line's arc length; negative: before its
  // start), by `delta` m to the right. The strand takes it in an S, MARKING.taper times as long as the step: an edge of the
  // lanes, a rail and the asphalt's edge on the narrower side of the node only (they never stand inside a lane that way), a line
  // between two lanes half before and half after the node. `ahead`: the node lies ahead of the carriageway.
  function taperTerm(at, delta, side, ahead) {
    const length = Math.min(Math.abs(delta) * MARKING.taper, MARKING.taperMax);
    const outwards = side === 'left' ? delta < 0 : delta > 0;
    const from = side === null ? -length / 2 : outwards ? -length : 0;
    return { at: at + from, length, delta, ahead };
  }
  // The steps of the nodes round a strand: followed through the carriageways before and after it for as far as a taper reaches.
  function taperTerms(c, key) {
    const kind = kindOf(key);
    const terms = [];
    const end = c.full - c.sigma0;
    let [cur, k, at] = [c, key, end];
    for (let hop = 0; hop < TAPER_HOPS && at - end <= MARKING.taperMax; hop++) {
      const next = kind.next(cur, k);
      if (!next || !same(kind.prev(next.c, next.key), cur, k)) break;
      const delta = kind.offset(next.c, next.key) - kind.offset(cur, k);
      if (Math.abs(delta) > TAPER_FROM) terms.push(taperTerm(at, delta, kind.side(cur, k), true));
      [cur, k, at] = [next.c, next.key, at + next.c.full];
    }
    [cur, k, at] = [c, key, -c.sigma0];
    for (let hop = 0; hop < TAPER_HOPS && -c.sigma0 - at <= MARKING.taperMax; hop++) {
      const prev = kind.prev(cur, k);
      if (!prev || !same(kind.next(prev.c, prev.key), cur, k)) break;
      const delta = kind.offset(cur, k) - kind.offset(prev.c, prev.key);
      if (Math.abs(delta) > TAPER_FROM) terms.push(taperTerm(at, delta, kind.side(cur, k), false));
      [cur, k, at] = [prev.c, prev.key, at - prev.c.full];
    }
    return terms;
  }
  // How far the steps of `terms` have moved a strand aside at arc length `s`.
  function asideAt(terms, s) {
    let sum = 0;
    for (const term of terms) {
      const share = smoothstep((s - term.at) / term.length);
      sum += term.ahead ? term.delta * share : -term.delta * (1 - share);
    }
    return sum;
  }

  // What the corner between `c` and the carriageway that continues it takes off the two (the lines of both stop that far from
  // the node and a curve joins them): nothing where the junction's trims leave room enough already.
  function nodeRoom(c, d) {
    const theta = Math.abs(wrap(d.startTh - c.endTh));
    if (theta < SMOOTH.straight) return [0, 0];
    const reach = Math.min(SMOOTH.cut, 2 * SMOOTH.dev / Math.sin(theta / 2));
    const before = Math.max(0, c.full - c.sigma0 - c.length);   // what the trims leave between the line's end and the node
    return [Math.max(0, Math.min(reach - before, NODE_ROOM * c.length)), Math.max(0, Math.min(reach - d.sigma0, NODE_ROOM * d.length))];
  }
  // The stretch of `c`'s reference line its strands are drawn along: [from, to].
  function spanOf(c) {
    c.span ??= [c.from ? nodeRoom(c.from, c)[1] : 0, c.length - (c.through ? nodeRoom(c, c.through)[0] : 0)];
    return c.span;
  }
  // The part of `line` ([[x, z, a], ...], `a` its arc length) between two arc lengths.
  function between(line, from, to) {
    const at = (a) => {
      let i = 1;
      while (i < line.length - 1 && line[i][2] < a) i += 1;
      const [p, q] = [line[i - 1], line[i]];
      const t = q[2] - p[2] > 1e-9 ? Math.min(1, Math.max(0, (a - p[2]) / (q[2] - p[2]))) : 0;
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, a];
    };
    // no piece shorter than SMOOTH.join: its direction would be noise, and the lines are moved aside along their normals
    const out = [at(from)];
    for (const point of line) if (point[2] > out[out.length - 1][2] + SMOOTH.join && point[2] < to - SMOOTH.join) out.push(point);
    if (to > from + 1e-3) out.push(at(to));
    return out;
  }
  /**
   * The strand `key` of `c` along the carriageway's span: `{ pts, base, aside, terms }` -- `base` the lanes' own line there
   * (the centre line moved aside, its corners rounded, a point every MARKING.step), `aside` how far a node's taper moves each
   * point of it to the right, `pts` the line that is drawn.
   */
  function strand(c, key) {
    if (!c.strands.has(key)) {
      const line = resample(rounded(offsetPolyline(c.trimmed, kindOf(key).offset(c, key)), { dev: c.dev }), MARKING.step);
      const scale = c.length / (line[line.length - 1][2] || 1);   // the strand's arc length against the centre line's
      const [from, to] = spanOf(c);
      const cut = between(line, from / scale, to / scale);
      const terms = taperTerms(c, key);
      const base = cut.map(([x, z]) => [x, z]);
      const aside = cut.map(([, , a]) => asideAt(terms, a * scale));
      c.strands.set(key, { pts: terms.length > 0 ? offsetVarying(base, aside) : base, base, aside, terms });
    }
    return c.strands.get(key);
  }
  // The curve that takes a strand on into the next one: from the end of `a` to the start of `b`.
  const linkOf = (a, b) => connector(a[a.length - 1], endHeading(a), b[0], startHeading(b), MARKING.step);

  const lineOf = (c, type, pts, s0) => ({ type, width: MARKING[type].width, level: c.level, edge: c.edge, s0, pts });

  // The boundaries of `c` and of the carriageway that continues it, paired: [[k, k'], ...]. A lane more or less is on the side
  // whose edges lie further apart.
  function pairsTo(c, d) {
    c.pairs ??= new Map();
    if (!c.pairs.has(d)) {
      const endOf = (k) => c.bounds[k][c.bounds[k].length - 1];
      const leftAligned = dist(endOf(0), d.bounds[0][0]) <= dist(endOf(c.n), d.bounds[d.n][0]);
      const shared = Math.min(c.n, d.n);
      const pairs = [];
      for (let k = 0; k < shared; k++) pairs.push(leftAligned ? [k, k] : [c.n - k, d.n - k]);
      pairs.push(leftAligned ? [c.n, d.n] : [0, 0]);
      c.pairs.set(d, pairs);
    }
    return c.pairs.get(d);
  }

  // The boundary of an entry or exit lane and the stretch that carries the wide dashed line: [{ k, from, to }].
  function rampLaneRanges(c, endRamps) {
    const ranges = [];
    const reach = Math.min(c.length, MARKING.rampLane);
    const leaving = endRamps.find((entry) => entry.leaves);
    if (leaving && c.through && c.n > c.through.n) {
      const extra = c.n - c.through.n;
      ranges.push({ k: leaving.side === 'right' ? c.n - extra : extra, from: c.length - reach, to: c.length });
    }
    const joining = c.from ? rampsAtEnd(c.from).find((entry) => !entry.leaves) : null;
    if (joining && c.n > c.from.n) {
      const extra = c.n - c.from.n;
      ranges.push({ k: joining.side === 'right' ? c.n - extra : extra, from: 0, to: reach });
    }
    return ranges;
  }

  function* linesOf(c, endRamps) {
    const lines = [];
    const ranges = rampLaneRanges(c, endRamps);
    const [start, end] = spanOf(c);
    for (let k = 0; k <= c.n; k++) {
      const type = k === 0 || k === c.n ? LINE.EDGE : LINE.LANE;
      const { pts } = strand(c, k);
      const piece = (from, to) => slice(pts, from - start, to >= end ? Infinity : to - start);
      const cuts = ranges.filter((range) => range.k === k && type === LINE.LANE).sort((a, b) => a.from - b.from);
      let at = start;
      for (const cut of cuts) {
        const from = Math.max(at, cut.from);
        const to = Math.min(end, cut.to);
        if (from > at + 1e-6) lines.push(lineOf(c, type, piece(at, from), at));
        if (to > from + 1e-6) lines.push(lineOf(c, LINE.RAMP, piece(from, to), from));
        at = Math.max(at, to);
      }
      if (end > at + 1e-6) lines.push(lineOf(c, type, piece(at, end), at));
      if (spend('scope', 3)) yield;
    }
    if (c.through) {
      const d = c.through;
      for (const [k, kd] of pairsTo(c, d)) {
        const side = sideOfBound(c, k);
        const crossed = side !== null && endRamps.some((entry) => entry.side === side);
        const type = side === null ? LINE.LANE : crossed ? LINE.RAMP : LINE.EDGE;
        lines.push(lineOf(c, type, linkOf(strand(c, k).pts, strand(d, kd).pts), end));
        if (spend('scope', 1)) yield;
      }
    }
    // a ramp's outer edge runs on into the edge of the carriageway it leaves or joins
    for (const { ramp, side, leaves } of endRamps) {
      const k = (carriageway) => (side === 'right' ? carriageway.n : 0);
      if (leaves) lines.push(lineOf(c, LINE.EDGE, linkOf(strand(c, k(c)).pts, strand(ramp, k(ramp)).pts), end));
      else lines.push(lineOf(ramp, LINE.EDGE, linkOf(strand(ramp, k(ramp)).pts, strand(c.through, k(c.through)).pts), ramp.length));
    }
    return lines.filter((line) => line.pts.length >= 2 && lengthOf(line.pts) > 1e-3);
  }

  // The rail line of one side of `c`: outside the outermost lane, on the paved edge.
  const railLine = (c, side) => strand(c, `rail:${side}`).pts;

  // The rail lines of `c` to test: [carriageway, side, points, the edges it belongs to].
  function railJobs(c, endRamps) {
    if (c.level !== LEVEL.GROUND) return [];
    const jobs = [];
    for (const side of ['left', 'right']) {
      if (!hasRail(c, side)) continue;
      // on to where the next rail starts: the carriageway that continues this one, or the ramp that leaves on this side
      const leaving = endRamps.find((entry) => entry.leaves && entry.side === side);
      const next = leaving?.ramp ?? c.through;
      const pts = railLine(c, side).slice();
      if (next && hasRail(next, side)) pts.push(...linkOf(pts, railLine(next, side)).slice(1));
      // a rail that swings out along a ramp passes the start of the carriageway that runs on: that one's edge is its own too
      jobs.push([c, side, pts, new Set([c.edge, ...(next ? [next.edge] : []), ...(c.through ? [c.through.edge] : [])])]);
    }
    // a ramp joining the next carriageway: its outer rail runs on into that one's
    for (const { ramp, side, leaves } of endRamps) {
      if (leaves || !hasRail(ramp, side) || !hasRail(c.through, side)) continue;
      jobs.push([ramp, side, linkOf(railLine(ramp, side), railLine(c.through, side)), new Set([ramp.edge, c.through.edge])]);
    }
    return jobs;
  }

  // ---- the asphalt under a taper

  // Where the asphalt's edge of `side` stands outside the drawn road's (a taper): strips `{ level, edge, inner, outer }`, two
  // lines with as many points, `inner` STRIP_UNDER under the drawn road, `outer` the edge. The tiles' roads are as wide as their
  // own lanes ask and step at the node; the strips lay asphalt under the lines and rails that taper there.
  function taperStrips(c) {
    const strips = [];
    if (c.twoWay || c.level !== LEVEL.GROUND) return strips;
    for (const side of ['left', 'right']) {
      const key = `paved:${side}`;
      const { pts, terms, base, aside } = strand(c, key);
      if (terms.length === 0) continue;
      const inwards = side === 'right' ? -1 : 1;
      const under = offsetVarying(base, base.map(() => inwards * STRIP_UNDER));
      const out = aside.map((value) => -inwards * value);
      let run = null;
      const close = () => {
        if (run && run.outer.length >= 2) strips.push({ level: c.level, edge: c.edge, inner: run.inner, outer: run.outer });
        run = null;
      };
      for (let i = 0; i < base.length; i++) {
        // a point belongs to a strip when the edge stands out there or at a neighbour (the strip ends on the drawn edge)
        const wide = [i - 1, i, i + 1].some((j) => j >= 0 && j < base.length && out[j] > STRIP_FROM);
        if (!wide) {
          close();
          continue;
        }
        run ??= { inner: [], outer: [] };
        run.inner.push(under[i]);
        run.outer.push(pts[i]);
      }
      close();
      // across the node: from this carriageway's edge to the next one's, reaching under both drawn roads
      const d = pavedMate(c, c.through, side);
      const step = d ? kindOf(key).offset(d, key) - kindOf(key).offset(c, key) : 0;
      const next = d ? strand(d, key) : null;
      // ... also where no step is taken at this node but the taper of another one is still under way
      const underWay = next !== null && (out[out.length - 1] > STRIP_FROM || -inwards * next.aside[0] > STRIP_FROM);
      if (Math.abs(step) > TAPER_FROM || underWay) {
        const outer = linkOf(pts, next.pts);
        const deep = inwards * (STRIP_UNDER + Math.abs(step));
        const deepLine = (line) => offsetVarying(line, line.map(() => deep));
        const inner = linkOf(deepLine(base.slice(-2)), deepLine(next.base.slice(0, 2)));
        const count = Math.max(outer.length, inner.length);
        if (lengthOf(outer) > 0.2) strips.push({ level: c.level, edge: c.edge, inner: spread(inner, count), outer: spread(outer, count) });
      }
    }
    return strips;
  }

  // The stretches of a rail line that stand free: off every lane and junction movement, off other carriageways' pavement.
  function* keptRuns(c, side, pts, own) {
    const samples = uniform(pts, RAIL.step);   // even pieces: a post stands at every other point
    const free = yield* mapScoped(c, samples, (scope, [x, z], i) => {
      const [nx, nz] = samples[Math.min(i + 1, samples.length - 1)];
      const [px, pz] = samples[Math.max(i - 1, 0)];
      return laneIn(scope, x, z) === null && !onOtherPavement(scope, x, z, Math.atan2(nz - pz, nx - px), side, own);
    });
    const trim = Math.round(RAIL.endClear / RAIL.step);
    const runs = [];
    let start = -1;
    for (let i = 0; i <= samples.length; i++) {
      if (i < samples.length && free[i]) {
        if (start < 0) start = i;
        continue;
      }
      if (start >= 0) {
        const from = start === 0 ? 0 : start + trim;
        const to = i === samples.length ? i - 1 : i - 1 - trim;
        if (to > from) runs.push(samples.slice(from, to + 1).map(([x, z]) => [x, z]));
        start = -1;
      }
    }
    return runs.map((run) => ({ side, level: c.level, edge: c.edge, pts: run }));
  }

  // An edge line stops where it would run through a lane of another road (carriageways lying on top of each other).
  function* cutEdgeLine(line, c) {
    const samples = resample(line.pts, MARKING.step, line.s0);
    if (line.type !== LINE.EDGE) return [{ ...line, pts: samples.map(([x, z]) => [x, z]) }];
    const pieces = [];
    let run = [];
    const close = () => {
      if (run.length >= 2) pieces.push({ ...line, s0: run[0][2], pts: run.map(([x, z]) => [x, z]) });
      run = [];
    };
    const inLane = yield* mapScoped(c, samples, (scope, [x, z]) => foreignLaneIn(scope, c, x, z) !== null);
    samples.forEach((sample, i) => {
      if (inLane[i]) close();
      else run.push(sample);
    });
    close();
    return pieces;
  }

  // The hatched wedge between a carriageway's edge and a ramp's: bars from one edge to the other, leaning with the traffic.
  function goreOf(main, ramp, side, leaves) {
    const mainEdge = strand(main, side === 'right' ? main.n : 0).pts;
    const rampEdge = strand(ramp, side === 'right' ? 0 : ramp.n).pts;
    const mainLength = lengthOf(mainEdge);
    const rampLength = lengthOf(rampEdge);
    const reach = Math.min(MARKING.gore.reach, mainLength);
    const bars = [];
    // stations from the node: forwards along the carriageway's edge behind an exit, backwards in front of an entry; each bar
    // runs to the ramp's edge beside it, leaning with the traffic
    for (let t = MARKING.gore.period / 2; t < reach; t += MARKING.gore.period) {
      const a = pointAlong(mainEdge, leaves ? t : mainLength - t);
      const beside = nearestOnPolyline(rampEdge, a[0], a[1]);
      if (beside.s < END_SLACK || beside.s > rampLength - END_SLACK) continue;
      if (beside.d > MARKING.gore.maxGap) break;
      if (beside.d < MARKING.gore.minGap) continue;
      const b = pointAlong(rampEdge, Math.min(rampLength, beside.s + MARKING.gore.lean));
      const gap = dist(a, b);
      const inset = MARKING.gore.width / 2 / gap;
      const pts = [[a[0] + (b[0] - a[0]) * inset, a[1] + (b[1] - a[1]) * inset], [b[0] + (a[0] - b[0]) * inset, b[1] + (a[1] - b[1]) * inset]];
      const scope = scopeOf(main, pts);
      const clear = [0, 0.25, 0.5, 0.75, 1].every((u) => laneIn(scope, pts[0][0] + (pts[1][0] - pts[0][0]) * u, pts[0][1] + (pts[1][1] - pts[0][1]) * u, 0) === null);
      if (clear) bars.push({ type: LINE.GORE, width: MARKING.gore.width, pts });
    }
    return bars.length >= 2 ? { level: main.level, edge: main.edge, bars } : null;
  }

  function goresOf(c, endRamps) {
    if (light || !c.through) return [];
    return endRamps
      .map(({ ramp, side, leaves }) => goreOf(leaves ? c.through : c, ramp, side, leaves))
      .filter(Boolean);
  }

  // The plan of one carriageway, made once: a generator that yields between its lines and its rails (a tile build steps
  // through it), `build` runs it to the end.
  function* buildSteps(c) {
    if (c.built) return c.built;
    const endRamps = rampsAtEnd(c);
    const lines = [];
    for (const line of yield* linesOf(c, endRamps)) {
      lines.push(...(yield* cutEdgeLine(line, c)));
      if (line.type === LINE.EDGE && line.pts.length > 2) yield;
    }
    const rails = [];
    for (const [of, side, pts, own] of railJobs(c, endRamps)) {
      rails.push(...(yield* keptRuns(of, side, pts, own)));
      yield;
    }
    c.built = { lines, rails, gores: goresOf(c, endRamps), tapers: taperStrips(c) };
    return c.built;
  }
  function build(c) {
    const steps = buildSteps(c);
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value;
    }
  }

  const middle = (pts) => pts[pts.length >> 1];
  // The pieces of `pts` (a point at least every `step`), each segment given to the box holding its middle.
  function clip(piece, box) {
    const out = [];
    let run = [];
    let s = piece.s0 ?? 0;
    let runS = s;
    for (let i = 1; i < piece.pts.length; i++) {
      const a = piece.pts[i - 1];
      const b = piece.pts[i];
      if (inBox(box, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) {
        if (run.length === 0) { run.push(a); runS = s; }
        run.push(b);
      } else if (run.length > 0) {
        out.push({ ...piece, s0: runS, pts: run });
        run = [];
      }
      s += dist(a, b);
    }
    if (run.length > 0) out.push({ ...piece, s0: runS, pts: run });
    return out;
  }

  // Rails that end where another of the same side starts become one, so a rail runs through a node without a break.
  function joined(rails) {
    const key = (rail, p) => `${rail.side},${rail.level},${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`;
    const startsAt = new Map(rails.map((rail) => [key(rail, rail.pts[0]), rail]));
    // each rail continues one other at most: where two end at the same start (a carriageway and a ramp joining it), the first takes it
    const continues = new Map();
    for (const rail of rails) {
      const next = startsAt.get(key(rail, rail.pts[rail.pts.length - 1]));
      if (next && next !== rail && !continues.has(next)) continues.set(next, rail);
    }
    const out = [];
    for (const rail of rails) {
      if (continues.has(rail)) continue;
      const pts = rail.pts.slice();
      for (let last = rail, next = startsAt.get(key(rail, pts[pts.length - 1])); next && continues.get(next) === last; last = next, next = startsAt.get(key(rail, pts[pts.length - 1]))) {
        pts.push(...next.pts.slice(1));
      }
      out.push({ ...rail, pts });
    }
    return out;
  }

  // The lines, gores and taper strips of one carriageway, cut to `box` (or whole; a gore and a strip go to the box of their middle).
  function paintOf(c, box) {
    const built = build(c);
    return {
      lines: built.lines.flatMap((line) => (box ? clip(line, box) : [line])),
      gores: built.gores.filter((gore) => !box || inBox(box, ...middle(gore.bars).pts[0])),
      tapers: built.tapers.filter((strip) => !box || inBox(box, ...middle(strip.outer)))
    };
  }

  // The rails of the carriageways in `list`, joined through the nodes, stubs left out, cut to `box` (or whole).
  function railsOfAll(list, box) {
    const out = [];
    for (const rail of joined(list.flatMap((c) => build(c).rails))) {
      if (lengthOf(rail.pts) < RAIL.minRun - 1e-6) continue;
      out.push(...(box ? clip(rail, box).map(({ s0, ...rest }) => rest) : [rail]));
    }
    return out;
  }

  function collect(list, box) {
    const out = { lines: [], rails: railsOfAll(list, box), gores: [] };
    for (const c of list) {
      const paint = paintOf(c, box);
      out.lines.push(...paint.lines);
      out.gores.push(...paint.gores);
    }
    return out;
  }

  const REACH = 12;   // m: a carriageway's lines and rails lie this far from its edge's centre line at most
  function meets(c, box) {
    c.box ??= c.centre.reduce((b, [x, z]) => ({ x0: Math.min(b.x0, x), x1: Math.max(b.x1, x), z0: Math.min(b.z0, z), z1: Math.max(b.z1, z) }),
      { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
    // the pieces of a node belong to the carriageway before it: its box reaches on to the next one's start
    return c.box.x0 - REACH - 45 <= box.x1 && c.box.x1 + REACH + 45 >= box.x0 && c.box.z0 - REACH - 45 <= box.z1 && c.box.z1 + REACH + 45 >= box.z0;
  }

  return {
    count: carriageways.length,
    light,
    plan: () => collect(carriageways, null),
    inBox: (box) => collect(carriageways.filter((c) => meets(c, box)), box),
    /** For a build in steps: the carriageways meeting `box`, `buildSteps(c)` (a generator: one's plan, made once), one's `{ lines, gores, tapers }` in the box, and the box's rails. */
    meeting: (box) => carriageways.filter((c) => meets(c, box)),
    buildSteps,
    pieces: paintOf,
    rails: (box) => railsOfAll(carriageways.filter((c) => meets(c, box)), box),
    /** The strips of asphalt under the tapers (`{ level, edge, inner, outer }`), of the whole frame or of one tile. */
    tapers: (box = null) => carriageways.filter((c) => !box || meets(c, box)).flatMap((c) => paintOf(c, box).tapers),
    laneAt,
    foreignLaneAt
  };
}
