// #2787: the cars' simulation (zuerich-traffic-sim.js, shared with tools/lane-sim.mjs): determinism, no overlap, red light, the player's
// car and a tram as obstacles, and the manager's heights under a deck.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLanes } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { createTrafficSim, boxGap, STEP, WHY } from '../poc/webgpu-zuerich/js/zuerich-traffic-sim.js';
import { createCarTraffic } from '../poc/webgpu-zuerich/js/zuerich-car-traffic.js';
import { CYCLE } from '../poc/webgpu-zuerich/js/zuerich-signal-phase.js';
import { simulate } from '../poc/webgpu-zuerich/tools/lane-sim.mjs';

const cross = parseLanes(JSON.parse(readFileSync(new URL('./fixtures/lanes-cross.json', import.meta.url), 'utf8')));
const city = parseLanes(JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/lanes.json', import.meta.url), 'utf8')));

const run = (sim, seconds) => { for (let i = 0; i < seconds / STEP; i++) sim.step(); };
const driveOn = (net, lane, s, speed = 10) => {
  const sim = createTrafficSim(net, { seed: 1, capacity: 8 });
  const car = sim.spawn(lane, s, speed);
  assert.ok(car, 'a car fits on the lane');
  return { sim, car };
};
const boxAt = (net, lane, s, hl, hw) => {
  const p = net.posAt(lane, s);
  return [p.x, 0, p.z, p.th, hl, hw, 0, 0];
};

test('sim_sameSeed_givesTheSameCars', () => {
  const make = () => {
    const sim = createTrafficSim(cross, { seed: 5, capacity: 20 });
    for (let i = 0; i < 12; i++) sim.spawn(i % 2 ? 0 : 3, 8 + i * 3, 6);
    run(sim, 60);
    return sim.cars.map((c) => [c.id, c.x.toFixed(3), c.z.toFixed(3), c.v.toFixed(3)]);
  };
  assert.deepEqual(make(), make());
});

test('sim_tenMinutesOnTheCross_carsNeverOverlap', () => {
  const result = simulate(cross, { cars: 16, minutes: 10, seed: 3 });
  assert.equal(result.stuckCars, 0);
  assert.ok(result.minGapMetres > -0.05, `smallest gap between car boxes: ${result.minGapMetres}`);
});

for (const [name, at] of [['Bellevue', [164, 533, 400]], ['Bahnhofquai', [-69, -635, 400]]]) {
  test(`sim_threeMinutesAtDenseCity_${name}_noJamAndNoDeepOverlap`, () => {
    const result = simulate(city, { cars: 60, minutes: 3, seed: 3, around: at });
    assert.equal(result.stuckCars, 0);
    assert.ok(result.minGapMetres > -0.7, `smallest gap between car boxes: ${result.minGapMetres}`);
  });
}

test('sim_threeMinutesOnTheMotorway_noJam', () => {
  const result = simulate(city, { cars: 60, minutes: 3, seed: 3, around: [-5313, -3110, 500] });
  assert.equal(result.stuckCars, 0);
});

test('sim_redSignal_carStopsAtTheLine_greenLetsItThrough', () => {
  const stops = [];
  const passes = [];
  for (let t = 0; t < CYCLE; t += 5) {
    const sim = createTrafficSim(cross, { seed: 1, clock: () => t, capacity: 4 });
    const car = sim.spawn(0, 14, 12);
    for (let i = 0; i < 80; i++) sim.step();   // 8 s: the clock stands still, the lamps too
    const length = cross.lane(0).length;
    if (car.lane === 0 && car.move < 0) { stops.push(t); assert.ok(car.s <= length - 2, `stopped before the line: ${car.s}`); assert.ok(car.v < 0.5); }
    else passes.push(t);
  }
  assert.ok(stops.length > 0, 'at some times the lamp is red');
  assert.ok(passes.length > 0, 'at some times the lamp is green');
});

test('sim_playerCarInTheLane_carBrakesAndStopsBehindIt', () => {
  const { sim, car } = driveOn(cross, 3, 6, 12);
  sim.setExternal(0, ...boxAt(cross, 3, 40, 2.75, 1.0));
  sim.setExternalCount(1);
  run(sim, 15);
  assert.ok(car.v < 0.1, `the car stands: ${car.v}`);
  const ext = boxAt(cross, 3, 40, 2.75, 1.0);
  const gap = Math.hypot(car.x - ext[0], car.z - ext[2]) - car.len / 2 - 2.75;
  assert.ok(gap > 0.3, `it keeps ${gap.toFixed(2)} m from the player's car`);
  assert.equal(car.why, WHY.EXTERNAL);
});

test('sim_tramOnTheWay_carWaitsAndDrivesOnWhenItIsGone', () => {
  const { sim, car } = driveOn(cross, 3, 6, 12);
  sim.setExternal(0, ...boxAt(cross, 3, 30, 15, 1.2));
  sim.setExternalCount(1);
  run(sim, 12);
  assert.ok(car.v < 0.1 && car.lane === 3, 'the car waits before the tram');
  sim.setExternalCount(0);
  run(sim, 10);
  assert.ok(car.lane !== 3 || car.s > 30, 'the car drives on once the way is free');
});

test('traffic_underADeck_carsStayOnTheGroundNotOnTheDeck', () => {
  const groundAt = (x, z, hint) => (hint > 5 ? 8 : 0);   // a deck at 8 m over the whole cross, ground at 0
  const view = { bridges: { groundAt }, heightAt: () => 0, groundReady: () => true };
  const stubMesh = () => ({ begin() {}, draw() {}, end() {}, drawn: 0, dispose() {} });
  const traffic = createCarTraffic({ scene: {}, view, loadNet: async () => cross, createMesh: stubMesh, count: 6, seed: 2 });
  return traffic.set(true).then(() => {
    const focus = { x: 100, y: 0, z: 0 };
    for (let i = 0; i < 400; i++) traffic.update(0.1, focus, focus, false, { x: 100, y: 0, z: 0, th: 0 });
    const cars = traffic.snapshot();
    assert.ok(cars.length > 0, 'cars were put on the road');
    for (const car of cars) assert.ok(Math.abs(car.y) < 0.3, `car ${car.id} at ${car.y.toFixed(2)} m, not on the deck`);
  });
});

test('boxGap_overlappingAndSeparatedBoxes_haveTheRightSign', () => {
  const a = { x: 0, z: 0, th: 0, len: 4, wid: 2 };
  assert.ok(boxGap(a, { ...a, x: 5 }) > 0.9);
  assert.ok(boxGap(a, { ...a, x: 3 }) < 0);
});

test('traffic_groundNotLoaded_carsAreHiddenAndNotDrawn_thenPutOnTheGroundWhenItIsThere', async () => {
  let loaded = false;
  let drawn = 0;
  const view = { bridges: { groundAt: (x, z, hint) => (loaded ? 0 : hint + 3) }, heightAt: () => 0, groundReady: () => loaded };
  const mesh = () => ({ begin() { drawn = 0; }, draw() { drawn++; }, end() {}, drawn: 0, dispose() {} });
  const traffic = createCarTraffic({ scene: {}, view, loadNet: async () => cross, createMesh: mesh, count: 6, seed: 2 });
  await traffic.set(true);
  const focus = { x: 100, y: 0, z: 0 };
  for (let i = 0; i < 200; i++) traffic.update(0.1, focus, focus, false, { x: 100, y: 0, z: 0, th: 0 });
  assert.equal(traffic.snapshot().length, 0, 'no car is put on ground that is not loaded');
  loaded = true;
  for (let i = 0; i < 400; i++) traffic.update(0.1, focus, focus, false, { x: 100, y: 0, z: 0, th: 0 });
  const cars = traffic.snapshot();
  assert.ok(cars.length > 0 && cars.every((car) => car.ready && Math.abs(car.y) < 0.3), 'cars stand on the ground');
  assert.ok(drawn > 0);
  loaded = false;
  traffic.update(0.1, focus, focus, false, { x: 100, y: 0, z: 0, th: 0 });
  assert.equal(drawn, 0, 'a car whose ground is gone is not drawn');
});

// #2791: two cars that reach the line of crossing movements at the same moment (lanes 7215 and 8657 at (-262, -285)): the one that
// loses used to be stopped dead on the line, over the other's path -- boxes overlapped by 0.3 m. Now the later one waits before it.
test('sim_twoCarsReachCrossingMovementsTogether_neitherDrivesIntoTheOther', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 4 });
  const a = sim.spawn(7215, city.lane(7215).length - 3.08, 0.66, 1);
  const b = sim.spawn(8657, city.lane(8657).length - 2.96, 0.65, 1);
  assert.ok(a && b, 'both cars fit');
  let worst = Infinity;
  for (let i = 0; i < 300; i++) {
    sim.step();
    worst = Math.min(worst, boxGap(a, b));
  }
  assert.ok(worst > -0.05, `smallest gap between the two boxes: ${worst.toFixed(2)} m`);
  assert.ok(a.lane !== 7215 || a.move >= 0 || b.lane !== 8657 || b.move >= 0, 'and one of them has gone through');
});

// #2793: a car that waits at its line on a merge with a movement of the neighbouring junction must not hold back a car that is free to go.
// 565 -> 1750 waits (a car stands in 1770, which it conflicts with); 7722 -> 1766 conflicts with 1750 only across the junction boundary and
// is clear of 1770. Before, 1766 deferred to the longer wait of 1750 for good -- on the A1H slip road the queues of both junctions stood
// behind each other and the cars of the two overlapping carriageways stood side by side for minutes.
test('sim_carWaitsOnANeighbouringJunctionsMerge_aFreeCarOfTheOtherJunctionStillGoes', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 8 });
  const exit = city.posAt(2308, 3);
  sim.setExternal(0, exit.x, 0, exit.z, exit.th, 2, 1.2, 0, 0);   // a stalled car on the exit of 1770: the car in 1770 cannot get out
  sim.setExternalCount(1);
  const plan = (car, lane, movement) => { car.plan = movement; car.goal = lane; car.goalMove = movement; };
  const stalled = sim.spawn(11161, city.lane(11161).length - 12, 6, 1);
  const waiting = sim.spawn(565, city.lane(565).length - 4, 0.5, 1);
  assert.ok(stalled && waiting, 'both cars fit');
  plan(stalled, 11161, 1770);
  plan(waiting, 565, 1750);
  let free = null;
  let enteredAt = -1;
  for (let i = 0; i < 400; i++) {
    if (i === 100) {
      free = sim.spawn(7722, city.lane(7722).length - 30, 8, 1);
      assert.ok(free, 'the free car fits');
      plan(free, 7722, 1766);
    }
    sim.step();
    if (free && enteredAt < 0 && free.move >= 0) enteredAt = sim.time;
  }
  assert.ok(waiting.wait > 20, `the car on 1750 has waited ${waiting.wait.toFixed(0)} s`);
  assert.ok(enteredAt > 0 && enteredAt < 25, `the free car entered its movement at ${enteredAt.toFixed(1)} s (never: it deferred to the car that waits)`);
});

// #2793: two merging movements of one junction (the A1H slip road 11161 -> 1771 and the carriageway 7724 -> 1768, both into lane 2309)
// were exclusive: the slip road waited at its line until the carriageway's car had left the junction. The car that arrives later zips in
// behind the other one, both in their movements at once, when the gap behind the leader is safe.
test('sim_slipRoadMergesWithAMainRoadCar_zipsInBehindItInsteadOfWaitingForTheJunctionToEmpty', () => {
  const sim = createTrafficSim(city, { seed: 1, capacity: 4 });
  const plan = (car, lane, movement) => { car.plan = movement; car.goal = lane; car.goalMove = movement; };
  const main = sim.spawn(7724, city.lane(7724).length - 22, 8, 1);
  const slip = sim.spawn(11161, city.lane(11161).length - 20, 9, 1);
  assert.ok(main && slip, 'both cars fit');
  plan(main, 7724, 1768);
  plan(slip, 11161, 1771);
  let zipped = false;
  let worst = Infinity;
  for (let i = 0; i < 250; i++) {
    sim.step();
    if (main.move === 1768 && slip.move === 1771) zipped = true;
    worst = Math.min(worst, boxGap(main, slip));
  }
  assert.ok(zipped, 'both cars were in their movements at the same time');
  assert.ok(worst > -0.2, `smallest gap between the two boxes: ${worst.toFixed(2)} m`);
});
