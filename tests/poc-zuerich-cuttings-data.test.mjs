// PoC Zürich (#1989): data/cuttings.json is what tools/cuttings.mjs bakes from the committed frame. A re-tile moves the terrain
// and the roads under the cuttings, so the file has to be rebuilt with it -- this test is what turns red when that is forgotten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertBakeEqual } from './helpers/bake-equal.mjs';
import { readFileSync } from 'node:fs';
import { rebuildCuttings, bakeHeightAt, FORMAT } from '../poc/webgpu-zuerich/tools/cuttings.mjs';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { CUTTING, createCuttingIndex, wallPoint, standsFree } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { checkCuttingEnd } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
import { pointInRing, heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { tileOf, tileId, tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const committed = readJson('cuttings.json');
const baked = rebuildCuttings();
const frame = readJson('index.json');

// Tunnelstrasse (Enge), the street the issue reports: the carriageway runs about 7 m under the houses beside it. Its ways as the
// tiles file them; 28675037 is the one the issue's screenshots were taken on.
const TUNNELSTRASSE = [24150702, 188708015, 24043178, 4708285, 24150727, 24701204, 28675037, 609220454, 1163566968];
const AT_THE_PORTAL = 28675037;

// The distance from (x, z) to the ring's outline.
function ringGap(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const ex = ring[i][0] - ax;
    const ez = ring[i][1] - az;
    const span = ex * ex + ez * ez;
    const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / span));
    best = Math.min(best, Math.hypot(x - (ax + ex * u), z - (az + ez * u)));
  }
  return best;
}

const stepLength = (cutting, k) => Math.hypot(cutting.pts[k + 1][0] - cutting.pts[k][0], cutting.pts[k + 1][1] - cutting.pts[k][1]);
const lengthOf = (cutting) => cutting.pts.slice(1).reduce((sum, _, k) => sum + stepLength(cutting, k), 0);
const highestWall = (cutting) => Math.max(...cutting.pts.map(([, , floor, top]) => top - floor));

test('cuttingsJson_isTheRebuildFromTheCommittedTiles', () => {
  assert.equal(committed.format, FORMAT);
  assertBakeEqual(committed, baked, 'node poc/webgpu-zuerich/tools/cuttings.mjs', 'data/cuttings.json');
});

// The issue's own estimate was 300 to 450 cuttings and 8 to 13 km of wall. That was measured over plain `bank >= 3` runs; the
// rule the spec prescribes carries a started run on down to `keep` (1.5 m) and adds a sample at either end, which is half as much
// wall again. With `keep` set to `rise` the bake gives 313 cuttings and 10.2 km, inside the estimate -- so the band here is the
// same rule measured, not a different one.
// #1775: the frame grew by 56 %: the same rule measures 688 cuttings and 28.6 km of wall over it (470 and 18.7 km before)
test('cuttingsJson_holdsSixHundredToEightHundredCuttingsAndTwentyFiveToThirtyThreeKilometresOfWall', () => {
  const count = committed.cuttings.length;
  const metres = committed.cuttings.reduce((sum, cutting) => sum + lengthOf(cutting), 0);
  assert.ok(count >= 600 && count <= 800, `${count} cuttings`);
  assert.ok(metres >= 25000 && metres <= 33000, `${Math.round(metres)} m of wall`);
});

test('cuttingsJson_tunnelstrasse_runsBetweenWallsOverEightyMetres', () => {
  const found = committed.cuttings.filter((cutting) => TUNNELSTRASSE.includes(cutting.road));
  assert.ok(found.length >= 4, `Tunnelstrasse has ${found.length} cuttings`);
  const metres = found.reduce((sum, cutting) => sum + lengthOf(cutting), 0);
  assert.ok(metres >= 80, `${Math.round(metres)} m of wall along Tunnelstrasse`);
  const highest = found.reduce((best, cutting) => (highestWall(cutting) > highestWall(best) ? cutting : best));
  assert.ok(highestWall(highest) >= 4.5 && highestWall(highest) <= 8.5, `the highest wall is ${highestWall(highest)} m`);
  // every one of them walls the hill side of the street, the side the houses stand on
  assert.deepEqual([...new Set(found.map((cutting) => cutting.side))], [1]);
});

// #1989: the way the issue's screenshots were taken on gets no cutting of its own -- every one of its samples lies inside the
// cutting ring of hill portal 36 (the footpath tube beside the Ulmberg portal, whose ring #2043's faceReach 45 made 1691 m2
// wide), where #1940 already cuts the terrain away, grades the batter into the tile heights and lays its apron at the lane
// floor. Without that rule the way would carry a 40 m cutting with a 7.3 m wall. Should the portal's ring ever be cut back to
// the tube it belongs to, this test turns red: re-bake, and the cutting appears.
test('cuttingsJson_theWayInsideTheUlmbergFootpathPortalRing_isLeftToThePortal', () => {
  assert.deepEqual(committed.cuttings.filter((cutting) => cutting.road === AT_THE_PORTAL), []);
  const portals = readJson('portals.json').portals.filter((portal) => portal.cls === 'hill');
  const ring = portals.find((portal) => portal.id === 36)?.ring;
  assert.ok(ring, 'hill portal 36 is gone from portals.json');
  assert.equal(pointInRing(-795.8, 613.79, ring), true, 'the middle of the way no longer lies in the portal ring');
});

test('cuttingsJson_everyIdIsItsOwnAndEverySampleIsTwoDecimals', () => {
  const ids = new Set(committed.cuttings.map((cutting) => cutting.id));
  assert.equal(ids.size, committed.cuttings.length);
  for (const cutting of committed.cuttings) {
    assert.ok(cutting.pts.length >= 2, cutting.id);
    for (const point of cutting.pts) {
      assert.equal(point.length, 4, cutting.id);
      for (const value of point) assert.equal(Math.round(value * 100) / 100, value, `${cutting.id}: ${value}`);
    }
  }
});

// The buildings of the tile a point falls in, read straight from the tile JSON.
const tileJsons = new Map();
function buildingsAt(x, z) {
  const cell = tileOf(x, z, frame.tile);
  if (!cell) return [];
  const id = tileId(cell.i, cell.j);
  if (!tileJsons.has(id)) tileJsons.set(id, readJson(`tiles/${id}.json`));
  return tileJsons.get(id).buildings;
}

test('cuttingsJson_noWallPointComesWithinHalfAMetreOfABuildingFootprint', () => {
  for (const cutting of committed.cuttings) {
    for (let k = 0; k < cutting.pts.length; k++) {
      const [x, z] = wallPoint(cutting, k);
      for (const building of buildingsAt(x, z)) {
        assert.equal(pointInRing(x, z, building.ring), false, `${cutting.id} sample ${k} stands in building ${building.id}`);
        assert.ok(ringGap(building.ring, x, z) >= CUTTING.houseGap,
          `${cutting.id} sample ${k} stands ${ringGap(building.ring, x, z)} m off building ${building.id}`);
      }
    }
  }
});

// #1989: the cuttings are global data, so two tiles lift the grid points on their shared edge to the same height -- the seam
// between them would otherwise show a step. Tile 13_8 holds the Tunnelstrasse cutting, 14_8 is its eastern neighbour.
test('cuttingsJson_neighbourTiles_liftTheSharedEdgeAlike', () => {
  const index = createCuttingIndex(committed.cuttings);
  const west = parseZth(readFileSync(new URL('tiles/13_8.zth', DATA)));
  const east = parseZth(readFileSync(new URL('tiles/14_8.zth', DATA)));
  const box = tileBox(13, 8, frame.tile);
  for (let k = 0; k < 20; k++) {
    const z = box.z0 + ((box.z1 - box.z0) * k) / 19;
    const lifted = (terrain) => index.liftAt(box.x1, z, heightAt(terrain, box.x1, z));
    assert.ok(Math.abs(lifted(west) - lifted(east)) < 1e-6, `the ground at (${box.x1}, ${z}) differs between the tiles`);
  }
});

// #1989: the same reading tests/test_poc_webgpu_zuerich.py takes on the GPU browser, over the committed data and the page's own
// ground chain (the decks left out: no deck stands over this point) -- the car's ground a metre inside the wall is the cutting
// floor, and three metres behind the wall line the bench stands level at the top of the wall.
test('cuttings_atTheDeepestTunnelstrasseCutting_giveTheCarTheFloorAndTheBench', () => {
  const index = createCuttingIndex(committed.cuttings);
  const tunnels = createTunnelIndex(readJson('tunnels.json').tunnels, readJson('portals.json').portals);
  const terrainAt = bakeHeightAt();
  const ground = (x, z) => tunnels.floorAt(x, z, Infinity) ?? tunnels.cuttingFloorAt(x, z)
    ?? index.groundAt(x, z, terrainAt) ?? terrainAt(x, z);
  const found = committed.cuttings.filter((cutting) => TUNNELSTRASSE.includes(cutting.road));
  const cutting = found.reduce((best, one) => (highestWall(one) > highestWall(best) ? one : best));
  let k = 0;
  cutting.pts.forEach(([, , floor, top], i) => { if (top - floor > cutting.pts[k][3] - cutting.pts[k][2]) k = i; });
  const [x, z, floor] = cutting.pts[k];
  const before = cutting.pts[Math.max(0, k - 1)];
  const after = cutting.pts[Math.min(cutting.pts.length - 1, k + 1)];
  const length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
  const [nx, nz] = [(-(after[1] - before[1]) / length) * cutting.side, ((after[0] - before[0]) / length) * cutting.side];
  const at = (lat) => [x + nx * lat, z + nz * lat];
  const wall = cutting.hw + CUTTING.kerb;
  assert.ok(Math.abs(ground(...at(wall - 1)) - floor) <= 0.15, `a metre inside the wall the ground is ${ground(...at(wall - 1))}, the floor ${floor}`);
  assert.ok(ground(...at(wall + 3)) >= floor + 4, `3 m behind the wall the ground is ${ground(...at(wall + 3))}, the floor ${floor}`);
});

// #2404: the run-in applies to every free end. #2621: 4687956:1:0 was the dead-ended stub where the Hirschengraben
// tube dropped the samples; the deep-tube rule keeps them, the way change joins into the wall, and both its ends are
// free now -- it fades in from the ground at both ends instead of standing plain against the dropped samples.
test('cuttingsData_weinbergWall_joinsTheWaysAndFadesItsFreeEnds', () => {
  const cutting = committed.cuttings.find((c) => c.id === '4687956:1:0');
  assert.deepEqual(cutting.free, [true, true]);
  assert.deepEqual(cutting.pts[0], [122.71, -580.85, 19.23, 19.23]);
  assert.deepEqual(cutting.pts[cutting.pts.length - 1], [123.21, -709.2, 27.47, 27.54]);
  // one wall, no notch: the joint sample at the way change stands at the full wall, not on the ground
  const joint = cutting.pts.find(([x, z]) => Math.abs(x - 123.1) < 0.5 && Math.abs(z + 607.02) < 1);
  assert.ok(joint && joint[3] - joint[2] >= 3, `the joint at the way change: ${joint}`);
});

// #2635: 22 m of Seilergraben, 10.5 m tall with both ends free, stood as an arch at Central (0.479; the next is 0.379)
test('cuttingsData_seilergrabenArch_isGone', () => {
  assert.deepEqual(committed.cuttings.filter((c) => c.road === 576802235), []);
  assert.deepEqual(committed.cuttings.filter(standsFree), []);
});

// #2404: every end fades into the ground (or stays plain on purpose): the patrol check gives nothing over the bake,
// except where #2621 (Task 6) shortened the fade of a short two-free-ended cutting to a quarter of its length -- the
// plateau beats the gentle fade (cause C), and 20 of the frame's short walls step within this measure by design.
// (#1775: re-recorded over the re-cut frame; #2621: re-recorded over the quarter fade; #2635: the Seilergraben arch
// and its two ends are gone.)
test('cuttingsData_everyCuttingEnd_givesNoFindingExceptTheShortQuarterFades', () => {
  const ground = bakeHeightAt();
  const findings = [];
  for (const cutting of committed.cuttings) {
    for (const end of [0, 1]) {
      const finding = checkCuttingEnd(cutting, end, ground);
      if (!finding) continue;
      assert.deepEqual(cutting.free, [true, true], `${cutting.id}/${end} steps and is no quarter fade`);
      assert.ok((cutting.pts.length - 1) * CUTTING.sample <= 28, `${cutting.id}/${end} is a long wall and still steps`);
      findings.push(`${cutting.id}/${end}`);
    }
  }
  assert.equal(findings.length, 20, JSON.stringify(findings));
});

// (#1775: re-recorded over the re-cut frame: the terrain under it moved by up to 5 cm; the fade is the same formula.)
// The listed Wasserwerkstrasse cutting's ends, as PR#2387 baked them (before #2404 widened the run-in): its both ends
// are dead, the fade is the same formula with D = 12, so the widening must not move a byte of it.
const WASSERWERKSTRASSE_ENDS = [
  [-451.99, -1464.47, 33.23, 35.27], [-450.31, -1463.38, 34.08, 36.59], [-448.64, -1462.29, 34.76, 37.76],
  [-446.96, -1461.2, 35.21, 38.62], [-445.28, -1460.11, 35.41, 38.71], [-443.61, -1459.02, 35.44, 38.6],
  [-441.93, -1457.93, 35.33, 38.66], [-333.16, -1373.42, 28.86, 33.56], [-331.7, -1372.05, 28.57, 33.39],
  [-330.24, -1370.69, 28.22, 33.13], [-328.77, -1369.33, 28, 32.98], [-327.31, -1367.96, 27.83, 33.04],
  [-325.85, -1366.6, 27.71, 32.36], [-324.39, -1365.23, 27.77, 32.56]
];

test('cuttingsData_wasserwerkstrasseCutting_keepsItsPR2387Bake', () => {
  const cutting = committed.cuttings.find((c) => c.id === '25956729:-1:0');
  assert.deepEqual(cutting.free, [false, false]);
  assert.deepEqual([...cutting.pts.slice(0, 7), ...cutting.pts.slice(-7)], WASSERWERKSTRASSE_ENDS);
});

// #2404: a cutting whose both ends are dead stays as on main: byte-equal to a plain build, except the listed ones (the
// frame holds 56 dead-ended cuttings without a free end now, one of them the Wasserwerkstrasse cutting on
// CUTTING.runInCuttings, whose fade PR#2387 owns and the test above pins). #2621: 18 of the old 74 joined into street
// chains or lost their dropped samples (the deep-tube rule), so their ends are free and fade.
test('cuttingsData_twoDeadEndedCuttings_stayPlain', () => {
  const plain = rebuildCuttings(undefined, { runInCuttings: [], runInSkip: [] }).cuttings;
  const listed = new Set(CUTTING.runInCuttings);
  const dead = committed.cuttings.filter((c) => !c.free[0] && !c.free[1] && !listed.has(c.id));
  assert.equal(dead.length, 55, 'the frame holds 55 unlisted cuttings without a free end');   // 56 before #PRNUM (the Oetenbachgasse piece across the Schipfe), 74 before #2621, 41 before #1775
  for (const cutting of dead) {
    assert.deepEqual(cutting.pts, plain.find((p) => p.id === cutting.id).pts, cutting.id);
  }
});
