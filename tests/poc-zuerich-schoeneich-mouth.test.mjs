// #2821: the south mouths of the Schöneichtunnel over the committed frame. OSM's open way runs on 37 m into TLM's tube, and its ribbon climbed
// the hill inside the tube: a wall of road. The other carriageway's mouth lies 4 m behind the edge of the hill as the 4 m grid holds it, was
// taken for buried and walled up. The grid's smeared edge hung into the opening and stood on the road before it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { terrainSurface, surfaceHeightAt } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { clearPart } from '../poc/webgpu-zuerich/js/zuerich-clip.js';
import { cutOf } from '../poc/webgpu-zuerich/js/zuerich-tile-mesh.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { buildPortals } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { createTunnelIndex, clearAlong, floorAlong, lineSamples, mouthOf, placeAlong, MIN_CLEAR, SMEAR } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { tunnelGeometry } from '../poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js';
import { carriagewayHeight, triangleIndex } from '../poc/webgpu-zuerich/js/zuerich-motorway-mesh.js';
import { LEVEL } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { joinedRoads } from '../poc/webgpu-zuerich/tools/cuttings.mjs';

// --- the rules, on a tube along +x with its floor at 10 ---

const tube = (id = 1) => ({ id, kind: 'road', name: '', w: 11, portals: [true, 'edge'], pts: [[0, 0, 10], [100, 0, 10]] });
const openPortal = { id: 0, kind: 'road', cls: 'open', origin: [0, 0], out: [-1, 0], floor: 10, openings: [[-5.5, 5.5]], batter: [],
  ends: [{ tunnel: 1, end: 0, lat: 0, floor: 10, s: 0 }] };
const hillFrom = (edge, top = 16) => (x) => (x < edge ? 10 : top);

test('buildPortals_theHillsEdgeJustBeforeTheMouth_isNoBuriedMouth', () => {
  assert.equal(buildPortals([tube()], hillFrom(-4))[0].cls, 'open');
  assert.equal(buildPortals([tube()], hillFrom(-SMEAR - 1))[0].cls, 'buried');
});

test('roadFloorAt_roadThatEndsInsideTheTube_staysOnTheTubesFloor', () => {
  const index = createTunnelIndex([tube()], [openPortal]);
  const ground = hillFrom(0);
  const into = { id: 1, w: 9.75, pts: [[-60, 0], [40, 1]] };
  for (let x = 0; x <= 40; x += 2) assert.equal(index.roadFloorAt(x, 0, ground(x), into, ground), 10, `at ${x}`);
  assert.equal(index.runFloorAt(-5, 0, into), null, 'before the mouth');
  const leaves = { id: 2, w: 9.75, pts: [[-60, 0], [20, 0], [40, 30]] };
  assert.equal(index.roadFloorAt(20, 0, 16, leaves, ground), 16, 'a street that leaves the tube runs over the hill');
});

test('roadFloorAt_bankBesideTheForecourt_doesNotLiftTheRoadsEdge', () => {
  const index = createTunnelIndex([tube()], [openPortal]);
  const bank = (x, z) => (x >= 0 ? 16 : z > 4 ? 13 : 10.3);
  const road = { id: 1, w: 11, pts: [[-60, 0], [2, 0]] };
  for (const x of [-7, -5, -3, -1]) {
    const [centre, edge] = [0, 5.5].map((z) => index.roadFloorAt(x, z, bank(x, z), road, bank));
    assert.ok(edge - centre < 0.2, `${(edge - centre).toFixed(2)} m over the centre line at ${x}`);
  }
});

test('clearPart_triangleThroughTheLimit_isCutAlongIt', () => {
  const part = clearPart([[0, 0, 0], [4, 8, 0], [0, 0, 4]], (x, z, y) => y - 4);
  assert.ok(part.length > 0);
  for (const [x, y] of part.flat()) assert.ok(y >= 4 - 1e-9 && x >= 2 - 1e-9, `${x}, ${y}`);
  assert.deepEqual(clearPart([[0, 0, 0], [4, 1, 0], [0, 0, 4]], (x, z, y) => y - 4), []);
});

test('clearAlong_groundFallingOffToOneSide_takesTheLowestThatStays', () => {
  const [prepared] = createTunnelIndex([tube()], [openPortal]).tubes;
  assert.equal(clearAlong(prepared, [50], (x, z) => (z > 4 ? 15 : 20)), 4.5);
  assert.equal(clearAlong(prepared, [50], (x, z) => (z > 4 ? 12 : 20)), MIN_CLEAR, 'cut away on one side: it comes down to the limit');
  assert.equal(clearAlong(prepared, [50], () => 12), prepared.ceiling, 'cut away all over: nothing presses on it');
  assert.equal(clearAlong(prepared, [2], () => 15), prepared.ceiling, 'right behind the mouth the ground stays over the full ceiling only');
});

test('carriagewayHeight_laneRunningOnIntoTheTube_staysOnItsFloor', () => {
  const rail = { id: 9, kind: 'rail', name: '', w: 5, portals: ['edge', 'edge'], pts: [[0, 2, 0], [100, 2, 0]] };
  const ground = hillFrom(-4);
  const paint = carriagewayHeight({ positions: [], indices: [] }, ground, { tunnels: createTunnelIndex([tube(), rail], [openPortal]), heightAt: ground });
  for (const x of [1, 10, 16]) assert.ok(Math.abs(paint(x, 0, LEVEL.GROUND) - 10.06) < 1e-9, `${paint(x, 0, LEVEL.GROUND)} at ${x}`);
  assert.ok(paint(-3, 0, LEVEL.GROUND) < 10.1, 'before the mouth: the road, not the smeared hill');
  assert.ok(Math.abs(paint(50, 2, LEVEL.TUNNEL) - 10.02) < 1e-9, 'a rail tube below does not hide the road tube');
  assert.equal(paint(50, 0, LEVEL.GROUND), 16.06, 'a road on the hill');
});

// --- the committed frame ---

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const read = (name) => readFileSync(new URL(name, DATA));
const readJson = (name) => JSON.parse(read(name));
const buffer = (name) => { const file = read(name); return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength); };
const under = readJson('underpasses.json');
const view = createTiledWorld({
  index: readJson('index.json'), coarse: buffer('coarse.zth'), global: readJson('global.json'),
  tunnels: [...readJson('tunnels.json').tunnels, ...under.tunnels], portals: [...readJson('portals.json').portals, ...under.portals],
  cuttings: [...readJson('cuttings.json').cuttings, ...under.cuttings], railBed: readJson('rail-bed.json').points, roadBed: readJson('road-bed.json').points
});
const [MX, MZ] = [670, -3341];
const tiles = view.wanted(MX, MZ, 200);
for (const id of tiles) view.addTile(id, { json: read(`tiles/${id}.json`).toString(), zth: buffer(`tiles/${id}.zth`), trees: [] });
const roads = joinedRoads(tiles.map((id) => view.tile(id).data));

// The two mouths by their place: the tube, its end there and OSM's road into it.
const MOUTHS = [['out of the city', 656.8, -3338.3, 10621374], ['into the city', 689.8, -3345.1, 32278429]].map(([name, x, z, road]) => {
  for (const one of view.tunnels.tubes) {
    for (const end of [0, 1]) {
      const mouth = mouthOf(one, end);
      if (Math.hypot(mouth.x - x, mouth.z - z) < 1) return { name, tube: one, end, mouth, road: roads.find(({ id }) => id === road) };
    }
  }
  throw new Error(`no mouth at ${x}, ${z}`);
});

const surfaces = new Map();
function drawnGround(x, z) {
  const id = tiles.find((one) => { const { box } = view.tile(one); return x >= box.x0 && x < box.x1 && z >= box.z0 && z < box.z1; });
  if (!surfaces.has(id)) surfaces.set(id, terrainSurface(view.tile(id).heights, view.tile(id).box, cutOf(view)));
  return surfaceHeightAt(surfaces.get(id), x, z);
}

// The point `d` m into the tube from its mouth (negative: before it) and `lateral` m beside its axis.
function pointIn({ tube: one, end }, d, lateral) {
  const total = one.lengths[one.lengths.length - 1];
  const s = end === 0 ? Math.max(0, d) : total - Math.max(0, d);
  const { x, z, ux, uz } = placeAlong(one, s);
  const out = Math.max(0, -d) * (end === 0 ? -1 : 1);
  return { x: x + ux * out - uz * lateral, z: z + uz * out + ux * lateral, s };
}

// The lining as it is drawn: its ceiling over (x, z), the upright walls have no plan area.
const { walls } = tunnelGeometry(view.tunnels, { x0: MX - 100, x1: MX + 100, z0: MZ - 100, z1: MZ + 100 }, view.heightAt);
const lining = triangleIndex(walls);
const ceilingOver = (x, z, floor) => Math.min(...lining.heightsAt(x, z).filter((y) => y > floor + 3));

for (const at of MOUTHS) {
  test(`schoeneich_${at.name}_noGroundInTheTubesClearSection`, () => {
    assert.equal(at.tube.daylight[at.end], true, 'the mouth is walled up');
    for (let d = -SMEAR + 0.25; d <= 60; d += 0.5) {
      for (let lateral = -5; lateral <= 5; lateral += 0.5) {
        const { x, z, s } = pointIn(at, d, lateral);
        const ground = drawnGround(x, z);
        if (ground === null) continue;
        const floor = floorAlong(at.tube, s);
        assert.ok(ground <= floor || (d > 0 && ground >= ceilingOver(x, z, floor)), `${(ground - floor).toFixed(2)} m over the floor at ${d} m in, ${lateral} m aside`);
      }
    }
  });

  test(`schoeneich_${at.name}_theRoadRunsInWithoutABump`, () => {
    const { road, mouth } = at;
    const ys = lineSamples(road.pts, 2).filter(({ x, z }) => Math.hypot(x - mouth.x, z - mouth.z) < 60)
      .map(({ x, z }) => view.tunnels.roadFloorAt(x, z, view.cuttings.roadAt(x, z, view.heightAt, road.id, road) ?? view.heightAt(x, z), road, view.heightAt));
    const bumps = ys.map((y, k) => (k < 3 || k + 3 >= ys.length ? 0 : Math.abs(y - (ys[k - 3] + ys[k + 3]) / 2)));
    assert.ok(ys.length > 20 && Math.max(...bumps) < 0.3, `${Math.max(...bumps).toFixed(2)} m: ${ys.map((y) => y.toFixed(1)).join(' ')}`);
  });

  test(`schoeneich_${at.name}_theRoadLiesLevelAcrossBeforeTheMouth`, () => {
    const { road, mouth } = at;
    const drawn = (x, z) => view.tunnels.roadFloorAt(x, z, view.cuttings.roadAt(x, z, view.heightAt, road.id, road) ?? view.heightAt(x, z), road, view.heightAt);
    for (const { x, z, ux, uz } of lineSamples(road.pts, 1).filter((s) => Math.hypot(s.x - mouth.x, s.z - mouth.z) < SMEAR)) {
      const across = [-road.w / 2, 0, road.w / 2].map((lateral) => drawn(x - uz * lateral, z + ux * lateral));
      assert.ok(Math.max(...across) - Math.min(...across) < 0.3, `${across.map((y) => y.toFixed(2)).join(' ')} at (${x.toFixed(1)}, ${z.toFixed(1)})`);
    }
  });

  for (const inwards of [true, false]) {
    test(`schoeneich_${at.name}_carDrives${inwards ? 'In' : 'Out'}`, () => {
      const way = [];
      for (let d = -40; d <= 60; d += 5) way.push(pointIn(at, d, 0));
      if (!inwards) way.reverse();
      const sim = createCarSim(view);
      const P = sim.P;
      sim.setPose({ x: way[0].x, z: way[0].z, th: Math.atan2(way[1].z - way[0].z, way[1].x - way[0].x) });
      if (!inwards) P.y = floorAlong(at.tube, way[0].s);
      let [next, steepest] = [1, 0];
      for (let i = 0; i < 60 * 40 && next < way.length; i++) {
        while (next < way.length && Math.hypot(P.x - way[next].x, P.z - way[next].z) < 4) next++;
        if (next === way.length) break;
        let turn = Math.atan2(way[next].z - P.z, way[next].x - P.x) - P.th;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        const [y, x, z] = [P.y, P.x, P.z];
        sim.step({ gas: Math.hypot(P.vx, P.vz) < 12 ? 1 : 0, brake: 0, steer: turn > 0.03 ? 1 : turn < -0.03 ? -1 : 0, hb: 0, nitro: 0 });
        steepest = Math.max(steepest, Math.abs(P.y - y) - 0.35 * Math.hypot(P.x - x, P.z - z));
      }
      assert.equal(next, way.length, `stuck at (${P.x.toFixed(1)}, ${P.z.toFixed(1)}), ${way.length - next} points left`);
      assert.ok(steepest < 0.3, `a jump of ${steepest.toFixed(2)} m`);
      if (inwards) assert.ok(view.tunnels.inTube(P.x, P.z, P.y), 'in the tube');
    });
  }
}
