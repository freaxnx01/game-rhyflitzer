// #2791: where cars stand at a red lamp. For every signal-controlled lane that has a stop line drawn before its end, one car drives up
// to the lane on a lamp that is held red and waits; the audit says where its front bumper stands to the drawn stop line and the zebra
// crossings (the page draws them from data/traffic.json and data/crossings.json).
//
//   node poc/webgpu-zuerich/tools/stop-audit.mjs [--before]     (--before: the cars stand as in stage 1b, without the lanes' holds)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseLanes, CONTROL } from '../js/zuerich-lanes.js';
import { parseTraffic } from '../js/zuerich-traffic.js';
import { createTrafficSim, STEP } from '../js/zuerich-traffic-sim.js';
import { stopHolds } from '../js/zuerich-stop-points.js';
import { CYCLE } from '../js/zuerich-signal-phase.js';

const DATA = new URL('../data/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const WAIT_SECONDS = 45;        // s the lamp is held: longer than a red phase
const RUN_UP = 45;              // m before the lane's end the car starts, at 8 m/s
const ZEBRA_HALF_DEPTH = 1.5;
const MIN_STAND = 7;            // m: a bumper standing less far along its lane has its rear in the junction before

/** The drawn stop line of `lane` (the nearest within reach of its end that faces the same way) as { before, x, z }, or null. */
function lineOf(net, lane, stopLines) {
  const end = net.posAt(lane, net.lane(lane).length);
  const dx = Math.cos(end.th);
  const dz = Math.sin(end.th);
  let best = null;
  for (const line of stopLines) {
    const rx = line.x - end.x;
    const rz = line.z - end.z;
    if (Math.abs(rx) > 26 || Math.abs(rz) > 26 || Math.cos(line.th - end.th) < 0.85) continue;
    const lateral = -rx * dz + rz * dx;
    const before = -(rx * dx + rz * dz);
    if (Math.abs(lateral) > line.w / 2 + 0.5 || before < -3 || before > Math.min(26, net.lane(lane).length - 1)) continue;
    if (!best || Math.abs(lateral) < best.lateral) best = { before, lateral, line };
  }
  return best;
}

const zebraBoxes = (crossings) => crossings.map(([x, z, deg, width]) => ({ x, z, th: (deg * Math.PI) / 180, len: 2 * ZEBRA_HALF_DEPTH, wid: width }));

/**
 * `auditStops(net, { stopLines, crossings, holds })`: `{ lanes, tooShort, stood, beyondLine, onZebra, never }` -- the lanes audited, those too short to stand before their line, the cars that
 * stood at the red lamp, those whose front bumper stood on or beyond the drawn line, those whose front bumper stood on a zebra's stripes, and the lanes
 * where the car did not come to a stop at the lamp at all.
 */
export function auditStops(net, { stopLines, crossings, holds = null }) {
  const zebras = zebraBoxes(crossings);
  const out = { lanes: 0, stood: 0, tooShort: 0, beyondLine: [], onZebra: [], never: [] };
  for (let id = 0; id < net.laneCount; id++) {
    const control = net.controlOf(id);
    if (control.type !== CONTROL.SIGNAL || net.nextMovements(id).length === 0) continue;
    const found = lineOf(net, id, stopLines);
    if (!found) continue;
    out.lanes++;
    if (net.lane(id).length - holdOf(holds, id) - 2 - MIN_STAND < 1.5) { out.tooShort++; continue; }   // no run-up: the car would have to stand with its rear in the previous junction
    const result = standAtRed(net, id, holds, zebras);
    if (!result) { out.never.push(id); continue; }
    out.stood++;
    const end = net.posAt(id, net.lane(id).length);
    const bumperBefore = (net.lane(id).length - result.car.s) - found.before;   // m the bumper stands before the line (negative: beyond it)
    if (bumperBefore < 0.3) out.beyondLine.push({ lane: id, beyond: Number((-bumperBefore).toFixed(2)), at: [Number(end.x.toFixed(1)), Number(end.z.toFixed(1))] });
    if (result.onZebra) out.onZebra.push({ lane: id, at: [Number(end.x.toFixed(1)), Number(end.z.toFixed(1))] });
  }
  return out;
}

const holdOf = (holds, lane) => (holds ? holds[lane] : 1);

// Whether the front bumper's middle `{ x, z }` lies on the stripes of `zebra` (`{ x, z, th, len, wid }`).
function frontOnZebra(bumper, zebra) {
  const dx = bumper.x - zebra.x;
  const dz = bumper.z - zebra.z;
  if (Math.abs(dx) > 12 || Math.abs(dz) > 12) return false;
  const c = Math.cos(zebra.th);
  const s = Math.sin(zebra.th);
  return Math.abs(dx * c + dz * s) < zebra.len / 2 && Math.abs(-dx * s + dz * c) < zebra.wid / 2;
}

// One car on the lane at a lamp held red at the time its group and axis say; null when it never stood before the lane's end.
function standAtRed(net, lane, holds, zebras) {
  const length = net.lane(lane).length;
  for (let t = 0; t < CYCLE; t += 5) {
    const sim = createTrafficSim(net, { seed: 1, clock: () => t, capacity: 2, holds });
    const start = Math.max(MIN_STAND, length - RUN_UP);
    const car = sim.spawn(lane, start, Math.min(8, Math.sqrt(6 * Math.max(0.3, (length - holdOf(holds, lane) - 2) - start - 1.5))), 1);   // a short lane: no faster than the car can stop on it
    if (!car) return null;
    for (let i = 0; i < WAIT_SECONDS / STEP && car.move < 0; i++) sim.step();
    if (car.move >= 0 || car.v > 0.3 || car.why !== 1) continue;   // WHY.RED
    const bumper = net.posAt(lane, car.s);
    const onZebra = zebras.some((zebra) => frontOnZebra(bumper, zebra));
    return { car, onZebra };
  }
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const net = parseLanes(read('lanes.json'), read('lane-closures.json').closures);
  const { stopLines } = parseTraffic(read('traffic.json'));
  const crossings = read('crossings.json').crossings;
  const holds = process.argv.includes('--before') ? null : stopHolds(net, stopLines, crossings);
  const result = auditStops(net, { stopLines, crossings, holds });
  console.log(JSON.stringify({ ...result, beyondLine: result.beyondLine.length, onZebra: result.onZebra.length, never: result.never.length, examples: { beyondLine: result.beyondLine.slice(0, 5), onZebra: result.onZebra.slice(0, 5) } }, null, 1));
}
