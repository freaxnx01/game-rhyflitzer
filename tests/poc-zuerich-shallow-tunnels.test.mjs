// PoC Zürich (#1984): the Milchbuck junction and the Sihlpost tube on the committed frame -- the three ends under the
// Wasserwerkstrasse are joins and not mouths, the streets over the shallow tubes stay closed and stay the car's ground, a car
// drives the Milchbuck ramp into the main tube without falling, and one driving into the dead end at the Sihlquai stops at its
// wall instead of driving out into solid ground. The world is built the way the page builds it (main.js), from data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { withJoins, prepareTube, placeAlong, floorAlong } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { tileOf, tileId } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const frame = readJson('index.json');
const tunnels = readJson('tunnels.json').tunnels;
const portals = readJson('portals.json').portals;

// The stretches the old rule trenched: 49 of these 60 samples had less than the 5.5 m ceiling plus COVER over the floor, so the
// street over them was cut open down to the tube. They have 5.5 to 7.5 m of ground, which is a cut-and-cover box under a street.
const SHALLOW = Object.freeze([[59, 24, 96], [60, 4, 96], [56, 52, 116]]);
const STEP = 4;   // m between the samples along a stretch

const world = createTiledWorld({
  index: frame, coarse: readFileSync(new URL('coarse.zth', DATA)), global: readJson('global.json'), tunnels, portals
});
const tubes = new Map(world.tunnels.tunnels.map((tunnel) => [tunnel.id, prepareTube(tunnel)]));
const along = (id, s) => ({ ...placeAlong(tubes.get(id), s), floor: floorAlong(tubes.get(id), s) });
const endOf = (id) => along(id, tubes.get(id).lengths[tubes.get(id).lengths.length - 1]);

const samples = SHALLOW.flatMap(([id, from, to]) =>
  Array.from({ length: Math.floor((to - from) / STEP) + 1 }, (_, k) => ({ id, s: from + k * STEP, ...along(id, from + k * STEP) })));

// Every tile a sample stands on, with a tile of margin around it: a query reads the neighbour's heights at a tile edge.
for (const id of new Set(samples.flatMap((sample) => {
  const cell = tileOf(sample.x, sample.z, frame.tile);
  return [-1, 0, 1].flatMap((di) => [-1, 0, 1].map((dj) => tileId(cell.i + di, cell.j + dj)));
}))) {
  if (!existsSync(new URL(`tiles/${id}.json`, DATA))) continue;
  world.addTile(id, { json: readJson(`tiles/${id}.json`), zth: readFileSync(new URL(`tiles/${id}.zth`, DATA)) });
}

const dropsAt = (x, z, y) => world.tunnels.shapesAt(x, z).some((shape) => pointInRing(x, z, shape.ring) && shape.drops(x, z, y));

test('joins_onTheCommittedData_areExactlyTheMilchbuckAndSchoeneichRamps', () => {
  const changed = withJoins(tunnels).flatMap((joined, k) =>
    [0, 1].filter((end) => joined.portals[end] !== tunnels[k].portals[end]).map((end) => `${tunnels[k].id}/${end}`));
  // #1775: the frame that reaches Käferberg and Schwamendingen also holds the junction of the Milchbucktunnel's north ramps (61/1, 88/0,
  // 89/1). #2808: the ramps of the Schöneichtunnel (81/0, 82/1, 83) run into its tubes now that these lie over their own carriageway;
  // its south end 90/0 is a mouth of its own again (it had been a join with the twin tube 91, which lay on top of it)
  assert.deepEqual(changed.sort(), ['59/1', '60/0', '61/0', '61/1', '81/0', '82/1', '83/0', '83/1', '88/0', '89/1']);
});

test('tiles_overTheShallowStretches_areLoaded', () => {
  assert.equal(samples.length, 60);
  for (const sample of samples) assert.ok(world.heightAt(sample.x, sample.z) > 0, `no tile at ${sample.id} s = ${sample.s}`);
});

test('ground_overTheShallowStretches_stays', () => {
  for (const sample of samples) {
    const height = world.heightAt(sample.x, sample.z);
    assert.ok(height - sample.floor >= 4.5, `only ${(height - sample.floor).toFixed(2)} m of ground at ${sample.id} s = ${sample.s}`);
    assert.equal(dropsAt(sample.x, sample.z, height), false, `the street at ${sample.id} s = ${sample.s} is cut open`);
  }
});

test('street_overTheShallowStretches_isTheCarsGround', () => {
  for (const sample of samples) {
    const height = world.heightAt(sample.x, sample.z);
    const ground = world.bridges.groundAt(sample.x, sample.z, height + 0.05);
    assert.ok(Math.abs(ground - height) < 0.3, `a car at ${sample.id} s = ${sample.s} drops to ${ground.toFixed(2)} from ${height.toFixed(2)}`);
  }
});

// Gas held, the wheel only to keep the line, as in tests/poc-zuerich-tunnel-drive.test.mjs: the car aims at the next point of the
// way, which is the axis it is meant to follow.
const WAYPOINT = 8;   // m from a waypoint the car aims at the next one

function driveAlong(start, way, seconds) {
  const sim = createCarSim(world);
  sim.setPose({ x: start.x, z: start.z, th: Math.atan2(way[0][1] - start.z, way[0][0] - start.x) });
  sim.P.y = start.floor;
  const path = [];
  let waypoint = 0;
  for (let i = 0; i < 60 * seconds; i++) {
    const { P } = sim;
    while (waypoint < way.length - 1 && Math.hypot(P.x - way[waypoint][0], P.z - way[waypoint][1]) < WAYPOINT) waypoint++;
    const turn = Math.atan2(way[waypoint][1] - P.z, way[waypoint][0] - P.x) - P.th;
    const wheel = Math.atan2(Math.sin(turn), Math.cos(turn));
    sim.step({ gas: 1, brake: 0, steer: wheel > 0.03 ? 1 : wheel < -0.03 ? -1 : 0, hb: 0, nitro: 0 });
    path.push({ x: P.x, z: P.z, y: P.y });
  }
  return path;
}

const wayAlong = (id, from, to) => Array.from({ length: Math.floor((to - from) / 8) + 1 }, (_, k) => {
  const place = along(id, from + k * 8);
  return [place.x, place.z];
});

test('drive_theMilchbuckRampIntoTheMainTube_staysOnTheFloor', () => {
  const start = along(59, 20);
  const target = along(61, 60);
  const path = driveAlong(start, [...wayAlong(59, 24, tubes.get(59).lengths[4]), ...wayAlong(61, 0, 60)], 30);
  for (const step of path) {
    const here = world.tunnels.at(step.x, step.z);
    assert.ok(here !== null, `the car left the tubes at (${step.x.toFixed(1)}, ${step.z.toFixed(1)})`);
    assert.ok(Math.abs(step.y - here.floor) < 0.3, `the car stood ${(step.y - here.floor).toFixed(2)} m off the floor`);
  }
  const reached = Math.min(...path.map((step) => Math.hypot(step.x - target.x, step.z - target.z)));
  assert.ok(reached < 5, `the car stopped ${reached.toFixed(1)} m short of 61 at s = 60`);
});

test('drive_intoTheDeadEndAtTheSihlquai_stopsAtTheWall', () => {
  const end = endOf(56);
  const total = tubes.get(56).lengths[tubes.get(56).lengths.length - 1];
  const start = along(56, total - 40);
  // the way runs straight out of the end, so nothing but the end wall turns the car back
  const way = Array.from({ length: 10 }, (_, k) => [end.x + end.ux * (k * 8 - 36), end.z + end.uz * (k * 8 - 36)]);
  const path = driveAlong(start, way, 10);
  const past = path.map((step) => (step.x - end.x) * end.ux + (step.z - end.z) * end.uz);
  assert.ok(Math.max(...past) <= 1, `the car drove ${Math.max(...past).toFixed(2)} m out of the end into solid ground`);
  assert.ok(Math.max(...past) > -8, `the car never reached the end: ${Math.max(...past).toFixed(2)} m short`);
  for (const step of path) assert.ok(step.y <= start.floor + 1, `the car climbed to ${step.y.toFixed(2)} from the floor ${start.floor}`);
});
