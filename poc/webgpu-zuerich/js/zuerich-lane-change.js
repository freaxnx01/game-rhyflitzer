// #2791 (stage 3a of #2782): lane changes and evading of the cars of the Zürich PoC. Pure: no three.js, no DOM; the simulation
// (zuerich-traffic-sim.js) owns the cars and hands this module what it needs (`host`).
//
//   * goal: a car that enters a road with several lanes in its direction picks the movement it will make at the end among all lanes of
//     the road; when that is not on its own lane it moves over, one lane at a time, as soon as the gap is there;
//   * pass: behind a clearly slower car it moves into a neighbouring lane that gives it clearly more acceleration (MOBIL, as the
//     New York demo's lane changes: poc/webgpu/js/traffic.js, MIT);
//   * evade: a car held up by the player's standing car for EVADE_WAIT seconds goes round it, through a neighbouring lane of its direction
//     when that is free there, else along the oncoming side when no oncoming car is near; with neither it waits.
// Every lane change is announced by the indicator for INDICATE seconds and takes SECONDS; it starts only into a gap where neither this car
// nor the new follower has to brake harder than B_SAFE, never within a junction, never in the last metres of a lane. The car stays on
// its old lane's list until the middle of the move (`lat`: its offset from the lane it is on, right positive) and is a leader for the
// cars of both lanes until it is across (`partial`).
// #2793: on a motorway a car keeps right (it moves into the right lane when that costs it nothing and nobody a hard brake) and passes on the
// left; it passes on the right only in a slow queue (both cars under SLOW_QUEUE).
import { CLASS, KIND } from './zuerich-lanes.js';
import { nearestOnPolyline } from './zuerich-lane-geom.js';

export const LC = Object.freeze({ GOAL: 1, PASS: 2, EVADE: 3, KEEP_RIGHT: 4 });
const SECONDS = 2.4;                    // s one lane change takes
const INDICATE = 1.0;                   // s the indicator blinks before the car moves
const COOLDOWN = 8;                     // s before a car changes lane again
const B_SAFE = -3.0;                    // m/s2: the hardest braking a lane change may cost the car or its new follower
const B_SAFE_GOAL = -4.0;               // m/s2: a car that must reach its turn lane accepts a little more
const GAIN = 0.6;                       // m/s2: the acceleration a pass has to win
const MIN_GAP = 2.0;                    // m: bumper to bumper in the new lane at the start
const PASS_SPEED_MARGIN = 2.0;          // m/s the leader is slower than the car wants
const PASS_LOOK = 30;                   // m: a leader this close is a reason to pass
const EVADE_WAIT = 1.5;                 // s a car stands before the player's car, and then goes round it
const EVADE_RAMP = 1.5;                 // m/s the car moves sideways when it goes round
const EVADE_MAX = 35;                   // s: a car that has not got past by then goes back to its lane
const ONCOMING_TIME = 9;                // s an oncoming car needs at most to meet the evading car
const ONCOMING_PAD = 25;                // m
const MIN_LANE_END = 20;                // m: no lane change closer to the end of the lane than this plus the speed's share
const GOAL_GIVE_UP = 30;                // m before the end where a car that did not reach its turn lane takes a turn of its own lane
const SLOW_QUEUE = 5;                   // m/s: both cars slower than this are a slow queue, where passing on the right is allowed
const KEEP_RIGHT_LOOK = 60;             // m: a leader on the right lane this close, slower than the car wants, keeps it where it is
const SIDE_MIN = 1.0;                   // m and
const SIDE_MAX = 6.0;                   // m: the distance between neighbouring lanes the change accepts (anything else is a data fault)
const smooth = (t) => t * t * (3 - 2 * t);
const rightOf = (th) => ({ x: -Math.sin(th), z: Math.cos(th) });

/**
 * `createLaneChanger(host)`: `host` = `{ net, laneCars(id), laneLen(id), infoOf(movement), limitOf(car), accelFor(car, gap, leaderSpeed),
 * ext, step, insertSorted, drop, boxGap, rand, why }` (`why`: the simulation's WHY codes). Returns `planFor`, `consider`, `advance`,
 * `limit` (the leaders it adds), `indicator`, `settle`.
 */
export function createLaneChanger(host) {
  const { net, laneCars, laneLen, infoOf, ext } = host;
  const partial = new Map();     // lane id -> cars that are partly in it (moving into it, or just out of it)
  const counts = { started: 0, finished: 0, cancelled: 0, goal: 0, pass: 0, evade: 0, evadeOncoming: 0, inJunction: 0, keepRight: 0 };

  const partialOn = (laneId) => partial.get(laneId) ?? [];
  const addPartial = (laneId, car) => { if (!partial.has(laneId)) partial.set(laneId, []); partial.get(laneId).push(car); };
  const dropPartial = (laneId, car) => {
    const list = partial.get(laneId);
    const i = list ? list.indexOf(car) : -1;
    if (i >= 0) list.splice(i, 1);
  };
  const mapS = (car, from, to) => (car.s * laneLen(to)) / laneLen(from);

  /** The lanes of the road in the car's direction, leftmost first. */
  function groupOf(laneId) {
    const group = [laneId];
    for (let l = net.lane(laneId).left; l >= 0 && group.length < 6; l = net.lane(l).left) group.unshift(l);
    for (let r = net.lane(laneId).right; r >= 0 && group.length < 6; r = net.lane(r).right) group.push(r);
    return group;
  }

  const weightOf = (movement) => (infoOf(movement).kind === KIND.STRAIGHT ? 3 : 1);

  // The movement a car makes when its own lane has none of the wanted kind: the straightest one, no random choice.
  function fallbackMovement(laneId) {
    const options = net.nextMovements(laneId);
    return options.find((id) => infoOf(id).kind === KIND.STRAIGHT) ?? options[0] ?? -1;
  }

  /** Chooses what the car does at the end of the lane it is on: `goal` (a lane of its road) and `goalMove`, `plan` as far as its own lane allows. */
  function planFor(car) {
    const options = [];
    let sum = 0;
    for (const laneId of groupOf(car.lane)) {
      for (const movement of net.nextMovements(laneId)) {
        options.push({ laneId, movement });
        sum += weightOf(movement);
      }
    }
    car.goal = -1;
    car.goalMove = -1;
    car.plan = -1;
    if (options.length === 0) return;
    let r = host.rand() * sum;
    let chosen = options[options.length - 1];
    for (const option of options) {
      r -= weightOf(option.movement);
      if (r <= 0) { chosen = option; break; }
    }
    car.goal = chosen.laneId;
    car.goalMove = chosen.movement;
    car.plan = chosen.laneId === car.lane ? chosen.movement : fallbackMovement(car.lane);
  }

  // The acceleration `car` would have behind `lead` (null: a free road) `gap` m ahead.
  const accelBehind = (car, lead, gap) => host.accelFor(car, lead ? gap : Infinity, lead ? lead.v : 0);

  // Whether an external box lies on the path of lane `target` around `sTarget` where the car would be.
  function externalOn(car, target, sTarget) {
    for (let e = 0; e < ext.count; e++) {
      const hit = nearestOnPolyline(net.rail(target).pts, ext.x[e], ext.z[e]);
      if (hit.d < ext.hw[e] + car.wid / 2 + 0.4 && Math.abs(hit.s - sTarget) < ext.hl[e] + car.len + 6) return true;
    }
    return false;
  }

  // Whether `car` may move into lane `target` now: a gap of MIN_GAP, nobody has to brake harder than `bSafe`, no external in the way.
  function laneSafe(car, target, bSafe) {
    const sTarget = mapS(car, car.lane, target);
    let lead = null;
    let back = null;
    for (const o of [...laneCars(target), ...partialOn(target)].sort((a, b) => a.s - b.s)) {
      if (o === car) continue;
      if (o.s > sTarget) { lead = lead && lead.s < o.s ? lead : o; } else if (!back || o.s > back.s) back = o;
    }
    const gapLead = lead ? lead.s - lead.len - sTarget : Infinity;
    const gapBack = back ? sTarget - car.len - back.s : Infinity;
    if (lead && (gapLead < MIN_GAP || accelBehind(car, lead, gapLead) < bSafe)) return false;
    if (back && (gapBack < MIN_GAP || accelBehind(back, car, gapBack) < bSafe)) return false;
    return !externalOn(car, target, sTarget);
  }

  const reachable = (laneId) => net.nextMovements(laneId).length > 0 && !net.lane(laneId).exit;
  const minToEnd = (car) => MIN_LANE_END + car.v * 3;

  function begin(car, target, reason) {
    const here = net.posAt(car.lane, car.s);
    const there = net.posAt(target, mapS(car, car.lane, target));
    const r = rightOf(here.th);
    const side = (there.x - here.x) * r.x + (there.z - here.z) * r.z;
    if (Math.abs(side) < SIDE_MIN || Math.abs(side) > SIDE_MAX) return false;
    car.lcTo = target;
    car.lcD = side;
    car.lcT = 0;
    car.lcDir = 1;
    car.lcWait = INDICATE;
    car.lcSwitched = false;
    car.lcReason = reason;
    counts.started++;
    if (reason === LC.GOAL) counts.goal++; else if (reason === LC.PASS) counts.pass++; else if (reason === LC.KEEP_RIGHT) counts.keepRight++; else counts.evade++;
    return true;
  }

  function sideNeighbour(car, towards) {
    const lane = net.lane(car.lane);
    const target = towards < 0 ? lane.left : lane.right;
    return target >= 0 && reachable(target) && !net.lane(target).exit ? target : -1;
  }

  // The lane next to the car's on the way to its goal, or -1.
  function towardsGoal(car) {
    const group = groupOf(car.lane);
    const at = group.indexOf(car.lane);
    const wanted = group.indexOf(car.goal);
    return wanted < 0 || wanted === at ? -1 : sideNeighbour(car, wanted < at ? -1 : 1);
  }

  function changeForGoal(car, toEnd) {
    if (toEnd < GOAL_GIVE_UP) {   // too late: it takes a turn its own lane has
      car.goal = car.lane;
      car.goalMove = fallbackMovement(car.lane);
      car.plan = car.goalMove;
      return;
    }
    const target = towardsGoal(car);
    if (target < 0 || toEnd < minToEnd(car) || !laneSafe(car, target, B_SAFE_GOAL)) return;
    begin(car, target, LC.GOAL);
  }

  // The first car ahead of `car` on its own lane (not on a junction), or null.
  function leaderOf(car) {
    const list = laneCars(car.lane);
    const i = list.indexOf(car);
    return i >= 0 && i + 1 < list.length ? list[i + 1] : null;
  }

  const isMotorway = (car) => net.lane(car.lane).cls === CLASS.MOTORWAY;

  // The sides a car may pass on: on a motorway the left, and the right only in a slow queue.
  const passSides = (car, slowQueue) => (!isMotorway(car) || slowQueue ? [-1, 1] : [-1]);

  // A car on a motorway that is not in the right lane moves right when nothing slower holds it up there or here (else it is passing).
  function keepRight(car, toEnd) {
    if (toEnd < minToEnd(car) || car.v < 2) return;
    const target = sideNeighbour(car, 1);
    if (target < 0 || !laneSafe(car, target, B_SAFE)) return;
    const wanted = host.limitOf(car);
    const own = leaderOf(car);
    if (own && own.s - own.len - car.s < PASS_LOOK + car.v && own.v < wanted - PASS_SPEED_MARGIN) return;
    const sT = mapS(car, car.lane, target);
    const lead = laneCars(target).find((o) => o.s > sT);
    if (lead && lead.s - lead.len - sT < KEEP_RIGHT_LOOK + car.v && lead.v < wanted - PASS_SPEED_MARGIN) return;
    begin(car, target, LC.KEEP_RIGHT);
  }

  function changeToPass(car, toEnd) {
    if (toEnd < minToEnd(car) || car.v < 2) return;
    const lead = leaderOf(car);
    if (!lead) return;
    const gap = lead.s - lead.len - car.s;
    const wanted = host.limitOf(car);
    if (gap > PASS_LOOK + car.v || lead.v > wanted - PASS_SPEED_MARGIN || car.v > lead.v + 3.5 && gap > 12) return;
    const stay = accelBehind(car, lead, gap);
    let best = stay + GAIN;
    let target = -1;
    const slowQueue = car.v < SLOW_QUEUE && lead.v < SLOW_QUEUE;
    for (const side of passSides(car, slowQueue)) {
      const candidate = sideNeighbour(car, side);
      if (candidate < 0 || !laneSafe(car, candidate, B_SAFE)) continue;
      const sT = mapS(car, car.lane, candidate);
      const ahead = laneCars(candidate).find((o) => o.s > sT);
      const gain = accelBehind(car, ahead ?? null, ahead ? ahead.s - ahead.len - sT : Infinity);
      if (gain > best) { best = gain; target = candidate; }
    }
    if (target >= 0) begin(car, target, LC.PASS);
  }

  // The oncoming lane next to the car's, on the same road: { lane, side } or null.
  function oncomingLane(car) {
    const lane = net.lane(car.lane);
    const here = net.posAt(car.lane, car.s);
    const r = rightOf(here.th);
    let best = null;
    for (const id of net.lanesOfEdge(lane.edge)) {
      if (net.lane(id).forward === lane.forward) continue;
      const there = net.posAt(id, laneLen(id) - car.s * laneLen(id) / laneLen(car.lane));
      const side = (there.x - here.x) * r.x + (there.z - here.z) * r.z;
      if (Math.abs(side) >= SIDE_MIN && Math.abs(side) <= SIDE_MAX && (!best || Math.abs(side) < Math.abs(best.side))) best = { lane: id, side };
    }
    return best;
  }

  // Whether no oncoming car can meet a car that goes round `blocker` (along `ahead` m from the car, `blockerLength` long) on lane `opposite`.
  function oncomingFree(car, opposite, ahead, blockerLength) {
    const length = laneLen(car.lane);
    const spanEnd = car.s + ahead + blockerLength + car.len + 6;
    const scale = length / laneLen(opposite);
    for (const o of laneCars(opposite)) {
      const x = (laneLen(opposite) - o.s) * scale;   // where it is, in the car's way along the road
      if (x > car.s - 12 && x - spanEnd < o.v * ONCOMING_TIME + ONCOMING_PAD) return false;
    }
    return true;
  }

  function evade(car, toEnd) {
    const e = car.blockExt;
    if (e !== 0 || Math.hypot(ext.vx[e], ext.vz[e]) > 0.5) return;
    for (const side of [-1, 1]) {
      const target = sideNeighbour(car, side);
      if (target >= 0 && toEnd > minToEnd(car) * 0.5 && laneSafe(car, target, B_SAFE_GOAL) && begin(car, target, LC.EVADE)) return;
    }
    const opposite = oncomingLane(car);
    const ahead = Math.hypot(ext.x[e] - car.x, ext.z[e] - car.z);
    if (!opposite || toEnd < ahead + 2 * ext.hl[e] + 40 || !oncomingFree(car, opposite.lane, ahead, 2 * ext.hl[e])) return;
    counts.evadeOncoming++;
    car.evading = true;
    car.evadeD = opposite.side;
    car.evadeFor = 0;
  }

  /** Looks at the car (every few steps): a lane change for its goal, to pass or to evade the player's car. */
  function consider(car) {
    if (car.lcTo >= 0 || car.evading || car.lcCool > 0 || car.move >= 0 || car.tail >= 0 || car.plan < 0) return;
    const lane = net.lane(car.lane);
    if (lane.exit || car.s < car.len + 6) return;
    const toEnd = laneLen(car.lane) - car.s;
    if (car.goal >= 0 && car.goal !== car.lane) return changeForGoal(car, toEnd);
    if (car.why === host.why.EXTERNAL && car.still > EVADE_WAIT) return evade(car, toEnd);
    if (car.v > 2 || car.why === 0) changeToPass(car, toEnd);
    if (car.lcTo < 0 && lane.cls === CLASS.MOTORWAY && car.why === 0) keepRight(car, toEnd);
  }

  function switchLane(car) {
    const from = car.lane;
    const to = car.lcTo;
    host.drop(laneCars(from), car);
    car.s = mapS(car, from, to);
    car.lane = to;
    host.insertSorted(laneCars(to), car, false);
    dropPartial(to, car);
    addPartial(from, car);
    car.lcSwitched = true;
    car.lcFrom = from;
    if (car.lcReason === LC.GOAL) car.plan = car.goal === to ? car.goalMove : fallbackMovement(to);
    else planFor(car);
  }

  function finish(car) {
    counts.finished++;
    if (car.move >= 0 || car.tail >= 0) counts.inJunction++;
    dropPartial(car.lcTo, car);
    if (car.lcFrom >= 0) dropPartial(car.lcFrom, car);
    car.lcFrom = -1;
    car.lcTo = -1;
    car.lcSwitched = false;
    car.lcDir = 1;
    car.lat = 0;
    car.lcT = 0;
    car.lcCool = COOLDOWN;
  }

  function cancel(car) {
    finish(car);
    counts.finished--;
    counts.cancelled++;
    car.lcCool = 3;
  }

  // The car moves sideways at the lane change's pace; it turns back when a car comes alongside before it is half way over.
  function moveSideways(car) {
    car.lcT += (car.lcDir * host.step) / SECONDS;
    if (car.lcDir < 0 && car.lcT <= 0) return cancel(car);
    if (!car.lcSwitched && car.lcT >= 0.5) switchLane(car);
    if (car.lcT >= 1) return finish(car);
    car.lat = car.lcSwitched ? -car.lcD * (1 - smooth(car.lcT)) : car.lcD * smooth(car.lcT);
    if (!car.lcSwitched && car.lcDir > 0 && beside(car)) car.lcDir = -1;
  }

  // Whether a car of the lane it moves into is alongside it now (a box gap under 0.3 m).
  function beside(car) {
    for (const o of laneCars(car.lcTo)) {
      if (Math.abs(o.x - car.x) < 8 && Math.abs(o.z - car.z) < 8 && host.boxGap(car, o) < 0.3) return true;
    }
    return false;
  }

  function startMoving(car) {
    if (!laneSafe(car, car.lcTo, car.lcReason === LC.GOAL ? B_SAFE_GOAL : B_SAFE) || laneLen(car.lane) - car.s < MIN_LANE_END * 0.5) return cancel(car);
    addPartial(car.lcTo, car);
  }

  // Whether the player's car is behind the evading car by now (its whole length and a margin), or gone.
  function passedBlocker(car) {
    const e = car.blockExt >= 0 ? car.blockExt : 0;
    if (e >= ext.count || Math.hypot(ext.vx[e], ext.vz[e]) > 1) return true;
    const along = (ext.x[e] - car.x) * Math.cos(car.th) + (ext.z[e] - car.z) * Math.sin(car.th);
    return along < -(ext.hl[e] + car.len * 0.5 + 0.5) || Math.hypot(ext.x[e] - car.x, ext.z[e] - car.z) > 45;
  }

  function goRoundOnTheOncomingSide(car) {
    car.evadeFor += host.step;
    if (car.evadeD !== 0 && (passedBlocker(car) || car.evadeFor > EVADE_MAX)) car.evadeD = 0;
    const move = Math.max(-EVADE_RAMP * host.step, Math.min(EVADE_RAMP * host.step, car.evadeD - car.lat));
    car.lat += move;
    if (car.evadeD === 0 && Math.abs(car.lat) < 0.01) {
      car.lat = 0;
      car.evading = false;
      car.lcCool = COOLDOWN;
    }
  }

  /** A car that reaches the end of its lane, or leaves the world, stops what it was doing: no lane change reaches into a junction. */
  function settle(car) {
    if (car.lcTo >= 0) finish(car);
    car.evading = false;
    car.evadeD = 0;
    car.lat = 0;
  }

  /** One fixed step for a car that is changing lanes or going round the player's car. */
  function advance(car) {
    if (car.lcCool > 0) car.lcCool -= host.step;
    if (car.evading) return goRoundOnTheOncomingSide(car);
    if (car.lcTo < 0) return;
    if (car.lcWait > 0) {
      car.lcWait -= host.step;
      if (car.lcWait <= 0) startMoving(car);
      return;
    }
    moveSideways(car);
  }

  /** Puts the cars that are partly in `car`'s lane (moving in, or just out) in front of it into `ob` when nearer than what `ob` has. */
  function limit(car, ob) {
    for (const o of partialOn(car.lane)) {
      if (o === car) continue;
      const s = o.lane === car.lane ? o.s : mapS(o, o.lane, car.lane);
      const gap = s - o.len - car.s;
      if (gap > -o.len && gap < ob.gap) { ob.gap = Math.max(gap, 0.05); ob.v = o.v; }
    }
    if (car.lcTo >= 0 && !car.lcSwitched && car.lcWait <= 0) {   // a car that is moving over looks at its new lane too
      const sT = mapS(car, car.lane, car.lcTo);
      const ahead = laneCars(car.lcTo).find((o) => o.s > sT);
      if (ahead && ahead.s - ahead.len - sT < ob.gap) { ob.gap = Math.max(ahead.s - ahead.len - sT, 0.05); ob.v = ahead.v; }
    }
  }

  /** -1 / 1 while the car signals a lane change or goes round the player's car (left / right), else 0. */
  function indicator(car) {
    if (car.lcTo >= 0) return car.lcD < 0 ? -1 : 1;
    return car.evading && car.evadeD !== 0 ? (car.evadeD < 0 ? -1 : 1) : 0;
  }

  return { planFor, consider, advance, limit, indicator, settle, counts };
}
