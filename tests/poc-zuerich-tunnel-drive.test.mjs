// #1590: the car drives the Ulmbergtunnel, both ways, with the page's own simulation over the tiled fixture world plus the
// fixture's tunnels.json. It starts on the terrain before a portal, has to get into the tube, through it and out of the far
// portal -- without falling through the floor and without the hill above becoming its ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { FIXTURE_GRID } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { LANDMARKS } from '../poc/webgpu-zuerich/js/zuerich-jump.js';
import { cutWorld } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { CEILING } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';

const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const readJson = (name) => JSON.parse(read(name));
const world = readJson('world.json');
const out = cutWorld({
  world, terrain: parseMmh(read('terrain.mmh')), gwr: readJson('gwr.json'), parks: readJson('parks.json'),
  stations: readJson('stations.json'), districts: readJson('districts.json'), places: [],
  facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
  meta: readJson('meta.json')
}, FIXTURE_GRID, { landmarks: LANDMARKS });

const tunnels = readJson('tunnels.json').tunnels;
const view = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID, tunnels });
for (const [id, files] of out.tiles) view.addTile(id, files);

const OUTSIDE = 15;    // m before the portal the car starts, and past the far portal that count as out
const ARRIVED = 5;     // m from that point the drive counts as finished
const WAYPOINT = 8;    // m from a waypoint the car aims at the next one

// The longest Ulmbergtunnel tube of the fixture: two TLM lines, one per carriageway, 261 m each.
const ulmberg = tunnels.filter((tunnel) => tunnel.name === 'Ulmbergtunnel')
  .sort((a, b) => b.pts.length - a.pts.length)[0];

// A point OUTSIDE m beyond `tip`, in the direction leading away from `next`.
function beyond(tip, next) {
  const length = Math.hypot(tip[0] - next[0], tip[1] - next[1]);
  return [tip[0] + ((tip[0] - next[0]) / length) * OUTSIDE, tip[1] + ((tip[1] - next[1]) / length) * OUTSIDE];
}

// Gas held, the wheel only to keep the line: the car aims at the next axis point, as a player following the tube would.
function driveThrough(axis) {
  const start = beyond(axis[0], axis[1]);
  const finish = beyond(axis[axis.length - 1], axis[axis.length - 2]);
  const way = [...axis.map(([x, z]) => [x, z]), finish];
  const sim = createCarSim(view);
  sim.setPose({ x: start[0], z: start[1], th: Math.atan2(axis[0][1] - start[1], axis[0][0] - start[0]) });
  const P = sim.P;
  const run = { inTube: false, lowestInTube: Infinity, deepestUnderFloor: 0, highestOverFloor: 0, left: Infinity };
  let waypoint = 0;
  for (let i = 0; i < 60 * 90; i++) {
    while (waypoint < way.length - 1 && Math.hypot(P.x - way[waypoint][0], P.z - way[waypoint][1]) < WAYPOINT) waypoint++;
    let turn = Math.atan2(way[waypoint][1] - P.z, way[waypoint][0] - P.x) - P.th;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    sim.step({ gas: 1, brake: 0, steer: turn > 0.03 ? 1 : turn < -0.03 ? -1 : 0, hb: 0, nitro: 0 });
    const floor = view.tunnels.floorAt(P.x, P.z, P.y);
    if (floor !== null) {
      run.inTube = true;
      run.lowestInTube = Math.min(run.lowestInTube, P.y);
      run.deepestUnderFloor = Math.max(run.deepestUnderFloor, floor - P.y);
      run.highestOverFloor = Math.max(run.highestOverFloor, P.y - floor);
    }
    run.left = Math.min(run.left, Math.hypot(P.x - finish[0], P.z - finish[1]));
    if (run.left <= ARRIVED) break;
  }
  return run;
}

test('fixture_hasTheUlmbergtunnelWithTwoPortals', () => {
  assert.ok(ulmberg, 'the Ulmbergtunnel is in the fixture tunnels.json');
  assert.deepEqual(ulmberg.portals, [true, true]);
  assert.equal(ulmberg.kind, 'road');
  assert.ok(ulmberg.pts.length >= 10, `${ulmberg.pts.length} axis points`);
});

for (const [from, to] of [['north', 'south'], ['south', 'north']]) {
  test(`drive_ulmbergtunnel_${from}_to_${to}_comesOut`, () => {
    const axis = from === 'north' ? ulmberg.pts : [...ulmberg.pts].reverse();
    const run = driveThrough(axis);
    assert.ok(run.inTube, 'the car was inside the tube');
    assert.ok(run.left <= ARRIVED, `stopped ${run.left.toFixed(1)} m short of the far portal`);
    assert.ok(run.deepestUnderFloor < 0.5, `fell ${run.deepestUnderFloor.toFixed(2)} m under the tube floor`);
    assert.ok(run.highestOverFloor < CEILING.road, `rose ${run.highestOverFloor.toFixed(2)} m over the tube floor`);
  });
}

// The Ulmbergtunnel runs under the houses of the Ulmberg, and a building footprint is a wall at any height: without the tube
// exception in zuerich-carsim.js the car stops dead against a house standing 20 m over its roof.
test('housesOverTheTube_doNotPushTheCarInside', () => {
  const under = ulmberg.pts.find(([x, z]) => view.buildingsNear(x, z, 0).length > 0);
  assert.ok(under, 'the tube runs under at least one building footprint');
  const [x, z, floor] = under;
  const sim = createCarSim(view);
  Object.assign(sim.P, { x, z, y: floor, th: 0, vx: 0, vz: 0, vy: 0 });
  sim.step({ gas: 0, brake: 0, steer: 0, hb: 0, nitro: 0 });
  assert.ok(Math.hypot(sim.P.x - x, sim.P.z - z) < 0.5, 'the car was pushed out of the house above the tube');
  assert.equal(view.tunnels.inTube(sim.P.x, sim.P.z, sim.P.y), true);
});

test('inTube_onTheHillOverTheTunnel_isFalse', () => {
  const middle = ulmberg.pts[Math.floor(ulmberg.pts.length / 2)];
  const hill = view.heightAt(middle[0], middle[1]);
  assert.ok(hill > middle[2] + CEILING.road, `the hill is only ${(hill - middle[2]).toFixed(1)} m over the floor`);
  assert.equal(view.tunnels.inTube(middle[0], middle[1], hill), false);
  assert.equal(view.bridges.groundAt(middle[0], middle[1], Infinity), hill, 'setPose lands on the hill');
});
