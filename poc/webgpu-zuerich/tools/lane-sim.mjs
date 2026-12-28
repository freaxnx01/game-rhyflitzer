// #2783: the headless simulation of the lane network -- a test tool, not shipped to the page. N cars follow the lanes with the New
// York demo's Intelligent Driver Model (traffic.js: a 2.0, b 3.0, T 1.2, s0 2.0, aLat 3.5), turn at random along the movements, enter a
// junction one at a time (a car waits for every conflicting movement that has a car on it, and for room on its exit lane), stop at red
// signals (the invented phases of zuerich-signal-phase.js) and wait a second at a stop sign. Deterministic for a seed. It reports the
// cars that stand still too long (a gridlock) with their places, how far any car got from its rail, and the cost of a step.
//
//   node poc/webgpu-zuerich/tools/lane-sim.mjs poc/webgpu-zuerich/data/lanes.json [--cars 200] [--minutes 10] [--seed 1] [--around x,z,r]
//
// `--around` spawns (and respawns) the cars inside a circle, for a dense scene. The car-following model is the demo's; the junction
// rule is the simplest one that cannot put two crossing cars into a junction -- stage 2 replaces it with right of way.
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseLanes, CONTROL, KIND } from '../js/zuerich-lanes.js';
import { phaseAt } from '../js/zuerich-signal-phase.js';
import { nearestOnPolyline } from '../js/zuerich-lane-geom.js';

const DRIVER = { a: 2.0, b: 3.0, T: 1.2, s0: 2.0, aLat: 3.5 };
const CAR_LENGTH = 4.5;
const DT = 0.1;                 // s
const LOOKAHEAD = 60;           // m
const STUCK_SECONDS = 150;      // a car this long below 0.2 m/s is stuck (a red phase is 70 s at most)
const STOP_SIGN_WAIT = 1.0;     // s
const MAX_RATE = 1.05;          // times the speed limit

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

function idm(v, v0, gap, leaderSpeed) {
  const free = 1 - (v / Math.max(v0, 0.1)) ** 4;
  if (!Number.isFinite(gap)) return DRIVER.a * free;
  const star = DRIVER.s0 + Math.max(0, v * DRIVER.T + (v * (v - leaderSpeed)) / (2 * Math.sqrt(DRIVER.a * DRIVER.b)));
  return DRIVER.a * (free - (star / Math.max(gap, 0.1)) ** 2);
}

const bendCache = new WeakMap();
function bendSpeed(curve) {
  if (bendCache.has(curve)) return bendCache.get(curve);
  const speed = computeBendSpeed(curve);
  bendCache.set(curve, speed);
  return speed;
}

function computeBendSpeed(curve) {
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
  return worst > 1e-4 ? Math.sqrt(DRIVER.aLat / worst) : Infinity;
}

/** Runs the simulation: `{ cars, minutes, seed, around }` in, a report out (see the file header). `net` is a parsed lane network. */
export function simulate(net, options = {}) {
  const { cars: carCount = 200, minutes = 10, seed = 1, around = null } = options;
  const rand = seeded(seed);
  const usable = [];
  for (let id = 0; id < net.laneCount; id++) {
    const lane = net.lane(id);
    if (lane.length < CAR_LENGTH * 2 || net.nextMovements(id).length === 0 && !lane.exit) continue;
    if (around) {
      const p = net.posAt(id, lane.length / 2);
      if (Math.hypot(p.x - around[0], p.z - around[1]) > around[2]) continue;
    }
    usable.push(id);
  }
  if (usable.length === 0) throw new Error('no lane to put cars on');
  const onLane = new Map();       // lane id -> cars, ascending s
  const onMove = new Map();       // movement id -> cars, ascending ms
  const claims = new Map();       // movement id -> ids of the cars whose body is on it (front on it, or rear still on it)
  const list = [];
  const stats = { respawns: 0, junctionsCrossed: 0, deviation: 0, steps: 0, stuck: new Map(), maxStill: 0 };
  const laneCars = (id) => {
    if (!onLane.has(id)) onLane.set(id, []);
    return onLane.get(id);
  };
  const moveCars = (id) => {
    if (!onMove.has(id)) onMove.set(id, []);
    return onMove.get(id);
  };
  const pickMovement = (laneId) => {
    const options = net.nextMovements(laneId);
    if (options.length === 0) return null;
    const weights = options.map((id) => (net.movement(id).kind === KIND.STRAIGHT ? 3 : 1));
    let r = rand() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < options.length; i++) {
      r -= weights[i];
      if (r <= 0) return options[i];
    }
    return options[options.length - 1];
  };
  function place(car, laneId, s) {
    car.lane = laneId;
    car.s = s;
    car.move = null;
    car.plan = pickMovement(laneId);
    laneCars(laneId).push(car);
  }
  function spawn(car) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const id = usable[Math.floor(rand() * usable.length)];
      const lane = net.lane(id);
      const s = CAR_LENGTH + rand() * Math.max(0.1, lane.length - CAR_LENGTH);
      const there = laneCars(id);
      if (there.some((o) => Math.abs(o.s - s) < (attempt < 100 ? CAR_LENGTH * 2 + 4 : CAR_LENGTH + 1.5))) continue;
      place(car, id, s);
      there.sort((x, y) => x.s - y.s);
      return;
    }
    throw new Error('no room to spawn a car');
  }
  for (let i = 0; i < carCount; i++) {
    const car = { id: i, v: 0, s: 0, lane: -1, move: null, plan: null, ms: 0, tail: null, stopped: 0, wait: 0, still: 0, reason: '' };
    spawn(car);
    car.v = 3;
    list.push(car);
  }

  const claim = (id, car, on) => {
    if (!claims.has(id)) claims.set(id, new Set());
    if (on) claims.get(id).add(car.id);
    else claims.get(id).delete(car.id);
  };
  const held = (id) => (claims.get(id)?.size ?? 0) > 0;
  let waiters = new Map();        // movement id -> the longest wait (s) of a car at its line that a claim holds back, this step
  const conflictFree = (movement, car) => {
    let free = true;
    for (const { movement: other } of net.conflictsOf(movement)) {
      if (held(other)) free = false;
      else if ((waiters.get(other) ?? -1) > car.wait) free = false;   // first come, first served among cars that cannot go
    }
    if (!free) {
      waiters.set(movement, Math.max(waiters.get(movement) ?? 0, car.wait));
      return false;
    }
    // a car on the same movement is a leader, not a conflict; two cars about to merge into one lane are in the conflict list
    return !(onMove.get(movement)?.some((o) => o !== car && o.ms < CAR_LENGTH + 2));
  };
  const exitHasRoom = (movement) => {
    const m = net.movement(movement);
    const there = onLane.get(m.to);
    if (!there || there.length === 0) return true;
    return there[0].s - CAR_LENGTH > CAR_LENGTH + 2.5;
  };
  const signalState = (laneId, t) => {
    const control = net.controlOf(laneId);
    if (control.type !== CONTROL.SIGNAL) return 'green';
    const phase = phaseAt(control.group, t);
    const state = control.axis === 0 ? phase.axis0 : phase.axis1;
    return state === 'redAmber' ? 'red' : state;
  };

  /** Free road ahead of `car`: { gap, speed } of the nearest obstacle (car, stop line) within LOOKAHEAD, else gap Infinity. */
  function obstacle(car, t) {
    if (car.move !== null) return onMoveObstacle(car);
    const lane = net.lane(car.lane);
    const here = onLane.get(car.lane);
    const index = here.indexOf(car);
    let gap = Infinity;
    let speed = 0;
    if (index + 1 < here.length) {
      gap = here[index + 1].s - CAR_LENGTH - car.s;
      speed = here[index + 1].v;
    }
    const toEnd = lane.length - car.s;
    if (lane.exit) return { gap, speed };
    if (car.plan === null) return { gap: Math.min(gap, toEnd - 0.5), speed: 0 };
    if (toEnd > LOOKAHEAD || gap < toEnd) return { gap, speed };
    const verdict = mayEnter(car, toEnd, t);
    if (!verdict.go) {
      car.reason = verdict.why;
      return gap < toEnd - 1 ? { gap, speed } : { gap: toEnd - 1.0, speed: 0 };
    }
    car.reason = '';
    const movement = net.movement(car.plan);
    const ahead = onMove.get(car.plan);
    if (ahead && ahead.length) return { gap: Math.min(gap, toEnd + ahead[0].ms - CAR_LENGTH), speed: ahead[0].v };
    const next = onLane.get(movement.to);
    if (next && next.length) return { gap: Math.min(gap, toEnd + movement.length + next[0].s - CAR_LENGTH), speed: next[0].v };
    return { gap, speed };
  }
  function onMoveObstacle(car) {
    const movement = net.movement(car.move);
    const ahead = onMove.get(car.move);
    const index = ahead.indexOf(car);
    if (index + 1 < ahead.length) return { gap: ahead[index + 1].ms - CAR_LENGTH - car.ms, speed: ahead[index + 1].v };
    const next = onLane.get(movement.to);
    if (next && next.length) return { gap: movement.length - car.ms + next[0].s - CAR_LENGTH, speed: next[0].v };
    return { gap: Infinity, speed: 0 };
  }
  function mayEnter(car, toEnd, t) {
    const lane = net.lane(car.lane);
    const control = net.controlOf(car.lane);
    if (control.type === CONTROL.SIGNAL) {
      const state = signalState(car.lane, t);
      const brakeDistance = (car.v * car.v) / (2 * 3.0);
      if (state === 'red' || (state === 'amber' && brakeDistance < toEnd - 0.5)) return { go: false, why: 'red' };
    }
    if (toEnd > 1.5 + car.v * 0.4) return { go: true, why: '' };       // not at the line yet: the line's checks come near it
    if (control.type === CONTROL.STOP && car.stopped < STOP_SIGN_WAIT) return { go: false, why: 'stop' };
    if (!conflictFree(car.plan, car)) return { go: false, why: 'conflict' };
    if (!exitHasRoom(car.plan)) return { go: false, why: 'exit full' };
    return { go: lane.length >= 0, why: '' };
  }

  function enterMovement(car) {
    const movement = net.movement(car.plan);
    laneCars(car.lane).splice(laneCars(car.lane).indexOf(car), 1);
    car.move = car.plan;
    car.ms = car.s - net.lane(car.lane).length;
    car.stopped = 0;
    if (car.tail !== null) claim(car.tail, car, false);
    claim(car.move, car, true);
    moveCars(car.move).push(car);
    car.tail = car.move;
    stats.junctionsCrossed++;
    return movement;
  }
  function leaveMovement(car) {
    const movement = net.movement(car.move);
    const there = moveCars(car.move);
    there.splice(there.indexOf(car), 1);
    const toLane = movement.to;
    car.lane = toLane;
    car.s = car.ms - movement.length;
    car.move = null;
    const here = laneCars(toLane);
    here.push(car);
    here.sort((x, y) => x.s - y.s);
    car.plan = pickMovement(toLane);
  }

  const steps = Math.round((minutes * 60) / DT);
  const costs = [];
  let t = 0;
  for (let step = 0; step < steps; step++) {
    const started = performance.now();
    t += DT;
    const order = list.slice().sort((a, b) => b.wait - a.wait);
    waiters = new Map();
    const accel = new Map();
    for (const car of order) {
      const lane = net.lane(car.lane);
      const edgeSpeed = (lane.speed / 3.6) * MAX_RATE;
      const limit = car.move !== null ? Math.min(edgeSpeed, bendSpeed(net.curve(car.move))) : edgeSpeed;
      const ob = obstacle(car, t);
      accel.set(car, idm(car.v, limit, ob.gap, ob.speed));
      car.wait = car.v < 0.2 && car.reason ? car.wait + DT : 0;
    }
    for (const car of list) {
      const a = Math.max(accel.get(car), -9);
      car.v = Math.max(0, car.v + a * DT);
      const ds = car.v * DT;
      if (car.v < 0.2) {
        car.stopped += DT;
        car.still += DT;
      } else {
        car.stopped = 0;
        car.still = 0;
      }
      if (car.still > stats.maxStill) stats.maxStill = car.still;
      if (car.still >= STUCK_SECONDS && !stats.stuck.has(car.id)) stats.stuck.set(car.id, stuckRecord(net, car, t, claims, list));
      if (car.move !== null) {
        car.ms += ds;
        const movement = net.movement(car.move);
        if (car.ms >= movement.length) leaveMovement(car);
      } else {
        car.s += ds;
        const lane = net.lane(car.lane);
        if (car.s >= lane.length) {
          if (lane.exit || car.plan === null) {
            laneCars(car.lane).splice(laneCars(car.lane).indexOf(car), 1);
            if (car.tail !== null) claim(car.tail, car, false);
            car.tail = null;
            stats.respawns++;
            car.v = 3;
            spawn(car);
          } else {
            enterMovement(car);
          }
        }
      }
      if (car.tail !== null) releaseTail(car);
    }
    if (step % 50 === 0) checkDeviation(net, list, stats);
    costs.push(performance.now() - started);
    stats.steps++;
  }
  function releaseTail(car) {
    if (car.move === car.tail) return;
    const movement = net.movement(car.tail);
    if (car.lane === movement.to && car.s >= CAR_LENGTH) {
      claim(car.tail, car, false);
      car.tail = null;
    }
  }
  for (const record of stats.stuck.values()) record.stillAtEnd = Math.round(list[record.car].still);
  costs.sort((a, b) => a - b);
  const reasons = {};
  for (const car of list) if (car.still > 5) reasons[car.reason || 'queue'] = (reasons[car.reason || 'queue'] ?? 0) + 1;
  return {
    cars: carCount, minutes, seed, around, steps: stats.steps,
    junctionsCrossed: stats.junctionsCrossed, respawns: stats.respawns,
    stuckCars: stats.stuck.size, stuck: [...stats.stuck.values()],
    longestStillSeconds: Math.round(stats.maxStill), waitingAtEnd: reasons,
    maxDeviationFromRail: Number(stats.deviation.toFixed(4)),
    stepMs: { mean: Number((costs.reduce((a, b) => a + b, 0) / costs.length).toFixed(4)), p99: Number(costs[Math.floor(costs.length * 0.99)].toFixed(4)), max: Number(costs[costs.length - 1].toFixed(3)) }
  };
}

function stuckRecord(net, car, t, claims, list) {
  const pos = car.move !== null ? net.movementPosAt(car.move, car.ms) : net.posAt(car.lane, car.s);
  const record = { car: car.id, atSeconds: Math.round(t), x: Number(pos.x.toFixed(1)), z: Number(pos.z.toFixed(1)), lane: car.lane, movement: car.move, why: car.reason || 'queue' };
  if (car.move !== null) {
    const movement = net.movement(car.move);
    const exit = [...list].filter((o) => o.lane === movement.to && o.move === null).sort((a, b) => a.s - b.s)[0];
    const sameMove = list.filter((o) => o.move === car.move && o.ms > car.ms).sort((a, b) => a.ms - b.ms)[0];
    const lead = sameMove ?? exit;
    record.leader = lead ? { car: lead.id, still: Math.round(lead.still), lane: lead.lane, onMovement: lead.move, s: Number((lead.s ?? 0).toFixed(1)), why: lead.reason || 'queue', toLane: movement.to, exitLen: Number(net.lane(movement.to).length.toFixed(1)) } : null;
  }
  if (car.plan !== null && car.move === null) {
    const front = list.filter((o) => o.lane === car.lane && o.move === null && o.s > car.s).sort((a, b) => a.s - b.s)[0];
    if (front) record.front = { car: front.id, still: Math.round(front.still), why: front.reason || 'queue' };
    else {
      const movement = net.movement(car.plan);
      const exit = list.filter((o) => o.lane === movement.to && o.move === null).sort((a, b) => a.s - b.s)[0];
      const inside = list.filter((o) => o.move === car.plan).map((o) => o.id);
      record.atLine = { plan: car.plan, toLane: movement.to, junction: movement.junction, exitFirst: exit ? { car: exit.id, s: Number(exit.s.toFixed(1)), still: Math.round(exit.still), why: exit.reason || 'queue' } : null, insideMovement: inside, control: net.controlOf(car.lane).type, toEnd: Number((net.lane(car.lane).length - car.s).toFixed(1)) };
    }
    const blockers = [];
    for (const { movement } of net.conflictsOf(car.plan)) {
      for (const id of claims.get(movement) ?? []) {
        const other = list[id];
        blockers.push({ car: id, still: Math.round(other.still), lane: other.lane, onMovement: other.move, tail: other.tail, why: other.reason || 'queue' });
      }
    }
    record.blockedBy = blockers.slice(0, 4);
  }
  return record;
}

function checkDeviation(net, cars, stats) {
  for (const car of cars) {
    const line = car.move !== null ? net.curve(car.move) : net.rail(car.lane);
    const at = car.move !== null ? net.movementPosAt(car.move, car.ms) : net.posAt(car.lane, car.s);
    stats.deviation = Math.max(stats.deviation, nearestOnPolyline(line.pts, at.x, at.z).d);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const file = args.find((arg) => !arg.startsWith('--') && args[args.indexOf(arg) - 1]?.startsWith('--') !== true);
  const net = parseLanes(JSON.parse(readFileSync(file, 'utf8')));
  const around = option('around', null);
  const result = simulate(net, {
    cars: Number(option('cars', 200)), minutes: Number(option('minutes', 10)), seed: Number(option('seed', 1)),
    around: around ? around.split(',').map(Number) : null
  });
  console.log(JSON.stringify(result, null, 1));
}
