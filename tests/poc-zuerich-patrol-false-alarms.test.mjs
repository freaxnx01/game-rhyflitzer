// #2834: the wrong alarms of the night of 2026-12-30 (246 road findings). The road checks compare what is drawn at one and the same point
// -- the drawn ribbon, not the centre line's height or the raw grid under a cutting -- and the car's body is the one the page draws.
// Each test pins the case the night reported and its counterpart that stays a finding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CAR_DRAWN, THRESHOLDS, checkCarBody, checkRoadCrossfall, checkTerrainOverRoad, scanEntriesForTile } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
import { TAXI_LENGTH_M } from '../poc/webgpu-zuerich/js/poc-car.js';
import { roadRibbon, ribbonStrips } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { CUTTING, createCuttingIndex } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { cutOf } from '../poc/webgpu-zuerich/js/zuerich-tile-mesh.js';
import { terrainSurface } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { roadSurface } from '../poc/webgpu-zuerich/js/zuerich-roads.js';
import { tileBox, tileId, tileOf } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';

const street = { id: 1, cls: 'residential', w: 6, pts: [[0, 0], [40, 0]] };
const slope = (x, z) => 0.3 * z;   // the hill climbs across the street: its edge lies 0.9 m over its centre line

// --- Gelände über Fahrbahn ---

test('checkTerrainOverRoad_streetAcrossASlope_silent', () => {
  assert.equal(checkTerrainOverRoad(street, { drawnAt: slope, ribbonAt: slope }), null, 'the ribbon climbs with the ground');
});

test('checkTerrainOverRoad_shardOverTheEdgeOfAStreetAcrossASlope_reportsItsHeightOverTheRoadThere', () => {
  const shard = (x, z) => slope(x, z) + (x > 18 && x < 22 && z > 1 ? 1.2 : 0);
  const finding = checkTerrainOverRoad(street, { drawnAt: shard, ribbonAt: slope });
  assert.ok(finding && Math.abs(finding.value - 1.2) < 1e-9, JSON.stringify(finding));
});

test('checkTerrainOverRoad_shardOfOneAndAHalfMetres_isNotMissedBetweenTheSamples', () => {
  // (315, -514): 2.5 square metres of ground, 1.3 m over the street, lay between samples 2 m apart
  for (let from = 10; from < 12; from += 0.25) {
    const shard = (x, z) => (x >= from && x <= from + 1.5 && z >= 0.8 && z <= 2.3 ? 1.3 : 0);
    assert.ok(checkTerrainOverRoad(street, { drawnAt: shard, ribbonAt: () => 0 }), `a shard from ${from}`);
  }
});

test('checkTerrainOverRoad_groundCutOpen_silentBelowSeaLevelToo', () => {
  assert.equal(checkTerrainOverRoad(street, { drawnAt: () => null, ribbonAt: () => -5 }), null);
});

// --- the scan measures the ribbon the page drew ---

const BOX = { x0: -50, x1: 50, z0: -50, z1: 50 };
function scanStreet({ grid, drawn, ribbon }) {
  const { positions, indices } = roadRibbon(street.pts, street.w, ribbonStrips(street.w));
  for (let i = 0; i < positions.length; i += 3) positions[i + 1] = ribbon(positions[i], positions[i + 2]);
  const lines = [-50, 0, 50];
  const surface = { xs: lines, zs: lines, positions: lines.flatMap((z) => lines.flatMap((x) => [x, drawn(x, z), z])),
    indices: [0, 1].flatMap((j) => [0, 1].flatMap((i) => { const a = j * 3 + i; return [a, a + 3, a + 1, a + 3, a + 4, a + 1]; })) };
  const tile = { box: BOX, surface, ribbon: { positions, indices, parts: [{ id: 1, from: 0, to: positions.length / 3 }] }, data: { roads: [street], buildings: [] } };
  const none = () => null;
  const view = {
    heightAt: grid, detailAt: grid, water: [], roadsNear: () => [street], nearestRoad: () => ({ gap: 9, bridge: false }),
    bridges: { pieces: [], surfaceAt: none, pieceFor: none, areaFor: none },
    cuttings: { cuttings: [], roadAt: none, groundAt: none, floorAt: none, wallsNear: () => [] },
    tunnels: { tunnels: [], roadFloorAt: (x, z, y) => y, inTube: () => false, at: none, wallsNear: () => [] }
  };
  return scanEntriesForTile(tile, view).flatMap((entry) => entry.check()).filter(Boolean).map((finding) => finding.kind);
}

test('scanEntries_levelStreetOverABankedGrid_noCrossfall', () => {
  // the night's (-1116, 570), (-751, 156): the ribbon lies level on a cutting's floor, the grid under the open cut banks
  const kinds = scanStreet({ grid: slope, drawn: () => -1, ribbon: () => 0 });
  assert.ok(!kinds.includes('roadCrossfall'), kinds.join());
});

test('scanEntries_bankedRibbon_isACrossfallWhateverTheGridSays', () => {
  const kinds = scanStreet({ grid: () => 0, drawn: () => -9, ribbon: slope });
  assert.ok(kinds.includes('roadCrossfall'), kinds.join());
});

test('scanEntries_groundOverTheDrawnRibbon_isTerrainOverRoad', () => {
  assert.ok(scanStreet({ grid: () => 0, drawn: () => 0.7, ribbon: () => 0.06 }).includes('terrainOverRoad'));
  assert.ok(!scanStreet({ grid: () => 0, drawn: () => 0.7, ribbon: () => 0.4 }).includes('terrainOverRoad'), '0.3 m is under the limit');
});

// --- Auto versinkt: the car as it is drawn ---

const car = { x: 0, z: 0, y: 0, th: 0, pitch: 0, roll: 0 };
const bankFrom = (from, height) => (x) => (x > from ? height : 0);

test('checkCarBody_bumperOverADip_silentUntilTheBodyworkIsInTheGround', () => {
  assert.equal(checkCarBody(car, bankFrom(2, 0.3)), null, 'the bumper hangs 0.28 m over the wheels: 0.3 m of ground just reaches it');
  const nose = checkCarBody(car, bankFrom(2, 0.5));
  assert.ok(nose && Math.abs(nose.value - 0.5) < 1e-9, JSON.stringify(nose));
});

test('checkCarBody_wheelInTheGround_reports', () => {
  assert.equal(checkCarBody(car, bankFrom(1, 0.3))?.kind, 'sinking', 'the front wheels stand 0.3 m deep');
});

test('carDrawn_isTheModelThePageLoads', () => {
  const glb = readFileSync(new URL('../assets/bulldog.glb', import.meta.url));
  const doc = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
  const boxes = (test) => doc.nodes.filter((node) => node.mesh !== undefined && test(node.name)).flatMap((node) => doc.meshes[node.mesh].primitives
    .map((primitive) => doc.accessors[primitive.attributes.POSITION])
    .map(({ min, max }) => [min, max].map((corner) => corner.map((value, axis) => value + (node.translation?.[axis] ?? 0)))));
  const body = boxes((name) => name === 'body');
  const wheels = boxes((name) => name.startsWith('wheel'));
  const all = [...body, ...wheels];
  const scale = TAXI_LENGTH_M / (Math.max(...all.map(([, max]) => max[0])) - Math.min(...all.map(([min]) => min[0])));
  const foot = Math.min(...all.map(([min]) => min[1]));
  const near = (value, wanted, what) => assert.ok(Math.abs(value - wanted) < 0.01, `${what}: ${value.toFixed(3)}, CAR_DRAWN says ${wanted}`);
  near((Math.min(...body.map(([min]) => min[1])) - foot) * scale, CAR_DRAWN.clearance, 'clearance');
  near(Math.max(...wheels.map(([min, max]) => (min[0] + max[0]) / 2)) * scale, CAR_DRAWN.wheelAlong, 'wheelAlong');
  near(Math.max(...wheels.map(([, max]) => max[2])) * scale, CAR_DRAWN.wheelAcross, 'wheelAcross');
});

// --- the committed frame: the places of the night ---

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const frame = readJson('index.json');
const underpasses = readJson('underpasses.json');
const world = createTiledWorld({ index: frame, coarse: readFileSync(new URL('coarse.zth', DATA)), global: readJson('global.json'),
  tunnels: [...readJson('tunnels.json').tunnels, ...underpasses.tunnels], portals: [...readJson('portals.json').portals, ...underpasses.portals],
  cuttings: [...readJson('cuttings.json').cuttings, ...underpasses.cuttings], railBed: readJson('rail-bed.json').points, roadBed: readJson('road-bed.json').points });
const view = { ...world, water: [] };
const flatLib = { THREE: { Shape: class { moveTo() {} lineTo() {} closePath() {} }, ShapeUtils: { triangulateShape: () => [] } } };

// The road findings within `reach` m of a place, on its tile built as the terrain and roads stages build it (without the paved areas).
function findingsAt(x, z, reach = 6) {
  const cell = tileOf(x, z, frame.tile);
  for (let i = cell.i - 1; i <= cell.i + 1; i++) {
    for (let j = cell.j - 1; j <= cell.j + 1; j++) {
      const id = tileId(i, j);
      if (world.tile(id) || !existsSync(new URL(`tiles/${id}.json`, DATA))) continue;
      world.addTile(id, { json: readJson(`tiles/${id}.json`), zth: readFileSync(new URL(`tiles/${id}.zth`, DATA)) });
    }
  }
  const tile = world.tile(tileId(cell.i, cell.j));
  const groundAt = (px, pz, road) => world.tunnels.roadFloorAt(px, pz,
    world.cuttings.roadAt(px, pz, world.heightAt, road.id, road) ?? world.heightAt(px, pz), road, world.heightAt);
  const roads = tile.data.roads.filter((road) => !road.bridge && !road.area);
  tile.ribbon = roadSurface(roads, groundAt, { areaFor: () => null, pieceFor: () => null }, flatLib, new Set(tile.data.squareRoads ?? []));
  const box = tileBox(cell.i, cell.j, frame.tile);
  tile.surface = terrainSurface(tile.heights, box, cutOf(world));
  return scanEntriesForTile({ ...tile, data: { ...tile.data, buildings: [], roads } }, view)
    .filter((entry) => Math.hypot(entry.x - x, entry.z - z) < 150).flatMap((entry) => entry.check())
    .filter((finding) => finding && Math.hypot(finding.x - x, finding.z - z) < reach);
}

const kindsAt = (...place) => findingsAt(...place).map((finding) => finding.kind);

test('scanEntries_streetsOnACuttingsFloor_noCrossfall', () => {
  for (const [x, z] of [[-1116, 570], [-1030, 528]]) assert.ok(!kindsAt(x, z).includes('roadCrossfall'), `${x}, ${z}`);
});

test('scanEntries_streetsAcrossAHillside_noTerrainOverRoad', () => {
  for (const [x, z] of [[1098, -746], [952, -627], [529, -1291]]) assert.ok(!kindsAt(x, z).includes('terrainOverRoad'), `${x}, ${z}`);
});

test('scanEntries_realDefectsOfTheNight_stillReported', () => {
  const bank = findingsAt(290, -459).find((finding) => finding.kind === 'roadCrossfall');
  assert.ok(bank?.value > 2, 'the Polyterrasse ramp folded over its cutting wall');
  assert.ok(kindsAt(-418, 364).includes('roadCrossfall'), 'the lane on the bank of the Schanzengraben');
  assert.ok(findingsAt(-805, 598).some((finding) => finding.kind === 'terrainOverRoad' && finding.value > 3), 'the hill over the Tunnelstrasse');
});

// --- the ground at a cutting's end: a lifted grid point behind the wall draws no shard over the open road past it ---

test('liftAt_besideTheOpenRoadPastTheEnd_leavesTheGridPoint', () => {
  const trench = { id: '1:1:0', road: 1, hw: 3, side: 1, pts: Array.from({ length: 21 }, (_, k) => [k * 2, 0, 5, 12]) };
  const clear = createCuttingIndex([trench], { endClear: CUTTING.endClear });
  assert.equal(clear.liftAt(20, 6, 5), 12, 'the bench along the wall is lifted');
  assert.equal(clear.liftAt(38, 6, 5), 5, 'a cell reaches from here onto the road past the end');
  assert.equal(clear.liftAt(38, 10, 5), 12, 'and from here not');
  assert.equal(createCuttingIndex([trench]).liftAt(38, 6, 5), 12, 'without the margin up to the end, as before');
});

test('scanEntries_openRoadPastAWallsEnd_noShardOfGroundOverIt', () => {
  // 3.1, 1.5 and 1.0 m of ground hung from the wall's end over the Brandschenkesteig, a street at (-895, 1094) and one at (-909, 226)
  for (const [x, z] of [[-1015, 522], [-895, 1094], [-909, 226]]) {
    assert.ok(!kindsAt(x, z).includes('terrainOverRoad'), `${x}, ${z}`);
  }
});

test('thresholds_ofTheRoadAndCarChecks_areNotRaised', () => {
  assert.deepEqual([THRESHOLDS.terrainOverRoad, THRESHOLDS.crossfall, THRESHOLDS.sinking], [0.5, 0.1, 0.25]);
  assert.ok(checkRoadCrossfall(street, (x, z) => 0.11 * z));
});
