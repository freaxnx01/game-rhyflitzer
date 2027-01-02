// PoC Zürich (#2773): data/underpasses.json is what tools/underpasses.mjs bakes from the committed frame, the Bahnhofquai is the
// place the issue reports, and the car drives every underpass both ways with the page's own simulation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakeUnderpasses } from '../poc/webgpu-zuerich/tools/underpasses.mjs';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { createTunnelIndex, withJoins } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { ringCentre } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const read = (name) => readFileSync(new URL(name, DATA));
const readJson = (name) => JSON.parse(read(name));
const buffer = (name) => { const file = read(name); return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength); };

const under = readJson('underpasses.json');
const tunnels = readJson('tunnels.json').tunnels;
const portals = readJson('portals.json').portals;
const cuttings = readJson('cuttings.json').cuttings;
const view = createTiledWorld({
  index: readJson('index.json'), coarse: buffer('coarse.zth'), global: readJson('global.json'),
  tunnels: [...tunnels, ...under.tunnels], portals: [...portals, ...under.portals],
  cuttings: [...cuttings.map((cutting) => (under.continues.includes(cutting.id) ? { ...cutting, ramp: true } : cutting)), ...under.cuttings],
  railBed: readJson('rail-bed.json').points, roadBed: readJson('road-bed.json').points
});

function load(x, z, r) {
  for (const id of view.wanted(x, z, r)) {
    if (view.tile(id)) continue;
    view.addTile(id, { json: read(`tiles/${id}.json`).toString(), zth: buffer(`tiles/${id}.zth`), trees: [] });
  }
}

test('underpassesJson_isTheRebuildFromTheCommittedFrame', () => {
  assert.deepEqual(under, JSON.parse(JSON.stringify(bakeUnderpasses())), 'stale: run node poc/webgpu-zuerich/tools/underpasses.mjs');
});

test('underpassesJson_leavesTheFramesTunnelsAndPortalsAsTheyAre', () => {
  const ids = new Set(tunnels.map((tunnel) => tunnel.id));
  assert.ok(under.tunnels.every((tunnel) => !ids.has(tunnel.id)));
  assert.deepEqual(withJoins([...tunnels, ...under.tunnels]).slice(0, tunnels.length), withJoins(tunnels));
  const alone = createTunnelIndex(tunnels, portals).tubes;
  const together = createTunnelIndex([...tunnels, ...under.tunnels], [...portals, ...under.portals]).tubes;
  alone.forEach((tube, k) => assert.deepEqual([together[k].shell, together[k].daylight], [tube.shell, tube.daylight], `tunnel ${tube.tunnel.id}`));
});

test('underpassesJson_everyAxisIsTakenOrLeftOutWithAReason', () => {
  const axes = readJson('underpass-axes.json').underpasses;
  assert.equal(under.tunnels.length + under.left.length, axes.length);
  assert.ok(under.left.every(({ reason }) => reason.length > 10));
  assert.deepEqual([...new Set(under.tunnels.map((tunnel) => tunnel.name))].sort(),
    ['Bahnhofquai', 'Bändlistrasse', 'Langstrasse', 'Remisenstrasse', 'Stallikonerstrasse', 'Tunnelstrasse', 'Uitikonerstrasse']);
  // #2834: houses stand on the Leonhardstrasse's, and their collision rings know no height
  assert.match(under.left.find(({ name }) => name === 'Leonhardstrasse').reason, /house stands over it/);
});

const quai = under.tunnels.filter((tunnel) => tunnel.name === 'Bahnhofquai');

test('bahnhofquai_bothCarriagewaysRunUnderTheSquare_onTlmsFloor', () => {
  load(-72, -560, 120);
  assert.equal(quai.length, 2);
  for (const { pts } of quai) {
    for (const [x, z, y] of pts.slice(1, -1)) {
      assert.ok(y > 11 && y < 12.3, `floor ${y}`);
      assert.equal(view.tunnels.inTube(x, z, y), true);
      assert.ok(view.heightAt(x, z) > 16, `the square stands at ${view.heightAt(x, z).toFixed(2)} at ${x}, ${z}`);
    }
  }
});

// The square and the platform of the tram stop between the two ramps: swissALTI3D (0.5 m) reads 16.0 to 16.5 m all over them.
test('bahnhofquai_squareAndPlatform_haveNoHollow', () => {
  load(-72, -560, 120);
  for (let z = -626; z <= -545; z += 3) {
    for (let x = z < -584 ? -73 : -90; x <= (z < -584 ? -68 : -56); x += 2) {
      const y = view.bridges.groundAt(x, z, Infinity);
      assert.ok(y > 15.6 && y < 16.7, `ground ${y.toFixed(2)} at ${x}, ${z}`);
    }
  }
});

// swissSURFACE3D 2024 has the roof of the platform house at 19.25 m, swissALTI3D the platform at its feet at 16.4 m.
test('bahnhofquai_house503589422_standsOnThePlatform', () => {
  load(-72, -560, 120);
  const house = view.buildingsNear(-65, -594, 5).find((building) => building.id === 503589422);
  const ground = view.heightAt(...ringCentre(house.ring));
  assert.ok(Math.abs(ground - 16.4) < 0.4, `ground ${ground.toFixed(2)}`);
  assert.ok(Math.abs(ground + house.h - 19.25) < 0.4, `roof ${(ground + house.h).toFixed(2)}`);
});

// Gas held, the wheel only to keep the line, from 20 m up the one ramp to 20 m up the other.
function driveThrough(tunnel, from) {
  const axis = from === 0 ? tunnel.pts : [...tunnel.pts].reverse();
  const rampOf = (end) => {
    const wall = under.cuttings.find((cutting) => cutting.mouth && cutting.id.startsWith(`u${tunnel.id}:${end}:`));
    return wall.pts.slice(1, 9).map(([x, z]) => [x, z]);
  };
  const line = [...rampOf(from).reverse(), ...axis.map(([x, z]) => [x, z]), ...rampOf(1 - from)];
  const sim = createCarSim(view);
  const [start, next] = line;
  sim.setPose({ x: start[0], z: start[1], th: Math.atan2(next[1] - start[1], next[0] - start[0]) });
  const P = sim.P;
  const finish = line[line.length - 1];
  const run = { tube: 0, off: 0, left: Infinity };
  let waypoint = 1;
  for (let i = 0; i < 60 * 60 && run.left > 4; i++) {
    while (waypoint < line.length - 1 && Math.hypot(P.x - line[waypoint][0], P.z - line[waypoint][1]) < 6) waypoint++;
    let turn = Math.atan2(line[waypoint][1] - P.z, line[waypoint][0] - P.x) - P.th;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const speed = Math.hypot(P.vx, P.vz);
    sim.step({ gas: speed < 12 ? 1 : 0, brake: 0, steer: turn > 0.03 ? 1 : turn < -0.03 ? -1 : 0, hb: 0, nitro: 0 });
    const floor = view.tunnels.floorAt(P.x, P.z, P.y);
    if (floor !== null) {
      run.tube++;
      run.off = Math.max(run.off, Math.abs(P.y - floor));
    }
    run.left = Math.min(run.left, Math.hypot(P.x - finish[0], P.z - finish[1]));
  }
  return run;
}

for (const tunnel of under.tunnels) {
  for (const from of [0, 1]) {
    test(`drive_${tunnel.name}_${tunnel.id}_fromEnd${from}_comesOut`, () => {
      const middle = tunnel.pts[Math.floor(tunnel.pts.length / 2)];
      load(middle[0], middle[1], 150);
      const run = driveThrough(tunnel, from);
      assert.ok(run.tube > 30, `${run.tube} frames in the tube`);
      assert.ok(run.left <= 4, `stopped ${run.left.toFixed(1)} m short`);
      assert.ok(run.off < 0.5, `${run.off.toFixed(2)} m off the floor`);
    });
  }
}

test('drive_overTheBahnhofquaiSquare_staysOnTop', () => {
  load(-72, -560, 120);
  const sim = createCarSim(view);
  sim.setPose({ x: -95, z: -563, th: 0 });
  let lowest = Infinity;
  for (let i = 0; i < 60 * 12 && sim.P.x < -55; i++) {
    sim.step({ gas: 0.6, brake: 0, steer: 0, hb: 0, nitro: 0 });
    lowest = Math.min(lowest, sim.P.y);
  }
  assert.ok(sim.P.x >= -55, `stopped at x ${sim.P.x.toFixed(1)}`);
  assert.ok(lowest > 15.8, `sank to ${lowest.toFixed(2)}`);
});
