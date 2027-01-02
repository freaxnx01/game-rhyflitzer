// #2787 (stage 1b of #2782): the car traffic simulation of the Zürich PoC -- the cars on the lane network of #2783. Pure: no three.js,
// no DOM, so the page (zuerich-car-traffic.js), the headless tool (tools/lane-sim.mjs) and node --test run the very same code.
//
// Fixed step (STEP s), seeded, pooled: every car object is made once, nothing is allocated in `step` once the lane lists have
// grown. The model is the New York demo's (poc/webgpu/js/traffic.js, MIT, Mr.doob): the Intelligent Driver Model with a leader on
// the lane, on the movement the car is about to take, or on the lane behind it. Added here:
//   * junctions: a car enters a movement only when no conflicting movement holds a car (a claim), the exit lane has room and, among
//     cars that cannot go, the one waiting longest goes first;
//   * controls: red and amber signals (the lamps' own `phaseAt` of zuerich-signal-phase.js on the clock given to the sim), a stop
//     sign (a full stop of a second), give way / minor road (yield to approaching cars on the conflicting movements), priority to
//     the right, and the left turn on green yielding to oncoming cars; a car that waited WAIT_BREAK seconds stops yielding to
//     approaching cars (never to cars already in the junction): the deadlock breaker;
//   * externals: boxes that are not cars (the player's car, the drawn tram modules) and that a car must not drive into. They are
//     looked for along the car's own path, so a tram on a crossing stops a car as a leader would, and a car waits before a tram
//     that blocks its way. They are never touched.
// Right-hand traffic, x east, z south, heading th = atan2(dz, dx).
import { CONTROL, KIND, CONFLICT } from './zuerich-lanes.js';
import { PHASES, CYCLE, setOffset } from './zuerich-signal-phase.js';
import { KINDS, PALETTE, pickKind, pickColour } from './zuerich-car-kinds.js';
import { REST_GAP, DEFAULT_HOLD } from './zuerich-stop-points.js';
import { createLaneChanger } from './zuerich-lane-change.js';
import { mergeZones } from './zuerich-merge-zones.js';

export const STEP = 0.1;                // s: the fixed simulation step
export const WHY = Object.freeze({ NONE: 0, RED: 1, STOP: 2, CONFLICT: 3, EXIT_FULL: 4, YIELD: 5, EXTERNAL: 6, LEADER: 7 });

const DRIVER = { b: 3.0, T: 1.25, s0: REST_GAP, aLat: 3.0 };
const SCAN_METRES = 160;                // m: how far along its path a car looks for a car in the way
const LOOKAHEAD = 70;                   // m
const STOP_SIGN_WAIT = 1.0;             // s
const LINE_CHECK = 12;                  // m before a line from which a car looks at the junction (it stops 3 m before it)
const WAIT_BREAK = 6;                   // s a waiting car yields to approaching cars at most
const MAX_BRAKE = 9;                    // m/s2
export const AXLE_FRONT = 0.18;                // fractions of the car's length behind its front bumper: where the pose is taken
export const AXLE_REAR = 0.84;
const PROBE_STEP = 1.5;                 // m between the points looked at along the path for externals
const PROBE_REACH = 42;                 // m
const PROXIMITY_REACH = 14;             // m: cars farther than this (plus their length) are not looked at
const PROXIMITY_WAIT = 5;               // s
const BOLD_SECONDS = 6;                 // s: how long the car that waited longer than that goes on regardless of a lower-id car near its path
const SAME_LEVEL = 2.5;                 // m
const SPAWN_GAP = 1.5;                  // m: a new car's box keeps this far from every other car's
const EXTERNAL_NEAR = 60;               // m: an external farther from a car is not looked at
const ARRIVAL_TIE = 0.3;                // s: cars whose arrival at crossing lines differs by less arrive together
const ZIP_HEADWAY = 1.4;                // s: cars that reach the end of two merging movements this far apart zip into each other, they do not wait
const ZIP_BRAKE = -3.0;                 // m/s2: the hardest braking a zip may cost the follower
const APPROACH_SECONDS = 3.5;           // s: a car that reaches the line of a conflicting movement this soon, at speed, has the right of way
const ZONE_APPROACH = 25;               // m: before a merge zone the cars of the two lanes already look at each other (#2822)
const ZONE_ALONGSIDE = 1.5;             // m: cars of a merge zone this close to each other in distance to the lane's end are side by side: the one with the right of way goes first
const ZONE_SLOW = 1.5;                  // m/s: a car this slow, ahead of another, cannot make way: the other follows it
const CONSIDER_EVERY = 5;               // steps between two looks of a car at a lane change (0.5 s)
const MAX_EXTERNALS = 256;
const BEND_CACHE = new WeakMap();

/** A seeded random number generator (mulberry32): the same seed gives the same run. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The signal state of a group's axis at clock `t` without allocating: 0 red, 1 amber, 2 green (red-amber counts as red).
function signalState(group, axis, t) {
  const wrapped = (((t + setOffset(group)) % CYCLE) + CYCLE) % CYCLE;
  for (let i = 0; i < PHASES.length; i++) {
    const row = PHASES[i];
    if (wrapped >= row.from && wrapped < row.to) {
      const word = axis === 0 ? row.axis0 : row.axis1;
      return word === 'green' ? 2 : word === 'amber' ? 1 : 0;
    }
  }
  return 0;
}

function bendSpeed(curve) {
  const known = BEND_CACHE.get(curve);
  if (known !== undefined) return known;
  let worst = 0;
  const { pts } = curve;
  for (let i = 2; i < pts.length; i++) {
    const a = Math.atan2(pts[i - 1][1] - pts[i - 2][1], pts[i - 1][0] - pts[i - 2][0]);
    const b = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]);
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    let d = Math.abs(b - a);
    if (d > Math.PI) d = 2 * Math.PI - d;
    worst = Math.max(worst, seg > 0 ? d / seg : 0);
  }
  const speed = worst > 1e-4 ? Math.sqrt(DRIVER.aLat / worst) : Infinity;
  BEND_CACHE.set(curve, speed);
  return speed;
}

// The point at arc length `s` (clamped) of a `withTable` line into `out`: x, z and the segment's heading th.
function sample(line, s, out) {
  const { pts, cum } = line;
  const c = s < 0 ? 0 : s > line.length ? line.length : s;
  let lo = 1;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < c) lo = mid + 1;
    else hi = mid;
  }
  const a = pts[lo - 1];
  const b = pts[lo];
  const seg = cum[lo] - cum[lo - 1];
  const t = seg > 1e-9 ? (c - cum[lo - 1]) / seg : 0;
  out.x = a[0] + (b[0] - a[0]) * t;
  out.z = a[1] + (b[1] - a[1]) * t;
  out.th = Math.atan2(b[1] - a[1], b[0] - a[0]);
}

/** The separation of two cars' boxes in metres along the best separating axis (negative: they overlap by that much). */
export function boxGap(a, b) {
  let best = -Infinity;
  for (let k = 0; k < 4; k++) {
    const th = k < 2 ? a.th : b.th;
    const c = Math.cos(th + (k & 1) * Math.PI / 2);
    const s = Math.sin(th + (k & 1) * Math.PI / 2);
    const pa = projection(a, c, s);
    const pb = projection(b, c, s);
    const d = Math.abs((b.x - a.x) * c + (b.z - a.z) * s) - pa - pb;
    if (d > best) best = d;
  }
  return best;
}

function projection(box, c, s) {
  const fx = Math.cos(box.th);
  const fz = Math.sin(box.th);
  return Math.abs(fx * c + fz * s) * box.len / 2 + Math.abs(-fz * c + fx * s) * box.wid / 2;
}

/**
 * `createTrafficSim(net, { seed, clock, capacity, holds })`: the simulation on the lane network `net` (parseLanes). `clock()` is the signals'
 * clock in seconds (the page passes the lamps' own, so a frozen clock freezes the cars' signals too; without it the simulated time).
 * `holds` (zuerich-stop-points.js stopHolds) says per lane where a waiting car stands: its stop line and the zebra before the junction;
 * without it a car stands 3 m before the lane's end. Returns the car pool and the verbs: `spawn`, `remove`, `step`, `setExternal`.
 */
export function createTrafficSim(net, { seed = 1, clock = null, capacity = 200, holds = null } = {}) {
  const rand = seeded(seed);
  const pool = [];
  for (let i = 0; i < capacity; i++) pool.push(newCar(i));
  const free = [];
  for (let i = capacity - 1; i >= 0; i--) free.push(pool[i]);
  const active = [];
  const onLane = new Array(net.laneCount);       // lane id -> cars, ascending s (front bumper)
  const onMove = new Array(net.movementCount);   // movement id -> cars, ascending ms
  const claimed = new Int16Array(net.movementCount);
  let waitNow = new Float32Array(net.movementCount);
  let waitBefore = new Float32Array(net.movementCount);
  const lenOfLane = new Float64Array(net.laneCount).fill(-1);
  const moveInfo = new Array(net.movementCount);
  const ext = {
    count: 0, x: new Float64Array(MAX_EXTERNALS), z: new Float64Array(MAX_EXTERNALS), y: new Float64Array(MAX_EXTERNALS),
    th: new Float64Array(MAX_EXTERNALS), hl: new Float64Array(MAX_EXTERNALS), hw: new Float64Array(MAX_EXTERNALS),
    vx: new Float64Array(MAX_EXTERNALS), vz: new Float64Array(MAX_EXTERNALS)
  };
  const ob = { gap: Infinity, v: 0, why: 0 };
  const pt = { x: 0, z: 0, th: 0 };
  const pt2 = { x: 0, z: 0, th: 0 };
  const stats = { spawned: 0, removed: 0, junctionsCrossed: 0, steps: 0, maxStill: 0 };
  let time = 0;          // s of simulated time, the sum of STEP
  let signalTime = 0;    // s: the clock the signals read this step
  let stepNo = 0;

  function newCar(id) {
    return {
      id, active: false, kind: 0, colour: 0, len: 4.5, wid: 1.8, v0: 1, accel: 2, v: 0, a: 0, lane: -1, s: 0, move: -1, ms: 0, plan: -1,
      tail: -1, ready: false, near: false, stopped: 0, wait: 0, still: 0, bold: 0, why: 0, x: 0, z: 0, th: 0, px: 0, pz: 0, pth: 0, y: 0, py: 0, brake: false, ind: 0, age: 0,
      seen: 0, gone: false, hold: 0, served: false, pitch: 0, ppitch: 0, spin: 0, dx: 0, dz: 0, dy: 0, dth: 0,
      lat: 0, goal: -1, goalMove: -1, lcTo: -1, lcFrom: -1, lcT: 0, lcDir: 1, lcWait: 0, lcD: 0, lcCool: 0, lcSwitched: false, lcReason: 0,
      blockExt: -1, evading: false, evadeD: 0, evadeFor: 0
    };
  }
  const laneCars = (id) => onLane[id] ?? (onLane[id] = []);
  const moveCars = (id) => onMove[id] ?? (onMove[id] = []);
  const laneLen = (id) => (lenOfLane[id] >= 0 ? lenOfLane[id] : (lenOfLane[id] = net.lane(id).length));
  const infoOf = (id) => moveInfo[id] ?? (moveInfo[id] = (() => {
    const m = net.movement(id);
    return { from: m.from, to: m.to, kind: m.kind, length: m.length, conflicts: net.conflictsOf(id).map((c) => c.movement), across: new Set(net.conflictsOf(id).filter((c) => c.neighbour).map((c) => c.movement)), merges: net.conflictsOf(id).filter((c) => c.type === CONFLICT.MERGE && !c.neighbour).map((c) => c.movement), curve: net.curve(id) };
  })());
  const controls = new Array(net.laneCount);
  const controlOf = (lane) => controls[lane] ?? (controls[lane] = net.controlOf(lane));
  // How many metres before the lane's end the car's stop point lies earlier than the default one (the drawn stop line, the zebra).
  // A lane that runs into another (#2822) also keeps its waiting cars out of the merge zone: they stand before it.
  const zones = mergeZones(net);
  const zoneStops = new Float32Array(net.laneCount).fill(-1);
  const zoneStop = (lane) => {
    if (zoneStops[lane] < 0) zoneStops[lane] = zones.linksOf(lane).reduce((far, link) => Math.max(far, link.zone), 0);
    return zoneStops[lane];
  };
  const earlier = (lane) => Math.max(holds && holds[lane] > DEFAULT_HOLD ? holds[lane] - DEFAULT_HOLD : 0, zoneStop(lane));

  // The path point `back` metres behind the front bumper (back < 0: ahead of it, through the planned movement) into `out`.
  function pathPoint(car, back, out) {
    if (car.move >= 0) {
      const info = infoOf(car.move);
      const sm = car.ms - back;
      if (sm >= 0) {
        if (sm <= info.length) return sample(info.curve, sm, out);
        const into = sm - info.length;
        return sample(net.rail(info.to), Math.min(into, laneLen(info.to)), out);
      }
      return sample(net.rail(info.from), laneLen(info.from) + sm, out);
    }
    const sl = car.s - back;
    const len = laneLen(car.lane);
    if (sl >= 0) {
      if (sl <= len || car.plan < 0) return sample(net.rail(car.lane), sl, out);
      const info = infoOf(car.plan);
      const sm = sl - len;
      if (sm <= info.length) return sample(info.curve, sm, out);
      return sample(net.rail(info.to), Math.min(sm - info.length, laneLen(info.to)), out);
    }
    if (car.tail >= 0) {
      const info = infoOf(car.tail);
      const sm = info.length + sl;
      if (sm >= 0) return sample(info.curve, sm, out);
      return sample(net.rail(info.from), laneLen(info.from) + sm, out);
    }
    return sample(net.rail(car.lane), 0, out);
  }

  function placePose(car) {
    pathPoint(car, car.len * AXLE_FRONT, pt);
    pathPoint(car, car.len * AXLE_REAR, pt2);
    if (car.lat !== 0) {   // a lane change or going round the player's car: the car is beside its lane's rail
      pt.x -= Math.sin(pt.th) * car.lat; pt.z += Math.cos(pt.th) * car.lat;
      pt2.x -= Math.sin(pt2.th) * car.lat; pt2.z += Math.cos(pt2.th) * car.lat;
    }
    car.x = (pt.x + pt2.x) / 2;
    car.z = (pt.z + pt2.z) / 2;
    const dx = pt.x - pt2.x;
    const dz = pt.z - pt2.z;
    car.th = Math.hypot(dx, dz) > 0.2 ? Math.atan2(dz, dx) : pt.th;
  }

  const roomOn = (laneId, s, len, margin, speed) => {
    const options = net.nextMovements(laneId);   // cars still in the junction at the end of this lane are ahead of a car put near it
    for (let i = 0; i < options.length; i++) {
      const list = onMove[options[i]];
      if (list && list.length > 0 && laneLen(laneId) - s < margin + 2 * len) return false;
    }
    const here = onLane[laneId];
    if (!here) return true;
    for (let i = 0; i < here.length; i++) {
      const o = here[i];
      const behind = o.s < s;   // the car it is put in front of must be able to stop (b 3 m/s2), and it must not run into a slower leader
      const closing = behind ? Math.max(0, o.v * o.v - speed * speed) / 6 : Math.max(0, speed * speed - o.v * o.v) / 6;
      if (s - len - margin - (behind ? closing : 0) < o.s && o.s - o.len - margin - (behind ? 0 : closing) < s) return false;
    }
    return true;
  };

  /** Puts a new car on lane `laneId` with its front bumper at `s` m; null when there is no car free or no room (`margin`: the free metres it needs round it). */
  function spawn(laneId, s, speed = 3, kindOverride = -1, margin = -1) {
    if (free.length === 0) return null;
    const lane = net.lane(laneId);
    if (!lane || laneLen(laneId) < 6) return null;
    const kind = kindOverride >= 0 ? kindOverride : pickKind(rand());
    const spec = KINDS[kind];
    if (s < spec.len + 0.5 || s > laneLen(laneId)) return null;
    if (!roomOn(laneId, s, spec.len, margin >= 0 ? margin : 5 + speed * 0.8, speed)) return null;
    const car = free.pop();
    car.active = true;
    car.gone = false;
    car.kind = kind;
    car.colour = pickColour(rand());
    car.len = spec.len;
    car.wid = spec.wid;
    car.v0 = (0.9 + rand() * 0.2) * spec.vmax;
    car.accel = spec.accel;
    car.v = speed;
    car.a = 0;
    car.lane = laneId;
    car.s = s;
    car.move = -1;
    car.ms = 0;
    car.tail = -1;
    car.lat = 0;
    car.lcTo = car.lcFrom = car.blockExt = -1;
    car.lcT = car.lcWait = car.lcD = car.lcCool = car.evadeD = car.evadeFor = 0;
    car.lcDir = 1;
    car.lcSwitched = car.evading = false;
    changer.planFor(car);
    car.stopped = car.wait = car.still = car.age = car.hold = car.bold = 0;
    car.why = 0;
    car.brake = false;
    car.ind = 0;
    car.seen = 0;
    car.pitch = car.ppitch = car.spin = 0;
    car.served = false;
    car.ready = false;
    car.near = false;
    car.y = car.py = 0;
    placePose(car);
    for (let i = 0; i < active.length; i++) {   // not on top of a car of another lane (crossing lanes, a car in a junction)
      const o = active[i];
      if (Math.abs(o.x - car.x) < 9 && Math.abs(o.z - car.z) < 9 && boxGap(o, car) < (margin >= 0 ? 0 : SPAWN_GAP)) {
        car.active = false;
        free.push(car);
        return null;
      }
    }
    insertSorted(laneCars(laneId), car, false);
    car.px = car.x; car.pz = car.z; car.pth = car.th;
    active.push(car);
    stats.spawned++;
    return car;
  }

  function insertSorted(list, car, onMovement) {
    list.push(car);
    let i = list.length - 1;
    const key = (c) => (onMovement ? c.ms : c.s);
    while (i > 0 && key(list[i - 1]) > key(car)) {
      list[i] = list[i - 1];
      i--;
    }
    list[i] = car;
  }

  const drop = (list, car) => {
    const i = list.indexOf(car);
    if (i >= 0) list.splice(i, 1);
  };

  const claim = (id, delta) => { claimed[id] += delta; };

  // #2791: lane changes and evading (zuerich-lane-change.js)
  const changer = createLaneChanger({
    net, laneCars, laneLen, infoOf, ext, insertSorted, drop, boxGap, rand, why: WHY, step: STEP,
    limitOf: (car) => speedLimit(car),
    accelFor: (car, gap, leaderSpeed) => idmAccel(car, speedLimit(car), gap, leaderSpeed)
  });

  /** Takes a car out of the world (and back into the pool). */
  function remove(car) {
    if (!car.active) return;
    changer.settle(car);
    if (car.move >= 0) drop(moveCars(car.move), car);
    else if (car.lane >= 0) drop(laneCars(car.lane), car);
    if (car.move >= 0) claim(car.move, -1);
    if (car.tail >= 0 && car.tail !== car.move) claim(car.tail, -1);
    car.move = car.tail = -1;
    car.active = false;
    const i = active.indexOf(car);
    if (i >= 0) {
      active[i] = active[active.length - 1];
      active.pop();
    }
    free.push(car);
    stats.removed++;
  }

  // A claim on `other` that does not count the car's own: its tail may still be on a movement that conflicts with the next.
  const heldBy = (other, car) => claimed[other] - (car.tail === other || car.move === other ? 1 : 0) > 0;

  // The car that is coming at speed to the line of the movement `other` and reaches it within APPROACH_SECONDS, or null: a car that
  // stands at its line, or queues behind another, is not coming -- it is first come, first served with the claims.
  function approacherOn(other, car) {
    const from = infoOf(other).from;
    const here = onLane[from];
    if (!here) return null;
    const len = laneLen(from);
    for (let i = here.length - 1; i >= 0; i--) {
      const o = here[i];
      if (o === car || o.plan !== other) continue;
      return o.v > 1.0 && (len - o.s) / o.v < APPROACH_SECONDS ? o : null;
    }
    return null;
  }
  const approachingOn = (other, car) => approacherOn(other, car) !== null;

  // Whether `them` reaches its line clearly before `car` reaches its own (or at the same moment, with the lower id): two cars that arrive
  // together on crossing paths must not both go -- the one that loses would have to stop dead on the line, over the other's path.
  function arrivesFirst(them, car) {
    const theirs = (laneLen(them.lane) - them.s) / Math.max(them.v, 1);
    const mine = (laneLen(car.lane) - car.s) / Math.max(car.v, 1);
    return Math.abs(theirs - mine) <= ARRIVAL_TIE ? them.id < car.id : theirs < mine;
  }

  // Priority of an approach: a green signal and a free road are 3, priority to the right 2, everything that must give way 1.
  const rank = (type) => (type === CONTROL.GIVE_WAY || type === CONTROL.MINOR || type === CONTROL.STOP ? 1 : type === CONTROL.PRIORITY_RIGHT ? 2 : 3);

  const rightOf = (th) => ({ x: -Math.sin(th), z: Math.cos(th) });

  function mustYield(car, movement, control) {
    if (car.wait > WAIT_BREAK) return false;
    const info = infoOf(movement);
    const mine = rank(control.type);
    const left = info.kind === KIND.LEFT && control.type === CONTROL.SIGNAL;
    if (mine === 3 && !left) return false;
    for (let i = 0; i < info.conflicts.length; i++) {
      const other = info.conflicts[i];
      const them = approacherOn(other, car);
      if (them === null) continue;
      const theirs = rank(controlOf(infoOf(other).from).type);
      if (left) return true;
      if (theirs > mine) return true;
      if (theirs === mine && mine === 2) {
        const my = net.posAt(car.lane, laneLen(car.lane));
        const their = net.posAt(infoOf(other).from, laneLen(infoOf(other).from));
        const r = rightOf(my.th);
        if (Math.cos(their.th) * r.x + Math.sin(their.th) * r.z < -0.3) return true;
      }
      if (theirs >= mine && arrivesFirst(them, car)) return true;
    }
    return false;
  }

  // #2793: the metres a car on movement `id` (`ms` along it, -1: still before it, `toEnd` m from its line) has left to the end of it.
  const leftOn = (movement, ms, toEnd) => infoOf(movement).length - (ms < 0 ? -toEnd : ms);

  // Whether `car`, about to enter `movement`, can zip in with the cars that are on the merging movement `other`: every one of them
  // leaves it clearly before or clearly after the car, and the car behind has to brake no harder than ZIP_BRAKE for the one in front.
  // Cars whose tail only is on `other` are not counted by the zip: they are on the lane beyond, a leader as any other.
  function zipFits(movement, other, car) {
    const there = onMove[other];
    if (!there || there.length !== claimed[other] - (car.tail === other || car.move === other ? 1 : 0)) return false;
    const mine = leftOn(movement, -1, 0);
    for (let i = 0; i < there.length; i++) {
      const o = there[i];
      if (o === car) continue;
      const theirs = infoOf(other).length - o.ms;
      const gap = Math.abs(mine - theirs) - (theirs < mine ? o.len : car.len);
      const follower = theirs < mine ? car : o;
      const lead = theirs < mine ? o : car;
      if (gap < 1.5 || idmAccel(follower, speedLimit(follower), gap, lead.v) < ZIP_BRAKE) return false;
    }
    return true;
  }

  // The cars on merging movements that are nearer their common end than the car (`ms` along `movement`, or -1: `toEnd` m before it) are
  // leaders as well: the car zips in behind them.
  function mergeLeaders(car, movement, ms, toEnd) {
    const merges = infoOf(movement).merges;
    for (let i = 0; i < merges.length; i++) {
      const list = onMove[merges[i]];
      if (!list) continue;
      const mine = leftOn(movement, ms, toEnd);
      for (let k = 0; k < list.length; k++) {
        const o = list[k];
        if (o === car) continue;
        const gap = mine - (infoOf(merges[i]).length - o.ms) - o.len;
        if (infoOf(merges[i]).length - o.ms < mine && gap < ob.gap) { ob.gap = Math.max(gap, 0.05); ob.v = o.v; }
      }
    }
  }

  // #2822: the cars of a lane that runs into the lane of `car` (a merge zone: the two lanes lie closer than a car is wide) are leaders
  // as well, ordered by their distance to the lane's end. Of two cars the one nearer the end leads. Beside each other (less than
  // ZONE_ALONGSIDE apart) the car with the right of way leads and the one that gives way (the ramp) falls behind it, unless that one is
  // too slow to make way: then the other follows it. So of two cars exactly one follows the other, and never both.
  function zoneLeaders(car) {
    const links = zones.linksOf(car.lane);
    if (links.length === 0) return;
    const mine = laneLen(car.lane) - car.s;
    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      if (mine > link.zone + ZONE_APPROACH) continue;
      const other = link.lane;
      zoneLeadersOn(car, mine, link, onLane[other], laneLen(other), 1);
      const options = net.nextMovements(other);
      for (let m = 0; m < options.length; m++) zoneLeadersOn(car, mine, link, onMove[options[m]], 0, -1);
    }
  }

  // `list`: the cars on the lane (`length` m, their `s` along it) or, with `sign` -1, on a movement out of it (`ms` m beyond its end).
  function zoneLeadersOn(car, mine, link, list, length, sign) {
    if (!list) return;
    for (let k = 0; k < list.length; k++) {
      const o = list[k];
      if (o === car) continue;
      const theirs = sign > 0 ? length - o.s : -o.ms;
      if (theirs > link.theirs + ZONE_APPROACH) continue;
      const apart = theirs - mine;   // negative: `o` is nearer the end
      const follows = link.yields ? !(apart >= ZONE_ALONGSIDE || (apart > 0 && car.v < ZONE_SLOW)) : apart <= -ZONE_ALONGSIDE || (apart < 0 && o.v < ZONE_SLOW);
      const gap = -apart - o.len + Math.max(0, mine - link.overlap);   // until their boxes can touch the cars may lie beside each other: the gap where they start to touch counts
      if (follows && gap < ob.gap) { ob.gap = Math.max(gap, 0.05); ob.v = o.v; }
    }
  }

  // #2822: the same where lanes start beside each other (a slip road leaves the motorway): the cars of the other lane that are further
  // along than `car` (`s` m along `laneId`, negative: still in the movement before it) are leaders.
  function branchLeaders(car, laneId, s) {
    const links = zones.branchesOf(laneId);
    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      if (s - car.len > link.zone) continue;
      const list = onLane[link.lane];
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const o = list[k];
        if (o === car || o.s < s || (o.s === s && o.id > car.id)) continue;
        const gap = o.s - o.len - s;
        if (gap < ob.gap) { ob.gap = Math.max(gap, 0.05); ob.v = o.v; }
        break;
      }
    }
  }

  function conflictFree(movement, car) {
    const info = infoOf(movement);
    let free = true;
    for (let i = 0; i < info.conflicts.length; i++) {
      const other = info.conflicts[i];
      // Across the boundary of two junctions only a car that is IN the other movement counts, not one that waits for it (#2793): two
      // queues that wait for each other through a merge of neighbouring junctions would never move.
      if (heldBy(other, car) && !(info.merges.includes(other) && zipFits(movement, other, car))) free = false;
      else if (waitBefore[other] > car.wait + 0.05 && !info.across.has(other)) free = false;
    }
    if (!free) {
      if (waitNow[movement] < car.wait + 0.05) waitNow[movement] = car.wait + 0.05;
      return false;
    }
    const ahead = onMove[movement];
    if (ahead) for (let i = 0; i < ahead.length; i++) if (ahead[i] !== car && ahead[i].ms < car.len + 2) return false;
    return true;
  }

  function exitHasRoom(movement, car) {
    const there = onLane[infoOf(movement).to];
    if (!there || there.length === 0) return true;
    return there[0].s - there[0].len > car.len + 2.5;
  }

  // Whether `car`, `toEnd` metres from the stop point of its lane (the lane's end, or the drawn line before it), may go into its planned
  // movement; sets `car.why` when it may not. A car already beyond the stop point (`committed`) is not stopped by a lamp any more.
  function mayEnter(car, toEnd, committed) {
    const control = controlOf(car.lane);
    if (control.type === CONTROL.SIGNAL && !committed) {
      const state = signalState(control.group, control.axis, signalTime);
      const brake = (car.v * car.v) / (2 * 3.0);
      if (state === 0 || (state === 1 && brake < toEnd - 0.5)) return WHY.RED;
    }
    if (toEnd > LINE_CHECK + (car.v * car.v) / 5) return WHY.NONE;   // not near the line yet: braking from here is still gentle
    if (control.type === CONTROL.STOP && !car.served) {
      if (car.stopped < STOP_SIGN_WAIT) return WHY.STOP;
      car.served = true;   // the full stop is done: creeping up again does not start it over
    }
    if (!conflictFree(car.plan, car)) return WHY.CONFLICT;
    if (mustYield(car, car.plan, control)) return WHY.YIELD;
    if (!exitHasRoom(car.plan, car)) return WHY.EXIT_FULL;
    return WHY.NONE;
  }

  function leader(car) {
    ob.gap = Infinity;
    ob.v = 0;
    car.why = 0;
    car.blockExt = -1;
    if (car.move >= 0) return leaderOnMove(car);
    const here = onLane[car.lane];
    const index = here.indexOf(car);
    if (index + 1 < here.length) {
      const o = here[index + 1];
      ob.gap = o.s - o.len - car.s;
      ob.v = o.v;
    }
    changer.limit(car, ob);
    zoneLeaders(car);
    branchLeaders(car, car.lane, car.s);
    const lane = net.lane(car.lane);
    const toLaneEnd = laneLen(car.lane) - car.s;
    const extra = earlier(car.lane);
    const committed = extra > 0 && toLaneEnd - extra <= 0;   // past the drawn line: it goes on to the lane's end
    const toEnd = committed ? toLaneEnd : toLaneEnd - extra;  // to where it is to stop
    if (lane.exit) return;
    if (car.plan < 0) {
      if (toEnd - 0.5 < ob.gap) { ob.gap = toEnd - 0.5; ob.v = 0; }
      return;
    }
    if (toEnd > Math.max(LOOKAHEAD, car.v * 5) || ob.gap < toEnd) return;   // a car at 100 km/h looks 140 m ahead
    const why = mayEnter(car, toEnd, committed);
    if (why !== WHY.NONE) {
      car.why = why;
      if (ob.gap > toEnd - 1) { ob.gap = toEnd - 1; ob.v = 0; }
      return;
    }
    siblingsAhead(car, car.lane, -1, toEnd);
    mergeLeaders(car, car.plan, -1, toEnd);
    const info = infoOf(car.plan);
    const ahead = onMove[car.plan];
    if (ahead && ahead.length) {
      const g = toEnd + ahead[0].ms - ahead[0].len;
      if (g < ob.gap) { ob.gap = g; ob.v = ahead[0].v; }
      return;
    }
    scanAhead(toEnd + info.length, info.to);
  }

  // The first car on the road beyond `dist` m ahead, `laneId` being the lane the path reaches then, through short lanes and links
  // (the straightest way on where the car has not chosen yet): a car that comes fast out of a bend must see what stands on a short lane.
  function scanAhead(dist, laneId) {
    let lane = laneId;
    for (let hop = 0; hop < 5 && dist < SCAN_METRES && dist < ob.gap; hop++) {
      const list = onLane[lane];
      if (list && list.length > 0) {
        const g = dist + list[0].s - list[0].len;
        if (g < ob.gap) { ob.gap = g; ob.v = list[0].v; }
        return;
      }
      dist += laneLen(lane);
      const options = net.nextMovements(lane);
      if (options.length === 0 || net.lane(lane).exit) return;
      let m = options[0];
      for (let i = 0; i < options.length; i++) if (infoOf(options[i]).kind === KIND.STRAIGHT) { m = options[i]; break; }
      const inside = onMove[m];
      if (inside && inside.length > 0) {
        const g = dist + inside[0].ms - inside[0].len;
        if (g < ob.gap) { ob.gap = g; ob.v = inside[0].v; }
        return;
      }
      dist += infoOf(m).length;
      lane = infoOf(m).to;
    }
  }

  // Cars on the other movements out of the same lane start on the same path as the car's own: they are leaders as well. `ownMs` is
  // the car's place on its movement (-1: still on the lane, `toEnd` m from the line).
  function siblingsAhead(car, laneId, ownMs, toEnd) {
    const options = net.nextMovements(laneId);
    for (let i = 0; i < options.length; i++) {
      const list = onMove[options[i]];
      if (!list || options[i] === car.move || options[i] === car.plan && ownMs < 0) continue;
      for (let k = 0; k < list.length; k++) {
        const o = list[k];
        if (o === car) continue;
        const g = ownMs < 0 ? toEnd + o.ms - o.len : o.ms - o.len - ownMs;
        if (ownMs >= 0 && (o.ms <= ownMs || o.ms - ownMs > 14)) continue;
        if (g < ob.gap) { ob.gap = g; ob.v = o.v; }
        break;
      }
    }
  }

  function leaderOnMove(car) {
    const info = infoOf(car.move);
    branchLeaders(car, info.to, car.ms - info.length);
    siblingsAhead(car, info.from, car.ms, 0);
    mergeLeaders(car, car.move, car.ms, 0);
    const ahead = onMove[car.move];
    const index = ahead.indexOf(car);
    if (index + 1 < ahead.length) {
      const o = ahead[index + 1];
      const g = o.ms - o.len - car.ms;
      if (g < ob.gap) { ob.gap = g; ob.v = o.v; }
      return;
    }
    scanAhead(info.length - car.ms, info.to);
  }

  // The nearest external box on the car's path within PROBE_REACH: lowers `ob.gap` (and `ob.v`) when it is nearer than the leader.
  function externalAhead(car) {
    if (ext.count === 0) return;
    let near = 0;
    for (let e = 0; e < ext.count; e++) {
      if (Math.abs(ext.y[e] - car.y) > 2.5) continue;
      if (Math.hypot(ext.x[e] - car.x, ext.z[e] - car.z) > EXTERNAL_NEAR + ext.hl[e]) continue;
      near++;
    }
    if (near === 0) return;
    const hw = car.wid / 2 + 0.25;
    for (let d = 0.5; d <= PROBE_REACH && d < ob.gap + 2; d += PROBE_STEP) {
      pathPoint(car, -d, pt);
      if (car.lat !== 0) { pt.x -= Math.sin(pt.th) * car.lat; pt.z += Math.cos(pt.th) * car.lat; }   // beside its lane: the way it will drive
      for (let e = 0; e < ext.count; e++) {
        if (Math.abs(ext.y[e] - car.y) > 2.5) continue;
        const dx = pt.x - ext.x[e];
        const dz = pt.z - ext.z[e];
        const c = Math.cos(ext.th[e]);
        const s = Math.sin(ext.th[e]);
        if (Math.abs(dx * c + dz * s) > ext.hl[e] + 0.3 || Math.abs(-dx * s + dz * c) > ext.hw[e] + hw) continue;
        const gap = Math.max(0.05, d - 0.6);
        if (gap < ob.gap) {
          const fx = Math.cos(car.th);
          const fz = Math.sin(car.th);
          ob.gap = gap;
          ob.v = Math.max(0, ext.vx[e] * fx + ext.vz[e] * fz);
          car.why = WHY.EXTERNAL;
          car.blockExt = e;
        }
        return;
      }
    }
  }

  // Safety net for what the junction rules do not know: a car on another lane or movement whose box lies on this car's path within a few
  // metres (lanes of dual carriageways that overlap in a junction cluster, a car cutting a corner). Both brake; after a wait the car
  // with the higher id goes on, so two cars never hold each other for good.
  function carsOnPath(car) {
    if (car.still > PROXIMITY_WAIT * 3) car.bold = BOLD_SECONDS * 4;   // 24 s: goes on regardless of who is near its path
    else if (car.still > PROXIMITY_WAIT) car.bold = Math.max(car.bold, BOLD_SECONDS);   // 6 s: goes on if its id is the higher
    else if (car.bold > 0) car.bold -= STEP;
    const half = car.wid / 2;
    const fx = Math.cos(car.th);
    const fz = Math.sin(car.th);
    for (let k = 0; k < active.length; k++) {
      const o = active[k];
      if (o === car || o.lane === car.lane && o.move < 0 && car.move < 0) continue;
      const ax = o.x - car.x;
      const az = o.z - car.z;
      const reach = PROXIMITY_REACH + o.len + car.v + (car.v * car.v) / 6;   // a fast car must see a slow one in time to stop (b 3 m/s2)
      if (ax > reach || ax < -reach || az > reach || az < -reach) continue;
      if (Math.abs(o.y - car.y) > SAME_LEVEL || (car.bold > 0 && car.id > o.id) || car.bold > BOLD_SECONDS * 2) continue;
      const along = ax * fx + az * fz;
      if (along < -0.25 * o.len) continue;   // clearly behind the car: it is the other car's to look
      const across = Math.abs(-ax * fz + az * fx);
      if (Math.cos(o.th - car.th) < -0.5 && !car.evading && !o.evading) continue;   // opposite carriageway (but not a car that goes round the player's on the oncoming side): lanes that cut across each other in the data are not a reason to stop
      const ocos = Math.abs(Math.cos(o.th - car.th));
      const osin = Math.abs(Math.sin(o.th - car.th));
      const reachAcross = half + (o.wid / 2) * ocos + (o.len / 2) * osin - 0.05;
      if (across > reachAcross) continue;
      const gap = along - (car.len * 0.5) - ((o.len / 2) * ocos + (o.wid / 2) * osin);
      if (gap < ob.gap) { ob.gap = Math.max(gap, 0.05); ob.v = o.v * Math.max(0, Math.cos(o.th - car.th)); car.why = WHY.EXTERNAL; }
    }
  }

  // The Intelligent Driver Model's acceleration of `car` (speed limit `limit`) behind a leader `gap` m ahead going `leaderSpeed`.
  function idmAccel(car, limit, gap, leaderSpeed) {
    const v = car.v;
    const free = 1 - (v / Math.max(limit, 0.1)) ** 4;
    if (!Number.isFinite(gap)) return car.accel * free;
    const star = DRIVER.s0 + Math.max(0, v * DRIVER.T + (v * (v - leaderSpeed)) / (2 * Math.sqrt(car.accel * DRIVER.b)));
    return car.accel * (free - (star / Math.max(gap, 0.1)) ** 2);
  }

  const idm = (car, limit) => idmAccel(car, limit, ob.gap, ob.v);

  function enterMovement(car) {
    const lane = laneCars(car.lane);
    drop(lane, car);
    car.move = car.plan;
    car.ms = car.s - laneLen(car.lane);
    car.stopped = 0;
    car.served = false;
    if (car.tail >= 0) claim(car.tail, -1);
    claim(car.move, 1);
    insertSorted(moveCars(car.move), car, true);
    car.tail = car.move;
    stats.junctionsCrossed++;
  }

  function leaveMovement(car) {
    const info = infoOf(car.move);
    drop(moveCars(car.move), car);
    car.lane = info.to;
    car.s = car.ms - info.length;
    car.move = -1;
    insertSorted(laneCars(car.lane), car, false);
    changer.planFor(car);
  }

  function releaseTail(car) {
    if (car.tail < 0 || car.move === car.tail) return;
    const info = infoOf(car.tail);
    if (car.lane === info.to && car.s >= car.len + 3) {   // the rear is 3 m clear of the junction: the area is wider than the curves
      claim(car.tail, -1);
      car.tail = -1;
    }
  }

  const speedLimit = (car) => {
    const lane = car.move >= 0 ? net.lane(infoOf(car.move).from) : net.lane(car.lane);
    const kmh = lane.speed > 0 ? lane.speed : 50;
    const limit = (kmh / 3.6) * 1.0 * car.v0;
    return car.move >= 0 ? Math.min(limit, bendSpeed(infoOf(car.move).curve)) : limit;
  };

  function indicatorOf(car) {
    const changing = changer.indicator(car);
    if (changing !== 0) return changing;
    if (car.plan < 0 && car.move < 0) return 0;
    const movement = car.move >= 0 ? car.move : car.plan;
    if (car.move < 0 && laneLen(car.lane) - car.s > 40) return 0;
    const kind = infoOf(movement).kind;
    return kind === KIND.LEFT ? -1 : kind === KIND.RIGHT ? 1 : 0;
  }

  /** One fixed step of STEP seconds. Cars that leave the world on an exit lane get `gone` set and are removed after the step. */
  function step() {
    time += STEP;
    signalTime = clock ? clock() : time;
    stepNo++;
    const swap = waitBefore;
    waitBefore = waitNow;
    waitNow = swap;
    waitNow.fill(0);
    const n = active.length;
    for (let i = 0; i < n; i++) {
      const car = active[i];
      if ((stepNo + car.id) % CONSIDER_EVERY === 0) changer.consider(car);
      leader(car);
      externalAhead(car);
      carsOnPath(car);
      const limit = speedLimit(car);
      const a = Math.max(idm(car, limit), -MAX_BRAKE);
      car.a = a;
      // a car held at its line accrues a wait: the longest-waiting goes first among those that cannot go, and a long wait ends yielding
      const atLine = car.move < 0 && car.plan >= 0 && car.v < 0.3 && laneLen(car.lane) - car.s - earlier(car.lane) < 8;
      car.wait = atLine || (car.v < 0.2 && car.why !== 0) ? car.wait + STEP : 0;
    }
    for (let i = 0; i < n; i++) {
      const car = active[i];
      car.px = car.x; car.pz = car.z; car.pth = car.th; car.py = car.y;
      car.v = Math.max(0, car.v + car.a * STEP);
      const ds = car.v * STEP;
      car.age += STEP;
      if (car.v < 0.2) {
        car.stopped += STEP;
        car.still += STEP;
        if (car.still > stats.maxStill) stats.maxStill = car.still;
      } else {
        car.stopped = 0;
        car.still = 0;
      }
      car.brake = car.a < -0.6 || (car.v < 0.3 && car.why !== 0);
      if (car.move >= 0) {
        car.ms += ds;
        if (car.ms >= infoOf(car.move).length) leaveMovement(car);
      } else {
        car.s += ds;
        const len = laneLen(car.lane);
        changer.advance(car);
        if (car.s >= len) {
          changer.settle(car);
          if (net.lane(car.lane).exit || car.plan < 0) car.gone = true;
          else if (conflictFree(car.plan, car) && exitHasRoom(car.plan, car)) enterMovement(car);
          else {   // the decisions of this step were made before any car moved: a car that went in a moment ago closes the door
            car.s = len - 0.05;
            car.v = 0;
            car.why = WHY.CONFLICT;
          }
        }
      }
      releaseTail(car);
      car.ind = indicatorOf(car);
      placePose(car);
    }
    for (let i = active.length - 1; i >= 0; i--) if (active[i].gone) remove(active[i]);
    stats.steps++;
  }

  /** What holds `car` back, for the tools and the tests: the plan, its conflicts with their claims, the waits and who is on them. */
  function explain(car) {
    const out = { id: car.id, lane: car.lane, s: car.s, move: car.move, plan: car.plan, why: car.why, wait: car.wait, conflicts: [] };
    if (car.plan >= 0) {
      const info = infoOf(car.plan);
      out.exitCars = (onLane[info.to] ?? []).map((o) => ({ id: o.id, s: o.s, v: o.v, still: o.still }));
      out.exitLen = laneLen(info.to);
      for (const other of info.conflicts) {
        out.conflicts.push({ move: other, claimed: claimed[other], wait: waitBefore[other], cars: (onMove[other] ?? []).map((o) => o.id), approaching: approachingOn(other, car) });
      }
    }
    return out;
  }

  return {
    explain,
    net,
    cars: active,
    ext,
    stats,
    /** Lane changes so far: started, finished, cancelled, by goal / pass / evade, going round on the oncoming side, finished inside a junction. */
    laneChanges: changer.counts,
    get time() { return time; },
    spawn,
    remove,
    step,
    laneCars: (id) => onLane[id] ?? [],
    /** The point `back` m behind the car's front bumper along its own path (`out` gets x, z, th): the axle points are `len * 0.18` and `len * 0.84`. */
    pathAt: (car, back, out) => pathPoint(car, back, out),
    /** Sets external `i` (the player's car, a tram module): centre, height, heading, half length, half width, velocity. */
    setExternal(i, x, y, z, th, hl, hw, vx, vz) {
      ext.x[i] = x; ext.y[i] = y; ext.z[i] = z; ext.th[i] = th; ext.hl[i] = hl; ext.hw[i] = hw; ext.vx[i] = vx; ext.vz[i] = vz;
    },
    setExternalCount(count) { ext.count = Math.min(count, MAX_EXTERNALS); },
    maxExternals: MAX_EXTERNALS,
    random: rand,
    palette: PALETTE
  };
}
