// PoC Zürich (#2762): streets that were visibly broken at tunnel mouths and in the north interchange. One synthetic test per cause,
// then the reported spots on the committed frame, measured on what the page draws a street on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROAD_BED, bedLiftedSegments, roadBedPoints } from '../poc/webgpu-zuerich/js/zuerich-road-bed.js';
import { gradedHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { buildPortals, toLocal, toWorld } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { APPROACH, createTunnelIndex, lineSamples } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { tunnelGeometry } from '../poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js';
import { CUTTING, buildCuttings, createCuttingIndex } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { joinedRoads } from '../poc/webgpu-zuerich/tools/cuttings.mjs';

const LATTICE = { x0: 0, z0: 0, step: 4 };
const street = (id, pts, over = {}) => ({ id, cls: 'primary', w: 6, pts, ...over });
const tube = (over = {}) => ({ id: 1, kind: 'road', name: '', w: 7, pts: [[0, 0, 10], [100, 0, 10]], portals: [true, 'edge'], ...over });

// --- the road bed: a neighbour on another level ---

test('roadBedPoints_neighbourOnAHigherLevel_leavesTheLowerStreetOnItsOwn', () => {
  const ground = (x, z) => (z <= 3 ? 0 : z >= 5 ? 4 + 0.25 * (z - 5) : 2 * (z - 3));
  const lower = street(1, [[-60, 0], [60, 0]]);
  const upper = street(2, [[-60, 7], [60, 7]]);
  const graded = gradedHeightAt(ground, LATTICE, roadBedPoints([lower, upper], ground, LATTICE));
  assert.ok(Math.abs(graded(0, 0)) < 0.5, `the lower street stands at ${graded(0, 0).toFixed(2)}`);
  assert.ok(Math.abs(graded(0, 7) - 4.5) < 0.5, `the upper street stands at ${graded(0, 7).toFixed(2)}`);
});

test('roadBedPoints_laneEndingOnASteepStreet_doesNotFlattenTheStreet', () => {
  const ground = (x, z) => 0.3 * z;   // the street climbs along its line, the lane that ends on it runs across the slope
  const steep = street(1, [[0, -60], [0, 60]]);
  const lane = street(2, [[0, 0], [60, 0]]);
  const graded = gradedHeightAt(ground, LATTICE, roadBedPoints([steep, lane], ground, LATTICE));
  for (const z of [-8, -6, 6, 8]) assert.ok(Math.abs(graded(0, z) - ground(0, z)) < 0.8, `${(graded(0, z) - ground(0, z)).toFixed(2)} m off at z ${z}`);
});

test('bedLiftedSegments_aJumpInTheGroundOrACrowdedStretch_isNoLevelToKeep', () => {
  const line = Array.from({ length: 21 }, (_, i) => [i * ROAD_BED.sample, 0]);
  const lifted = () => ROAD_BED.lift + 1;
  assert.ok(bedLiftedSegments(line, () => 0, lifted).slice(1).every(Boolean));
  assert.ok(!bedLiftedSegments(line, () => 0, () => ROAD_BED.lift - 0.1).some(Boolean));
  const beside = bedLiftedSegments(line, (x) => (x > 20 ? 5 : 0), (x) => (x > 20 ? 8 : 3));
  assert.ok(!beside[10] && !beside[11] && beside[2] && beside[20], beside.join());
  assert.ok(!bedLiftedSegments(line, () => 0, lifted, (i) => i === 10).some(Boolean));
});

// --- an open tunnel mouth: the grid smears the hill over it ---

const smeared = (x) => (x <= -4 ? 10.4 : x >= 0 ? 16 : 10.4 + (x + 4) * 1.4);   // 6 m over the floor: open, for no face is ever found
const openPortal = { id: 0, kind: 'road', cls: 'open', origin: [0, 0], out: [-1, 0], floor: 10, openings: [[-3.5, 3.5]], batter: [],
  ends: [{ tunnel: 1, end: 0, lat: 0, floor: 10, s: 0 }] };

test('roadFloorAt_intoAnOpenMouth_comesDownToTheTunnelsFloor', () => {
  const index = createTunnelIndex([tube()], [openPortal]);
  const into = street(1, [[-60, 1], [2, 1]]);
  const at = (x, road = into) => index.roadFloorAt(x, 1, smeared(x), road, smeared);
  assert.equal(at(2), 10);
  assert.equal(at(0), 10);
  assert.ok(at(-2) <= 10 + APPROACH.rise * 2 + 1e-9 && at(-2) >= 10, `${at(-2)} two metres out`);
  assert.equal(at(-6), smeared(-6), 'past the smear the street lies on the ground');
  for (let x = -12; x < 2; x += 0.5) assert.ok(at(x) <= 10.8, `${at(x)} at ${x}`);
});

test('roadFloorAt_besideOrOverAnOpenMouth_keepsTheGround', () => {
  const index = createTunnelIndex([tube()], [openPortal]);
  const beside = street(2, [[-60, 6], [60, 6]]);
  assert.equal(index.roadFloorAt(0, 4, 14, beside, () => 11), 14, 'a street past the mouth');
  const over = street(3, [[2, -40], [2, 40]]);
  assert.equal(index.roadFloorAt(2, 0, 16, over, () => 16), 16, 'a street over the tunnel');
  assert.equal(index.roadFloorAt(2, 0, 16), 16, 'a track over the tunnel');
});

test('roadFloorAt_streetOnTheHillOverAHillPortal_keepsTheGround', () => {
  const hill = (x) => 10 + Math.max(0, x) * 2;
  const [portal] = buildPortals([tube()], hill);
  assert.equal(portal.cls, 'hill');
  const index = createTunnelIndex([tube()], [portal]);
  const [x, z] = toWorld(portal, (portal.face + portal.front) / 2, 0);
  const high = street(2, [[x, -40], [x, 40]]);
  assert.equal(index.roadFloorAt(x, z, 25, high, () => 25), 25);
  const into = street(1, [[-60, 0], [portal.face, 0]]);
  assert.equal(index.roadFloorAt(x, z, 25, into, hill), 10);
});

test('buildCuttings_atAnOpenMouth_floorIsTheTunnels', () => {
  const ground = (x, z) => (Math.abs(z) <= 6 ? smeared(x) : 18);
  const road = street(1, [[-80, 0], [2, 0]], { w: 7 });
  const run = (tunnels) => buildCuttings({ roads: [road], heightAt: ground, tunnels }).find((cutting) => cutting.side === 1);
  const floors = run(createTunnelIndex([tube({ pts: [[3, 0, 10], [100, 0, 10]] })], [{ ...openPortal, origin: [0, 0] }])).pts.map((p) => p[2]);
  assert.ok(Math.max(...floors) <= 10.45, `the floor climbs to ${Math.max(...floors)}`);
});

// --- hill portals ---

test('buildPortals_groundTheTubeKeepsFromTheMouth_isNotCutAwayForAFaceFarIn', () => {
  // 6 m over the floor from 2 m in (the tube keeps it: KEEP.road), 7 m only from 35 m in
  const ground = (x) => (x < 2 ? 10 : x < 35 ? 16 : 18);
  assert.equal(buildPortals([tube()], ground)[0].cls, 'open');
  assert.equal(buildPortals([tube()], (x) => (x < 12 ? 10 : x < 20 ? 16 : 18))[0].cls, 'hill', 'eight metres more are a cutting');
});

test('buildPortals_streetAlongTheHill_wingKeepsClearOfIt', () => {
  const ground = (x, z) => (z > 5.5 ? 24 : 10 + Math.max(0, 2 * x));
  const along = street(2, [[-40, 9], [40, 9]]);
  const [free] = buildPortals([tube()], ground, LATTICE);
  const [clear] = buildPortals([tube()], ground, LATTICE, [along]);
  const right = (portal) => toLocal(portal, ...portal.ring[2]).lat;
  const left = (portal) => toLocal(portal, ...portal.ring[3]).lat;
  const side = Math.sign(toLocal(free, 0, 9).lat);
  const [towards, away] = side > 0 ? [right, left] : [left, right];
  assert.ok(Math.abs(towards(free)) > 6.5, `flares ${towards(free)}`);
  assert.ok(Math.abs(towards(clear)) <= 6.1, `still ${towards(clear)}`);
  assert.equal(away(clear), away(free));
});

test('buildPortals_batter_buriesNoStreetBeforeTheCutting', () => {
  const ground = (x, z) => (x > 0 ? 10 + 3 * x : Math.abs(z) > 5 ? 24 : 10);
  const into = street(2, [[-80, 0], [0, 0]], { w: 9 });
  const under = (portal) => portal.batter.filter(([x, z, y]) => toLocal(portal, x, z).d < portal.front && Math.abs(z) < 4 && y - ground(x, z) > 1);
  assert.ok(under(buildPortals([tube()], ground, LATTICE)[0]).length > 0, 'the case holds a buried street');
  assert.deepEqual(under(buildPortals([tube()], ground, LATTICE, [into])[0]), []);
});

test('tunnelGeometry_openRoadMouth_pierStandsOnItsFootAtTheOpeningsEdge', () => {
  // the edge column of the pier used to start at the arch, and the sky showed through the wedge under it
  const index = createTunnelIndex([tube()], buildPortals([tube()], () => 14));
  const { portals } = tunnelGeometry(index, { x0: -50, z0: -50, x1: 150, z1: 50 }, () => 14);
  const atEdge = [];
  for (let i = 0; i < portals.positions.length; i += 3) {
    const [x, y, z] = portals.positions.slice(i, i + 3);
    if (Math.abs(x) < 0.01 && Math.abs(Math.abs(z) - 3.5) < 0.01) atEdge.push([Math.sign(z), y]);
  }
  for (const side of [-1, 1]) assert.ok(Math.min(...atEdge.filter(([s]) => s === side).map(([, y]) => y)) <= 10, `side ${side}`);
});

// --- a street on the bench beside a cutting ---

const trench = (x, z) => (z <= 4 ? 0 : 4);
const deepRoad = street(1, [[-60, 0], [60, 0]], { w: 9 });
const benchRoad = street(2, [[-60, 7], [60, 7]], { w: 7 });

test('buildCuttings_streetOnTheBench_wallStandsClearOfIt', () => {
  const cutting = buildCuttings({ roads: [deepRoad, benchRoad], heightAt: trench }).find((c) => c.road === 1 && c.side === 1);
  const middle = cutting.kerbs[Math.floor(cutting.kerbs.length / 2)];
  assert.ok(4.5 + middle <= 3.5, `the wall stands ${4.5 + middle} m out, the street's edge ${7 - 3.5} m`);
  assert.ok(middle >= -CUTTING.inner);
  const alone = buildCuttings({ roads: [deepRoad], heightAt: trench }).find((c) => c.side === 1);
  assert.equal(alone.kerbs, undefined, 'a wall on its usual line carries none');
});

test('roadAt_streetOnTheBenchOverTheCorridor_keepsItsLevel', () => {
  const cutting = { id: 'a', road: 1, hw: 4.5, side: 1, pts: [[-60, 0, 0, 4], [60, 0, 0, 4]] };
  const index = createCuttingIndex([cutting]);
  assert.equal(index.roadAt(0, 4, trench, 1, deepRoad), 0, 'the cutting\'s own street');
  assert.equal(index.roadAt(0, 4, trench, 2, benchRoad), 4, 'the street on the bench');
  assert.equal(index.roadAt(0, 4, trench, 2), 0, 'nobody asks');
});

test('shoulderAt_edgeOverATrench_fallsNoMoreThanTheShoulder', () => {
  const index = createCuttingIndex([{ id: 'a', road: 1, hw: 4.5, side: 1, pts: [[-60, 0, 0, 4], [60, 0, 0, 4]] }]);
  const edge = index.shoulderAt(0, 3.5, 1, benchRoad, trench);
  assert.equal(edge, 4 - CUTTING.shoulder * 3.5);
  assert.equal(index.shoulderAt(0, 10.5, 4, benchRoad, trench), 4, 'the other edge');
  assert.equal(createCuttingIndex([]).shoulderAt(0, 3.5, 1, benchRoad, trench), 1, 'no cutting near');
});

test('rampRingsIn_wallWithoutAPavement_holdsNoSidewalk', () => {
  const pts = [[-20, 0, 0, 4], [0, 0, 0, 4], [20, 0, 0, 4]];
  const index = createCuttingIndex([{ id: 'a', road: 1, hw: 4.5, side: 1, pts, kerbs: [-1, -1, CUTTING.kerb] }]);
  assert.equal(index.inRamp(-10, 2), true);
  assert.equal(createCuttingIndex([{ id: 'b', road: 1, hw: 4.5, side: 1, pts }]).inRamp(-10, 2), false);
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

// The heights the ribbon of a street takes along its centre line within `r` of (x, z), every 2 m: what zuerich-tile-mesh.js asks.
function drawnLine(id, x, z, r) {
  const ids = view.wanted(x, z, r + 60);
  for (const tile of ids) if (!view.tile(tile)) view.addTile(tile, { json: read(`tiles/${tile}.json`).toString(), zth: buffer(`tiles/${tile}.zth`), trees: [] });
  const road = joinedRoads(ids.map((tile) => view.tile(tile).data)).find((one) => one.id === id && one.pts.some(([px, pz]) => Math.hypot(px - x, pz - z) < 150));
  return lineSamples(road.pts, 2).filter((s) => Math.hypot(s.x - x, s.z - z) < r)
    .map((s) => view.tunnels.roadFloorAt(s.x, s.z, view.cuttings.roadAt(s.x, s.z, view.heightAt, id, road) ?? view.heightAt(s.x, s.z), road, view.heightAt));
}

const worstBump = (ys) => ys.reduce((worst, y, k) => (k < 3 || k + 3 >= ys.length ? worst : Math.max(worst, Math.abs(y - (ys[k - 3] + ys[k + 3]) / 2))), 0);

const LIMIT = 0.8;   // m off the chord 6 m either side: the patrol's roadBump measure; before the fix these lines had 0.9 to 4.5 m
const SPOTS = [
  ['1 Langstrasse', 31261713, -1084, -956],
  ['2 Bucheggstrasse, side lane', 80778141, -325, -2957],
  ['3 Winterthurerstrasse', 624664659, 343, -3095],
  ['3 ramp to the Milchbucktunnel', 50638676, 343, -3095],
  ['4 Winterthurerstrasse, link', 38092524, 390, -3067],
  ['4 out of the tunnel', 26828044, 390, -3067],
  ['5 Hirschwiesenstrasse', 12088183, 20, -3085],
  ['5 Hirschwiesenstrasse, other carriageway', 190337924, 20, -3085],
  ['6 motorway', 50638674, 453, -3168],
  ['6 motorway, other carriageway', 257237951, 453, -3168],
  ['7 motorway link', 51470082, 1014, -3571],
  ['8 Wasserwerkstrasse, tunnel ramp', 10621145, -457, -1476],
  ['10 Chapfstrasse', 1160014325, -6629, -178]
];

for (const [name, id, x, z] of SPOTS) {
  test(`spot_${name}_runsWithoutABump`, () => {
    const ys = drawnLine(id, x, z, 30);
    assert.ok(ys.length >= 6, `${ys.length} samples`);
    assert.ok(worstBump(ys) < LIMIT, `a bump of ${worstBump(ys).toFixed(2)} m: ${ys.map((y) => y.toFixed(1)).join(' ')}`);
  });
}

test('spot_2 Bucheggstrasse_theTrenchRunsDownToTheTunnel', () => {
  const ys = drawnLine(31289259, -325, -2957, 30);
  assert.ok(ys.every((y) => y < 78.5), ys.map((y) => y.toFixed(1)).join(' '));
  assert.ok(Math.abs(Math.min(...ys) - 75.25) < 0.05, `ends at ${Math.min(...ys)}`);
});

// #2876: the cutting starts behind the street now, so the street lies on the junction's level (survey: 30.9 to 31.2 m) instead of on the cutting's floor
test('spot_8 Wasserwerkstrasse_beforeTheMilchbucksCutting_liesLevelAcrossTheJunction', () => {
  const ys = drawnLine(90004169, -457, -1476, 30);
  assert.equal(view.tunnels.cuttingFloorAt(-462.6, -1483.8), null);
  assert.ok(Math.min(...ys) > 30.5 && Math.max(...ys) < 31.8, ys.map((y) => y.toFixed(1)).join(' '));
});

test('spot_7 motorway link_runsDownToTheTunnel', () => {
  const ys = drawnLine(51470082, 1014, -3571, 30);
  assert.ok(ys[ys.length - 1] < 54.4, `ends at ${ys[ys.length - 1].toFixed(2)}, TLM's floor is 54.1`);   // 55.3 before
});
