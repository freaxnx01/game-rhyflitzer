// #2783, #2787: the headless simulation of the lane network -- a test tool, not shipped to the page. N cars drive the lanes with the very
// simulation the page runs (js/zuerich-traffic-sim.js: the New York demo's Intelligent Driver Model, one car at a time through a junction,
// red lights from the signals' own phases, stop, give way, priority to the right, the player and trams as obstacles). A car that leaves
// the world is put back on a random lane. Deterministic for a seed. It reports the cars that stand still too long (a gridlock) with their
// places, how far any car got from its path, the smallest gap between two car boxes on one level, and the cost of a step.
//
//   node poc/webgpu-zuerich/tools/lane-sim.mjs poc/webgpu-zuerich/data/lanes.json [--cars 200] [--minutes 10] [--seed 1] [--around x,z,r]
//
// `--around` spawns (and respawns) the cars inside a circle, for a dense scene.
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseLanes } from '../js/zuerich-lanes.js';
import { createTrafficSim, boxGap, seeded, STEP } from '../js/zuerich-traffic-sim.js';
import { nearestOnPolyline } from '../js/zuerich-lane-geom.js';

export { seeded };

const STUCK_SECONDS = 150;      // a car this long below 0.2 m/s is stuck (a red phase is 70 s at most)
const MIN_LANE = 12;            // m: shorter lanes get no new car

/**
 * Runs the simulation: `{ cars, minutes, seed, around, externals }` in, a report out (see the file header). `net` is a parsed lane
 * network. `externals(t)` (optional) returns `[[x, y, z, th, hl, hw, vx, vz]]`, the boxes cars must not drive into at time `t`.
 */
export function simulate(net, options = {}) {
  const { cars: carCount = 200, minutes = 10, seed = 1, around = null, externals = null } = options;
  const sim = createTrafficSim(net, { seed, capacity: carCount + 4 });
  const usable = [];
  for (let id = 0; id < net.laneCount; id++) {
    const lane = net.lane(id);
    if (lane.length < MIN_LANE || (net.nextMovements(id).length === 0 && !lane.exit)) continue;
    if (around) {
      const p = net.posAt(id, lane.length / 2);
      if (Math.hypot(p.x - around[0], p.z - around[1]) > around[2]) continue;
    }
    usable.push(id);
  }
  if (usable.length === 0) throw new Error('no lane to put cars on');
  const spawnOne = () => {
    for (let attempt = 0; attempt < 300; attempt++) {
      const id = usable[Math.floor(sim.random() * usable.length)];
      const lane = net.lane(id);
      const s = 6 + sim.random() * Math.max(0.1, lane.length - 6);
      const car = sim.spawn(id, s, 3, -1, attempt < 150 ? -1 : 1.5);   // a crowded scene gets closer together after many tries
      if (car) return car;
    }
    throw new Error('no room to spawn a car');
  };
  for (let i = 0; i < carCount; i++) spawnOne();

  const stats = { respawns: 0, deviation: 0, minGap: Infinity, overlaps: 0, stuck: new Map(), maxStill: 0 };
  const level = (car) => net.lane(car.move >= 0 ? net.movement(car.move).from : car.lane).level;
  const steps = Math.round((minutes * 60) / STEP);
  const costs = new Float64Array(steps);
  for (let step = 0; step < steps; step++) {
    const started = performance.now();
    if (externals) {
      const list = externals(sim.time);
      list.forEach((e, i) => sim.setExternal(i, e[0], e[1], e[2], e[3], e[4], e[5], e[6], e[7]));
      sim.setExternalCount(list.length);
    }
    sim.step();
    costs[step] = performance.now() - started;
    while (sim.cars.length < carCount) { spawnOne(); stats.respawns++; }
    for (const car of sim.cars) {
      if (car.still >= STUCK_SECONDS && !stats.stuck.has(car.id)) stats.stuck.set(car.id, stuckRecord(net, sim, car));
      if (car.still > stats.maxStill) stats.maxStill = car.still;
    }
    if (step % 5 === 0) checkGaps(sim, level, stats);
    if (step % 50 === 0) checkDeviation(net, sim, stats);
  }
  for (const record of stats.stuck.values()) record.stillAtEnd = Math.round(sim.cars.find((car) => car.id === record.car)?.still ?? 0);
  const sorted = Array.from(costs).sort((a, b) => a - b);
  const reasons = {};
  for (const car of sim.cars) if (car.still > 5) reasons[car.why || 'queue'] = (reasons[car.why || 'queue'] ?? 0) + 1;
  return {
    cars: carCount, minutes, seed, around, steps,
    junctionsCrossed: sim.stats.junctionsCrossed, respawns: stats.respawns,
    stuckCars: stats.stuck.size, stuck: [...stats.stuck.values()],
    longestStillSeconds: Math.round(stats.maxStill), waitingAtEnd: reasons,
    maxDeviationFromRail: Number(stats.deviation.toFixed(4)),
    minGapMetres: Number((Number.isFinite(stats.minGap) ? stats.minGap : 0).toFixed(3)), overlappingPairs: stats.overlaps,
    stepMs: { mean: Number((sorted.reduce((a, b) => a + b, 0) / sorted.length).toFixed(4)), p99: Number(sorted[Math.floor(sorted.length * 0.99)].toFixed(4)), max: Number(sorted[sorted.length - 1].toFixed(3)) }
  };
}

// The smallest separation of two car boxes of one level within 12 m of each other (negative: they overlap by that much).
function checkGaps(sim, level, stats) {
  const cars = sim.cars;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      if (Math.abs(a.x - b.x) > 12 || Math.abs(a.z - b.z) > 12 || level(a) !== level(b)) continue;
      const gap = boxGap(a, b);
      if (gap < stats.minGap) stats.minGap = gap;
      if (gap < -0.05) stats.overlaps++;
    }
  }
}

function stuckRecord(net, sim, car) {
  const record = { car: car.id, atSeconds: Math.round(sim.time), x: Number(car.x.toFixed(1)), z: Number(car.z.toFixed(1)), lane: car.lane, movement: car.move >= 0 ? car.move : null, why: car.why || 'queue' };
  const e = sim.explain(car);
  record.plan = e.plan;
  record.exitCars = e.exitCars?.slice(0, 3);
  record.conflicts = e.conflicts.filter((c) => c.claimed > 0 || c.wait > 0 || c.approaching).slice(0, 4);
  return record;
}

function checkDeviation(net, sim, stats) {
  for (const car of sim.cars) {
    const line = car.move >= 0 ? net.curve(car.move) : net.rail(car.lane);
    if (car.move < 0 && (car.s < car.len || car.tail >= 0)) continue;   // the car's body is partly on another line: the centre is off this one
    if (car.move >= 0 && car.ms < car.len) continue;
    stats.deviation = Math.max(stats.deviation, nearestOnPolyline(line.pts, car.x, car.z).d);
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
