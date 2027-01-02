// #2791 (stage 3a of #2782): lane changes and evading in the cars' simulation (zuerich-traffic-sim.js, zuerich-lane-change.js), on lanes of
// the real network: 3530/3531 two straight lanes (free road, 60 km/h), 273/274 a left-or-right lane next to a right-only lane, 2495/2496
// a two-way road with one lane each way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLanes, KIND } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { createTrafficSim, boxGap, STEP } from '../poc/webgpu-zuerich/js/zuerich-traffic-sim.js';

const city = parseLanes(JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/lanes.json', import.meta.url), 'utf8')));
const LEFT_LANE = 3530;
const RIGHT_LANE = 3531;

const standExternal = (sim, index, lane, s, hl = 2.75, hw = 1.0) => {
  const p = city.posAt(lane, s);
  sim.setExternal(index, p.x, 0, p.z, p.th, hl, hw, 0, 0);
};
// Runs `seconds`, calling `watch(sim)` after every step; returns what `watch` collected.
const run = (sim, seconds, watch = () => {}) => { for (let i = 0; i < seconds / STEP; i++) { sim.step(); watch(sim); } };
// The car's turn is on its own lane: no lane change for its goal (the goal is picked among all lanes of the road at random).
const keepLane = (car) => {
  car.goal = car.lane;
  car.goalMove = city.nextMovements(car.lane).find((id) => city.movement(id).kind === KIND.STRAIGHT);
  car.plan = car.goalMove;
  return car;
};
const slow = (sim, lane, s, speed = 4) => {
  const car = sim.spawn(lane, s, speed, 1);
  assert.ok(car, `a car fits on lane ${lane} at ${s}`);
  car.v0 = speed / (city.lane(lane).speed / 3.6);   // v0 is the share of the lane's speed limit the driver goes
  return car;
};

test('sim_slowCarAheadOnTwoLanes_followerSignalsChangesLaneAndPasses', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 6 });
  const leader = slow(sim, RIGHT_LANE, 80);
  const follower = keepLane(sim.spawn(RIGHT_LANE, 40, 10, 1));
  let signalled = 0;
  let worst = Infinity;
  let changed = false;
  run(sim, 60, () => {
    if (follower.ind !== 0 && follower.move < 0) signalled++;
    if (follower.lane === LEFT_LANE) changed = true;
    worst = Math.min(worst, boxGap(follower, leader));
  });
  assert.ok(changed, 'the follower went into the left lane');
  assert.ok(signalled > 5, `it signalled before and during the change: ${signalled} steps`);
  assert.ok(worst > -0.05, `smallest gap between the two boxes: ${worst.toFixed(2)} m`);
  assert.ok(follower.move >= 0 || follower.lane !== RIGHT_LANE || follower.s > leader.s, 'and it is ahead of the slow car');
});

test('sim_bothLanesHaveSlowCars_followerStaysInItsLaneAndDoesNotSignal', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 6 });
  slow(sim, RIGHT_LANE, 80);
  slow(sim, LEFT_LANE, 80);
  const follower = keepLane(sim.spawn(RIGHT_LANE, 45, 8, 1));
  let signalled = 0;
  run(sim, 20, () => { if (follower.ind !== 0) signalled++; });
  assert.equal(follower.lane, RIGHT_LANE);
  assert.equal(signalled, 0);
});

test('sim_carBesideInTheTargetLane_noLaneChangeUntilTheGapIsThere', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 6 });
  slow(sim, RIGHT_LANE, 70);
  const beside = sim.spawn(LEFT_LANE, 44, 9, 1);
  beside.v0 = 9 / (city.lane(LEFT_LANE).speed / 3.6);
  const follower = keepLane(sim.spawn(RIGHT_LANE, 40, 9, 1));
  let worst = Infinity;
  run(sim, 40, () => { worst = Math.min(worst, boxGap(follower, beside)); });
  assert.ok(worst > -0.05, `smallest gap to the car beside: ${worst.toFixed(2)} m`);
});

test('sim_turnLaneIsTheOtherOne_carChangesToItBeforeTheJunctionWithTheIndicator', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 4 });
  const leftTurn = city.nextMovements(273).find((id) => city.movement(id).kind === KIND.LEFT);
  assert.ok(leftTurn !== undefined, 'lane 273 has a left turn, lane 274 has none');
  const car = sim.spawn(274, 30, 8, 1);
  car.goal = 273;
  car.goalMove = leftTurn;
  let signalledLeft = 0;
  let started = false;
  run(sim, 40, () => {
    if (car.ind < 0 && car.move < 0 && car.lane !== 273 || car.lane === 273 && car.ind < 0 && car.move < 0 && car.s < city.lane(273).length - 40) signalledLeft++;
    if (car.move >= 0) started = true;
    if (!started) assert.ok(car.tail < 0, 'never changes inside a junction');
  });
  assert.ok(signalledLeft > 3, `signalled left on the way: ${signalledLeft}`);
  assert.ok(car.lane === 273 || (car.move >= 0 && city.movement(car.move).from === 273), `the car is on the turn lane or in its turn: lane ${car.lane}`);
});

test('sim_standingPlayerInTheLane_carPassesThroughTheFreeNeighbourLane', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 4 });
  standExternal(sim, 0, RIGHT_LANE, 120);
  sim.setExternalCount(1);
  const car = keepLane(sim.spawn(RIGHT_LANE, 50, 9, 1));
  let worstExternal = Infinity;
  run(sim, 40, () => {
    const gap = Math.hypot(car.x - sim.ext.x[0], car.z - sim.ext.z[0]);
    worstExternal = Math.min(worstExternal, gap);
  });
  assert.ok(car.move >= 0 || car.s > 130 || car.lane !== RIGHT_LANE, `the car got past the standing player: lane ${car.lane} s ${car.s.toFixed(0)}`);
  assert.ok(worstExternal > 2.0, `never closer than 2 m to the player's car: ${worstExternal.toFixed(2)}`);
});

test('sim_standingPlayerAndEveryLaneBlocked_carWaitsBehindIt', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 4 });
  standExternal(sim, 0, RIGHT_LANE, 120);
  standExternal(sim, 1, LEFT_LANE, 120, 2.75, 1.0);
  const opposite = city.lanesOfEdge(city.lane(RIGHT_LANE).edge).filter((id) => city.lane(id).forward !== city.lane(RIGHT_LANE).forward);
  opposite.forEach((id, k) => standExternal(sim, 2 + k, id, city.lane(id).length - 120));
  sim.setExternalCount(2 + opposite.length);
  const car = keepLane(sim.spawn(RIGHT_LANE, 50, 9, 1));
  run(sim, 40);
  assert.ok(car.lane === RIGHT_LANE && car.move < 0 && car.s < 118, `the car waits behind it: lane ${car.lane} s ${car.s.toFixed(1)}`);
});

test('sim_standingPlayerOnATwoWayRoad_carPassesOnTheOncomingSideWhenItIsFree', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 4 });
  standExternal(sim, 0, 2495, 120);
  sim.setExternalCount(1);
  const car = sim.spawn(2495, 50, 8, 1);
  let worstExternal = Infinity;
  let beyondOnOwnLane = false;
  run(sim, 40, () => {
    worstExternal = Math.min(worstExternal, Math.hypot(car.x - sim.ext.x[0], car.z - sim.ext.z[0]));
    if (car.s > 135 && car.move < 0) beyondOnOwnLane = true;
  });
  assert.ok(beyondOnOwnLane || car.move >= 0, `the car got past it: s ${car.s.toFixed(0)}`);
  assert.ok(worstExternal > 1.9, `never closer than 1.9 m to the player's car: ${worstExternal.toFixed(2)}`);
});

test('sim_standingPlayerOnATwoWayRoad_oncomingCarBlocksTheEvadingOne', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 6 });
  standExternal(sim, 0, 2495, 120);
  sim.setExternalCount(1);
  const oncoming = sim.spawn(2496, city.lane(2496).length - 130, 8, 1);
  oncoming.v0 = 8 / (city.lane(2496).speed / 3.6);
  const car = sim.spawn(2495, 60, 3, 1);
  let worst = Infinity;
  run(sim, 8, () => { worst = Math.min(worst, boxGap(car, oncoming)); });
  assert.ok(worst > -0.05, `the two cars never meet on the oncoming side: ${worst.toFixed(2)} m`);
});

// #2793: motorway lanes: 562, 563, 564 are three straight lanes (left to right), 272 m long, 100 km/h.
const MOTORWAY_LEFT = 563;
const MOTORWAY_RIGHT = 564;
const spawnOnMotorway = (sim, lane, s, speed) => keepLane(sim.spawn(lane, s, speed, 1));
const stayPut = (car) => { car.lcCool = 1e6; return car; };   // a slow car that does not keep right out of the way

test('sim_motorwaySlowCarAheadInTheRightLane_followerPassesOnTheLeft', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 6 });
  const leader = stayPut(keepLane(slow(sim, MOTORWAY_RIGHT, 130, 7)));
  const follower = spawnOnMotorway(sim, MOTORWAY_RIGHT, 40, 14);
  let leftLane = false;
  run(sim, 30, () => { if (follower.lane === MOTORWAY_LEFT) leftLane = true; });
  assert.ok(leftLane, 'the follower went into the left lane to pass');
  assert.ok(follower.move >= 0 || follower.lane !== MOTORWAY_RIGHT || follower.s > leader.s, 'and it is ahead of the slow car');
});

test('sim_motorwaySlowCarAheadInTheLeftLane_followerDoesNotPassOnTheRight', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 6 });
  const leader = stayPut(keepLane(slow(sim, MOTORWAY_LEFT, 100, 9)));
  standExternal(sim, 0, 562, 100);   // a box stands in the lane further left (the beam of a roadworks truck), so only the right lane would be a way past
  sim.setExternalCount(1);
  const follower = spawnOnMotorway(sim, MOTORWAY_LEFT, 60, 14);
  let rightBeforePassing = false;
  run(sim, 25, () => { if (follower.lane === MOTORWAY_RIGHT && follower.s < leader.s) rightBeforePassing = true; });
  assert.equal(rightBeforePassing, false, 'no passing on the right, only in a slow queue');
});

test('sim_motorwayFreeLeftLane_carKeepsRight', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 6 });
  const car = spawnOnMotorway(sim, MOTORWAY_LEFT, 20, 12);
  let right = false;
  run(sim, 14, () => { if (car.lane === MOTORWAY_RIGHT) right = true; });
  assert.ok(right, 'a car in the left lane with nothing to pass moved to the right lane');
  assert.ok(sim.laneChanges.keepRight >= 1, 'and the change is counted as keeping right');
});
