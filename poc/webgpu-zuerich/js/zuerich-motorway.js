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
import { LEVEL, CLASS } from './zuerich-lanes.js';
import { laneWidth, offsetPolyline, nearestOnPolyline, withTable, pointAtLength, wrap } from './zuerich-lane-geom.js';

export const LINE = Object.freeze({ EDGE: 'edge', LANE: 'lane', RAMP: 'ramp', GORE: 'gore' });

/** m: the painted lines. `dash` 0 is a solid line; `step` is the longest piece between two points of a planned line. */
export const MARKING = Object.freeze({
  lane: Object.freeze({ width: 0.15, dash: 6, gap: 12 }),
  edge: Object.freeze({ width: 0.2, dash: 0, gap: 0 }),
  ramp: Object.freeze({ width: 0.3, dash: 3, gap: 3 }),
  gore: Object.freeze({ width: 0.5, dash: 0, gap: 0, period: 3, lean: 1, minGap: 1, maxGap: 9, reach: 90 }),
  step: 2,
  rampLane: 300      // m of an entry or exit lane that carry the wide dashed line
});

/** m: the guard rails. */
export const RAIL = Object.freeze({
  height: 0.75,      // top edge over the road
  beam: 0.31,        // the W beam's height
  depth: 0.08,       // how far its two waves stand out towards the traffic
  post: 4,           // post spacing drawn (profile A stands on posts 2 m or 4 m apart)
  step: 2,           // a rail is planned, tested and collided with in pieces this long
  inset: 0.3,        // inside the paved edge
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

const heading = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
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
 * `light` (the light profile) leaves the gores' hatching out.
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
      const rails = lanes.map((lane) => net.rail(lane.id).pts);
      const bounds = rails.map((pts) => offsetPolyline(pts, -lw / 2));
      bounds.push(offsetPolyline(rails[rails.length - 1], lw / 2));
      const first = rails[0];
      const carriageway = {
        index: carriageways.length, edge: edgeId, forward, level: edge.level, w: edge.w, n: lanes.length, twoWay: all.length > lanes.length,
        lw, lanes, bounds, length: lengthOf(first), startTh: heading(first[0], first[1]), endTh: heading(first[first.length - 2], first[first.length - 1]),
        centre: forward ? edge.pts : edge.pts.slice().reverse(), succ: new Set(), pred: new Set(), through: null, from: null, built: null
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

  const pointAlong = (pts, s) => {
    const p = pointAtLength(withTable(pts), s);
    return [p.x, p.z];
  };
  // 'right' or 'left': on which side of the travel direction `th` at `origin` the point lies.
  const sideOf = (origin, th, point) => ((point[0] - origin[0]) * -Math.sin(th) + (point[1] - origin[1]) * Math.cos(th) >= 0 ? 'right' : 'left');
  const middleOf = (c, s) => pointAlong(c.bounds[0], s).map((v, k) => (v + pointAlong(c.bounds[c.n], s)[k]) / 2);

  /** The ramps at the end of `c` ({ ramp, side }): what leaves it there, and what joins the carriageway that continues it. */
  function rampsAtEnd(c) {
    const node = middleOf(c, c.length);
    const out = [];
    for (const d of c.succ) if (d !== c.through) out.push({ ramp: d, side: sideOf(node, c.endTh, middleOf(d, Math.min(SIDE_PROBE, d.length))), leaves: true });
    for (const p of c.through?.pred ?? []) if (p !== c) out.push({ ramp: p, side: sideOf(node, c.endTh, middleOf(p, Math.max(0, p.length - SIDE_PROBE))), leaves: false });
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
  function onOtherPavement(x, z, th, c, side, own) {
    for (const edgeId of net.edgesNear(x, z, 16)) {
      if (own.has(edgeId)) continue;
      const other = net.edge(edgeId);
      if (other.cls !== CLASS.MOTORWAY || other.level !== c.level) continue;
      const hit = nearestOnPolyline(other.pts, x, z);
      const total = lengthOf(other.pts);
      if (hit.s < END_SLACK || hit.s > total - END_SLACK) continue;
      if (hit.d < other.w / 2 - 0.05) return true;
      if (hit.d >= other.w / 2 + RAIL.goreClear) continue;
      const at = pointAtLength(withTable(other.pts), hit.s);
      const forward = byKey.has(keyOf(edgeId, true));
      const otherTh = forward ? at.th : at.th + Math.PI;
      // the wedge: the other carriageway runs the same way and lies on the rail's own side (the rail would stand between the two)
      if (Math.abs(wrap(otherTh - th)) < SAME_WAY && sideOf([x, z], th, [at.x, at.z]) !== side) return true;
    }
    return false;
  }

  // ---- one carriageway's pieces

  const lineOf = (c, type, pts, s0) => ({ type, width: MARKING[type].width, level: c.level, edge: c.edge, s0, pts });

  // The boundaries of `c` and of the carriageway that continues it, paired: [[k, k'], ...]. A lane more or less is on the side
  // whose edges lie further apart.
  function pairsTo(c, d) {
    const endOf = (k) => c.bounds[k][c.bounds[k].length - 1];
    const leftAligned = dist(endOf(0), d.bounds[0][0]) <= dist(endOf(c.n), d.bounds[d.n][0]);
    const shared = Math.min(c.n, d.n);
    const pairs = [];
    for (let k = 0; k < shared; k++) pairs.push(leftAligned ? [k, k] : [c.n - k, d.n - k]);
    pairs.push(leftAligned ? [c.n, d.n] : [0, 0]);
    return pairs;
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

  function linesOf(c, endRamps) {
    const lines = [];
    const ranges = rampLaneRanges(c, endRamps);
    for (let k = 0; k <= c.n; k++) {
      const type = k === 0 || k === c.n ? LINE.EDGE : LINE.LANE;
      const cuts = ranges.filter((range) => range.k === k && type === LINE.LANE).sort((a, b) => a.from - b.from);
      let at = 0;
      for (const cut of cuts) {
        if (cut.from > at + 1e-6) lines.push(lineOf(c, type, slice(c.bounds[k], at, cut.from), at));
        if (cut.to > Math.max(at, cut.from) + 1e-6) lines.push(lineOf(c, LINE.RAMP, slice(c.bounds[k], Math.max(at, cut.from), cut.to), Math.max(at, cut.from)));
        at = Math.max(at, cut.to);
      }
      if (c.length > at + 1e-6) lines.push(lineOf(c, type, slice(c.bounds[k], at, c.length), at));
    }
    if (c.through) {
      const d = c.through;
      for (const [k, kd] of pairsTo(c, d)) {
        const side = k === 0 ? 'left' : k === c.n ? 'right' : null;
        const crossed = side !== null && endRamps.some((entry) => entry.side === side);
        const type = side === null ? LINE.LANE : crossed ? LINE.RAMP : LINE.EDGE;
        lines.push(lineOf(c, type, [c.bounds[k][c.bounds[k].length - 1], d.bounds[kd][0]], c.length));
      }
    }
    // a ramp's outer edge runs on into the edge of the carriageway it leaves or joins
    for (const { ramp, side, leaves } of endRamps) {
      const k = (carriageway) => (side === 'right' ? carriageway.n : 0);
      if (leaves) lines.push(lineOf(c, LINE.EDGE, [c.bounds[k(c)][c.bounds[k(c)].length - 1], ramp.bounds[k(ramp)][0]], c.length));
      else lines.push(lineOf(ramp, LINE.EDGE, [ramp.bounds[k(ramp)][ramp.bounds[k(ramp)].length - 1], c.through.bounds[k(c.through)][0]], ramp.length));
    }
    return lines.filter((line) => line.pts.length >= 2 && lengthOf(line.pts) > 1e-3);
  }

  // The rail line of one side of `c`: outside the outermost lane, on the paved edge.
  function railLine(c, side) {
    const margin = Math.max(RAIL.clear, (c.w - c.n * c.lw) / 2 - RAIL.inset);
    return side === 'right' ? offsetPolyline(c.bounds[c.n], margin) : offsetPolyline(c.bounds[0], -margin);
  }

  function railsOf(c, endRamps) {
    if (c.level !== LEVEL.GROUND) return [];
    const rails = [];
    for (const side of ['left', 'right']) {
      if (side === 'left' && c.twoWay) continue;
      const pts = railLine(c, side);
      // on to where the next rail starts: the carriageway that continues this one, or the ramp that leaves on this side
      const leaving = endRamps.find((entry) => entry.leaves && entry.side === side);
      const next = leaving?.ramp ?? c.through;
      if (next && next.level === LEVEL.GROUND) pts.push(railLine(next, side)[0]);
      rails.push(...keptRuns(c, side, pts, new Set([c.edge, ...(next ? [next.edge] : [])])));
    }
    // a ramp joining the next carriageway: its outer rail runs on into that one's
    for (const { ramp, side, leaves } of endRamps) {
      if (leaves || ramp.level !== LEVEL.GROUND || c.through.level !== LEVEL.GROUND) continue;
      const from = railLine(ramp, side);
      rails.push(...keptRuns(ramp, side, [from[from.length - 1], railLine(c.through, side)[0]], new Set([ramp.edge, c.through.edge])));
    }
    return rails;
  }

  // The stretches of a rail line that stand free: off every lane and junction movement, off other carriageways' pavement.
  function keptRuns(c, side, pts, own) {
    const samples = resample(pts, RAIL.step);
    const free = samples.map(([x, z], i) => {
      const [nx, nz] = samples[Math.min(i + 1, samples.length - 1)];
      const [px, pz] = samples[Math.max(i - 1, 0)];
      return laneAt(x, z, c.level) === null && !onOtherPavement(x, z, Math.atan2(nz - pz, nx - px), c, side, own);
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
  function cutEdgeLine(line) {
    const samples = resample(line.pts, MARKING.step, line.s0);
    if (line.type !== LINE.EDGE) return [{ ...line, pts: samples.map(([x, z]) => [x, z]) }];
    const pieces = [];
    let run = [];
    const close = () => {
      if (run.length >= 2) pieces.push({ ...line, s0: run[0][2], pts: run.map(([x, z]) => [x, z]) });
      run = [];
    };
    for (const sample of samples) {
      if (foreignLaneAt(sample[0], sample[1], line.level, line.edge) === null) run.push(sample);
      else close();
    }
    close();
    return pieces;
  }

  // The hatched wedge between a carriageway's edge and a ramp's: bars from one edge to the other, leaning with the traffic.
  function goreOf(main, ramp, side, leaves) {
    const mainEdge = main.bounds[side === 'right' ? main.n : 0];
    const rampEdge = ramp.bounds[side === 'right' ? 0 : ramp.n];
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
      const clear = [0, 0.25, 0.5, 0.75, 1].every((u) => laneAt(pts[0][0] + (pts[1][0] - pts[0][0]) * u, pts[0][1] + (pts[1][1] - pts[0][1]) * u, main.level, 0) === null);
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

  function build(c) {
    if (c.built) return c.built;
    const endRamps = rampsAtEnd(c);
    c.built = {
      lines: linesOf(c, endRamps).flatMap(cutEdgeLine),
      rails: railsOf(c, endRamps),
      gores: goresOf(c, endRamps)
    };
    return c.built;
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
    const key = (rail, p) => `${rail.side},${rail.level},${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
    const startsAt = new Map(rails.map((rail) => [key(rail, rail.pts[0]), rail]));
    const continued = new Set();
    for (const rail of rails) {
      const next = startsAt.get(key(rail, rail.pts[rail.pts.length - 1]));
      if (next && next !== rail && !continued.has(next)) continued.add(next);
    }
    const out = [];
    for (const rail of rails) {
      if (continued.has(rail)) continue;
      const pts = rail.pts.slice();
      const seen = new Set([rail]);
      for (let next = startsAt.get(key(rail, pts[pts.length - 1])); next && !seen.has(next); next = startsAt.get(key(rail, pts[pts.length - 1]))) {
        seen.add(next);
        pts.push(...next.pts.slice(1));
      }
      out.push({ ...rail, pts });
    }
    return out;
  }

  function collect(list, box) {
    const out = { lines: [], rails: [], gores: [] };
    const rails = [];
    for (const c of list) {
      const built = build(c);
      for (const line of built.lines) out.lines.push(...(box ? clip(line, box) : [line]));
      rails.push(...built.rails);
      for (const gore of built.gores) if (!box || inBox(box, ...middle(gore.bars).pts[0])) out.gores.push(gore);
    }
    for (const rail of joined(rails)) {
      if (lengthOf(rail.pts) < RAIL.minRun - 1e-6) continue;
      out.rails.push(...(box ? clip(rail, box).map(({ s0, ...rest }) => rest) : [rail]));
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
    plan: () => collect(carriageways, null),
    inBox: (box) => collect(carriageways.filter((c) => meets(c, box)), box),
    /** The carriageways meeting `box`, for a build that steps between them: `pieces(c, box)` gives one's share of the box. */
    meeting: (box) => carriageways.filter((c) => meets(c, box)),
    pieces: (c, box) => collect([c], box),
    laneAt,
    foreignLaneAt
  };
}
