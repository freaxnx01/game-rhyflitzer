// #2803: roads that run inside a house. The page clears such stretches when a tile loads (clearRoad): a dead end in the house ends at the
// facade, a line through the house is cut at both facades; a line on the wall is left alone (the car slides along it). The patrol's
// roadThroughBuilding measures what is left.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { FACADE, clearRoad, clearRoads, deepestThrough, drivesOnGround, facadeClosures, insideRuns, nearestWall } from '../poc/webgpu-zuerich/js/zuerich-road-facade.js';
import { KIND_LABELS, THRESHOLDS, checkRoadThroughBuilding, scanEntriesForTile } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
import { CHASE_KINDS } from '../poc/webgpu-zuerich/js/zuerich-finding-camera.js';
import { BULLDOG } from '../bulldog.js';
import { parseLanes } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';

const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const house = (id, ring) => ({ id, ring, h: 10 });
const street = (pts, extra = {}) => ({ id: 1, cls: 'service', w: 4, bridge: false, layer: 0, pts, ...extra });
const BLOCK = house(10, rect(20, -10, 40, 10));
const lengthOf = (pts) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
const deepest = (pts, ring) => Math.max(0, ...insideRuns(pts, ring).map((run) => run.depth));

test('facade_rules_followTheCarsRadius', () => {
  assert.equal(FACADE.car, BULLDOG.collision.r);
  assert.equal(THRESHOLDS.roadThroughBuilding, FACADE.car);
});

test('insideRuns_lineIntoTheHouse_givesOneRunWithItsDepthAndTheDeadEnd', () => {
  const [run, ...others] = insideRuns([[0, 0], [30, 0]], BLOCK.ring);
  assert.equal(others.length, 0);
  assert.ok(Math.abs(run.length - 10) <= 1, run.length);
  assert.ok(Math.abs(run.depth - 10) < 1e-6, `${run.depth}: the end is 10 m from the wall it entered by, 10 from the sides`);
  assert.equal(run.endsInside, true);
  assert.equal(run.startsInside, false);
});

test('nearestWall_pointInTheHouse_givesTheDistanceAndTheFootOnTheWall', () => {
  const wall = nearestWall(25, 0, BLOCK.ring);
  assert.equal(wall.distance, 5);
  assert.deepEqual([wall.x, wall.z], [20, 0]);
});

test('clearRoad_deadEndInTheHouse_endsAtTheFacade', () => {
  const [road, ...more] = clearRoad(street([[0, 0], [30, 0]]), [BLOCK]);
  assert.equal(more.length, 0);
  assert.deepEqual(road.pts[0], [0, 0]);
  const end = road.pts[road.pts.length - 1];
  assert.ok(Math.abs(end[0] - 20) < 0.01 && end[1] === 0, `ends at ${end}`);
  assert.equal(road.id, 1);
  assert.equal(road.cls, 'service');
});

test('clearRoad_startInTheHouse_startsAtTheFacade', () => {
  const [road] = clearRoad(street([[30, 0], [60, 0]]), [BLOCK]);
  assert.ok(Math.abs(road.pts[0][0] - 40) < 0.01, `starts at ${road.pts[0]}`);
  assert.deepEqual(road.pts[road.pts.length - 1], [60, 0]);
});

test('clearRoad_lineThroughTheHouse_isCutAtBothFacades', () => {
  const pieces = clearRoad(street([[0, 0], [60, 0]]), [BLOCK]);
  assert.equal(pieces.length, 2);
  assert.ok(Math.abs(pieces[0].pts[pieces[0].pts.length - 1][0] - 20) < 0.01);
  assert.ok(Math.abs(pieces[1].pts[0][0] - 40) < 0.01);
  for (const piece of pieces) assert.equal(deepest(piece.pts, BLOCK.ring), 0);
});

test('clearRoad_lineClippingTheFootprint_isCutAtTheFacadeToo', () => {
  const corner = house(11, rect(20, 0, 40, 20));
  const pieces = clearRoad(street([[0, -3], [30, 1.8], [60, -3]]), [corner]);   // dips 1.8 m into the south wall and leaves by it again
  assert.equal(pieces.length, 2);
  for (const piece of pieces) assert.equal(deepest(piece.pts, corner.ring), 0);
});

test('clearRoad_lineOnTheWall_isLeftAlone', () => {
  const along = street([[0, 0.4], [60, 0.4]].map(([x]) => [x, 10 - 0.4]));   // 0.4 m inside the north wall of BLOCK over x 20..40
  const result = clearRoad(along, [BLOCK]);
  assert.equal(result.length, 1);
  assert.equal(result[0], along, 'the same object: nothing to change');
  assert.ok(deepest(along.pts, BLOCK.ring) < FACADE.car);
});

test('clearRoad_roadsTheCarDoesNotDrive_areLeftAlone', () => {
  for (const extra of [{ cls: 'footway' }, { bridge: true }, { layer: 1 }, { tlmUnder: true }, { w: 2 }]) {
    const road = street([[0, 0], [30, 0]], extra);
    assert.equal(drivesOnGround(road), false, JSON.stringify(extra));
    assert.deepEqual(clearRoad(road, [BLOCK]), [road], JSON.stringify(extra));
    assert.equal(deepestThrough(road, [BLOCK]), null);
  }
});

test('clearRoad_roadEntirelyInTheHouse_isDroppedAndAShortStubGoesToo', () => {
  assert.deepEqual(clearRoad(street([[25, 0], [35, 0]]), [BLOCK]), []);
  assert.deepEqual(clearRoad(street([[17, 0], [30, 0]]), [BLOCK]), [], 'a 3 m stub is not worth a road: shorter than FACADE.piece');
  assert.ok(FACADE.piece >= 3);
});

test('clearRoad_lineCrossingTheHouseTwice_isFixedAtBothPlaces', () => {
  const pieces = clearRoad(street([[0, 0], [60, 0], [60, 30], [0, 30], [0, 5], [30, 5]]), [BLOCK]);
  assert.ok(pieces.length >= 2);
  for (const piece of pieces) assert.equal(deepest(piece.pts, BLOCK.ring), 0);
});

test('clearRoad_unaffectedRoad_isTheSameObject_andClearRoadsKeepsTheArray', () => {
  const far = street([[0, 100], [60, 100]]);
  assert.deepEqual(clearRoad(far, [BLOCK]), [far]);
  const roads = [far];
  assert.equal(clearRoads(roads, [BLOCK]), roads);
  const mixed = clearRoads([far, street([[0, 0], [60, 0]], { id: 2 })], [BLOCK]);
  assert.deepEqual(mixed.map((road) => road.id), [1, 2, 2]);
});

test('clearRoad_calledTwice_changesNothingTheSecondTime', () => {
  const once = clearRoads([street([[0, 0], [60, 0]]), street([[10, 8], [30, 1.8], [50, 8]], { id: 3 })], [BLOCK, house(11, rect(20, 0, 40, 20))]);
  const twice = clearRoads(once, [BLOCK, house(11, rect(20, 0, 40, 20))]);
  assert.equal(twice, once);
});

test('clearRoad_pieceLengths_neverShrinkBelowTheMinimum', () => {
  for (const piece of clearRoads([street([[0, 0], [60, 0]])], [BLOCK])) assert.ok(lengthOf(piece.pts) >= FACADE.piece);
});

test('checkRoadThroughBuilding_roadDeepInTheHouse_isAFindingThatNamesRoadAndHouse', () => {
  const found = checkRoadThroughBuilding(street([[0, 0], [30, 0]], { n: 'Bärengasse' }), [BLOCK]);
  assert.equal(found.kind, 'roadThroughBuilding');
  assert.equal(found.id, '1:10');
  assert.ok(found.value >= FACADE.car);
  assert.match(found.text, /^Bärengasse: Strasse läuft \d+\.\d m tief durch ein Haus/);
  assert.ok(pointInRing(found.x, found.z, BLOCK.ring), 'at the deepest point');
});

test('checkRoadThroughBuilding_afterTheClearing_isQuiet', () => {
  for (const road of clearRoad(street([[0, 0], [60, 0]]), [BLOCK])) assert.equal(checkRoadThroughBuilding(road, [BLOCK]), null);
  assert.equal(checkRoadThroughBuilding(street([[0, 9.5], [60, 9.5]]), [BLOCK]), null, 'on the wall: the car slides along it');
});

test('kindLabels_roadThroughBuilding_isListedAndShownFromTheChaseView', () => {
  assert.equal(KIND_LABELS.roadThroughBuilding, 'Strasse durch Haus');
  assert.ok(CHASE_KINDS.has('roadThroughBuilding'));
});

test('scanEntries_roadsStage_roadThroughAHouse_givesARoadThroughBuildingFinding', () => {
  const roads = [street([[0, 0], [60, 0]])];
  const view = { heightAt: () => 0, detailAt: () => 0, water: [], bridges: { pieceFor: () => null, areaFor: () => null, pieces: [] }, roadsNear: () => roads, tunnels: null };
  const tile = { box: { x0: -10, x1: 70, z0: -30, z1: 30 }, data: { buildings: [BLOCK], roads, rail: { tracks: [] } } };
  const findings = scanEntriesForTile(tile, view, []).flatMap((entry) => entry.check()).filter(Boolean).filter((f) => f.kind === 'roadThroughBuilding');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].id, '1:10');
});

// The real frame: every tile's roads against its buildings. Before the clearing 48 road pieces ran 1 m or more inside a footprint (the
// issue's 108 count the roads running 3 m or more inside one, 56 of them lines laid on a wall, under the car's radius); after it, none.
const TILES = new URL('../poc/webgpu-zuerich/data/tiles/', import.meta.url);
const tileData = () => fs.readdirSync(TILES).filter((name) => /^\d+_\d+\.json$/.test(name)).map((name) => JSON.parse(fs.readFileSync(new URL(name, TILES))));

test('frame_tiles_beforeAndAfterTheClearing_roadsInsideFootprints', () => {
  let before = 0;
  let after = 0;
  const left = [];
  for (const data of tileData()) {
    before += data.roads.filter((road) => deepestThrough(road, data.buildings)).length;
    for (const road of clearRoads(data.roads, data.buildings)) {
      if (!deepestThrough(road, data.buildings)) continue;
      after += 1;
      left.push(road.id);
    }
  }
  assert.equal(before, 48, 'the measured population');
  assert.deepEqual(left, []);
  assert.equal(after, 0);
});

// Traffic: the baked lane network has no footprints. data/lane-facade-closures.json (tools/lane-facade-closures.mjs) closes the ground lanes
// and junction curves that run into a house, so no traffic car drives through a wall.
const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readData = (name) => JSON.parse(fs.readFileSync(new URL(name, DATA), 'utf8'));
const frameBuildings = () => tileData().flatMap((data) => data.buildings.map(({ id, ring }) => ({ id, ring })));

test('parseLanes_closureWithMovements_closesTheCurvesAndKeepsTheLanes', () => {
  const doc = readData('lanes.json');
  const open = parseLanes(doc, []);
  const closure = readData('lane-facade-closures.json').closures.find((c) => c.movements);
  const closed = parseLanes(doc, [closure]);
  const hit = [];
  for (let id = 0; id < open.movementCount; id++) {
    const middle = open.movementPosAt(id, open.curve(id).length / 2);
    if (Math.hypot(middle.x - closure.x, middle.z - closure.z) <= closure.r) hit.push(id);
  }
  assert.ok(hit.length >= 1, 'the closure sits on a curve');
  for (const id of hit) {
    const from = open.movement(id).from;
    assert.ok(open.nextMovements(from).includes(id));
    assert.ok(!closed.nextMovements(from).includes(id), `curve ${id} is gone`);
    assert.notEqual(closed.lane(from).closed, true, 'the lane itself stays open');
  }
  assert.equal(closed.nextMovements(0).length, open.nextMovements(0).length);
});

test('laneFacadeClosures_theFile_isWhatTheToolFindsAndLeavesNoLaneInAHouse', () => {
  const doc = readData('lanes.json');
  const buildings = frameBuildings();
  const base = parseLanes(doc, readData('lane-closures.json').closures);
  const found = facadeClosures(base, buildings);
  assert.deepEqual(found, readData('lane-facade-closures.json').closures, 'tools/lane-facade-closures.mjs --write is up to date');
  const net = parseLanes(doc, [...readData('lane-closures.json').closures, ...found]);
  assert.deepEqual(facadeClosures(net, buildings), [], 'nothing left that runs 1 m or more inside a footprint');
  assert.equal(found.filter((c) => !c.movements).length, 6);
  assert.equal(found.filter((c) => c.movements).length, 4);
});

test('laneFacadeClosures_theStreetsOfTheIssue_areClosedToTraffic', () => {
  // Bärengasse (-355, 196) / the lane clipping the corner at (-273, 138), Nüschelerstrasse (-429, 37), Sternwartstrasse (663, -633)
  const closures = readData('lane-facade-closures.json').closures.filter((c) => !c.movements);
  for (const [x, z] of [[-319, 166], [-396, 71], [657, -638]]) {
    assert.ok(closures.some((c) => Math.hypot(c.x - x, c.z - z) < 1), `a lane near (${x}, ${z}) is closed`);
  }
});
