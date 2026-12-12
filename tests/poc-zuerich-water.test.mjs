import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { heightAt, pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { levelWaterBodies, carveWaterBeds, createKeepIndex, prepareWater } from '../poc/webgpu-zuerich/js/zuerich-water.js';

const square = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const grid = (h) => {
  const hdr = { x0: -40, z0: -40, step: 4, w: 21, h: 21 };
  return { hdr, data: new Float32Array(hdr.w * hdr.h).fill(h) };
};

test('levelWaterBodies_touchingPiecesOfOneRiver_shareOneLevel', () => {
  const bodies = levelWaterBodies([
    { name: 'Limmat', level: 6.7, rings: [square(0, 0, 10, 10)] },
    { name: 'Limmat', level: 7.15, rings: [square(-10, 0, 0, 10)] },
    { name: 'Limmat', level: 6.72, rings: [square(0, 10, 10, 20)] },
    { name: 'Brunnen', level: 9.9, rings: [square(100, 100, 102, 102)] }
  ]);
  assert.deepEqual(bodies.map((b) => b.level), [6.72, 6.72, 6.72, 9.9]);
});

test('levelWaterBodies_sameNameApart_keepTheirOwnLevels', () => {
  const bodies = levelWaterBodies([
    { name: 'Sihl', level: 5, rings: [square(0, 0, 10, 10)] },
    { name: 'Sihl', level: 8, rings: [square(50, 0, 60, 10)] }
  ]);
  assert.deepEqual(bodies.map((b) => b.level), [5, 8]);
});

test('levelWaterBodies_aRiverThatFalls_isLevelledOnlyWithinOneStep', () => {
  // #1865: the live Limmat falls from the lake (13.7) to Werdhölzli; one median for all 22 pieces (11.235) drew the
  // Altstadt reach 2.5 m under its surface and the bank poked through at x 30 z 216
  const bodies = levelWaterBodies([
    { name: 'Limmat', level: 13.7, rings: [square(0, 0, 10, 10)] },
    { name: 'Limmat', level: 13.6, rings: [square(10, 0, 20, 10)] },
    { name: 'Limmat', level: 13.5, rings: [square(20, 0, 30, 10)] },
    { name: 'Limmat', level: 11.0, rings: [square(30, 0, 40, 10)] },
    { name: 'Limmat', level: 10.9, rings: [square(40, 0, 50, 10)] },
    { name: 'Limmat', level: 10.8, rings: [square(50, 0, 60, 10)] }
  ]);
  assert.deepEqual(bodies.map((b) => b.level), [13.6, 13.6, 13.6, 10.9, 10.9, 10.9]);
});

test('levelWaterBodies_aSlowFall_doesNotChainPastOneStep', () => {
  // pieces 0.4 m apart each: linking neighbours alone would chain them all into one level again
  const bodies = levelWaterBodies([0, 1, 2, 3, 4].map((k) => ({ name: 'Sihl', level: 10 - 0.4 * k, rings: [square(10 * k, 0, 10 * k + 10, 10)] })));
  const levels = bodies.map((b) => b.level);
  assert.equal(new Set(levels.slice(0, 2)).size, 1, levels.join(', '));
  assert.ok(Math.max(...levels) - Math.min(...levels) > 0.75, levels.join(', '));
  bodies.forEach((b, k) => assert.ok(Math.abs(b.level - (10 - 0.4 * k)) <= 0.75, `${k}: ${b.level}`));
});

test('carveWaterBeds_insideTheWater_liesUnderTheSurface_outsideIsUntouched', () => {
  const terrain = grid(7.25);
  carveWaterBeds(terrain, [{ name: 'Limmat', level: 6.7, rings: [square(-20, -40, 20, 40)] }], () => false);
  assert.ok(heightAt(terrain, 0, 0) < 6.7 - 1, heightAt(terrain, 0, 0));
  assert.ok(heightAt(terrain, -18, 0) < 6.7);
  assert.equal(heightAt(terrain, -32, 0), 7.25);
  assert.equal(heightAt(terrain, 32, 0), 7.25);
});

test('carveWaterBeds_deeperTowardsTheMiddle', () => {
  const terrain = grid(7.25);
  carveWaterBeds(terrain, [{ name: 'Limmat', level: 6.7, rings: [square(-20, -40, 20, 40)] }], () => false);
  assert.ok(heightAt(terrain, 0, 0) < heightAt(terrain, -16, 0));
});

test('carveWaterBeds_whereARoadOrHouseStands_keepsTheGround', () => {
  const terrain = grid(7.25);
  carveWaterBeds(terrain, [{ name: 'Limmat', level: 6.7, rings: [square(-20, -40, 20, 40)] }], (x) => x <= -8);
  assert.equal(heightAt(terrain, -12, 0), 7.25);
  assert.ok(heightAt(terrain, 8, 0) < 6.7);
});

test('createKeepIndex_roadsAndFootprintsKeep_bridgesAndOpenWaterDoNot', () => {
  const keep = createKeepIndex(
    [{ pts: [[-40, 0], [40, 0]], w: 6 }, { pts: [[0, -40], [0, 40]], w: 6, bridge: true }],
    [{ ring: square(20, 20, 30, 30) }]
  );
  assert.equal(keep(10, 2), true);
  assert.equal(keep(0, 20), false);
  assert.equal(keep(25, 25), true);
  assert.equal(keep(-20, -20), false);
});

// The real slice: the Limmat and the lake are drawn at their level over a terrain that is the water surface itself (swissALTI3D
// over water), so without a bed the ground shows through (#1511 reports 2, 3 and 6).
const world = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url)));
const realTerrain = () => parseMmh(fs.readFileSync(new URL('./fixtures/poc-zuerich/terrain.mmh', import.meta.url)));

function prepared() {
  const slice = sliceWorld(world);
  const terrain = realTerrain();
  slice.water = prepareWater(slice, terrain);
  return { slice, terrain };
}

const SHORE_BAND = 4;   // m: within one terrain cell of the outline the ground blends from the bank to the bed

function gapToOutline(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i], dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
    const u = len2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * u, z - az - dz * u));
  }
  return best;
}

// The level of the water at (x, z) away from its shore band, else null.
function waterLevelAt(slice, x, z) {
  const body = slice.water.find((b) => b.rings.some((ring) => pointInRing(x, z, ring)));
  if (!body || body.rings.some((ring) => gapToOutline(ring, x, z) < SHORE_BAND)) return null;
  return body.level;
}

// A bank road whose edge reaches into the water outline keeps its ground (createKeepIndex): that point is road, not river.
function assertWaterAboveGround(slice, terrain, points) {
  const keep = createKeepIndex(slice.roads, slice.buildings);
  let wet = 0;
  for (const [x, z] of points) {
    const level = waterLevelAt(slice, x, z);
    if (level === null || keep(x, z)) continue;
    wet++;
    assert.ok(heightAt(terrain, x, z) < level - 0.2, `ground ${heightAt(terrain, x, z)} over water ${level} at ${x}, ${z}`);
  }
  assert.ok(wet >= 4, `only ${wet} points in the water`);
}

const westOf = (x0, z, to) => Array.from({ length: Math.floor((x0 - to) / 2) }, (_, k) => [x0 - 2 * k, z]);

test('realSlice_report2_theLimmatWestOfX14_9Z_191_9_liesAboveItsBed', () => {
  const { slice, terrain } = prepared();
  assertWaterAboveGround(slice, terrain, westOf(14.9, -191.9, -45));
});

test('realSlice_report3_theLimmatAtTheRathausbrueckeLiesAboveItsBed', () => {
  const { slice, terrain } = prepared();
  assertWaterAboveGround(slice, terrain, westOf(13.8, -132.8, -60));
});

test('realSlice_report6_theZuerichseeOffBuerkliplatzLiesAboveItsBed', () => {
  const { slice, terrain } = prepared();
  const th = Math.atan2(-Math.cos((137 * Math.PI) / 180), Math.sin((137 * Math.PI) / 180));
  const points = Array.from({ length: 40 }, (_, k) => [-14.4 + Math.cos(th) * 5 * k, 583.7 + Math.sin(th) * 5 * k]);
  assertWaterAboveGround(slice, terrain, points);
});

test('realSlice_theLimmatHasOneLevelFromTheLakeToTheEdge', () => {
  const { slice } = prepared();
  const levels = new Set(slice.water.filter((b) => b.name === 'Limmat').map((b) => b.level));
  assert.equal(levels.size, 1, [...levels].join(', '));
});

test('realSlice_roadsBesideTheRiverKeepTheirGround', () => {
  const { terrain } = prepared();
  const raw = realTerrain();
  // the Rudolf-Brun-Brücke's west end lies inside the Limmat polygon, on the Uraniastrasse bank
  assert.equal(heightAt(terrain, -53.3, -275.2), heightAt(raw, -53.3, -275.2));
});

// #1589/#1787: the Sihl runs in a culvert under the HB track field (OSM w182078377, tunnel=yes location=underground)
const TRACK_FIELD = [[-384, -744], [-400, -700], [-340, -760]];
const bodiesAt = (slice, x, z) => slice.water.filter((b) => b.rings.some((ring) => pointInRing(x, z, ring)));

test('realSlice_theHbTrackFieldOverTheSihlHasNoWater', () => {
  const { slice } = prepared();
  for (const [x, z] of TRACK_FIELD) assert.deepEqual(bodiesAt(slice, x, z).map((b) => b.name), [], `water at ${x}, ${z}`);
});

test('realSlice_theHbTrackFieldIsNotCarved', () => {
  const { terrain } = prepared();
  const raw = realTerrain();
  for (const [x, z] of TRACK_FIELD) assert.equal(heightAt(terrain, x, z), heightAt(raw, x, z), `carved at ${x}, ${z}`);
});

test('realSlice_theSihlNorthOfTheHbKeepsItsOwnLevel', () => {
  // with the culvert every Sihl piece shared one median (5.515), above the north pieces' own 3.35 and 4.08
  const { slice } = prepared();
  const [north] = bodiesAt(slice, -330, -900);
  assert.ok(north && north.name === 'Sihl', 'the open Sihl north of the HB is water');
  assert.ok(north.level <= 4.08 + 1e-6, `north Sihl at ${north.level}`);
});
