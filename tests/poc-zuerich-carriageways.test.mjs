// #2808: opposite motorway carriageways of the Zürich PoC do not lie on top of each other, and a carriageway's edges and lanes
// can be read from its road.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { carriagewayOf, opposedOverlaps } from '../poc/webgpu-zuerich/js/zuerich-carriageways.js';
import { audit, roadStrips } from '../poc/webgpu-zuerich/tools/carriageway-audit.mjs';
import { withJoins } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { swap, changedWays, relayTile } from '../poc/webgpu-zuerich/tools/reroad-tiles.mjs';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const tileRoads = () => Object.keys(read('index.json').tiles).flatMap((id) => read(`tiles/${id}.json`).roads);

const EAST = { id: 1, pts: [[0, 0], [100, 0]], w: 10 };
const WEST = (z, extra = {}) => ({ id: 2, pts: [[100, z], [0, z]], w: 10, ...extra });

test('opposedOverlaps_stripsApartByTheirWidth_countsNothing', () => {
  assert.equal(opposedOverlaps([EAST, WEST(-10.5)]).metres, 0);
});

test('opposedOverlaps_oppositeStripsTooClose_countsBothSides', () => {
  const { metres, samples } = opposedOverlaps([EAST, WEST(-6)]);
  assert.equal(metres, 200);
  assert.ok(Math.abs(samples[0].gap + 4) < 1e-9);
});

test('opposedOverlaps_sameDirectionOrOtherLevel_countsNothing', () => {
  assert.equal(opposedOverlaps([EAST, { ...EAST, id: 3, pts: [[0, 3], [100, 3]] }]).metres, 0);
  assert.equal(opposedOverlaps([{ ...EAST, y: () => 0 }, WEST(-6, { y: () => 6 })]).metres, 0);
});

test('carriagewayOf_twoLanes_edgesLinesAndLanesFromTheLeft', () => {
  const way = carriagewayOf({ pts: [[0, 0], [100, 0]], w: 9.75, cw: [0.25, 3.5, 2.5] });
  const z = (line) => Math.round(line[0][1] * 1000) / 1000;
  assert.deepEqual([z(way.left), z(way.leftLine), way.lanes.map(z), way.dividers.map(z), z(way.rightLine), z(way.right)],
    [-4.875, -4.625, [-2.875, 0.625], [-1.125], 2.375, 4.875]);
  assert.equal(carriagewayOf({ pts: [[0, 0], [1, 0]], w: 5 }), null);
});

test('swap_replacesTheOldRunInPlace_andThrowsWhenItIsNotThere', () => {
  assert.deepEqual(swap(['a', 'b', 'c', 'd'], ['b', 'c'], ['x'], 't'), ['a', 'x', 'd']);
  assert.throws(() => swap(['a'], ['b'], [], 'tile 1_1'), /tile 1_1/);
});

test('relayTile_movedRoad_changesItsPieceAndItsPavingOnly', () => {
  const box = { x0: 0, x1: 50, z0: -50, z1: 50 };
  const road = (id, z) => ({ id, cls: 'motorway', w: 14, bridge: false, pts: [[10, z], [40, z]] });
  const piece = (r) => ({ ...r, origId: r.id });
  const json = { id: '0_0', box, roads: [piece(road(1, 0)), piece(road(2, 9))], ground: { paving: [road(1, 0).pts, road(2, 9).pts] } };
  assert.equal(relayTile(json, changedWays([road(1, 0), road(2, 9)], [road(1, 5), road(2, 9)])), true);
  assert.deepEqual(json.roads, [piece(road(1, 5)), piece(road(2, 9))]);
  assert.deepEqual(json.ground.paving, [road(1, 5).pts, road(2, 9).pts]);
});

test('frame_oppositeMotorwayCarriageways_overlapNowhereAsRoadsLanesOrTubes', () => {
  const found = audit();
  for (const kind of ['roads', 'lanes', 'tubes']) {
    assert.deepEqual(found[kind].samples.slice(0, 5), [], `${kind}: ${found[kind].metres} m`);
  }
});

test('frame_everyMotorway_isAsWideAsItsLanesAndShoulders', () => {
  const motorways = tileRoads().filter((road) => road.cls === 'motorway');
  assert.ok(motorways.length > 100);
  for (const road of motorways) {
    assert.ok(road.cw, `${road.id} has no cross-section`);
    assert.equal(road.w, road.cw[0] + (road.lanes ?? 2) * road.cw[1] + road.cw[2], `${road.id}`);
  }
});

test('frame_reportedPlace_bothCarriagewaysStandApart', () => {
  const near = roadStrips(new URL('.', DATA).pathname).filter((strip) => strip.pts.some(([x, z]) => Math.hypot(x + 5095, z + 2901) < 40));
  assert.ok(near.length >= 2);
  assert.equal(opposedOverlaps(near).metres, 0);
});

test('withJoins_rampMouthBesideADeeperTube_staysAMouth', () => {
  // #2808: the Schöneich entry 83 starts in the open, 3.4 m over the motorway tube its approach runs beside
  const main = { id: 1, kind: 'road', name: 'M', w: 11, pts: [[-50, 0, 10], [150, 0, 10]], portals: ['edge', 'edge'] };
  const ramp = (floor) => ({ id: 2, kind: 'road', name: '', w: 7, pts: [[0, 4, floor], [90, 5, 10]], portals: [true, true] });
  assert.deepEqual(withJoins([main, ramp(13.4)])[1].portals, [true, false]);
  assert.deepEqual(withJoins([main, ramp(10.3)])[1].portals, [false, false]);
});
