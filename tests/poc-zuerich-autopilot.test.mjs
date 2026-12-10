// #1535: the patrol's autopilot -- it follows a route with the page's own car simulation (gas, brake and wheel, no teleport
// except to turn round at a dead end or to get a stuck car going again).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { startPose } from '../poc/webgpu-zuerich/js/zuerich-start.js';
import { prepareWater } from '../poc/webgpu-zuerich/js/zuerich-water.js';
import { createBridges } from '../poc/webgpu-zuerich/js/zuerich-bridges.js';
import { createCarSim, STEP } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import { patrolRoute } from '../poc/webgpu-zuerich/js/zuerich-patrol-route.js';
import { createPath, pointAt, createAutopilot, streetPath, STUCK_SECONDS } from '../poc/webgpu-zuerich/js/zuerich-autopilot.js';

const world = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url)));
const terrain = parseMmh(fs.readFileSync(new URL('./fixtures/poc-zuerich/terrain.mmh', import.meta.url)));
const slice = sliceWorld(world);
slice.water = prepareWater(slice, terrain);
const bridges = createBridges(slice.roads, terrain);

const car = (x, z, th, speed = 0) => ({ x, z, th, vx: Math.cos(th) * speed, vz: Math.sin(th) * speed });

test('createPath_pointAt_walksTheArcLength', () => {
  const path = createPath([[0, 0], [10, 0], [10, 10]]);
  assert.equal(path.length, 20);
  assert.deepEqual(pointAt(path, 15), { x: 10, z: 5, th: Math.PI / 2 });
  assert.deepEqual(pointAt(path, 99), { x: 10, z: 10, th: Math.PI / 2 });
});

test('autopilot_straightPathAhead_givesGasAndNoWheel', () => {
  const pilot = createAutopilot(createPath([[0, 0], [200, 0]]));
  const { input, snap } = pilot.step(car(0, 0, 0), STEP);
  assert.equal(input.gas, 1);
  assert.equal(input.steer, 0);
  assert.equal(snap, null);
});

test('autopilot_pathBendsRight_steersRight_andSlowsForTheCorner', () => {
  // z grows to the south: a car heading east (+x) turns right towards +z, which is a positive steer
  const pilot = createAutopilot(createPath([[0, 0], [10, 0], [10, 100]]));
  const { input } = pilot.step(car(4, 0, 0, 12), STEP);
  assert.ok(input.steer > 0, input.steer);
  assert.equal(input.gas, 0);
  assert.equal(input.brake, 1);
});

test('autopilot_deadEndUTurn_turnsTheCarRoundOnTheSpot', () => {
  const pilot = createAutopilot(createPath([[0, 0], [50, 0], [0, 0.01]]));
  let snap = null;
  for (let x = 0; x <= 50 && !snap; x += 1) snap = pilot.step(car(x, 0, 0, 5), STEP).snap;
  assert.ok(snap, 'no turn');
  assert.equal(snap.reason, 'uturn');
  assert.ok(Math.abs(Math.abs(snap.th) - Math.PI) < 0.1, snap.th);
});

test('autopilot_carDoesNotMove_reportsStuckAfterThreeSeconds_andPutsItFurtherOn', () => {
  const pilot = createAutopilot(createPath([[0, 0], [200, 0]]));
  let snap = null;
  let steps = 0;
  while (!snap && steps < 1000) {
    snap = pilot.step(car(0, 0, 0), STEP).snap;
    steps++;
  }
  assert.ok(snap, 'never stuck');
  assert.equal(snap.reason, 'stuck');
  assert.ok(Math.abs(steps * STEP - STUCK_SECONDS) < 0.1, steps * STEP);
  assert.ok(snap.x > 5, snap.x);
});

test('autopilot_carBouncesOffAWallOnTheSpot_isStuckToo', () => {
  // a car pushing into a wall keeps some speed (the wall response bounces it), but it gets nowhere
  const pilot = createAutopilot(createPath([[0, 0], [200, 0]]));
  let snap = null;
  for (let k = 0; k < 1000 && !snap; k++) snap = pilot.step(car(0.3 * (k % 2), 0, 0, k % 2 ? 2 : -1), STEP).snap;
  assert.equal(snap?.reason, 'stuck');
});

test('autopilot_limmatquaiLoops_drivesTheRouteWithTheCarSimulation', () => {
  const start = startPose(slice.roads, 'Limmatquai');
  const route = patrolRoute(slice.roads, { cx: start.x, cz: start.z, r: 200 });
  const path = createPath(route.pts);
  const pilot = createAutopilot(path);
  const sim = createCarSim(viewFromSlice(slice, terrain, bridges));
  const first = pointAt(path, 0);
  sim.setPose(first);
  const snaps = { uturn: 0, stuck: 0, lost: 0 };
  let off = 0;
  let steps = 0;
  const limit = 60 * 60 * 6;   // six simulated minutes
  for (; steps < limit && !pilot.done; steps++) {
    const { input, snap } = pilot.step(sim.P, STEP);
    if (snap) {
      snaps[snap.reason]++;
      sim.setPose(snap);
      continue;
    }
    sim.step(input);
    const on = pointAt(path, pilot.s);
    if (Math.hypot(sim.P.x - on.x, sim.P.z - on.z) > 6) off++;
  }
  assert.ok(pilot.s > Math.min(2500, path.length - 5), `only ${pilot.s.toFixed(0)} of ${path.length.toFixed(0)} m in ${(steps * STEP).toFixed(0)} s`);
  assert.ok(off / steps < 0.05, `off the route ${(100 * off / steps).toFixed(1)} % of the time`);
  assert.ok(snaps.stuck + snaps.lost <= 4, JSON.stringify(snaps));
});

const pathLength = (pts) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

test('streetPath_chainsPieces', () => {
  const pieces = world.roads.filter((road) => road.n === 'Badenerstrasse');
  const longestPiece = Math.max(...pieces.map((road) => pathLength(road.pts)));
  const chain = streetPath(world.roads, 'Badenerstrasse');
  assert.ok(chain.length >= 2);
  // continuous: every step is a segment of one of the pieces, or the join of two pieces (no more than 1 m apart)
  const segments = new Set(pieces.flatMap((road) => road.pts.slice(1).flatMap((p, i) => [`${road.pts[i]}>${p}`, `${p}>${road.pts[i]}`])));
  for (let i = 1; i < chain.length; i++) {
    const gap = Math.hypot(chain[i][0] - chain[i - 1][0], chain[i][1] - chain[i - 1][1]);
    assert.ok(segments.has(`${chain[i - 1]}>${chain[i]}`) || gap <= 1, `gap of ${gap} m at ${i}`);
  }
  assert.ok(pathLength(chain) >= longestPiece - 1e-6, `${pathLength(chain)} < ${longestPiece}`);
  assert.ok(pathLength(chain) > longestPiece, 'the pieces were not chained at all');
});

test('streetPath_unknownName_givesAnEmptyPath', () => {
  assert.deepEqual(streetPath(world.roads, 'Nirgendwostrasse'), []);
});

test('streetPath_maxGap_joinsPiecesFurtherApart', () => {
  const roads = [
    { n: 'Teststrasse', pts: [[0, 0], [100, 0]] },
    { n: 'Teststrasse', pts: [[130, 0], [230, 0]] },   // 30 m beyond the first piece's end
    { n: 'Teststrasse', pts: [[500, 0], [600, 0]] }
  ];
  assert.equal(pathLength(streetPath(roads, 'Teststrasse')), 100, 'the default gap of 1 m keeps the pieces apart');
  const chain = streetPath(roads, 'Teststrasse', 30);
  assert.equal(pathLength(chain), 230, 'a gap of 30 m joins them; the piece 270 m away stays out');
  assert.deepEqual([chain[0], chain.at(-1)].sort((a, b) => a[0] - b[0]), [[0, 0], [230, 0]]);
});
