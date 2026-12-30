// #2783, #2787: the headless simulation of the lane network -- a test tool, not shipped to the page. N cars drive the lanes with the very
// simulation the page runs (js/zuerich-traffic-sim.js: the New York demo's Intelligent Driver Model, one car at a time through a junction,
// red lights from the signals' own phases, stop, give way, priority to the right, the player and trams as obstacles). A car that leaves
// the world is put back on a random lane. Deterministic for a seed. It reports the cars that stand still too long (a gridlock) with their
// places, how far any car got from its path, the smallest gap between two car boxes on one level, and the cost of a step.
//
//   node poc/webgpu-zuerich/tools/lane-sim.mjs poc/webgpu-zuerich/data/lanes.json [--cars 200] [--minutes 10] [--seed 1] [--around x,z,r] [--no-holds] [--no-closures]
//
// `--around` spawns (and respawns) the cars inside a circle, for a dense scene. The cars stand before the drawn stop lines and zebras (#2791)
// from traffic.json and crossings.json next to the lanes file; `--no-holds` brings back the stage 1b stand 3 m before the lane's end.
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseLanes } from '../js/zuerich-lanes.js';
import { createTrafficSim, boxGap, seeded, STEP } from '../js/zuerich-traffic-sim.js';
import { nearestOnPolyline } from '../js/zuerich-lane-geom.js';
import { stopHolds } from '../js/zuerich-stop-points.js';
import { parseTraffic } from '../js/zuerich-traffic.js';

export { seeded };

const STUCK_SECONDS = 150;      // a car this long below 0.2 m/s is stuck (a red phase is 70 s at most)
const MIN_LANE = 12;            // m: shorter lanes get no new car

/**
 * Runs the simulation: `{ cars, minutes, seed, around, externals }` in, a report out (see the file header). `net` is a parsed lane
 * network. `holds` (stopHolds) says where waiting cars stand at their lines. `onStep(sim)` is called after every step (for traces). `externals(t)` (optional) returns `[[x, y, z, th, hl, hw, vx, vz]]`, the boxes cars must not drive into at time `t`.
 */
export function simulate(net, options = {}) {
  const { cars: carCount = 200, minutes = 10, seed = 1, around = null, externals = null, holds = null, onStep = null } = options;
  const sim = createTrafficSim(net, { seed, capacity: carCount + 4, holds });
  const usable = [];
  for (let id = 0; id < net.laneCount; id++) {
    const lane = net.lane(id);
    if (lane.length < MIN_LANE || lane.closed || (net.nextMovements(id).length === 0 && !lane.exit)) continue;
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

  const stats = { respawns: 0, deviation: 0, minGap: Infinity, overlaps: 0, deep: new Map(), time: 0, faults: dataFaultKeys(net), faultOverlaps: 0, faultPlaces: new Map(), net, stuck: new Map(), maxStill: 0 };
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
    stats.time = sim.time;
    onStep?.(sim);
    if (step % 5 === 0) checkGaps(sim, level, stats);
    if (step % 50 === 0) checkDeviation(net, sim, stats);
  }
  for (const record of stats.stuck.values()) record.stillAtEnd = Math.round(sim.cars.find((car) => car.id === record.car)?.still ?? 0);
  const sorted = Array.from(costs).sort((a, b) => a - b);
  const reasons = {};
  for (const car of sim.cars) if (car.still > 5) reasons[car.why || 'queue'] = (reasons[car.why || 'queue'] ?? 0) + 1;
  return {
    cars: carCount, minutes, seed, around, steps,
    junctionsCrossed: sim.stats.junctionsCrossed, laneChanges: { ...sim.laneChanges }, respawns: stats.respawns,
    stuckCars: stats.stuck.size, stuck: [...stats.stuck.values()],
    longestStillSeconds: Math.round(stats.maxStill), waitingAtEnd: reasons,
    maxDeviationFromRail: Number(stats.deviation.toFixed(4)),
    minGapMetres: Number((Number.isFinite(stats.minGap) ? stats.minGap : 0).toFixed(3)), overlappingPairs: stats.overlaps,
    overlapsOver20cm: stats.deep.size, overlapsOnDataFaults: stats.faultOverlaps, faultPlaces: [...stats.faultPlaces.values()].sort((p, q) => q.steps - p.steps).slice(0, 8), overlapExamples: [...stats.deep.values()].sort((p, q) => p.gap - q.gap).slice(0, 12),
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
      if (gap < -0.2) recordOverlap(stats, a, b, gap);
    }
  }
}


/**
 * Pairs of lanes of different ways on one level that cannot hold two cars: opposite directions closer than `within` m, or any direction
 * closer than `closer` m (a car is 1.8 m wide) -- carriageways the OSM data maps on top of each other, lanes that run into one another (the A1H crossings at the Hardbrücke, Bellerivestrasse). Cars on them cannot keep apart, they
 * would have to drive through each other; they are named in the report and left out of the overlap count.
 * @returns {{ pairs: [number, number][], places: object[] }}
 */
export function dataFaultPairs(net, within = 2.6, closer = 1.9) {
  const grid = new Map();
  const samples = [];
  for (let i = 0; i < net.laneCount; i++) {
    const lane = net.lane(i);
    for (let s = 1; s < lane.length - 1; s += 3) {
      const p = net.posAt(i, s);
      const e = { i, x: p.x, z: p.z, th: p.th, level: lane.level, edge: lane.edge, s, length: lane.length };
      samples.push(e);
      const key = `${Math.floor(p.x / 10)},${Math.floor(p.z / 10)}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(e);
    }
  }
  const found = new Map();
  for (const e of samples) {
    const cx = Math.floor(e.x / 10);
    const cz = Math.floor(e.z / 10);
    const seen = new Set();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of grid.get(`${cx + a},${cz + b}`) ?? []) {
      if (o.i <= e.i || o.level !== e.level || o.edge === e.edge || seen.has(o.i)) continue;
      seen.add(o.i);
      const near = nearestOnPolyline(net.rail(o.i).pts, e.x, e.z);
      if (near.d > within) continue;
      const q = net.posAt(o.i, near.s);
      const turn = Math.abs(Math.atan2(Math.sin(q.th - e.th), Math.cos(q.th - e.th)));
      const head = turn >= 2.6 && near.s >= 4 && near.s <= net.lane(o.i).length - 4;   // opposite carriageways on one line
      if (!head && !(near.d < closer && turn < 2.6)) continue;   // or any two lanes of different ways closer than a car is wide
      const key = `${e.i}-${o.i}`;
      const row = found.get(key) ?? { lanes: [e.i, o.i], samples: 0, x: Math.round(e.x), z: Math.round(e.z) };
      row.samples++;
      found.set(key, row);
    }
  }
  const places = [...found.values()].filter((row) => row.samples >= 1);
  return { pairs: places.map((row) => row.lanes), places };
}

const laneOf = (net, car) => (car.move >= 0 ? net.movement(car.move).from : car.lane);

function dataFaultKeys(net) {
  return new Set(dataFaultPairs(net).pairs.map(([a, b]) => `${a}-${b}`));
}

// One record per pair of cars that overlapped by more than 20 cm, with the deepest moment: where, and what each car was doing.
function recordOverlap(stats, a, b, gap) {
  if (stats.faults.has(laneOf(stats.net, a) + '-' + laneOf(stats.net, b)) || stats.faults.has(laneOf(stats.net, b) + '-' + laneOf(stats.net, a))) { stats.faultOverlaps++; noteFault(stats, a, b); return; }
  const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
  const old = stats.deep.get(key);
  if (old && old.gap <= gap) return;
  const describe = (c) => ({ car: c.id, lane: c.lane, movement: c.move >= 0 ? c.move : null, tail: c.tail >= 0 ? c.tail : null, s: Number((c.move >= 0 ? c.ms : c.s).toFixed(1)), v: Number(c.v.toFixed(1)), why: c.why, lat: Number(c.lat.toFixed(1)) });
  stats.deep.set(key, { gap: Number(gap.toFixed(2)), at: Math.round(stats.time), x: Number(a.x.toFixed(1)), z: Number(a.z.toFixed(1)), a: describe(a), b: describe(b) });
}

// The lane pairs that the data-fault overlaps happen on, with the steps and the deepest overlap: where the rise would have to be looked for.
function noteFault(stats, a, b) {
  const la = laneOf(stats.net, a);
  const lb = laneOf(stats.net, b);
  const key = la < lb ? `${la}-${lb}` : `${lb}-${la}`;
  const row = stats.faultPlaces.get(key) ?? { lanes: key, steps: 0, x: Math.round(a.x), z: Math.round(a.z) };
  row.steps++;
  stats.faultPlaces.set(key, row);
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
    if (car.lat !== 0) continue;   // changing lanes or going round the player's car: it is beside its lane on purpose
    if (car.move >= 0 && car.ms < car.len) continue;
    stats.deviation = Math.max(stats.deviation, nearestOnPolyline(line.pts, car.x, car.z).d);
  }
}

const readJson = (lanesFile, name) => JSON.parse(readFileSync(new URL(name, new URL(lanesFile, `file://${process.cwd()}/`)), 'utf8'));

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const file = args.find((arg) => !arg.startsWith('--') && args[args.indexOf(arg) - 1]?.startsWith('--') !== true);
  const net = parseLanes(JSON.parse(readFileSync(file, 'utf8')), args.includes('--no-closures') ? [] : [...readJson(file, 'lane-closures.json').closures, ...readJson(file, 'lane-facade-closures.json').closures]);
  const around = option('around', null);
  const holds = args.includes('--no-holds') ? null : stopHolds(net, parseTraffic(readJson(file, 'traffic.json')).stopLines, readJson(file, 'crossings.json').crossings);
  const result = simulate(net, {
    holds,
    cars: Number(option('cars', 200)), minutes: Number(option('minutes', 10)), seed: Number(option('seed', 1)),
    around: around ? around.split(',').map(Number) : null
  });
  console.log(JSON.stringify(result, null, 1));
}
