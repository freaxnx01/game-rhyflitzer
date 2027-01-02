// #2791: where a waiting car stands. The lanes end in the middle of a junction, the stop lines (data/traffic.json) are drawn at the
// signal masts and the zebras lie between them: a car held at the lane's end stood 8 m beyond the line, on the stripes. The hold of
// a lane (zuerich-stop-points.js) says how many metres before the lane's end the car's front bumper is to stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLanes, CONTROL } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { parseTraffic } from '../poc/webgpu-zuerich/js/zuerich-traffic.js';
import { createTrafficSim, STEP } from '../poc/webgpu-zuerich/js/zuerich-traffic-sim.js';
import { stopHolds, DEFAULT_HOLD, restAt } from '../poc/webgpu-zuerich/js/zuerich-stop-points.js';
import { CYCLE } from '../poc/webgpu-zuerich/js/zuerich-signal-phase.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url), 'utf8'));
const city = parseLanes(read('lanes.json'));
const { stopLines } = parseTraffic(read('traffic.json'));
const crossings = read('crossings.json').crossings;
const holds = stopHolds(city, stopLines, crossings);

// Limmatquai, westbound at (37.9, -271.3), found by its end (ids change with every bake): the line is drawn at x = 49.2, the zebra lies at x = 40 to 43.
const LIMMATQUAI = [...Array(city.laneCount).keys()].find((id) => {
  const end = city.posAt(id, city.rail(id).length);
  return city.controlOf(id).type === CONTROL.SIGNAL && Math.cos(end.th) < -0.9 && Math.hypot(end.x - 37.9, end.z + 271.3) < 1;
});

test('stopHolds_aLaneWithoutLineOrZebra_keepsTheDefault', () => {
  const plain = [...Array(city.laneCount).keys()].filter((id) => holds[id] === DEFAULT_HOLD).length;
  assert.ok(plain > city.laneCount / 2, `most lanes keep the default hold: ${plain} of ${city.laneCount}`);
  assert.equal(stopHolds(parseLanes(null), [], []).length, 0);
});

test('stopHolds_limmatquaiApproach_bumperRestsBeforeTheDrawnLineAndTheZebra', () => {
  const end = city.posAt(LIMMATQUAI, city.lane(LIMMATQUAI).length);
  const rest = restAt(holds[LIMMATQUAI]);   // metres before the lane's end where the bumper stands
  const stand = end.x - Math.cos(end.th) * rest;
  assert.ok(stand > 49.2 + 0.2, `bumper at x = ${stand.toFixed(1)}, the line is at 49.2 (westbound: larger x is before it)`);
  assert.ok(stand > 43 + 0.3, 'and clear of the zebra, which reaches to x = 43');
});

test('stopHolds_everySignalLaneWithADrawnLine_bumperRestsBeforeIt', () => {
  let checked = 0;
  const behind = [];
  for (let id = 0; id < city.laneCount; id++) {
    if (city.controlOf(id).type !== CONTROL.SIGNAL || city.nextMovements(id).length === 0) continue;
    const end = city.posAt(id, city.lane(id).length);
    const dx = Math.cos(end.th);
    const dz = Math.sin(end.th);
    for (const line of stopLines) {
      const rx = line.x - end.x;
      const rz = line.z - end.z;
      if (Math.abs(rx) > 26 || Math.abs(rz) > 26 || Math.cos(line.th - end.th) < 0.85) continue;
      const lateral = -rx * dz + rz * dx;
      const before = -(rx * dx + rz * dz);   // metres the line lies before the lane's end
      if (Math.abs(lateral) > line.w / 2 + 0.5 || before < -3 || before > Math.min(26, city.lane(id).length - 1)) continue;
      if (before + 1.8 > city.lane(id).length - 7) continue;   // too short to stand before it: the car stands as far back as it fits
      checked++;
      if (restAt(holds[id]) < before + 0.2) behind.push({ id, before, rest: restAt(holds[id]) });
    }
  }
  assert.ok(checked > 600, `lanes matched with a drawn line: ${checked}`);
  assert.equal(behind.length, 0, `bumper rests on or beyond the line on ${behind.length} lanes: ${JSON.stringify(behind.slice(0, 4))}`);
});

test('sim_redLightAtLimmatquai_carStandsBeforeTheLineNotOnTheZebra', () => {
  const group = city.controlOf(LIMMATQUAI);
  assert.equal(group.type, CONTROL.SIGNAL);
  let stood = 0;
  for (let t = 0; t < CYCLE; t += 4) {
    const sim = createTrafficSim(city, { seed: 1, clock: () => t, capacity: 4, holds });
    const car = sim.spawn(LIMMATQUAI, 60, 8);
    for (let i = 0; i < 400 && car.move < 0; i++) sim.step();   // 40 s on a frozen lamp
    if (car.move >= 0) continue;
    stood++;
    const front = city.posAt(LIMMATQUAI, car.s);
    assert.ok(car.v < 0.3);
    assert.ok(front.x > 49.2 + 0.2, `front bumper at x = ${front.x.toFixed(1)} on a red lamp (t ${t})`);
  }
  assert.ok(stood > 0, 'at some times the lamp is red');
});

test('auditStops_allSignalLanesWithADrawnLine_noCarStandsBeyondTheLineOrOnAZebra', async () => {
  const { auditStops } = await import('../poc/webgpu-zuerich/tools/stop-audit.mjs');
  const before = auditStops(city, { stopLines, crossings });
  const after = auditStops(city, { stopLines, crossings, holds });
  assert.ok(after.stood > 700, `cars that stood at a red lamp: ${after.stood}`);
  assert.ok(before.beyondLine.length > 100, 'as in stage 1b, most cars stood beyond the line');
  assert.equal(after.beyondLine.length, 0, JSON.stringify(after.beyondLine.slice(0, 3)));
  assert.equal(after.onZebra.length, 0, JSON.stringify(after.onZebra.slice(0, 3)));
  assert.equal(after.never.length, 0);
});
