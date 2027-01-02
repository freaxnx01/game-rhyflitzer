// #2783: the lane network parsed from a LAN1 document (tests/fixtures/lanes-cross.json: a cross of two residential roads, a signal head
// on the west arm, a stop sign on the north arm) -- the API stage 1b drives cars with.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLanes, EMPTY_LANES, KIND, CONTROL, CONFLICT, LEVEL } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';

const DOC = JSON.parse(readFileSync(new URL('./fixtures/lanes-cross.json', import.meta.url), 'utf8'));
const net = parseLanes(DOC);
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const lanes = () => Array.from({ length: net.laneCount }, (_, id) => net.lane(id));
const eastLane = () => lanes().find((lane) => lane.forward && Math.abs(net.posAt(lane.id, 0).th) < 0.01 && net.posAt(lane.id, 0).x < -40);

test('parseLanes_crossDocument_countsLanesMovementsAndJunction', () => {
  assert.equal(net.laneCount, 8);
  assert.equal(net.movementCount, 12);
  assert.equal(net.junctionCount, 1);
  assert.equal(net.edgeCount, 4);
});

test('parseLanes_badDocument_isTheEmptyNetwork', () => {
  for (const bad of [undefined, null, {}, 5, 'x', { format: 'LAN2' }, { format: 'LAN1', edges: 3 }]) assert.equal(parseLanes(bad), EMPTY_LANES);
  assert.equal(EMPTY_LANES.laneCount, 0);
  assert.deepEqual(EMPTY_LANES.nextMovements(0), []);
  assert.deepEqual(EMPTY_LANES.lanesNear(0, 0, 50), []);
  assert.equal(EMPTY_LANES.lane(0), null);
});

test('lane_eastboundLane_isOnTheSouthSideAndPointsEast', () => {
  const lane = eastLane();
  const start = net.posAt(lane.id, 0);
  assert.ok(start.z > 1 && start.z < 2, `right-hand lane of an east-bound road lies south: ${start.z}`);
  close(start.th, 0, 1e-9);
  assert.equal(lane.level, LEVEL.GROUND);
  assert.ok(lane.entry && !lane.exit, 'the lane starts at the frame edge: cars appear on it');
});

test('posAt_beyondTheLaneEnds_clampsToTheEnds', () => {
  const lane = eastLane();
  const end = net.posAt(lane.id, 1e9);
  assert.ok(end.x < 0 && end.x > -10, `the rail stops before the junction: ${end.x}`);
  assert.deepEqual(net.posAt(lane.id, -5), net.posAt(lane.id, 0));
});

test('nextMovements_approachLane_hasLeftStraightAndRight', () => {
  const lane = eastLane();
  const kinds = net.nextMovements(lane.id).map((id) => net.movement(id).kind).sort();
  assert.deepEqual(kinds, [KIND.LEFT, KIND.STRAIGHT, KIND.RIGHT]);
});

test('nextMovements_exitLane_isEmpty', () => {
  const exit = lanes().find((lane) => lane.exit);
  assert.deepEqual(net.nextMovements(exit.id), []);
});

test('movementPosAt_startAndEnd_meetTheRails', () => {
  for (let id = 0; id < net.movementCount; id++) {
    const movement = net.movement(id);
    const a = net.posAt(movement.from, 1e9);
    const b = net.posAt(movement.to, 0);
    const start = net.movementPosAt(id, 0);
    const end = net.movementPosAt(id, movement.length);
    close(start.x, a.x, 1e-6); close(start.z, a.z, 1e-6);
    close(end.x, b.x, 1e-6); close(end.z, b.z, 1e-6);
    assert.ok(movement.length > 0);
  }
});

test('movement_rightTurn_ends_south_whenComingFromTheWest', () => {
  const right = net.nextMovements(eastLane().id).map((id) => net.movement(id)).find((m) => m.kind === KIND.RIGHT);
  assert.ok(net.posAt(right.to, 0).z > 1);
  close(net.movementPosAt(right.id, right.length).th, Math.PI / 2, 0.1);
});

test('conflictsOf_straightMovement_conflictsWithTheCrossingOnesAndIsSymmetric', () => {
  const straight = net.nextMovements(eastLane().id).map((id) => net.movement(id)).find((m) => m.kind === KIND.STRAIGHT);
  const conflicts = net.conflictsOf(straight.id);
  assert.ok(conflicts.length >= 4);
  assert.ok(conflicts.every((c) => c.type === CONFLICT.CROSSING || c.type === CONFLICT.MERGE));
  for (const c of conflicts) assert.ok(net.conflictsOf(c.movement).some((back) => back.movement === straight.id && back.type === c.type));
  assert.ok(!conflicts.some((c) => net.movement(c.movement).from === straight.from), 'movements of one approach lane never conflict');
});

test('controlOf_signalHeadWest_stopSignNorth_priorityToTheRightElsewhere', () => {
  const west = eastLane();
  assert.deepEqual(net.controlOf(west.id), { type: CONTROL.SIGNAL, group: 5, axis: 0 });
  const north = lanes().find((lane) => lane.forward && Math.abs(net.posAt(lane.id, 0).th - Math.PI / 2) < 0.01 && net.posAt(lane.id, 0).z < -40);
  assert.equal(net.controlOf(north.id).type, CONTROL.STOP);
  const south = lanes().find((lane) => !lane.forward && Math.abs(net.posAt(lane.id, 0).th + Math.PI / 2) < 0.01 && net.posAt(lane.id, 0).z > 40);
  assert.equal(net.controlOf(south.id).type, CONTROL.PRIORITY_RIGHT);
});

test('junction_theOnlyOne_listsAllMovementsAtTheOrigin', () => {
  const junction = net.junction(0);
  assert.equal(junction.movements.length, 12);
  assert.ok(Math.hypot(junction.x, junction.z) < 1);
  assert.equal(net.junction(1), null);
});

test('lanesNear_pointOnTheRoad_findsNearestLanesFirst', () => {
  const found = net.lanesNear(-30, 1.4, 5);
  assert.ok(found.length >= 1);
  assert.ok(found[0].d < 0.1);
  assert.ok(found.every((hit, i) => i === 0 || found[i - 1].d <= hit.d));
  assert.deepEqual(net.lanesNear(-30, 1.4, 5, LEVEL.BRIDGE), []);
  assert.deepEqual(net.lanesNear(500, 500, 20), []);
});

test('exitsAndEntries_crossWithFourFrameEdgeArms_haveFourOfEach', () => {
  assert.equal(net.exits().length, 4);
  assert.equal(net.entries().length, 4);
});

test('lane_neighbours_areNegativeOneWhenThereIsOnlyOneLane', () => {
  for (const lane of lanes()) assert.deepEqual([lane.left, lane.right], [-1, -1]);
});

test('parseLanes_parseTime_isMeasured', () => {
  assert.ok(net.parseMs >= 0);
});

// #2791: the bake lists conflicts inside one junction only. Two merging movements of neighbouring junctions on the A1H slip road
// (movements 1769 and 1750 at (-5101.6, -2906.9), the exits 2307 and 2310 only 1.5 m apart) were not listed: cars of both drove through each other.
const city = parseLanes(JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/lanes.json', import.meta.url), 'utf8')));

test('conflictsOf_mergingMovementsOfNeighbouringJunctions_areListedBothWays', () => {
  // movements of two junctions whose curves end within 2 m of each other (#2791), found by what they are: ids change with every bake
  const across = [];
  for (let id = 0; id < city.movementCount; id++) {
    for (const c of city.conflictsOf(id)) if (city.movement(c.movement).junction !== city.movement(id).junction) across.push([id, c.movement]);
  }
  assert.ok(across.length > 20, `${across.length} merges across a junction boundary`);
  for (const [a, b] of across) assert.ok(city.conflictsOf(b).some((c) => c.movement === a), `${b} lists ${a}`);
});

test('conflictsOf_neighbouringJunctions_symmetricAndNeverWithTheSameApproachLane', () => {
  for (let id = 0; id < city.movementCount; id += 7) {
    for (const { movement: other } of city.conflictsOf(id)) {
      assert.ok(city.conflictsOf(other).some((c) => c.movement === id), `${other} lists ${id}`);
      assert.notEqual(city.movement(other).from, city.movement(id).from);
    }
  }
});

// #2793: the flyover slip road at (-5116, -2911): its two level 2 lanes run into ground lanes 5 m below with no ramp, so a car there
// jumped. data/lane-closures.json closes them to traffic by place; the lanes are found by place here too (ids change with every bake).
const closures = JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/lane-closures.json', import.meta.url), 'utf8')).closures;
const doc = JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/lanes.json', import.meta.url), 'utf8'));
const closedCity = parseLanes(doc, closures);
const laneAt = (x, z, level) => {
  let best = { d: Infinity, id: -1 };
  for (let id = 0; id < city.laneCount; id++) {
    if (city.lane(id).level !== level) continue;
    const middle = city.posAt(id, city.rail(id).length / 2);
    const d = Math.hypot(middle.x - x, middle.z - z);
    if (d < best.d) best = { d, id };
  }
  assert.ok(best.d < 1.5, `a level ${level} lane with its middle at (${x}, ${z})`);
  return best.id;
};
const FLYOVER = [laneAt(-5116, -2910, 2), laneAt(-5119, -2913, 2)];
const [SLIP, SLIP_BESIDE] = [laneAt(-5078, -2952, 0), laneAt(-5080, -2956, 0)];

test('parseLanes_closureAtTheFlyoverSlipRoad_closesTheTwoLevelTwoLanesOnly', () => {
  for (const id of FLYOVER) assert.equal(closedCity.lane(id).closed, true);
  for (const id of [laneAt(-5138, -2890, 0), SLIP, SLIP_BESIDE, laneAt(-5013, -2898, 0), laneAt(-5072, -2891, 0)]) {
    assert.notEqual(closedCity.lane(id).closed, true, `lane ${id} stays open`);
  }
  assert.equal(Array.from({ length: closedCity.laneCount }, (_, id) => closedCity.lane(id)).filter((lane) => lane.closed).length, 2);
});

test('parseLanes_closedLane_hasNoWayInOrOut_andTheLaneBeforeItIsAnExit', () => {
  assert.deepEqual(closedCity.nextMovements(FLYOVER[1]), []);
  assert.deepEqual(closedCity.nextMovements(SLIP_BESIDE), []);
  assert.equal(closedCity.lane(SLIP_BESIDE).exit, true, 'its cars leave the world at its end instead of standing at a dead end');
  assert.ok(closedCity.nextMovements(SLIP).length > 0, 'the ground lane after the flyover keeps its own ways');
});

test('parseLanes_withoutClosures_isTheSameNetworkAsBefore', () => {
  assert.equal(city.lane(FLYOVER[1]).closed, undefined);
  assert.equal(city.nextMovements(SLIP_BESIDE).length, 1);
});
