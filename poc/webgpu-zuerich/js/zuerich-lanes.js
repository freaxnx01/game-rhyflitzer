// #2783 (stage 1a of #2782): the lane network of the Zürich frame -- data/lanes.json (LAN1, pipeline/lanes_osm.py) parsed into what
// the traffic cars of stage 1b drive on. Directed lanes with rails, the movements of every junction (approach lane -> exit lane, a
// Bezier curve), the movements each one conflicts with, and the control of every approach.
// The file stores a road's centre line once and derives the rest at load: a lane's rail is its edge's centre line cut by the
// edge's trims and moved by the lane's offset (zuerich-lane-geom.js, the twin of pipeline/lanes_geom.py); a movement's curve is
// the Bezier between the end of one rail and the start of the next. Rails and curves are built on first use, so a load only
// decodes the integers. Pure: no three.js, no DOM, so node --test can load it. A broken or missing document gives the empty network.
//
//   lane id        0 .. laneCount-1, edge by edge: the forward lanes (leftmost first), then the backward ones
//   lane           { id, edge, forward, index, level, cls, speed, w, exit, entry, left, right, length, junction }
//   movement id    0 .. movementCount-1, junction by junction
//   movement       { id, from, to, kind, junction, length }
//   control        { type: FREE | SIGNAL | STOP | GIVE_WAY | PRIORITY_RIGHT | MINOR, group?, axis? }
//
// Right-hand traffic, x east, z south, heading th = atan2(dz, dx). `th` of a lane runs along its travel direction.
import { laneRail, laneOffset, bezierPoints, withTable, pointAtLength, nearestOnPolyline } from './zuerich-lane-geom.js';

export const LEVEL = Object.freeze({ GROUND: 0, BRIDGE: 1, TUNNEL: 2, UNDERPASS: 3 });
export const KIND = Object.freeze({ LEFT: 0, STRAIGHT: 1, RIGHT: 2 });
export const CONTROL = Object.freeze({ FREE: 0, SIGNAL: 1, STOP: 2, GIVE_WAY: 3, PRIORITY_RIGHT: 4, MINOR: 5 });
export const CONFLICT = Object.freeze({ CROSSING: 1, MERGE: 2 });
export const CLASS = Object.freeze({ MOTORWAY: 0, PRIMARY: 1, SECONDARY: 2, TERTIARY: 3, UNCLASSIFIED: 4, RESIDENTIAL: 5, LIVING_STREET: 6, SERVICE: 7 });

const CELL = 64;           // m: the edge grid of lanesNear
const NEIGHBOUR_REACH = 45;  // m: junctions whose centres are this close list conflicts between their movements (the bake lists them inside one junction)
const NEIGHBOUR_DIST = 2.0;  // m: two movements of neighbouring junctions whose curves end this close merge (pipeline/lanes_net.py CONFLICT_DIST)
const JUNCTION_REACH = 60;   // m: a junction's movements all start and end within this of its centre (#2803, closures of curves)
const REACH_PAD = 9;       // m: a lane's centre line may lie this far from its edge's, plus the radius asked for

const FORMAT = 'LAN1';
const EMPTY_CONTROL = Object.freeze({ type: CONTROL.FREE });

export const EMPTY_LANES = Object.freeze(makeNet(null));

/**
 * The network of a LAN1 document; anything else gives the empty network (`laneCount` 0). `closures` (data/lane-closures.json) are
 * `{ x, z, r, level }` circles: the lanes of that level whose middle lies inside are closed to traffic (`lane.closed`), their movements
 * are gone, and a lane left without a way on becomes an exit (a car leaves the world at its end instead of standing at a dead end).
 * #2803: a circle with `movements: true` closes the junction curves (movements) whose middle lies inside instead; the lanes stay open.
 */
export function parseLanes(doc, closures = []) {
  const started = typeof performance !== 'undefined' ? performance.now() : 0;
  const net = isDocument(doc) ? makeNet(doc, closures) : EMPTY_LANES;
  if (net !== EMPTY_LANES) net.parseMs = (typeof performance !== 'undefined' ? performance.now() : 0) - started;
  return net;
}

function isDocument(doc) {
  return Boolean(doc) && typeof doc === 'object' && doc.format === FORMAT && Array.isArray(doc.edges) && Array.isArray(doc.pts)
    && Array.isArray(doc.moves) && Array.isArray(doc.junctions) && Array.isArray(doc.conflicts);
}

function decodeEdges(doc) {
  const edges = [];
  let cursor = 0;
  let x = 0;
  let z = 0;
  let laneId = 0;
  const pointsOf = (count) => {
    const pts = [];
    for (let k = 0; k < count; k++) {
      x += doc.pts[cursor++];
      z += doc.pts[cursor++];
      pts.push([x / 10, z / 10]);
    }
    return pts;
  };
  for (const [count, attr, wdm, tS, tE, ctlStart, ctlEnd] of doc.edges) {
    const edge = {
      id: edges.length, pts: pointsOf(count), cls: attr & 7, level: (attr >> 3) & 3, flags: (attr >> 5) & 3, speed: ((attr >> 7) & 31) * 5,
      nF: (attr >> 12) & 7, nB: (attr >> 15) & 7, maskF: (attr >> 18) & 15, maskB: (attr >> 22) & 15, w: wdm / 10,
      trim: [tS / 10, tE / 10], ctl: [ctlStart, ctlEnd], lanes: [], firstLane: laneId
    };
    for (const forward of [true, false]) {
      const mask = forward ? edge.maskF : edge.maskB;
      for (let index = 0; index < 4; index++) if (mask & (1 << index)) edge.lanes.push({ id: laneId++, forward, index });
    }
    edges.push(edge);
  }
  return { edges, laneCount: laneId };
}

function makeNet(doc, closures = []) {
  if (!doc) {
    return { laneCount: 0, edgeCount: 0, movementCount: 0, junctionCount: 0, conflictCount: 0, parseMs: 0, ...emptyApi() };
  }
  const { edges, laneCount } = decodeEdges(doc);
  const lanes = new Array(laneCount);
  const laneOf = (edge, entry) => ({
    id: entry.id, edge: edge.id, forward: entry.forward, index: entry.index, level: edge.level, cls: edge.cls, speed: edge.speed, w: edge.w,
    exit: entry.forward ? (edge.flags & 2) !== 0 : (edge.flags & 1) !== 0,
    entry: entry.forward ? (edge.flags & 1) !== 0 : (edge.flags & 2) !== 0,
    left: -1, right: -1, length: 0, junction: -1
  });
  for (const edge of edges) {
    for (const entry of edge.lanes) lanes[entry.id] = laneOf(edge, entry);
    for (const entry of edge.lanes) {
      const left = edge.lanes.find((o) => o.forward === entry.forward && o.index === entry.index - 1);
      const right = edge.lanes.find((o) => o.forward === entry.forward && o.index === entry.index + 1);
      lanes[entry.id].left = left ? left.id : -1;
      lanes[entry.id].right = right ? right.id : -1;
    }
  }
  const movements = decodeMovements(doc, lanes);
  const conflicts = decodeConflicts(doc, movements);
  const junctionGrid = junctionIndex(movements.junctions);
  const withNeighbours = new Map();
  const laneNext = lanes.map(() => []);
  for (const movement of movements.list) {
    laneNext[movement.from].push(movement.id);
    if (lanes[movement.from].junction < 0) lanes[movement.from].junction = movement.junction;
  }
  const grid = edgeGrid(edges);
  const rails = new Array(laneCount);
  const curves = new Array(movements.list.length);

  const railOf = (id) => {
    if (rails[id]) return rails[id];
    const lane = lanes[id];
    const edge = edges[lane.edge];
    const nThis = lane.forward ? edge.nF : edge.nB;
    const nOther = lane.forward ? edge.nB : edge.nF;
    const line = withTable(laneRail(edge.pts, lane.forward, laneOffset(lane.index, nThis, nOther, edge.w), edge.trim[0], edge.trim[1]));
    lane.length = line.length;
    rails[id] = line;
    return line;
  };
  function applyClosures() {
    const closed = new Set();
    const closedMovements = new Set();
    for (const { x, z, r, level, movements: curves } of closures) {
      if (curves) {
        for (const movement of movementsNear(x, z, r)) if (level === undefined || lanes[movement.from].level === level) closedMovements.add(movement.id);
        continue;
      }
      for (const edge of nearEdges(grid, edges, x, z, r + REACH_PAD)) {
        if (level !== undefined && edge.level !== level) continue;
        for (const entry of edge.lanes) {
          const middle = pointAtLength(railOf(entry.id), railOf(entry.id).length / 2);
          if (Math.hypot(middle.x - x, middle.z - z) <= r) closed.add(entry.id);
        }
      }
    }
    if (closed.size === 0 && closedMovements.size === 0) return;
    for (const id of closed) lanes[id].closed = true;
    for (let id = 0; id < laneNext.length; id++) {
      if (laneNext[id].length === 0) continue;
      laneNext[id] = laneNext[id].filter((movementId) => !closedMovements.has(movementId) && !closed.has(movements.list[movementId].from) && !closed.has(movements.list[movementId].to));
      if (laneNext[id].length === 0) lanes[id].exit = true;
    }
  }
  // #2803: the movements whose curve's middle lies within `r` of (x, z) (a closure with `movements: true` closes junction curves, not lanes)
  function movementsNear(x, z, r) {
    const found = [];
    for (const junction of movements.junctions) {
      if (Math.hypot(junction.x - x, junction.z - z) > r + JUNCTION_REACH) continue;
      for (const id of junction.ids) {
        const curve = curveOf(id);
        const middle = pointAtLength(curve, curve.length / 2);
        if (Math.hypot(middle.x - x, middle.z - z) <= r) found.push(movements.list[id]);
      }
    }
    return found;
  }
  const curveOf = (id) => {
    if (curves[id]) return curves[id];
    const movement = movements.list[id];
    const a = railOf(movement.from);
    const b = railOf(movement.to);
    const aEnd = pointAtLength(a, a.length);
    const bStart = pointAtLength(b, 0);
    const line = withTable(bezierPoints([aEnd.x, aEnd.z], aEnd.th, [bStart.x, bStart.z], bStart.th));
    movement.length = line.length;
    curves[id] = line;
    return line;
  };
  applyClosures();   // after railOf and curveOf: the closures read both
  const controlOf = (id) => {
    const lane = lanes[id];
    const edge = edges[lane.edge];
    const code = edge.ctl[lane.forward ? 1 : 0];
    if (code < 8) return code === 0 ? EMPTY_CONTROL : { type: code };
    const sig = doc.sigs?.[code - 8];
    return sig ? { type: CONTROL.SIGNAL, group: sig[0], axis: sig[1] } : EMPTY_CONTROL;
  };

  // The movements of the neighbouring junctions whose curves end within NEIGHBOUR_DIST of movement `id`'s on its level (computed on first use).
  function neighbourConflicts(id) {
    const movement = movements.list[id];
    if (!movement) return [];
    const mine = curveOf(id);
    const level = lanes[movement.from].level;
    const found = [];
    for (const index of junctionsNear(junctionGrid, movements.junctions[movement.junction])) {
      if (index === movement.junction) continue;
      for (const otherId of movements.junctions[index].ids) {
        const other = movements.list[otherId];
        if (other.from === movement.from || lanes[other.from].level !== level) continue;
        if (curvesMerge(mine, curveOf(otherId), NEIGHBOUR_DIST)) found.push({ movement: otherId, type: CONFLICT.MERGE, neighbour: true });
      }
    }
    return found;
  }

  return {
    laneCount, edgeCount: edges.length, movementCount: movements.list.length, junctionCount: movements.junctions.length,
    conflictCount: doc.conflicts.length, parseMs: 0,
    /** The lane `id`: { id, edge, forward, index, level, cls, speed, w, exit, entry, left, right, length, junction }. `length` is filled on first use of the rail. */
    lane: (id) => {
      const lane = lanes[id];
      if (lane && !rails[id]) railOf(id);
      return lane;
    },
    /** The rail of a lane as a table `{ pts, cum, length }` (built on first use). */
    rail: railOf,
    /** `{ x, z, th }` at arc length `s` (m, clamped) along lane `id`: where a car stands and which way it points. */
    posAt: (id, s) => pointAtLength(railOf(id), s),
    /** The movement ids a car can take at the end of lane `id` (empty for an exit lane). */
    nextMovements: (id) => laneNext[id] ?? [],
    /** The movement `id`: { id, from, to, kind, junction, length }. */
    movement: (id) => {
      const movement = movements.list[id];
      if (movement && !curves[id]) curveOf(id);
      return movement;
    },
    /** The curve of a movement as a table `{ pts, cum, length }`. */
    curve: curveOf,
    /** `{ x, z, th }` at arc length `s` along movement `id`. */
    movementPosAt: (id, s) => pointAtLength(curveOf(id), s),
    /** The movements that conflict with movement `id`: [{ movement, type: CROSSING | MERGE, neighbour? }] (`neighbour`: listed across the boundary of two junctions). */
    conflictsOf: (id) => {
      if (!withNeighbours.has(id)) withNeighbours.set(id, [...(conflicts.get(id) ?? []), ...neighbourConflicts(id)]);
      return withNeighbours.get(id);
    },
    /** The junction `index`: { index, x, z, movements: [ids] }. A junction is one conflict area (several OSM nodes may be in it). */
    junction: (index) => {
      const junction = movements.junctions[index];
      return junction ? { index, x: junction.x, z: junction.z, movements: junction.ids } : null;
    },
    /** The control of the approach at the end of lane `id`: { type, group?, axis? } (`group` and `axis` for a signal: zuerich-signal-phase.js `phaseAt(group, t)`). */
    controlOf,
    /** Lanes whose rail passes within `radius` m of (x, z): [{ lane, d, s }] nearest first; `level` (LEVEL.*) keeps one level. */
    lanesNear: (x, z, radius, level = null) => {
      const found = [];
      for (const edge of nearEdges(grid, edges, x, z, radius + REACH_PAD)) {
        if (level !== null && edge.level !== level) continue;
        for (const entry of edge.lanes) {
          const hit = nearestOnPolyline(railOf(entry.id).pts, x, z);
          if (hit.d <= radius) found.push({ lane: entry.id, d: hit.d, s: hit.s });
        }
      }
      return found.sort((a, b) => a.d - b.d);
    },
    /** The lanes cars leave the world on (they end at the frame edge), and the ones they appear on. */
    exits: () => lanes.filter((lane) => lane.exit).map((lane) => lane.id),
    entries: () => lanes.filter((lane) => lane.entry).map((lane) => lane.id),
    /** The edge of lane `id` as `{ id, pts, w, cls, level, nF, nB }`: the centre line of its lanes, and their number each way. */
    edge: (id) => {
      const edge = edges[id];
      return edge ? { id, pts: edge.pts, w: edge.w, cls: edge.cls, level: edge.level, nF: edge.nF, nB: edge.nB, trim: edge.trim } : null;
    },
    /** Every edge id whose centre line passes within `radius` of (x, z) (the debug view draws by edge). */
    edgesNear: (x, z, radius) => nearEdges(grid, edges, x, z, radius).map((edge) => edge.id),
    /** The lanes of an edge. */
    lanesOfEdge: (id) => (edges[id]?.lanes ?? []).map((entry) => entry.id)
  };
}

function emptyApi() {
  const none = () => null;
  const list = () => [];
  return {
    lane: none, rail: none, posAt: none, nextMovements: list, movement: none, curve: none, movementPosAt: none, conflictsOf: list,
    junction: none, controlOf: () => EMPTY_CONTROL, lanesNear: list, exits: list, entries: list, edge: none, edgesNear: list,
    lanesOfEdge: list
  };
}

function decodeMovements(doc, lanes) {
  const list = [];
  const junctions = [];
  let cursor = 0;
  let from = 0;
  for (const [xdm, zdm, count] of doc.junctions) {
    const ids = [];
    for (let k = 0; k < count; k++) {
      from += doc.moves[cursor++];
      const packed = doc.moves[cursor++];
      const to = packed >> 2;
      if (!lanes[from] || !lanes[to]) continue;   // a broken row is dropped, the rest stays usable
      const id = list.length;
      list.push({ id, from, to, kind: packed & 3, junction: junctions.length, length: 0 });
      ids.push(id);
    }
    junctions.push({ x: xdm / 10, z: zdm / 10, ids });
  }
  return { list, junctions };
}

function decodeConflicts(doc, movements) {
  const out = new Map();
  const add = (a, b, type) => {
    if (!out.has(a)) out.set(a, []);
    out.get(a).push({ movement: b, type });
  };
  let cursor = 0;
  doc.junctions.forEach(([, , , count], index) => {
    const ids = movements.junctions[index].ids;
    for (let k = 0; k < count; k++) {
      const packed = doc.conflicts[cursor++];
      const type = (packed & 1) + 1;
      const pair = packed >> 1;
      const a = ids[pair >> 10];
      const b = ids[pair & 1023];
      if (a === undefined || b === undefined) continue;
      add(a, b, type);
      add(b, a, type);
    }
  });
  return out;
}

function junctionIndex(junctions) {
  const cells = new Map();
  junctions.forEach((junction, index) => {
    const key = `${Math.floor(junction.x / NEIGHBOUR_REACH)},${Math.floor(junction.z / NEIGHBOUR_REACH)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(index);
  });
  return cells;
}

function junctionsNear(cells, junction) {
  const cx = Math.floor(junction.x / NEIGHBOUR_REACH);
  const cz = Math.floor(junction.z / NEIGHBOUR_REACH);
  const near = [];
  for (let a = -1; a <= 1; a++) {
    for (let b = -1; b <= 1; b++) {
      for (const index of cells.get(`${cx + a},${cz + b}`) ?? []) near.push(index);
    }
  }
  return near;
}

// Whether two curves (tables `{ pts }`) end within `dist` of each other: they run into one another's lane there (a merge the bake cannot
// see across the boundary of two junctions). Curves that merely run side by side or cross are left to the cars' own look-out.
function curvesMerge(a, b, dist) {
  const end = a.pts[a.pts.length - 1];
  const other = b.pts[b.pts.length - 1];
  return Math.hypot(end[0] - other[0], end[1] - other[1]) < dist;
}

function edgeGrid(edges) {
  const cells = new Map();
  for (const edge of edges) {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (const [x, z] of edge.pts) {
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const key = i * 100003 + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(edge);
      }
    }
  }
  return cells;
}

function nearEdges(grid, edges, x, z, radius) {
  const seen = new Set();
  const out = [];
  for (let i = Math.floor((x - radius) / CELL); i <= Math.floor((x + radius) / CELL); i++) {
    for (let j = Math.floor((z - radius) / CELL); j <= Math.floor((z + radius) / CELL); j++) {
      for (const edge of grid.get(i * 100003 + j) ?? []) {
        if (seen.has(edge.id)) continue;
        seen.add(edge.id);
        if (nearestOnPolyline(edge.pts, x, z).d <= radius) out.push(edge);
      }
    }
  }
  return out;
}
