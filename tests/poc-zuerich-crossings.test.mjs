// #1545: a road (or a square) that crosses the water from bank to bank without bridge=yes in OSM is a bridge all the same.
// The Rathausbrücke is such a square: its outline was draped on the carved river bed and sagged into it in a zig-zag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { prepareWater, waterLevelAt } from '../poc/webgpu-zuerich/js/zuerich-water.js';
import { createBridges } from '../poc/webgpu-zuerich/js/zuerich-bridges.js';
import { markWaterCrossings } from '../poc/webgpu-zuerich/js/zuerich-crossings.js';

const RATHAUSBRUECKE = 8147286;
const BAHNHOFQUAI = 8139899;        // a quay road whose end reaches into the Limmat outline
const LAKE_PROMENADE = 28938433;    // a square along the lake shore, its outline a few dm into the water

const world = JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/world.json', import.meta.url)));
const terrainFile = fs.readFileSync(new URL('../poc/webgpu-zuerich/data/terrain.mmh', import.meta.url));

function preparedSlice() {
  const slice = sliceWorld(world);
  const terrain = parseMmh(terrainFile);
  slice.roads = markWaterCrossings(slice.roads, slice.water, (x, z) => heightAt(terrain, x, z));
  slice.water = prepareWater(slice, terrain);
  return { slice, terrain, bridges: createBridges(slice.roads, terrain) };
}

const real = preparedSlice();
const byId = (id) => real.slice.roads.filter((road) => road.id === id);

// A river 40 m wide between x = 0 and x = 40 (z from -100 to 100).
const river = [{ name: 'Fluss', kind: 'water', level: 5, rings: [[[0, -100], [40, -100], [40, 100], [0, 100]]] }];
const line = (id, pts, over = {}) => ({ id, n: '', cls: 'residential', w: 6, bridge: false, layer: 0, pts, ...over });

test('markWaterCrossings_roadFromBankToBank_isSplitAndItsMiddleIsABridge', () => {
  const roads = markWaterCrossings([line(1, [[-30, 0], [70, 0]])], river, () => 7);
  const bridge = roads.filter((road) => road.bridge);
  assert.equal(bridge.length, 1);
  assert.ok(bridge[0].pts[0][0] < 0 && bridge[0].pts.at(-1)[0] > 40, JSON.stringify(bridge[0].pts));
  assert.ok(bridge[0].pts[0][0] > -5 && bridge[0].pts.at(-1)[0] < 45, JSON.stringify(bridge[0].pts));
  const ground = roads.filter((road) => !road.bridge);
  assert.equal(ground.length, 2);
  assert.ok(roads.every((road) => road.id === 1));
});

test('markWaterCrossings_roadEndingInTheWater_staysAGroundRoad', () => {
  const pier = line(2, [[-30, 0], [20, 0]]);
  assert.deepEqual(markWaterCrossings([pier], river, () => 7), [pier]);
});

test('markWaterCrossings_quayGrazingTheShore_staysAGroundRoad', () => {
  const quay = line(3, [[-3, -60], [1, -20], [1, 20], [-3, 60]]);
  assert.deepEqual(markWaterCrossings([quay], river, () => 7), [quay]);
});

test('markWaterCrossings_taggedBridge_isLeftAsItIs', () => {
  const tagged = line(4, [[-10, 0], [50, 0]], { bridge: true });
  assert.deepEqual(markWaterCrossings([tagged], river, () => 7), [tagged]);
});

test('markWaterCrossings_squareOverTheRiverFromBankToBank_isADeckArea', () => {
  const square = line(5, [[-6, -10], [46, -10], [46, 10], [-6, 10], [-6, -10]], { cls: 'pedestrian' });
  const [area] = markWaterCrossings([square], river, () => 7);
  assert.equal(area.bridge, true);
  assert.equal(area.area, true);
  assert.equal(area.banks.length, 2);
  assert.ok(area.banks.every((bank) => bank.y === 7 && bank.pts.length > 2));
});

test('markWaterCrossings_pierSquareFromOneBank_staysAGroundRoad', () => {
  const pier = line(6, [[-6, -10], [20, -10], [20, 10], [-6, 10], [-6, -10]], { cls: 'pedestrian' });
  assert.deepEqual(markWaterCrossings([pier], river, () => 7), [pier]);
});

test('markWaterCrossings_slice_catchesOnlyTheRathausbruecke', () => {
  const caught = real.slice.roads.filter((road) => road.bridge && (road.area || road.untagged)).map((road) => road.id);
  assert.deepEqual([...new Set(caught)], [RATHAUSBRUECKE]);
});

test('markWaterCrossings_quaysAlongTheWater_stayGroundRoads', () => {
  for (const id of [BAHNHOFQUAI, LAKE_PROMENADE]) {
    const roads = byId(id);
    assert.equal(roads.length, 1, `road ${id} was split`);
    assert.equal(roads[0].bridge, false, `road ${id} became a bridge`);
  }
});

// Points of the Rathausbrücke over the open Limmat, between its banks (x about -50 and -2).
const OVER_THE_RIVER = [[-40, 5], [-25, 10], [-25, 25], [-12, 15], [-30, 30]];

test('rathausbruecke_deckOverTheRiver_isLevelAtBankHeight', () => {
  const ys = OVER_THE_RIVER.map(([x, z]) => real.bridges.surfaceAt(x, z, Infinity));
  assert.ok(ys.every((y) => y !== null), JSON.stringify(ys));
  for (const y of ys) assert.ok(y > 8.8 && y < 10.2, `deck at ${y} m (banks about 9.3 to 9.9 m)`);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 0.6, `deck not level: ${JSON.stringify(ys)}`);
});

test('rathausbruecke_groundUnderTheDeck_isTheCarvedBed_carStandsOnTheDeck', () => {
  for (const [x, z] of OVER_THE_RIVER) {
    const level = waterLevelAt(real.slice.water, x, z);
    assert.ok(level !== null, `(${x}, ${z}) not in the Limmat`);
    assert.ok(heightAt(real.terrain, x, z) < level - 0.3, `bed at (${x}, ${z}) not carved: ${heightAt(real.terrain, x, z)}`);
    assert.ok(real.bridges.groundAt(x, z, 20) > level + 1.5, `car ground at (${x}, ${z}) is ${real.bridges.groundAt(x, z, 20)}`);
    assert.equal(real.bridges.surfaceAt(x, z, level - 1), null, 'a boat under the deck still floats on the river');
  }
});

// wallsNear gives the walls of the grid cells around a point; these are the ones that really come within `r` of it.
function wallsWithin(x, z, r, y) {
  const gap = ([ax, az], [bx, bz]) => {
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
    const u = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
    return Math.hypot(x - (ax + dx * u), z - (az + dz * u));
  };
  return real.bridges.wallsNear(x, z, r, y).filter((ring) => ring.some((p, i) => gap(p, ring[(i + 1) % ring.length]) <= r));
}

test('rathausbruecke_hasParapetsOverTheWater_andIsOpenToItsBanks', () => {
  const y = real.bridges.surfaceAt(-25, 10, Infinity);
  // the downstream edge runs at z about -3 over the river: a wall; the bank ends at x about -51 (west) and -2 (east): open
  assert.ok(wallsWithin(-25, -3.5, 1.5, y).length > 0, 'no parapet on the open water edge');
  assert.equal(wallsWithin(-51.5, 8, 2, y).length, 0, 'the west bank end is walled off');
  assert.equal(wallsWithin(-1.8, 12, 2, y).length, 0, 'the east bank end is walled off');
});

test('rathausbruecke_isNotDrawnAsALinePiece', () => {
  assert.ok(real.bridges.pieces.every((piece) => piece.road.id !== RATHAUSBRUECKE));
  assert.equal(real.bridges.areas.length, 1);
  assert.equal(real.bridges.areas[0].road.id, RATHAUSBRUECKE);
});
