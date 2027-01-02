// PoC Zürich (#1989): data/cuttings.json is what tools/cuttings.mjs bakes from the committed frame. A re-tile moves the terrain
// and the roads under the cuttings, so the file has to be rebuilt with it -- this test is what turns red when that is forgotten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertBakeEqual } from './helpers/bake-equal.mjs';
import { readFileSync } from 'node:fs';
import { rebuildCuttings, bakeHeightAt, FORMAT } from '../poc/webgpu-zuerich/tools/cuttings.mjs';
import { gradedHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { CUTTING, createCuttingIndex, wallPoint, standsFree } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { checkCuttingEnd, checkWallEndJump } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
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

const under = readJson('underpasses.json');
// #2834: the ground as the page draws it and the patrol measures the walls' ends on: the underpasses' batter and both beds written in
const beddedAt = gradedHeightAt(bakeHeightAt(), { x0: frame.tile.x0, z0: frame.tile.z0, step: frame.step },
  [...under.portals.flatMap((portal) => portal.batter), ...readJson('rail-bed.json').points, ...readJson('road-bed.json').points]);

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

// #1989: the way the issue's screenshots were taken on had no cutting of its own while every one of its samples lay in the cutting of
// portal 36, the footpath tube beside the Ulmberg portal. #2837 closed that portal, because its cutting took the streets around it, so the
// way carries the wall towards the Angererstrasse itself, as this test foretold.
test('cuttingsJson_theWayUnderTheAngererstrasse_hasItsOwnWall', () => {
  const walls = committed.cuttings.filter((cutting) => cutting.road === AT_THE_PORTAL);
  assert.equal(walls.length, 1);
  assert.ok(lengthOf(walls[0]) >= 25, `${lengthOf(walls[0])} m`);
  assert.ok(highestWall(walls[0]) >= 4.5 && highestWall(walls[0]) <= 6.5, `${highestWall(walls[0])} m`);
  const portals = readJson('portals.json').portals.filter((portal) => portal.cls === 'hill');
  assert.ok(!portals.some((portal) => pointInRing(-795.8, 613.79, portal.ring)), 'the middle of the way lies in a portal\'s cutting');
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
  // #2834: some of them end at the Tunnelstrasse's underpass now: the page draws its ramps with them, whose wall takes over at the end
  // sample, so the deepest sample is looked for between the ends, and read at the line the wall stands on there
  const index = createCuttingIndex([...committed.cuttings, ...under.cuttings]);
  const tunnels = createTunnelIndex([...readJson('tunnels.json').tunnels, ...under.tunnels], [...readJson('portals.json').portals, ...under.portals]);
  const terrainAt = bakeHeightAt();
  const ground = (x, z) => tunnels.floorAt(x, z, Infinity) ?? tunnels.cuttingFloorAt(x, z)
    ?? index.groundAt(x, z, terrainAt) ?? terrainAt(x, z);
  const found = committed.cuttings.filter((cutting) => TUNNELSTRASSE.includes(cutting.road));
  const inner = (one) => ({ ...one, pts: one.pts.slice(1, -1) });
  const cutting = found.reduce((best, one) => (highestWall(inner(one)) > highestWall(inner(best)) ? one : best));
  let k = 1;
  cutting.pts.slice(1, -1).forEach(([, , floor, top], i) => { if (top - floor > cutting.pts[k][3] - cutting.pts[k][2]) k = i + 1; });
  const [x, z, floor] = cutting.pts[k];
  const before = cutting.pts[Math.max(0, k - 1)];
  const after = cutting.pts[Math.min(cutting.pts.length - 1, k + 1)];
  const length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
  const [nx, nz] = [(-(after[1] - before[1]) / length) * cutting.side, ((after[0] - before[0]) / length) * cutting.side];
  const at = (lat) => [x + nx * lat, z + nz * lat];
  const wall = cutting.hw + (cutting.kerbs?.[k] ?? CUTTING.kerb);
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
  assert.deepEqual(cutting.pts[cutting.pts.length - 1], [123.21, -709.2, 27.47, 27.52]);   // #2868: re-recorded over the new road bed, 2 cm lower
  // one wall, no notch: the joint sample at the way change stands at the full wall, not on the ground
  const joint = cutting.pts.find(([x, z]) => Math.abs(x - 123.1) < 0.5 && Math.abs(z + 607.02) < 1);
  assert.ok(joint && joint[3] - joint[2] >= 3, `the joint at the way change: ${joint}`);
});

// #2635: 22 m of Seilergraben, 10.5 m tall with both ends free, stood as an arch at Central (0.479; the next is 0.379)
test('cuttingsData_seilergrabenArch_isGone', () => {
  assert.deepEqual(committed.cuttings.filter((c) => c.road === 576802235), []);
  assert.deepEqual(committed.cuttings.filter(standsFree), []);
});

// #2404: every end fades into the ground (or stays plain on purpose): the patrol check gives nothing over the bake, except
// where #2621 (Task 6) shortened the fade of a short two-free-ended cutting to a quarter of its length -- the plateau beats
// the gentle fade (cause C). #2801: the fade is now at least wall / CUTTING.endSlope long as far as a plateau of
// CUTTING.plateau m remains, which took 17 of the 20 short walls under the 1.0 m per m limit; the 3 steps that remain
// (34625049:1:0 at both ends, 381223036:1:0 at one) are 18 and 22 m walls of 6.5 and 7.7 m whose plateau the gentler fade would
// eat (checkWallFree would read them as free-standing instead). (#1775: re-recorded over the re-cut frame; #2621: re-recorded
// over the quarter fade; #2635: the Seilergraben arch and its two ends are gone; #2808: motorway 34625049 is 9.75 m wide instead of
// 14 and no longer cuts into the bank, so its wall and both its steps are gone. #2834: measured on the bedded ground, as the patrol
// does -- on it 15 ends of the old bake stepped, up to 1.4 m per m. The four left are two 18 m walls whose ends rise at the limit; what
// is read is the ground climbing up behind their middles.)
test('cuttingsData_everyCuttingEnd_givesNoFindingExceptTheShortPlateauBoundWalls', () => {
  const ground = beddedAt;
  const findings = [];
  for (const cutting of committed.cuttings) {
    for (const end of [0, 1]) {
      const finding = checkCuttingEnd(cutting, end, ground);
      if (!finding) continue;
      assert.deepEqual(cutting.free, [true, true], `${cutting.id}/${end} steps and is no short fade`);
      assert.ok((cutting.pts.length - 1) * CUTTING.sample <= 28, `${cutting.id}/${end} is a long wall and still steps`);
      findings.push(`${cutting.id}/${end}`);
    }
  }
  assert.deepEqual(findings, ['13872280:-1:0/0', '13872280:-1:0/1', '704135445:1:0/0', '704135445:1:0/1']);
});

// #2801: no cutting ends in a jump the patrol reads (wallEndJump, 33 of them before: dead ends against a tunnel's samples, a
// side street or the end of the road stood square, 4 m of wall within 2 m) -- except against a house, whose face carries the wall.
test('cuttingsData_everyDeadEnd_givesNoWallEndJump', () => {
  const ground = beddedAt;
  const jumps = [];
  for (const cutting of committed.cuttings) {
    for (const end of [0, 1]) if (checkWallEndJump(cutting, end, ground)) jumps.push(`${cutting.id}/${end}`);
  }
  assert.deepEqual(jumps, []);
});

// #2801: the Rämistrasse from (334, 415) to (396, 351) and on to (463, 232) is one wall: the Hirschengrabentunnel under it no longer
// drops the samples (the wall stands on the hill beside the rail tube), and the two ways that meet at (392.7, 347.4) join although
// their mitred feet are 2.0 m apart. It used to be three pieces, two of them dead ends 4 m high and one 9.4 m free-standing wall.
test('cuttingsData_raemistrasse_isOneWallOverTheRailTube', () => {
  const wall = committed.cuttings.find((c) => c.id === '41455289:-1:0');
  assert.ok(wall, 'the Rämistrasse wall');
  const near = (x, z, gap = 1.5) => wall.pts.some(([px, pz]) => Math.hypot(px - x, pz - z) < gap);
  assert.ok(near(334.1, 410.2) && near(365.8, 384.3) && near(392.7, 347.4) && near(452.5, 249.7), 'it runs through all four places');
  assert.deepEqual(committed.cuttings.filter((c) => ['77079366', '601313539'].includes(String(c.road))), [], 'no separate pieces of the two ways');
  const k = wall.pts.findIndex(([x, z]) => Math.hypot(x - 392.7, z - 347.4) < 1.5);
  for (const at of [k - 1, k, k + 1]) assert.ok(wall.pts[at][3] - wall.pts[at][2] >= 6, `the wall at the way change is ${wall.pts[at][3] - wall.pts[at][2]} m`);
});

// (#1775: re-recorded over the re-cut frame: the terrain under it moved by up to 5 cm; the fade is the same formula.)
// The listed Wasserwerkstrasse cutting's ends, as PR#2387 baked them (before #2404 widened the run-in): its both ends
// are dead, the fade is the same formula with D = 12, so the widening must not move a byte of it. (#2834: 33.39 to 33.4, its end rises out of the bedded ground.)
// #2876: re-recorded: the street lies on the gallery's floor now (24 to 31.5 m, it read 27.8 to 35.4 m off the smeared slope), its wall runs on to the gallery's east
// mouth, whose west end is free.
const WASSERWERKSTRASSE_ENDS = [
  [-451.99, -1464.47, 31.54, 31.54], [-450.31, -1463.38, 31.55, 32.43], [-448.64, -1462.29, 31.55, 35.4],
  [-446.96, -1461.2, 31.56, 34.82], [-445.28, -1460.11, 31.56, 36.67], [-443.61, -1459.02, 31.57, 38.05],
  [-441.93, -1457.93, 31.57, 37.5], [-278.74, -1307.29, 23.55, 29.06], [-277.5, -1305.72, 23.47, 28.62],
  [-276.27, -1304.14, 23.39, 28.98], [-275.03, -1302.57, 23.28, 26.88], [-273.8, -1301, 23.15, 25.98],
  [-272.56, -1299.42, 23.04, 26.08], [-271.33, -1297.85, 22.95, 22.95]
];

test('cuttingsData_wasserwerkstrasseCutting_keepsItsBake', () => {
  const cutting = committed.cuttings.find((c) => c.id === '25956729:-1:0');
  assert.deepEqual(cutting.free, [true, false]);
  assert.deepEqual([...cutting.pts.slice(0, 7), ...cutting.pts.slice(-7)], WASSERWERKSTRASSE_ENDS);
});

// #2404 / #2801: a cutting whose both ends are dead differs from a plain build only where its ends rise out of the ground: its
// floors and its line are the plain build's, no top is higher than the plain one, and beyond wall / CUTTING.endSlope m from
// each end (the taper of #2801, it used to stand square, #2404) it is the plain bake byte for byte. The listed cutting
// (CUTTING.runInCuttings, whose fade PR#2387 owns) keeps its own test above. A dead end against a house keeps its top.
test('cuttingsData_twoDeadEndedCuttings_differFromAPlainBuildOnlyAtTheirEnds', () => {
  const plain = rebuildCuttings(undefined, { runInCuttings: [], runInSkip: committed.cuttings.map((c) => c.id) }).cuttings;   // every id skipped: the square ends
  const listed = new Set(CUTTING.runInCuttings);
  const dead = committed.cuttings.filter((c) => !c.free[0] && !c.free[1] && !listed.has(c.id));
  assert.ok(dead.length >= 40, `the frame holds ${dead.length} unlisted cuttings without a free end`);
  for (const cutting of dead) {
    const base = plain.find((p) => p.id === cutting.id);
    const n = cutting.pts.length;
    const reach = Math.max(...base.pts.map((pt) => pt[3] - pt[2])) / CUTTING.endSlope + CUTTING.sample;
    // #2834: past that only a sample the slope limit still binds: the wall rises over the bedded ground by the limit from the sample before
    const rise = (i) => cutting.pts[i][3] - beddedAt(...wallPoint(cutting, i));
    const isHeld = (i) => [i - 1, i + 1].some((k) => k >= 0 && k < n && Math.abs(rise(i) - rise(k) - CUTTING.endSlope * CUTTING.sample) < 0.05);
    cutting.pts.forEach(([x, z, floor, top], i) => {
      assert.deepEqual([x, z, floor], base.pts[i].slice(0, 3), `${cutting.id}/${i} line and floor`);
      assert.ok(top <= base.pts[i][3] + 1e-9, `${cutting.id}/${i} is higher than the plain top`);
      if (Math.min(i, n - 1 - i) * CUTTING.sample >= reach && !isHeld(i)) assert.equal(top, base.pts[i][3], `${cutting.id}/${i} past the taper`);
    });
  }
});
