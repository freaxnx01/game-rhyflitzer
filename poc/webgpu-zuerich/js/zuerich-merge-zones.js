// #2822: lanes that run into each other. Where a slip road joins a motorway the data has the ramp's lane bend onto the motorway's lane
// over its last 15 m: the two lanes end 0.4 m apart, so cars on them lay their boxes over each other long before the movements of the
// junction (which only see cars in the junction) know of one another. A merge zone is the stretch at the end of a lane where another
// lane of the same way lies closer than a car is wide. Cars look at each other there as in a zip, and a car that has to wait stands
// before the zone, not in it. The same holds where a lane starts beside another (a slip road leaving the motorway): `branchesOf`. Pure:
// no three.js, no DOM.
import { nearestOnPolyline } from './zuerich-lane-geom.js';

export const ZONE_DISTANCE = 2.4;       // m: lanes this close (centre to centre) cannot hold two cars side by side (1.8 m wide, with a margin)
export const OVERLAP_DISTANCE = 1.9;    // m: cars on lanes this close lay their boxes over each other (a car is 1.8 m wide)
const ZONE_MAX = 60;                    // m: how far back from its end a lane is followed
const ZONE_MIN = 1.5;                   // m: shorter zones are the rounding of the data
const SAME_WAY = 0.7;                   // cos: the two lanes end within about 45 degrees of each other
const END_REACH = 6;                    // m: lanes whose ends lie farther apart do not run into each other
const CELL = 16;                        // m: the grid cell of the index of lane ends
const STEP = 1;                         // m between the samples along the lane

/**
 * `mergeZones(net)` gives `linksOf(lane)`: the lanes that lane runs into, as `{ lane, zone, theirs, yields }` -- the partner lane, how many
 * metres of this lane's end lie closer to it than ZONE_DISTANCE, the same for the partner, `overlap` the metres within OVERLAP_DISTANCE, and whether this lane gives way to the
 * partner (the slower road, then the one with fewer lanes, then the higher lane id). An empty list for every lane that runs into none.
 * `branchesOf(lane)` is the same for the start of a lane: `{ lane, zone, theirs }`, the lanes that start beside it.
 */
export function mergeZones(net) {
  const grid = new Map();
  const startGrid = new Map();
  const ends = new Array(net.laneCount);
  const starts = new Array(net.laneCount);
  const cached = new Array(net.laneCount);
  const cachedStarts = new Array(net.laneCount);
  const key = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  const put = (cells, point, id) => {
    const k = key(point.x, point.z);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(id);
  };
  // The index of lane ends and starts, built once (0.2 s for the frame's 11 000 lanes, at the page's load).
  for (let id = 0; id < net.laneCount; id++) {
    const lane = net.lane(id);
    if (!lane.entry) {
      starts[id] = net.posAt(id, 0);
      put(startGrid, starts[id], id);
    }
    if (lane.exit || net.nextMovements(id).length === 0) continue;
    ends[id] = net.posAt(id, lane.length);
    put(grid, ends[id], id);
  }
  const lanesOnEdge = new Map();
  const widthOfEdge = (lane) => {
    const k = `${lane.edge}/${lane.forward}`;
    if (!lanesOnEdge.has(k)) lanesOnEdge.set(k, net.lanesOfEdge(lane.edge).filter((other) => net.lane(other).forward === lane.forward).length);
    return lanesOnEdge.get(k);
  };

  // The metres of `id` before its end within ZONE_DISTANCE of the line `other`, counted from the end while that holds.
  function zoneOn(id, other, distance = ZONE_DISTANCE) {
    const length = net.lane(id).length;
    const line = net.rail(other).pts;
    let zone = 0;
    for (let back = 0; back <= Math.min(ZONE_MAX, length); back += STEP) {
      const p = net.posAt(id, length - back);
      if (nearestOnPolyline(line, p.x, p.z).d >= distance) break;
      zone = back;
    }
    return zone;
  }

  function givesWay(id, other) {
    const a = net.lane(id);
    const b = net.lane(other);
    if (a.speed !== b.speed) return a.speed < b.speed;
    const lanesA = widthOfEdge(a);
    const lanesB = widthOfEdge(b);
    if (lanesA !== lanesB) return lanesA < lanesB;
    return id > other;
  }

  function compute(id) {
    const out = [];
    const end = ends[id];
    if (!end) return out;
    const lane = net.lane(id);
    const cx = Math.floor(end.x / CELL);
    const cz = Math.floor(end.z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const other of grid.get(`${cx + a},${cz + b}`) ?? []) {
      if (other === id || net.lane(other).edge === lane.edge || net.lane(other).level !== lane.level) continue;
      const there = ends[other];
      if (Math.hypot(there.x - end.x, there.z - end.z) > END_REACH || Math.cos(there.th - end.th) < SAME_WAY) continue;
      const zone = zoneOn(id, other);
      const theirs = zoneOn(other, id);
      if (zone < ZONE_MIN || theirs < ZONE_MIN) continue;
      out.push({ lane: other, zone, theirs, overlap: zoneOn(id, other, OVERLAP_DISTANCE), yields: givesWay(id, other) });
    }
    return out;
  }

  // The metres of `id` after its start within ZONE_DISTANCE of the line `other`.
  function branchOn(id, other) {
    const length = net.lane(id).length;
    const line = net.rail(other).pts;
    let zone = 0;
    for (let at = 0; at <= Math.min(ZONE_MAX, length); at += STEP) {
      const p = net.posAt(id, at);
      if (nearestOnPolyline(line, p.x, p.z).d >= ZONE_DISTANCE) break;
      zone = at;
    }
    return zone;
  }

  function computeStarts(id) {
    const out = [];
    const start = starts[id];
    if (!start) return out;
    const lane = net.lane(id);
    const cx = Math.floor(start.x / CELL);
    const cz = Math.floor(start.z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const other of startGrid.get(`${cx + a},${cz + b}`) ?? []) {
      if (other === id || net.lane(other).edge === lane.edge || net.lane(other).level !== lane.level) continue;
      const there = starts[other];
      if (Math.hypot(there.x - start.x, there.z - start.z) > END_REACH || Math.cos(there.th - start.th) < SAME_WAY) continue;
      const zone = branchOn(id, other);
      const theirs = branchOn(other, id);
      if (zone >= ZONE_MIN && theirs >= ZONE_MIN) out.push({ lane: other, zone, theirs });
    }
    return out;
  }

  return {
    linksOf: (id) => cached[id] ?? (cached[id] = compute(id)),
    branchesOf: (id) => cachedStarts[id] ?? (cachedStarts[id] = computeStarts(id))
  };
}
