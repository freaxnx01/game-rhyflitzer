// #1535: the patrol's autopilot. It drives the page's own car simulation along a route with gas, brake and wheel, as a player
// keeping to the road would. It only puts the car somewhere (a `snap`) to turn round at a dead end of the route, to get a car
// going again that has not got STUCK_MOVE further in STUCK_SECONDS, or to bring back a car that has lost the route. Pure: no three.js, no DOM.

export const STUCK_SECONDS = 3;
const CRUISE = 9;              // m/s on a straight (about 32 km/h)
const CORNER = 6.5;            // m/s into a bend
const TIGHT = 4;               // m/s into a sharp corner
const BEND = 0.45;             // rad of heading change ahead that make a bend ...
const SHARP = 1.0;             // ... and a sharp corner
const PREVIEW = [4, 8, 12, 16, 20, 24];   // m ahead where the route's heading is read for the speed
const STEER_GAIN = 2.5;
const STEER_DEADBAND = 0.03;   // rad
const BEHIND = 5;              // m the progress search looks back ...
const AHEAD = 30;              // ... and ahead along the route
const UTURN_ANGLE = 2.4;       // rad: a vertex that turns the route this sharply is a turn on the spot
const UTURN_REACH = 2.5;       // m before such a vertex the car is turned round
const STUCK_MOVE = 1.5;        // m: a car that gets no further than this in STUCK_SECONDS is stuck (bouncing off a wall counts)
const STUCK_SKIP = 10;         // m a stuck car is put further along the route
const LOST = 25;               // m off the route before the car is brought back

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** A route as a path: its points without repeats, the arc length at each, the total length and its turns on the spot. */
export function createPath(points) {
  const pts = points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const heading = (i) => Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]);
  const uturns = [];
  for (let i = 1; i < pts.length - 1; i++) {
    if (Math.abs(wrap(heading(i) - heading(i - 1))) > UTURN_ANGLE) uturns.push({ s: cum[i], x: pts[i][0], z: pts[i][1], th: heading(i) });
  }
  return { pts, cum, length: cum[cum.length - 1] ?? 0, uturns };
}

// The segment index that arc length s falls on (binary search).
function segmentAt(path, s) {
  let lo = 0;
  let hi = path.pts.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (path.cum[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The point at arc length s (clamped to the path) and the heading of its segment: { x, z, th }. */
export function pointAt(path, s) {
  if (path.pts.length < 2) return path.pts.length ? { x: path.pts[0][0], z: path.pts[0][1], th: 0 } : { x: 0, z: 0, th: 0 };
  const clamped = clamp(s, 0, path.length);
  const i = segmentAt(path, clamped);
  const [ax, az] = path.pts[i];
  const [bx, bz] = path.pts[i + 1];
  const length = path.cum[i + 1] - path.cum[i];
  const u = length > 0 ? (clamped - path.cum[i]) / length : 0;
  return { x: ax + (bx - ax) * u, z: az + (bz - az) * u, th: Math.atan2(bz - az, bx - ax) };
}

// Where along [from, to] the route passes nearest the car; segments running against the car's heading only count if
// nothing else is near (so a route that comes back along the same street is not jumped onto).
function project(path, car, from, to) {
  let best = null;
  const first = segmentAt(path, Math.max(0, from));
  const last = segmentAt(path, Math.min(path.length, to));
  for (let i = first; i <= last; i++) {
    const [ax, az] = path.pts[i];
    const [bx, bz] = path.pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const length2 = dx * dx + dz * dz;
    const u = length2 === 0 ? 0 : clamp(((car.x - ax) * dx + (car.z - az) * dz) / length2, 0, 1);
    const against = Math.cos(Math.atan2(dz, dx) - car.th) < 0 ? 1000 : 0;
    const score = Math.hypot(car.x - ax - dx * u, car.z - az - dz * u) + against;
    if (!best || score < best.score) best = { score, s: path.cum[i] + u * Math.sqrt(length2) };
  }
  return best ? best.s : from;
}

// The speed to drive at: slower the more the route turns within the next 24 m.
function targetSpeed(path, s) {
  const here = pointAt(path, s).th;
  const turn = Math.max(...PREVIEW.map((d) => Math.abs(wrap(pointAt(path, s + d).th - here))));
  if (turn > SHARP) return TIGHT;
  return turn > BEND ? CORNER : CRUISE;
}

function driveTowards(path, car, s, speed) {
  const lookahead = clamp(4 + Math.abs(speed) * 0.6, 5, 14);
  const target = pointAt(path, s + lookahead);
  const error = wrap(Math.atan2(target.z - car.z, target.x - car.x) - car.th);
  const steer = Math.abs(error) < STEER_DEADBAND ? 0 : clamp(error * STEER_GAIN, -1, 1);
  const wanted = targetSpeed(path, s);
  return { gas: speed < wanted - 0.3 ? 1 : 0, brake: speed > wanted + 1.5 ? 1 : 0, steer, hb: 0, nitro: 0 };
}

const IDLE = { gas: 0, brake: 1, steer: 0, hb: 0, nitro: 0 };

/**
 * An autopilot on `path`: `step(P, dt)` reads the car (P in the game's convention: x, z, th, vx, vz) and gives `{ input, snap }`
 * -- the drive input for this step, and a pose `{ x, z, th, reason }` to put the car at ('uturn', 'stuck' or 'lost'), else null.
 * `s` is the progress along the path in metres, `seek(s)` moves it.
 */
export function createAutopilot(path) {
  let s = 0;
  let still = 0;
  let anchor = null;   // where the car was when `still` started counting
  let nextUturn = 0;

  function snapTo(at, reason, th) {
    s = clamp(at, 0, path.length);
    still = 0;
    anchor = null;
    const pose = pointAt(path, s);
    return { input: IDLE, snap: { x: pose.x, z: pose.z, th: th ?? pose.th, reason } };
  }

  return {
    get s() {
      return s;
    },
    get done() {
      return s >= path.length - 3;
    },
    seek(value) {
      s = clamp(value, 0, path.length);
      still = 0;
      anchor = null;
      nextUturn = path.uturns.findIndex((u) => u.s > s);
      if (nextUturn < 0) nextUturn = path.uturns.length;
    },
    step(car, dt) {
      if (this.done) return { input: IDLE, snap: null };
      s = Math.max(s, project(path, car, s - BEHIND, s + AHEAD));
      while (nextUturn < path.uturns.length && path.uturns[nextUturn].s < s - 1) nextUturn++;
      const uturn = path.uturns[nextUturn];
      if (uturn && uturn.s - s < UTURN_REACH) {
        nextUturn++;
        return snapTo(uturn.s + 0.5, 'uturn', uturn.th);
      }
      const here = pointAt(path, s);
      if (Math.hypot(car.x - here.x, car.z - here.z) > LOST) return snapTo(s, 'lost');
      const speed = car.vx * Math.cos(car.th) + car.vz * Math.sin(car.th);
      if (!anchor || Math.hypot(car.x - anchor.x, car.z - anchor.z) > STUCK_MOVE) {
        anchor = { x: car.x, z: car.z };
        still = 0;
      }
      still += dt;
      if (still >= STUCK_SECONDS - 1e-9) return snapTo(s + STUCK_SKIP, 'stuck');
      return { input: driveTowards(path, car, s, speed), snap: null };
    }
  };
}

const JOIN_GAP = 1;   // m: two pieces of a street join where their ends are no further apart than this

const polylineLength = (pts) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// The piece (oriented to start at the chain's end) whose nearer end joins `end`, or null.
function nextPiece(pieces, used, end, maxGap) {
  let best = null;
  pieces.forEach((pts, k) => {
    if (used.has(k)) return;
    const forward = distance(end, pts[0]);
    const backward = distance(end, pts[pts.length - 1]);
    const gap = Math.min(forward, backward);
    if (gap <= maxGap && (!best || gap < best.gap)) best = { k, gap, pts: forward <= backward ? pts : [...pts].reverse() };
  });
  return best;
}

function chainFrom(pieces, seed, maxGap) {
  const used = new Set([seed]);
  let chain = [...pieces[seed]];
  for (const reversed of [false, true]) {
    if (reversed) chain.reverse();
    for (let next = nextPiece(pieces, used, chain[chain.length - 1], maxGap); next; next = nextPiece(pieces, used, chain[chain.length - 1], maxGap)) {
      used.add(next.k);
      chain.push(...(next.gap === 0 ? next.pts.slice(1) : next.pts));
    }
  }
  return chain;
}

/**
 * #1551: the longest chain of the pieces of the street `name` joined end to end (gaps of at most 1 m): [[x, z], ...], [] for an unknown
 * name. `roads` are { n, pts: [[x, z], ...] }; the page turns map.json's flat `p` into pairs first. `maxGap` (m, default 1) is how far
 * apart two pieces' ends may be and still join: a street with dual carriageways and junction gaps (Badenerstrasse) needs about 60.
 */
export function streetPath(roads, name, maxGap = JOIN_GAP) {
  const pieces = roads.filter((road) => road.n === name && road.pts.length >= 2).map((road) => road.pts);
  let best = [];
  let bestLength = -1;
  for (let seed = 0; seed < pieces.length; seed++) {
    const chain = chainFrom(pieces, seed, maxGap);
    const length = polylineLength(chain);
    if (length > bestLength) {
      best = chain;
      bestLength = length;
    }
  }
  return best;
}
