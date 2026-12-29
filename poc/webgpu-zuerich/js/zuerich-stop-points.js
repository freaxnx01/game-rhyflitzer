// #2791: where a car waits at the end of its lane. A lane ends in the middle of its junction, while the stop line is drawn at the
// signal mast and the zebra crossings lie between the two (Limmatquai: the line 11 m before the lane's end, the zebra 5 m): a car held
// at the lane's end stood beyond the line, on the stripes. `stopHolds` reads, per lane, the drawn stop line and the zebra crossing
// nearest before the lane's end and gives the simulation a hold: the metres before the lane's end at which its virtual obstacle
// stands (zuerich-traffic-sim.js stops a car REST_GAP behind its obstacle, so its front bumper rests `restAt(hold)` metres before
// the lane's end). Pure: no three.js, no DOM.

export const REST_GAP = 2.0;            // m: the gap the Intelligent Driver Model keeps to a standing obstacle (DRIVER.s0 of the simulation)
export const DEFAULT_HOLD = 1.0;        // m: a lane with nothing drawn before its end: the bumper rests 3 m before the end
const LINE_MARGIN = 1.8;                // m the bumper rests before a stop line's centre (the car overshoots its resting gap by up to a metre)
const ZEBRA_MARGIN = 1.8;               // m the bumper rests before the near edge of a zebra crossing
const LINE_REACH = 26;                  // m before the lane's end a stop line is looked for
const ZEBRA_REACH = 16;                 // m before the lane's end a zebra crossing is looked for
const MIN_STAND = 7;                    // m: the front bumper of a standing car is at least this far along its lane (the car's length and a margin)
const LANE_GRACE = 3;                   // m a line may lie beyond the lane's end (the data is rounded to 0.1 m and the junction is wide)
const ZEBRA_HALF_DEPTH = 1.5;           // m: the stripes are 3 m deep along the road (zuerich-crossing-marks.js STRIPE.length)
const LATERAL_PAD = 0.5;                // m
const SAME_WAY = 0.85;                  // cos: a drawn mark belongs to a lane that runs within about 30 degrees of it
const CELL = 32;                        // m: the grid cell of the index

/** Metres before the lane's end at which the front bumper of a car held by `hold` rests. */
export const restAt = (hold) => hold + REST_GAP;

const keyOf = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

function indexOf(points) {
  const grid = new Map();
  for (const point of points) {
    const key = keyOf(point.x, point.z);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(point);
  }
  return grid;
}

function* near(grid, x, z, reach) {
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  const span = Math.ceil(reach / CELL);
  for (let a = -span; a <= span; a++) for (let b = -span; b <= span; b++) yield* grid.get(`${cx + a},${cz + b}`) ?? [];
}

// How far before the lane's end the front bumper must rest to stand before every mark in reach (a stop line, a zebra's near edge, each
// with its margin): the furthest of them, -Infinity when there is none.
function furthestMark(end, lines, zebras, laneLength) {
  const dx = Math.cos(end.th);
  const dz = Math.sin(end.th);
  let furthest = -Infinity;
  for (const line of near(lines, end.x, end.z, LINE_REACH)) {
    const rx = line.x - end.x;
    const rz = line.z - end.z;
    if (Math.cos(line.th - end.th) < SAME_WAY || Math.abs(-rx * dz + rz * dx) > line.w / 2 + LATERAL_PAD) continue;
    const before = -(rx * dx + rz * dz);
    if (before < -LANE_GRACE || before > Math.min(LINE_REACH, laneLength - 1)) continue;
    furthest = Math.max(furthest, before + LINE_MARGIN);
  }
  for (const zebra of near(zebras, end.x, end.z, ZEBRA_REACH + ZEBRA_HALF_DEPTH)) {
    const rx = zebra.x - end.x;
    const rz = zebra.z - end.z;
    if (Math.abs(Math.cos(zebra.th - end.th)) < SAME_WAY || Math.abs(-rx * dz + rz * dx) > zebra.width / 2 + LATERAL_PAD) continue;
    const nearEdge = -(rx * dx + rz * dz) + ZEBRA_HALF_DEPTH;
    if (nearEdge < 0 || nearEdge > Math.min(ZEBRA_REACH, laneLength - 1)) continue;   // a zebra beyond the lane's end is the next lane's
    furthest = Math.max(furthest, nearEdge + ZEBRA_MARGIN);
  }
  return furthest;
}

/**
 * The hold of every lane of `net` (a Float32Array by lane id): `stopLines` as `{ x, z, th, w }` (parseTraffic), `crossings` as the rows
 * `[x, z, deg, width, kind]` of data/crossings.json. A lane that no junction follows keeps DEFAULT_HOLD, so do lanes with nothing drawn
 * in reach.
 */
export function stopHolds(net, stopLines, crossings) {
  const holds = new Float32Array(net.laneCount).fill(DEFAULT_HOLD);
  if (net.laneCount === 0) return holds;
  const lines = indexOf(stopLines);
  const zebras = indexOf(crossings.map(([x, z, deg, width]) => ({ x, z, th: (deg * Math.PI) / 180, width })));
  for (let id = 0; id < net.laneCount; id++) {
    if (net.nextMovements(id).length === 0) continue;
    const length = net.lane(id).length;
    const furthest = furthestMark(net.posAt(id, length), lines, zebras, length);
    if (furthest <= DEFAULT_HOLD + REST_GAP) continue;
    holds[id] = Math.max(DEFAULT_HOLD, Math.min(furthest - REST_GAP, length - MIN_STAND - REST_GAP));   // on a short lane the car stands as far back as it fits
  }
  return holds;
}
