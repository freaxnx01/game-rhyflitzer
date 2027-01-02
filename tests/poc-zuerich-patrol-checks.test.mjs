// #1535: the patrol's measured checks, each against a real case from data/world.json and a clean one. They measure what the
// page draws: the terrain mesh (#1541: the 4 m data's own triangles, what heightAt samples), the wall foot and the facade's ground (zuerich-building-
// facts.js), the water levels over the carved bed, the decks' ends, the road ribbons, and the car's own simulation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { sliceWorld, SLICE, MARGIN, expandBox } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { heightAt, roadRibbon, lampRoads, lampSpots, lampDepth, pickLampLights, LAMP_SPACING, LAMP_ON_ROAD, UNDRIVABLE } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { prepareWater, levelWaterBodies, createKeepIndex, waterLevelAt } from '../poc/webgpu-zuerich/js/zuerich-water.js';
import { createBridges } from '../poc/webgpu-zuerich/js/zuerich-bridges.js';
import { createCarSim, STEP } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import {
  terrainMesh, checkBuilding, checkWaterPoint, waterSamples, bridgeEnds, checkBridgeEnd, checkRoad, createFallWatch,
  checkCarInGround, createFindings, createScanner, createViewpoints, KIND_LABELS, checkRoof, checkCarBody, THRESHOLDS,
  scanEntriesForTile, scanEntriesSteps, waterSampleSteps, createTileScanner, whereDetailed, checkTunnelRoad, portalPoints,
  carChecksApply, checkPier, checkWaterOverRail, checkWaterTriangles, triangleCentroidsOutside, checkLandmark, checkLamp,
  checkHouseInTube, checkCuttingEnd, checkTerrainOverRail, checkWallFree, checkWallGap, checkWallEndJump, endRise,
  checkWallMissing, streetGap, checkRoadCrossfall
} from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
import { buildCuttings, createCuttingIndex } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { bridgeBuffers } from '../poc/webgpu-zuerich/js/zuerich-bridge-mesh.js';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { ringCentre, streetDatum } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';
import { buildingPlan, streetPiecesOf, WALL_BUFFERS, layoutSize, pileFootprint, DECK } from '../poc/webgpu-zuerich/js/zuerich-building-plan.js';
import { parseFacadeParams } from '../poc/webgpu-zuerich/js/zuerich-facade-params.js';
import { FIXTURE_GRID, tileId } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { TRACK } from '../poc/webgpu-zuerich/js/zuerich-rail.js';
import { cutWorld } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { LANDMARKS } from '../poc/webgpu-zuerich/js/zuerich-jump.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { tubeTopUnder } from '../poc/webgpu-zuerich/js/zuerich-over-tube.js';
import { bodyAngles, PITCH_REACH, CROSS_REACH, RIDE_HEIGHT, ROLL_EASE_SPEED } from '../poc/webgpu-zuerich/js/zuerich-body.js';

const world = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url)));
const readTerrain = () => parseMmh(fs.readFileSync(new URL('./fixtures/poc-zuerich/terrain.mmh', import.meta.url)));
const slice = sliceWorld(world);
const raw = { water: levelWaterBodies(slice.water), terrain: readTerrain() };   // before the bed is carved
const terrain = readTerrain();
slice.water = prepareWater(slice, terrain);
const bridges = createBridges(slice.roads, terrain);
const box = expandBox(SLICE, MARGIN);
const ground = (x, z) => heightAt(terrain, x, z);
const mesh = terrainMesh(terrain, box);
// #1576: the datum's street pieces -- every road of the slice that is neither a bridge nor on another layer -- for the
// checks (world.streetPieces) and the plans they measure (planContext.datumPieces), as the page passes them
const datumStreetPieces = slice.roads.filter((r) => !r.bridge && r.layer === 0).map((r) => r.pts);
const world3 = { ground, mesh, streetPieces: datumStreetPieces };
const building = (id) => slice.buildings.find((b) => b.id === id);
const planContext = {
  ground,
  gwr: JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/gwr.json', import.meta.url))),
  facadeParams: parseFacadeParams(JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url)))),
  streetPieces: streetPiecesOf(slice),
  datumPieces: datumStreetPieces
};
// what zuerich-buildings.js reports per house (#1547): the roof's lowest point, the walls' lowest top, the wall meshes' sizes
const drawnHouse = (plan, wallSets = { procedural: layoutSize(WALL_BUFFERS.procedural), derived: layoutSize(WALL_BUFFERS.derived) }) => ({
  id: plan.id, x: plan.x, z: plan.z, base: plan.base, derived: plan.derived, roofBase: plan.eaves, wallTop: plan.eaves,
  wallSets: plan.derived ? wallSets : { procedural: wallSets.procedural }
});
const house = (id) => drawnHouse(buildingPlan(building(id), planContext));
const road = (id) => slice.roads.find((r) => r.id === id);

test('terrainMesh_planeAndBump_followsThe4mData', () => {
  // #1541: the mesh used to have a vertex every 8 m and missed this bump; it is drawn on every data point now
  const hdr = { x0: -40, z0: -40, step: 4, w: 21, h: 21 };
  const data = new Float32Array(hdr.w * hdr.h);
  for (let j = 0; j < hdr.h; j++) for (let i = 0; i < hdr.w; i++) data[j * hdr.w + i] = 0.1 * (hdr.x0 + i * 4) + 0.2 * (hdr.z0 + j * 4);
  const plane = terrainMesh({ hdr, data }, { x0: -40, x1: 40, z0: -40, z1: 40 });
  assert.ok(Math.abs(plane(3, -7) - (0.3 - 1.4)) < 1e-6, plane(3, -7));
  data.fill(0);
  data[10 * hdr.w + 11] = 4;   // a bump at x 4, z 0: on the 4 m data grid, between two of the old 8 m mesh vertices
  const bumped = { hdr, data };
  assert.equal(terrainMesh(bumped, { x0: -40, x1: 40, z0: -40, z1: 40 })(4, 0), 4);
  assert.equal(terrainMesh(bumped, { x0: -40, x1: 40, z0: -40, z1: 40 })(4, 0), heightAt(bumped, 4, 0));
});

// #1543: the facade's window rows start per wall (zuerich-building-plan.js); `rowsFromTheCentre` is how they were drawn before:
// every wall from the terrain height at the building's centre
const planOf = (id) => buildingPlan(building(id), planContext);
const rowsFromTheCentre = (plan) => ({ ...plan, walls: plan.walls.map((wall) => ({ ...wall, rowStart: 0 })) });
const checked = (id, plan = planOf(id)) => checkBuilding(building(id), { ...world3, plan });

test('checkBuilding_597392960_wallFootFloatsOverTheDrawnGround', () => {
  const found = checked(597392960);
  const floating = found.find((f) => f.kind === 'floating');
  assert.ok(floating, JSON.stringify(found));
  assert.ok(floating.value > 0.6, floating.value);
  assert.equal(floating.id, 597392960);
  assert.match(floating.text, /über dem Gelände/);
});

test('checkBuilding_171055156_floatedOnlyOverThe8mMesh_isCleanOnThe4mMesh', () => {
  // #1541: its wall foot stood 1.2 m+ over the old 8 m mesh; it stands on the data the mesh is drawn from now
  assert.deepEqual(checked(171055156), []);
});

test('checkBuilding_125598643_rowsFromTheCentre_groundBuriesTheWindows', () => {
  const buried = checked(125598643, rowsFromTheCentre(planOf(125598643))).find((f) => f.kind === 'buried');
  assert.ok(buried && buried.value > 10, JSON.stringify(buried));
});

test('checkBuilding_39514468_rowsFromTheCentre_uphillWallsShopWindowsCutByTheHill', () => {
  // #1543: centre 22.1 m, ground up to 29.7 m along its uphill walls
  const buried = checked(39514468, rowsFromTheCentre(planOf(39514468))).find((f) => f.kind === 'buried');
  assert.ok(buried && buried.value > 7, JSON.stringify(buried));
  assert.match(buried.text, /Fensterreihe/);
});

test('checkBuilding_39514468_rowsPerWall_windowsStartAboveTheHill', () => {
  assert.deepEqual(checked(39514468), []);
});

test('checkBuilding_125598643_rowsPerWall_isClean', () => {
  assert.deepEqual(checked(125598643).filter((f) => f.kind === 'buried'), []);
});

test('checkBuilding_51445376_slopeOfAboutOneMetreAlongTheFacade_isNotFlagged', () => {
  // the patrol review (#1535): 1 to 1.5 m of slope only cuts the foot of a shop window; that is how a street on a hill looks.
  // #1576: the rows are counted up from the street datum (1.45 m below this house's centre), so the span they must clear grew
  // with it -- the drawn rows (raised per wall, #1543) still start above the hill and the patrol stays quiet. Rows drawn flat
  // from the datum (the old look without the per-wall raise) would bury 2.7 m of the uphill facade, and since the buried check
  // measures from the datum the patrol says so.
  assert.deepEqual(checked(51445376), []);
  const buried = checked(51445376, rowsFromTheCentre(planOf(51445376))).find((f) => f.kind === 'buried');
  assert.ok(buried && buried.value > 2.5, JSON.stringify(buried));
});

test('checkBuilding_33854851_onFlatLimmatquai_isClean', () => {
  assert.deepEqual(checked(33854851), []);
});

// #1588: Haus im Wasser -- a wall foot more than THRESHOLDS.houseInWater under the water level of the body its centre is in
test('checkBuilding_houseInWater_footOneMetreUnderTheLevel_givesTheFinding', () => {
  const synthetic = { id: 1, ring: [[0, 0], [10, 0], [10, 10], [0, 10]] };
  const plan = { foot: 12.72, base: 13.72 + DECK, eaves: 13.72 + DECK + 3, walls: [] };
  const found = checkBuilding(synthetic, { ground: () => 13.72, mesh: () => 13.72, plan, waterLevel: 13.72 });
  const finding = found.find((f) => f.kind === 'houseInWater');
  assert.ok(finding, JSON.stringify(found));
  assert.ok(Math.abs(finding.value - 1) < 1e-9, finding.value);
  assert.match(finding.text, /Wasserspiegel/);
  assert.equal(KIND_LABELS.houseInWater, 'Haus im Wasser');
  assert.equal(THRESHOLDS.houseInWater, 0.2);
});

test('checkBuilding_611595644_onPilesOverTheFixtureLake_givesNoHouseInWaterFinding', () => {
  const b = building(611595644);
  const level = pileFootprint(b, slice.water).level;
  const plan = buildingPlan(b, { ground, waterLevelOf: () => level });
  const found = checkBuilding(b, { ...world3, plan, waterLevel: waterLevelAt(slice.water, plan.x, plan.z) });
  assert.deepEqual(found.filter((f) => f.kind === 'houseInWater'), []);
});

test('checkBuilding_everyHouseInTheSlice_rowsPerWall_noWindowRowUnderTheGround', () => {
  const buried = [];
  for (const b of slice.buildings) {
    const plan = buildingPlan(b, planContext);
    if (plan) buried.push(...checkBuilding(b, { ...world3, plan }).filter((f) => f.kind === 'buried'));
  }
  assert.deepEqual(buried.map((f) => `${f.id} ${f.value.toFixed(1)}`), []);
});

// ---- #1576: the storey grid origin over the street ----
// The check measures the origin the grid is counted up from over the lowest drawn ground along the street wall: the
// datum (what the page draws from) is clean by construction, the old centre origin hangs over the pavement.
const centreOrigin = (id) => ground(...ringCentre(building(id).ring));

test('streetGap_75732015_centreOriginHangsOverTheStreet', () => {
  const finding = streetGap(building(75732015), world3, centreOrigin(75732015));
  assert.ok(finding, 'the centre origin hangs over the Limmatquai pavement');
  assert.equal(finding.kind, 'streetGap');
  assert.equal(finding.id, 75732015);
  assert.ok(finding.value > 1.3, JSON.stringify(finding));
  assert.ok(Math.abs(finding.value - 1.84) < 0.3, `measured ${finding.value.toFixed(2)} m`);
  assert.match(finding.text, /Erdgeschoss .* m über der Strasse/);
});

test('streetGap_282514039_grossmuensterplatzNearerThanTheLimmatquai_centreOriginIsCleanOverIt', () => {
  // The plan expected the centre origin to hang over this house's street by more than 3.5 m. Measured, the datum's
  // street pieces (every road neither a bridge nor on another layer) put the Grossmünsterplatz -- a pedestrian road of
  // layer 0 whose polyline runs along the house's east wall -- nearer than the Limmatquai, and that wall stands ABOVE
  // the centre, so over the street wall the check measures, the old origin is clean; the measured value is recorded here
  // per the plan's Task 2/3 instruction. Over the Limmatquai wall itself (the issue's 4.2 m case) it still hangs --
  // pinned in the next test. See the PR description.
  assert.equal(streetGap(building(282514039), world3, centreOrigin(282514039)), null);
});

test('streetGap_282514039_centreOriginOverTheLimmatquaiWall_hangsAboutFourMetres', () => {
  const finding = streetGap(building(282514039), { ...world3, streetPieces: streetPiecesOf(slice) }, centreOrigin(282514039));
  assert.ok(finding, 'the centre origin hangs over the Limmatquai pavement');
  assert.ok(finding.value > 3.5, JSON.stringify(finding));
});

test('streetGap_streetDatumOrigin_isClean', () => {
  for (const id of [282514039, 75732015]) {
    const datum = streetDatum({ ring: building(id).ring, base: centreOrigin(id), streetPieces: world3.streetPieces, ground });
    assert.equal(streetGap(building(id), world3, datum), null, `${id}`);
  }
});

test('streetGap_noStreetWall_isNull', () => {
  assert.equal(streetGap(building(171055156), { mesh, streetPieces: [] }, centreOrigin(171055156)), null);
});

test('checkBuilding_75732015_drawnFromTheDatum_reportsNoStreetGap', () => {
  assert.deepEqual(checked(75732015).filter((f) => f.kind === 'streetGap'), []);
});

test('thresholds_streetGap_namesTheIssue', () => {
  assert.equal(THRESHOLDS.streetGap, 0.5);
  assert.equal(KIND_LABELS.streetGap, 'Erdgeschoss über der Strasse');
  const kinds = Object.keys(KIND_LABELS);
  assert.deepEqual(kinds.slice(kinds.indexOf('buried'), kinds.indexOf('buried') + 2), ['buried', 'streetGap']);
});

test('checkWaterPoint_rathausbruecke_groundStandsInTheLimmat', () => {
  // the Rathausbrücke is no bridge in this world's OSM data: a ground road over the river, so the bed is not carved there
  const finding = checkWaterPoint({ x: -42, z: 42, level: 6.71, shore: 6 }, mesh);
  // 1 m+ on the old 8 m mesh, 0.8 m on the 4 m data's triangles (#1541)
  assert.ok(finding && finding.value > 0.5, JSON.stringify(finding));
  assert.equal(finding.kind, 'water');
});

test('checkWaterPoint_limmatWestOfRudolfBrun_isClean_butTheUncarvedTerrainWouldNotBe', () => {
  const samples = waterSamples(slice.water, createKeepIndex(slice.roads, slice.buildings));
  const near = samples.filter((s) => Math.abs(s.z + 192) < 4 && s.x > -40 && s.x < 10);
  assert.ok(near.length >= 3, near.length);
  assert.deepEqual(near.map((s) => checkWaterPoint(s, mesh)).filter(Boolean), []);
  const uncarved = terrainMesh(raw.terrain, box);
  assert.ok(near.some((s) => checkWaterPoint(s, uncarved)), 'the raw terrain is the water surface itself');
});

test('waterSamples_keepAwayFromTheShore', () => {
  const samples = waterSamples(slice.water, createKeepIndex(slice.roads, slice.buildings));
  assert.ok(samples.length > 1000, samples.length);
  assert.ok(samples.every((s) => s.shore >= 3), 'a sample on the shore line');
});

test('checkBridgeEnd_frauenklinikstrasse_deckEndStandsUnderTheStreet', () => {
  const ends = bridgeEnds(bridges.pieces, slice.roads, ground);
  const end = ends.find((e) => e.piece.road.id === 1471662457 && e.index === 0);
  const finding = checkBridgeEnd(end);
  assert.ok(finding && finding.value < -0.5, JSON.stringify(finding));
  assert.match(finding.text, /Deck/);
});

// #1790: the Schanzengasse end used to be this file's case for a deck standing over its street (1.3 m). Its street goes on
// below it, so the end now runs down to the ground along it (descentOn) and the check finds nothing there.
test('checkBridgeEnd_schanzengasseRunsDownToItsStreet_isNoStep', () => {
  const ends = bridgeEnds(bridges.pieces, slice.roads, ground);
  const end = ends.find((e) => e.piece.road.id === 125860018 && e.index === 0);
  assert.ok(end, 'the Schanzengasse deck end meets a street');
  const finding = checkBridgeEnd(end);
  assert.equal(finding, null, finding && finding.text);
});

test('checkBridgeEnd_rudolfBrunBruecke_bothEndsMeetTheirBank', () => {
  const ends = bridgeEnds(bridges.pieces, slice.roads, ground).filter((e) => e.piece.road.id === 332455406);
  assert.equal(ends.length, 2);
  assert.deepEqual(ends.map(checkBridgeEnd).filter(Boolean), []);
});

test('bridgeEnds_footbridgesLeftOut', () => {
  const ends = bridgeEnds(bridges.pieces, slice.roads, ground);
  assert.ok(ends.every((e) => !e.piece.foot));
});

test('checkRoad_groundTwoMetresOverTheRibbon_ribbonLeavesTheDrawnGround', () => {
  // no road in world.json leaves the drawn ground since #1541 (4 m mesh, a ribbon vertex every 2 m): a mesh lifted 2 m stands in
  const finding = checkRoad(road(24043178), { ground, mesh: (x, z) => ground(x, z) + 2 });
  assert.ok(finding && finding.value < -1.5, JSON.stringify(finding));
  assert.equal(finding.kind, 'road');
  assert.match(finding.text, /unter dem Gelände/);
});

test('checkRoad_tunnelstrasse_leftTheOld8mMesh_liesOnTheDrawnGround', () => {
  assert.equal(checkRoad(road(24043178), world3), null);
});

test('checkRoad_limmatquai_lieOnTheGround_andBridgesAreLeftOut', () => {
  assert.equal(checkRoad(road(136124104), world3), null);
  assert.equal(checkRoad(road(332455406), world3), null);
});

test('fallWatch_carDropsOffTheQuaibrueckeDeck_isAFall', () => {
  const sim = createCarSim(viewFromSlice(slice, terrain, bridges));
  const deck = slice.roads.find((r) => r.n === 'Quaibrücke' && r.bridge && r.tlm);
  const [ax, az] = deck.pts[0];
  const [bx, bz] = deck.pts[deck.pts.length - 1];
  const length = Math.hypot(bx - ax, bz - az);
  sim.setPose({ x: (ax + bx) / 2, z: (az + bz) / 2, th: 0 });
  const watch = createFallWatch();
  // pushed sideways past the parapet: the deck is no longer under it, the river bed is
  sim.P.x += ((bz - az) / length) * 25;
  sim.P.z -= ((bx - ax) / length) * 25;
  let fall = null;
  for (let i = 0; i < 300 && !fall; i++) {
    sim.step({ gas: 0, brake: 0, steer: 0, hb: 0, nitro: 0 });
    fall = watch.sample({ x: sim.P.x, z: sim.P.z, y: sim.P.y, ground: bridges.groundAt(sim.P.x, sim.P.z, sim.P.y) }, STEP);
  }
  assert.ok(fall && fall.value > 3, JSON.stringify(fall));
  assert.equal(fall.kind, 'fall');
});

test('fallWatch_kerbsAndASmallHop_areNoFall', () => {
  const watch = createFallWatch();
  const samples = [[10, 10], [10.4, 10], [10.6, 10], [10.2, 10], [10, 10], [10, 10.3], [10, 10]];
  assert.deepEqual(samples.map(([y, g]) => watch.sample({ x: 0, z: 0, y, ground: g }, STEP)).filter(Boolean), []);
});

test('checkCarInGround_carOneAndAHalfMetresUnderTheGround_isSunk', () => {
  const finding = checkCarInGround({ x: 148, z: 164, y: ground(148, 164) - 1.5 }, mesh);
  assert.ok(finding && finding.value > 1.2, JSON.stringify(finding));
  assert.equal(finding.kind, 'sunk');
});

test('checkCarInGround_x148z164_sankIntoThe8mMesh_drivesOnTheDrawnGround', () => {
  // #1541: the 4 m terrain the car drives on dipped here where the old 8 m mesh did not, and the car disappeared into the hill
  assert.equal(checkCarInGround({ x: 148, z: 164, y: ground(148, 164) }, mesh), null);
});

test('checkCarInGround_limmatquai_isClean', () => {
  assert.equal(checkCarInGround({ x: 16, z: -125.5, y: ground(16, -125.5) }, mesh), null);
});

test('findings_sameObjectAndKind_isListedOnce_newestFirst_countedPerKind', () => {
  const findings = createFindings();
  assert.equal(findings.add({ kind: 'floating', id: 1, x: 0, z: 0, text: 'a' }), true);
  assert.equal(findings.add({ kind: 'buried', id: 1, x: 0, z: 0, text: 'b' }), true);
  assert.equal(findings.add({ kind: 'floating', id: 1, x: 5, z: 5, text: 'again' }), false);
  assert.deepEqual(findings.list.map((f) => f.text), ['b', 'a']);
  assert.equal(findings.counts.floating, 1);
  assert.equal(findings.counts.buried, 1);
  assert.equal(findings.counts.water, 0);
  assert.equal(findings.list[0].label, KIND_LABELS.buried);
});

test('scanner_visitsEachEntryOnceWhenTheCarComesNear', () => {
  const seen = [];
  const scanner = createScanner([{ x: 0, z: 0, id: 'a' }, { x: 100, z: 0, id: 'b' }], 60);
  scanner.near(10, 0, (entry) => seen.push(entry.id));
  scanner.near(20, 0, (entry) => seen.push(entry.id));
  scanner.near(60, 0, (entry) => seen.push(entry.id));
  assert.deepEqual(seen, ['a', 'b']);
});

test('viewpoints_floatingHouse_carStandsOnARoadFacingIt', () => {
  const view = createViewpoints(slice.roads);
  const target = { x: 0, z: 0 };
  for (const [x, z] of building(171055156).ring) {
    target.x += x / building(171055156).ring.length;
    target.z += z / building(171055156).ring.length;
  }
  const pose = view(target);
  const distance = Math.hypot(target.x - pose.x, target.z - pose.z);
  assert.ok(distance > 6 && distance < 45, distance);
  const facing = Math.atan2(target.z - pose.z, target.x - pose.x);
  assert.ok(Math.abs(Math.atan2(Math.sin(facing - pose.th), Math.cos(facing - pose.th))) < 1e-6);
});

test('checkRoof_285612569_derivedWallsOverTheWebGpuBufferLimit_roofFloatsWhereTheDerivedWallsShow', () => {
  // #1547: before the fix the derived walls bound 9 vertex buffers; WebGPU drew none of them, the roof stayed
  const nine = { buffers: 9, attributes: 9 };
  const before = drawnHouse(buildingPlan(building(285612569), planContext), { procedural: layoutSize(WALL_BUFFERS.procedural), derived: nine });
  const finding = checkRoof(before, 'derived');
  assert.ok(finding, 'flagged');
  assert.equal(finding.kind, 'roof');
  assert.equal(finding.id, 285612569);
  assert.match(finding.text, /keine Wände/);
  assert.match(finding.text, /Abgeleitet/);
  assert.equal(checkRoof(before, 'procedural'), null);
  // #1572: photo mode draws the derived walls under the photo band, so it would lose them too
  assert.match(checkRoof(before, 'photo').text, /keine Wände/);
});

test('checkRoof_285612569_withTheWallBuffersAsDrawnNow_isClean', () => {
  for (const mode of ['derived', 'procedural', 'photo']) assert.equal(checkRoof(house(285612569), mode), null, mode);
});

test('checkRoof_roofLiftedOffItsWalls_isFlagged_aLittleIsNot', () => {
  const lifted = { ...house(285612569), roofBase: house(285612569).wallTop + 0.8 };
  const finding = checkRoof(lifted, 'procedural');
  assert.ok(finding && Math.abs(finding.value - 0.8) < 1e-9, JSON.stringify(finding));
  assert.match(finding.text, /über der Mauerkrone/);
  assert.equal(checkRoof({ ...lifted, roofBase: lifted.wallTop + THRESHOLDS.roof - 0.01 }, 'procedural'), null);
});

test('checkRoof_everyHouseInTheSlice_everyFacadeMode_hasWallsUnderItsRoof', () => {
  for (const b of slice.buildings) {
    const plan = buildingPlan(b, planContext);
    if (!plan) continue;
    for (const mode of ['derived', 'procedural', 'photo']) assert.equal(checkRoof(drawnHouse(plan), mode), null, `${b.id} ${mode}`);
  }
});

// the car's pose as the page draws it where the patrol measures it -- driving along the road at its ride height, the body
// pitched and rolled as zuerich-car.js settles it (#1864: the cross slope too, the right-hand side is (-sin th, cos th))
function driving(x, z, th) {
  const y = bridges.groundAt(x, z, Infinity);
  const fx = Math.cos(th);
  const fz = Math.sin(th);
  const { pitch, roll } = bodyAngles({
    air: false, centre: y, vs: 0, vy: 0, speed: ROLL_EASE_SPEED,
    fore: bridges.groundAt(x + fx * PITCH_REACH, z + fz * PITCH_REACH, y), aft: bridges.groundAt(x - fx * PITCH_REACH, z - fz * PITCH_REACH, y),
    left: bridges.groundAt(x + fz * CROSS_REACH, z - fx * CROSS_REACH, y), right: bridges.groundAt(x - fz * CROSS_REACH, z + fx * CROSS_REACH, y)
  });
  return { x, z, y: y + RIDE_HEIGHT, th, pitch, roll };
}

test('checkCarBody_tunnelstrasse_sideOfTheCarInTheHill_centreOnTheGround', () => {
  const car = driving(-808.7, 596.9, -2.289);
  assert.equal(checkCarInGround(car, mesh), null);   // the old centre check sees nothing
  const finding = checkCarBody(car, mesh);
  assert.ok(finding && finding.value > 3, JSON.stringify(finding));
  assert.equal(finding.kind, 'sinking');
  assert.match(finding.text, /im Gelände/);
});

test('checkCarBody_limmatquai_isClean', () => {
  assert.equal(checkCarBody(driving(16, -125.5, 0), mesh), null);
  assert.equal(checkCarBody(driving(16, -125.5, Math.PI / 2), mesh), null);
});

test('checkCarBody_bodyTiltedIntoTheGround_isFlagged_levelOnTheSameGroundIsNot', () => {
  const flat = () => 0;
  assert.equal(checkCarBody({ x: 0, z: 0, y: 0, th: 0, pitch: 0, roll: 0 }, flat), null);
  const nose = checkCarBody({ x: 0, z: 0, y: 0, th: 0, pitch: -0.15, roll: 0 }, flat);   // nose down: 2.75 m * tan(0.15) = 0.42 m
  assert.ok(nose && nose.value > 0.4 && nose.value < 0.45, JSON.stringify(nose));
  assert.ok(checkCarBody({ x: 0, z: 0, y: 0, th: 0, pitch: 0, roll: 0.3 }, flat), 'rolled onto its right side');
});

// #1864: the body the patrol checks is the body that is drawn -- rolled to the ground's cross slope and at its ride height.
test('checkCarBody_sideSlope_levelBodyIsFlagged_rolledBodyIsNot', () => {
  const slope = (x, z) => 0.4 * z;   // a 40 % cross slope for th = 0: the car's right-hand side is +z
  const car = { x: 0, z: 0, y: 0, th: 0, pitch: 0 };
  const level = checkCarBody({ ...car, roll: 0 }, slope);
  assert.ok(level && Math.abs(level.value - 0.4) < 1e-9, JSON.stringify(level));
  assert.equal(level.kind, 'sinking');
  const { roll } = bodyAngles({ air: false, centre: 0, fore: 0, aft: 0, left: -0.4, right: 0.4, vs: 0, vy: 0, speed: ROLL_EASE_SPEED });
  assert.equal(checkCarBody({ ...car, roll }, slope), null);
});

test('thresholds_sinking_isStillAQuarterMetre', () => {
  assert.equal(THRESHOLDS.sinking, 0.25);
});

test('checkCarBody_drawnLift_isCountedByTheCaller', () => {
  // the contract: `y` is the body's own height, so the caller adds the ride height the car is drawn at
  const bank = (x, z) => (z >= CROSS_REACH ? 0.4 : 0);
  const car = { x: 0, z: 0, th: 0, pitch: 0, roll: 0 };
  const onTheGround = checkCarBody({ ...car, y: 0 }, bank);
  const asDrawn = checkCarBody({ ...car, y: RIDE_HEIGHT }, bank);
  assert.ok(Math.abs(onTheGround.value - asDrawn.value - RIDE_HEIGHT) < 1e-9, `${onTheGround.value} ${asDrawn.value}`);
});

test('kindLabels_newChecks_haveGermanLabels', () => {
  assert.equal(KIND_LABELS.roof, 'Dach schwebt');
  assert.equal(KIND_LABELS.sinking, 'Auto versinkt');
});

// #1551 Task 22: the checks over loaded tiles
const readFixture = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const fixtureJson = (name) => JSON.parse(readFixture(name));
const cut = cutWorld({
  world, terrain: parseMmh(readFixture('terrain.mmh')), gwr: fixtureJson('gwr.json'), parks: fixtureJson('parks.json'),
  stations: fixtureJson('stations.json'), districts: fixtureJson('districts.json'), places: [],
  facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
  meta: fixtureJson('meta.json')
}, FIXTURE_GRID, { landmarks: LANDMARKS });
const ALL_FIXTURE_IDS = [...cut.tiles.keys()];
const homedIn = (box, pts) => {
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const x = (a[0] + b[0]) / 2;
  const z = (a[1] + b[1]) / 2;
  return x >= box.x0 - 60 && x <= box.x1 + 60 && z >= box.z0 - 60 && z <= box.z1 + 60;
};
const tiledWorld = (ids) => {
  const tiled = createTiledWorld({ index: cut.index, coarse: cut.coarse, global: cut.global, grid: FIXTURE_GRID });
  for (const id of ids) tiled.addTile(id, cut.tiles.get(id));
  return tiled;
};

test('scanEntries_removedWithTile', () => {
  const tiled = tiledWorld(['1_1', '2_1']);
  const scanner = createTileScanner(60);
  const entries = scanEntriesForTile(tiled.tile('1_1'), tiled, []);
  assert.ok(entries.length > 50, `entries: ${entries.length}`);
  scanner.set('1_1', entries);
  const visited = [];
  const { x, z } = entries[0];
  scanner.near(x, z, (entry) => visited.push(entry));
  assert.ok(visited.length > 0, 'the tile\'s entries are scanned');
  const second = createTileScanner(60);
  second.set('1_1', entries);
  second.remove('1_1');
  second.near(x, z, () => assert.fail('an entry of a removed tile was visited'));
  assert.equal(second.size, 0);
});

test('scanEntries_entriesBelongToTheirTile', () => {
  const tiled = tiledWorld(ALL_FIXTURE_IDS);
  const key = (x, z) => `${x.toFixed(3)},${z.toFixed(3)}`;
  const inside = (box, x, z) => x >= box.x0 - 1e-6 && x <= box.x1 + 1e-6 && z >= box.z0 - 1e-6 && z <= box.z1 + 1e-6;
  for (const id of ALL_FIXTURE_IDS) {
    const tile = tiled.tile(id);
    const { box, data } = tile;
    const entries = scanEntriesForTile(tile, tiled, []);
    // Ground roads are cut at the box, buildings and water samples lie in it; only what the tiler homes whole may stick out:
    // the vertices of the tile's bridge roads, the ends of the decks homed here (by the middle of their line), the middle
    // of a track (#1590), whose cut piece reaches past the box by the ballast bed's reach so the neighbours' beds join, and
    // #1870: a lamp beside a bridge road stands on the deck's own (uncut) polyline (lampRoads's deck swap, zuerich-geom.js),
    // which can run well past this tile's box when the bridge is only partly in it -- the same substitution the live page
    // draws lamps with, not a defect of the scan. #2057: the spots here are the placed ones (the same nearRoads blockers
    // the scan passes).
    const allowed = new Set();
    for (const road of data.roads.filter((r) => r.bridge)) for (const [x, z] of road.pts) allowed.add(key(x, z));
    for (const spot of lampSpots(lampRoads(data.roads, tiled.bridges), LAMP_SPACING, (x, z) => tiled.roadsNear(x, z, 12))) allowed.add(key(spot.x, spot.z));
    for (const track of data.rail.tracks) {
      const mid = [(track.pts[0][0] + track.pts.at(-1)[0]) / 2, (track.pts[0][1] + track.pts.at(-1)[1]) / 2];
      assert.ok(inside(box, mid[0], mid[1]) || Math.min(...[mid[0] - box.x0, box.x1 - mid[0], mid[1] - box.z0, box.z1 - mid[1]]) >= -TRACK.bedHalf,
        `${id}: track middle at ${mid} is more than the bed's reach outside the box`);
      allowed.add(key(...mid));
    }
    const homedPieces = [];
    for (const piece of tiled.bridges.pieces) {
      const mid = piece.pts.reduce((m, p) => [m[0] + p[0] / piece.pts.length, m[1] + p[1] / piece.pts.length], [0, 0]);
      if (!inside(box, mid[0], mid[1])) continue;
      for (const [x, z] of [piece.pts[0], piece.pts.at(-1)]) allowed.add(key(x, z));
      homedPieces.push(piece);
    }
    // #1941: a pier can sit anywhere along its piece's span, not only at a piece.pts vertex
    for (const pier of bridgeBuffers(homedPieces, [], tiled.heightAt).piers) {
      const x = pier.bottom.reduce((a, p) => a + p[0], 0) / pier.bottom.length;
      const z = pier.bottom.reduce((a, p) => a + p[2], 0) / pier.bottom.length;
      allowed.add(key(x, z));
    }
    for (const entry of entries) {
      if (inside(box, entry.x, entry.z)) continue;
      assert.ok(allowed.has(key(entry.x, entry.z)), `${id}: entry at ${entry.x},${entry.z} is outside ${JSON.stringify(box)} and not a bridge point`);
    }
    // every building of the tile (homed by its centroid) is in the entries exactly once
    for (const building of data.buildings) {
      const [cx, cz] = ringCentre(building.ring);
      assert.ok(inside(box, cx, cz), `${id}: building ${building.id} centroid outside the box`);
    }
  }
});

test('scanEntriesSteps_workPerStep_isBoundedByTheCount', () => {
  const tiled = tiledWorld(ALL_FIXTURE_IDS);
  for (const id of ['1_1', '1_3', '2_1']) {
    const tile = tiled.tile(id);
    const steps = scanEntriesSteps(tile, tiled, [], () => 'procedural', 50);
    const log = [];
    let step = steps.next();
    while (!step.done) {
      log.push(step.value);
      step = steps.next();
    }
    assert.ok(log.length > 3, `${id}: ${log.length} steps`);
    for (const { stage, work } of log) {
      if (stage === 'bridges') continue;   // one road index for all the pieces: one step, work = pieces
      assert.ok(work <= 50, `${id}: a ${stage} step did ${work} units`);
    }
    const whole = scanEntriesForTile(tile, tiled, []);
    assert.equal(step.value.length, whole.length, 'the steps build the same entries as the one-shot call');
  }
});

test('checks_skipWithoutDetail', () => {
  let measured = 0;
  const entry = { x: 5, z: 5, check: () => { measured++; return [{ kind: 'road', id: 1 }]; } };
  assert.deepEqual(whereDetailed(() => null, entry).check(), []);
  assert.equal(measured, 0, 'nothing is measured on coarse ground');
  assert.equal(whereDetailed(() => 12.5, entry).check().length, 1);
  assert.equal(measured, 1);
  const tiled = tiledWorld([]);
  const coarseOnly = scanEntriesForTile({ box: { x0: -100, x1: 100, z0: -100, z1: 100 }, data: { buildings: world.buildings.slice(0, 5), roads: world.roads.slice(0, 5) } }, tiled, []);
  assert.ok(coarseOnly.length > 0);
  for (const e of coarseOnly) assert.deepEqual(e.check(), [], 'no tile loaded: no finding');
});

// #1590: a road or a track drawn inside a tunnel -- the terrain over a shallow tube is cut away, so a ribbon left on it would
// hang in the open cut. The tube below: a synthetic road tunnel 200 m long, its floor 10 m under the terrain.
const TUBE = {
  id: 0, kind: 'road', name: 'Prüftunnel', cls: 'Autobahn', gallery: false, w: 11,
  pts: [[0, 0, -10], [200, 0, -10]], portals: [true, true]
};
const tubeIndex = createTunnelIndex([TUBE]);
const tubePortals = portalPoints([TUBE]);

test('checkTunnelRoad_groundRoadInsideTube_reports', () => {
  const finding = checkTunnelRoad([[50, 0], [150, 0]], tubeIndex, tubePortals);
  assert.ok(finding, 'a road 50 m into the tube is a finding');
  assert.equal(finding.kind, 'tunnelRoad');
  assert.equal(KIND_LABELS.tunnelRoad, 'Strasse im Tunnel sichtbar');
  assert.equal(THRESHOLDS.tunnelRoad, 10);
  assert.ok(finding.x >= 50 && finding.x <= 150, `the finding is on the road at ${finding.x}`);
  assert.match(finding.text, /Prüftunnel/);
});

test('checkTunnelRoad_atPortalMouth_silent', () => {
  assert.equal(checkTunnelRoad([[0, 0], [5, 0]], tubeIndex, tubePortals), null, '5 m from the portal: the mouth of the tube');
  assert.equal(checkTunnelRoad([[195, 0], [200, 0]], tubeIndex, tubePortals), null, 'the far portal');
});

test('checkTunnelRoad_besideAndAcrossTheTube_silent', () => {
  assert.equal(checkTunnelRoad([[50, 40], [150, 40]], tubeIndex, tubePortals), null, 'a road beside the tube');
  assert.equal(checkTunnelRoad([[100, -50], [100, 50]], tubeIndex, tubePortals), null, 'a road across the tube, not along it');
  assert.equal(checkTunnelRoad([[50, 0], [150, 0]], createTunnelIndex([]), []), null, 'a frame without tunnels');
});

// #2072: checkHouseInTube re-measures the drawn foot against the same tube top buildingPlan already clips to
// (zuerich-over-tube.js tubeTopUnder) -- the synthetic tube of tests/poc-zuerich-over-tube.test.mjs, floor 100, full
// ceiling 5.5 m, so its drawn top is 105.5 m.
const overTube = createTunnelIndex([{ id: 1, kind: 'road', name: 't', w: 10, portals: [false, false], pts: [[0, 0, 100], [100, 0, 100]] }]);
const overTubeRing = [[40, -3], [50, -3], [50, 3], [40, 3]];
const overTubeHouse = (foot) => ({ id: 42, x: 45, z: 0, ring: overTubeRing, foot });

test('checkHouseInTube_houseReachingTube_isFinding', () => {
  const finding = checkHouseInTube(overTubeHouse(99), () => 102, overTube);
  assert.ok(finding, 'a foot under the tube top (105.5 m) is a finding');
  assert.equal(finding.kind, 'houseInTube');
  assert.equal(KIND_LABELS.houseInTube, 'Haus ragt in Tunnelröhre');
});

test('checkHouseInTube_clippedFoot_isNull', () => {
  assert.equal(checkHouseInTube(overTubeHouse(106), () => 102, overTube), null, 'a foot at or above the tube top (105.5 m)');
});

test('checkHouseInTube_withoutATunnelIndex_isNull', () => {
  assert.equal(checkHouseInTube(overTubeHouse(99), () => 102, null), null);
});

// #2108: with a per-point foot (houses[] from zuerich-buildings.js) the check judges the foot at each footprint sample that
// lies over the tube -- a low foot beside the corridor is not a finding.
const halfOverTubeRing = [[40, -10], [50, -10], [50, 10], [40, 10]];
const halfOverTubeHouse = (footAt) => ({ id: 43, x: 45, z: 0, ring: halfOverTubeRing, foot: 90, footAt });
const overTheTube = (x, z, inside) => (Math.abs(z) <= 5 ? inside : 90);

test('checkHouseInTube_perPointFoot_underTheTubeTopOverTheTube_isFinding', () => {
  const house = halfOverTubeHouse((x, z) => overTheTube(x, z, 99));
  const finding = checkHouseInTube(house, () => 102, overTube);
  assert.ok(finding, 'a foot under the tube top over the tube is a finding');
  assert.equal(finding.kind, 'houseInTube');
  assert.equal(finding.id, 43);
  assert.ok(Math.abs(finding.value - 6.5) < 1e-9, finding.value);
  assert.match(finding.text, /Tunnelröhre/);
  assert.ok(Math.abs(finding.z) <= 5, `the finding sits over the tube (z ${finding.z})`);
});

test('checkHouseInTube_perPointFoot_onTheTubeTopOverTheTube_lowBesideIt_isNull', () => {
  // 105.5 over the tube, 90 beside it: the 90 lies outside every corridor, so no sample may judge it
  assert.equal(checkHouseInTube(halfOverTubeHouse((x, z) => overTheTube(x, z, 105.5)), () => 102, overTube), null);
  assert.equal(checkHouseInTube(halfOverTubeHouse((x, z) => overTheTube(x, z, 105.5)), () => 102, null), null);
});

// The real Milchbuck tube 61 and tile 14_4, built the way the page builds it (main.js), as
// tests/poc-zuerich-over-tube.test.mjs does: the four houses whose foot buildingPlan already clips must report nothing.
const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readRealJson = (name) => JSON.parse(fs.readFileSync(new URL(name, DATA), 'utf8'));
const realFrame = readRealJson('index.json');
const realWorld = createTiledWorld({
  index: realFrame, coarse: fs.readFileSync(new URL('coarse.zth', DATA)), global: readRealJson('global.json'),
  tunnels: readRealJson('tunnels.json').tunnels, portals: readRealJson('portals.json').portals
});
for (let i = 0; i < realFrame.tile.cols; i++) {
  for (let j = 0; j < realFrame.tile.rows; j++) {
    const id = tileId(i, j);
    if (fs.existsSync(new URL(`tiles/${id}.json`, DATA))) {
      realWorld.addTile(id, { json: readRealJson(`tiles/${id}.json`), zth: fs.readFileSync(new URL(`tiles/${id}.zth`, DATA)) });
    }
  }
}
const milchbuckTileData = readRealJson('tiles/14_4.json');
const MILCHBUCK_IDS = [108323690, 108323707, 1538765, 108323738];

test('milchbuck_frameReportsNone', () => {
  for (const id of MILCHBUCK_IDS) {
    const building = milchbuckTileData.buildings.find((b) => b.id === id);
    const tubeTop = tubeTopUnder(building.ring, realWorld.heightAt, realWorld.tunnels);
    const plan = buildingPlan(building, { ground: realWorld.heightAt, tubeTop });
    const house = { id: plan.id, x: plan.x, z: plan.z, ring: plan.ring, foot: plan.foot };
    assert.equal(checkHouseInTube(house, realWorld.heightAt, realWorld.tunnels), null, `${id}: reports despite the clipped foot`);
  }
});

test('portalPoints_edgeAndJointEnds_areNoMouths', () => {
  const tunnels = [
    { kind: 'road', w: 7, pts: [[0, 0, 0], [100, 0, 0]], portals: [true, 'edge'] },
    { kind: 'rail', w: 5, pts: [[0, 50, 0], [100, 50, 0]], portals: [false, true] }
  ];
  assert.deepEqual(portalPoints(tunnels), [[0, 0], [100, 50]]);
});

test('carInTube_skipsSunkCheck', () => {
  const hill = () => 0;              // the hill over the tube: the drawn terrain at 0 m
  const inside = { x: 100, z: 0, y: -10 };   // the car on the tube's floor, 10 m under it
  const view = { detailAt: () => 0, tunnels: tubeIndex };
  assert.ok(checkCarInGround(inside, hill), 'without the tunnels the car reads as sunk in the hill');
  assert.ok(checkCarBody({ ...inside, y: inside.y + RIDE_HEIGHT, th: 0 }, hill), 'and its body as sinking');
  assert.equal(carChecksApply(inside, view), false, 'in the tube the car is measured against nothing');
  assert.equal(carChecksApply({ x: 100, z: 0, y: 0 }, view), true, 'on the hill over the tube it is measured');
  assert.equal(carChecksApply({ x: 100, z: 0, y: 0 }, { detailAt: () => null, tunnels: tubeIndex }), false, 'coarse ground');
});

test('scanEntries_tileRoadsAndTracks_askForTunnelRoad', () => {
  const tiled = tiledWorld(['1_1']);
  const tile = tiled.tile('1_1');
  const asked = [];
  const spy = { ...tiled, tunnels: { tunnels: [TUBE], at: (x, z) => (asked.push([x, z]), null), undergroundShare: () => 0 } };
  const entries = scanEntriesForTile(tile, spy, []);
  for (const entry of entries) entry.check();
  assert.ok(asked.length > 0, 'the tile\'s roads and tracks are measured against the tunnels');
  assert.ok(tile.data.rail.tracks.length > 0, 'the tile has tracks');
});

// #1870: the lamps stage of scanEntriesSteps -- one entry per spot of the tile's own lampSpots, alongside the old entries.
test('scanEntries_lampsStage_addsOneEntryPerLampSpot', () => {
  const tiled = tiledWorld(['1_1']);
  const tile = tiled.tile('1_1');
  const entries = scanEntriesForTile(tile, tiled, []);
  // #2057: the same nearRoads blockers the scan itself passes (a tile's own roads are cut at its box, so the
  // neighbour's road at an edge is only reachable through the view)
  const spots = lampSpots(lampRoads(tile.data.roads, tiled.bridges), LAMP_SPACING, (x, z) => tiled.roadsNear(x, z, 12));
  assert.ok(spots.length > 0, 'the tile has lamp spots');
  const key = (x, z) => `${x.toFixed(3)},${z.toFixed(3)}`;
  const lampKeys = new Set(spots.map((s) => key(s.x, s.z)));
  const lampEntries = entries.filter((e) => lampKeys.has(key(e.x, e.z)));
  assert.equal(lampEntries.length, spots.length, 'one entry per lamp spot, next to the pre-existing entries');
});

// A minimal view (heightAt, detailAt, bridges, roadsNear, tunnels) for a hand-made tile, outside the real fixture.
const handMadeView = (roads) => ({
  heightAt: () => 0,
  detailAt: () => 0,
  water: [],
  bridges: { pieceFor: () => null, areaFor: () => null, pieces: [] },
  roadsNear: () => roads,
  tunnels: null
});

test('scanEntries_lampsStage_crossingRoadOnAHandMadeTile_placesNoLampOnTheCrossing', () => {
  // #2057: the lamp that #1870 caught here -- its own road's spot at (30, 4.7) stood on the crossing's centre line --
  // is not placed any more, so the scan has no lamp finding to make.
  const own = { id: 101, cls: 'residential', w: 7, pts: [[0, 0], [60, 0]] };
  const crossing = { id: 102, cls: 'secondary', w: 8, pts: [[30, -50], [30, 50]] };
  const roads = [own, crossing];
  const tile = { box: { x0: -10, x1: 110, z0: -60, z1: 60 }, data: { buildings: [], roads, rail: { tracks: [] } } };
  const entries = scanEntriesForTile(tile, handMadeView(roads), []);
  const findings = entries.flatMap((entry) => entry.check()).filter(Boolean);
  assert.deepEqual(findings.filter((f) => f.kind === 'lamp'), [], 'the spot on the crossing is not placed');
});

// #2057 A3: a deck lamp is placed whatever runs under it, so the scan still catches one standing over a ground road
// (the fixture's residue: the Sihlstrasse deck lamp over a service road).
test('scanEntries_lampsStage_deckLampOverAGroundRoad_isStillCaught', () => {
  const deck = { id: 103, cls: 'residential', w: 7, pts: [[0, 0], [60, 0]], bridge: true };
  const under = { id: 104, cls: 'secondary', w: 20, pts: [[0, 4], [60, 4]] };   // half-width 10, the deck spots 0.7 m off its line
  const roads = [deck, under];
  const tile = { box: { x0: -10, x1: 70, z0: -60, z1: 60 }, data: { buildings: [], roads, rail: { tracks: [] } } };
  const entries = scanEntriesForTile(tile, handMadeView(roads), []);
  const findings = entries.flatMap((entry) => entry.check()).filter(Boolean);
  const lamp = findings.find((f) => f.kind === 'lamp');
  assert.ok(lamp, JSON.stringify(findings));
  assert.ok(Math.abs(lamp.value - 9.3) < 1e-9, lamp.value);
});

// #2870: a tile with the city's own lamps (`lamps`, #1903) draws those, not the procedural grid: the scan judges what stands there.
const streetWithLamps = (lamps) => {
  const roads = [{ id: 105, cls: 'residential', w: 7, pts: [[0, 0], [60, 0]] }, { id: 106, cls: 'residential', w: 20, pts: [[0, 12], [60, 12]] }];
  return { roads, tile: { id: 'x', box: { x0: -10, x1: 70, z0: -60, z1: 60 }, data: { buildings: [], roads, rail: { tracks: [] }, lamps } } };
};
const lampFindingsOf = ({ roads, tile }) => scanEntriesForTile(tile, handMadeView(roads), []).flatMap((entry) => entry.check())
  .filter((finding) => finding?.kind === 'lamp');

test('scanEntries_lampsStage_cityLampsBesideTheStreet_reportsNoLampOfTheProceduralGrid', () => {
  const beside = streetWithLamps([[20, -4, 0, 0, 0]]);
  const entries = scanEntriesForTile(beside.tile, handMadeView(beside.roads), []);
  assert.deepEqual(lampFindingsOf(beside), []);
  assert.equal(entries.filter((entry) => entry.x === 20 && entry.z === -4).length, 1, 'the city lamp is judged');
  const grid = lampSpots(lampRoads(beside.roads, { pieceFor: () => null, areaFor: () => null }), LAMP_SPACING, () => beside.roads);
  assert.ok(grid.length > 0, 'the procedural grid would have lamps here');
  for (const spot of grid) assert.ok(!entries.some((entry) => entry.x === spot.x && entry.z === spot.z), 'none of them is judged');
});

test('scanEntries_lampsStage_cityLampOnTheCarriageway_isReported', () => {
  const findings = lampFindingsOf(streetWithLamps([[20, 1, 0, 0, 0]]));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].id, 'lamp:20.0,1.0');
});

test('scanEntries_lampsStage_lampOnASpanWire_isSilentButItsMastOnTheCarriagewayIsNot', () => {
  // the lamp hangs over the street on purpose; the wire's far end is held by a facade (h 1), the near one by a mast (h 0)
  const wire = (e0) => streetWithLamps([[20, 0, 1, 0, 4.5, 0, e0, 0, 30, 1]]);
  assert.deepEqual(lampFindingsOf(wire(-5)), [], 'the mast stands beside the street');
  const findings = lampFindingsOf(wire(-1));
  assert.deepEqual(findings.map((finding) => finding.id), ['lamp:20.0,-1.0'], 'the mast, not the lamp');
});

// #2870: a way below ground is no carriageway up here (the Stadthausanlage's lamps stand on the lawn over one), its open ramp is (Giesshübelstrasse).
const lampOverASunkenRoad = (cuttings) => {
  const roads = [{ id: 107, cls: 'pedestrian', w: 7, layer: -1, pts: [[0, 0], [60, 0]] }];
  const tile = { id: 'x', box: { x0: -10, x1: 70, z0: -60, z1: 60 }, data: { buildings: [], roads, rail: { tracks: [] }, lamps: [[20, 1, 0, 0, 0]] } };
  return scanEntriesForTile(tile, { ...handMadeView(roads), cuttings }, []).flatMap((entry) => entry.check()).filter((finding) => finding?.kind === 'lamp');
};

test('scanEntries_lampsStage_lampOnTheGroundOverASunkenWay_isSilent', () => {
  assert.deepEqual(lampOverASunkenRoad(createCuttingIndex([])), []);
});

test('scanEntries_lampsStage_lampOnAnOpenRamp_isReported', () => {
  const findings = lampOverASunkenRoad({ ...createCuttingIndex([]), floorAt: () => -3 });
  assert.deepEqual(findings.map((finding) => finding.id), ['lamp:20.0,1.0']);
});

// #2057 acceptance: every fixture tile's placed lamps -- the same lampSpots the scan and the roads stage run, with
// the view's roadsNear as blockers -- stand clear of every drivable road around them, across tile edges too. One
// finding remains, by design (A3): the Sihlstrasse deck lamp over the service road below its deck. pickLampLights
// still picks its 16 nearest (A4), and the spot count stays sane.
test('lampSpots_fixtureTiles_withRoadsNearBlockers_leaveOnlyTheDeckLamp', () => {
  const tiled = tiledWorld(ALL_FIXTURE_IDS);
  const allSpots = [];
  const findings = [];
  for (const id of ALL_FIXTURE_IDS) {
    const tile = tiled.tile(id);
    const spots = lampSpots(lampRoads(tile.data.roads, tiled.bridges), LAMP_SPACING, (x, z) => tiled.roadsNear(x, z, 12));
    allSpots.push(...spots);
    for (const spot of spots) {
      const finding = checkLamp(spot, tiled.roadsNear(spot.x, spot.z, 12));
      if (finding) findings.push(finding);
    }
  }
  assert.ok(allSpots.length > 2500, `${allSpots.length} spots`);
  assert.equal(findings.length, 1, JSON.stringify(findings));
  assert.match(findings[0].id, /^lamp:-683\.[0-9],-86\.[0-9]$/, 'the Sihlstrasse deck lamp over the service road');
  assert.equal(pickLampLights(allSpots, 0, 0).length, 16);
});

// #2057: the drop asks roadsNear once per spot, so it must stay cheap enough for a build step (the roads stage runs it
// inside one step): on the busiest fixture tile, best of 15 warm runs (one wall-clock sample flakes on a loaded host), well
// under the 25 ms a build step may take: 2 ms on an idle host, ~5 ms measured at load average 70.
test('lampSpots_busiestFixtureTile_runsUnder10ms', () => {
  const tiled = tiledWorld(ALL_FIXTURE_IDS);
  const spotsOf = (tile) => lampSpots(lampRoads(tile.data.roads, tiled.bridges), LAMP_SPACING, (x, z) => tiled.roadsNear(x, z, 12));
  let busiest = null;
  for (const id of ALL_FIXTURE_IDS) {
    const tile = tiled.tile(id);
    const count = spotsOf(tile).length;   // the warm-up, one per tile
    if (!busiest || count > busiest.count) busiest = { tile, count };
  }
  let ms = Infinity;
  for (let run = 0; run < 15; run++) {
    const t0 = performance.now();
    spotsOf(busiest.tile);
    ms = Math.min(ms, performance.now() - t0);
  }
  assert.ok(ms < 10, `busiest tile ${busiest.tile.id}: ${busiest.count} spots took ${ms.toFixed(2)} ms`);
  console.log(`lampSpots on ${busiest.tile.id} (${busiest.count} spots): ${ms.toFixed(2)} ms`);
});

test('scanEntries_lampsStage_tileWithOnlyABridgeRoad_givesNoLampFinding', () => {
  const bridgeRoad = { id: 103, cls: 'residential', w: 7, pts: [[0, 0], [60, 0]], bridge: true };
  const roads = [bridgeRoad];
  const tile = { box: { x0: -10, x1: 70, z0: -60, z1: 60 }, data: { buildings: [], roads, rail: { tracks: [] } } };
  const entries = scanEntriesForTile(tile, handMadeView(roads), []);
  const lampFindings = entries.flatMap((entry) => entry.check()).filter(Boolean).filter((f) => f.kind === 'lamp');
  assert.deepEqual(lampFindings, []);
});

// #1941: piers drawn tilted or as a wide slab (#1791 / PR#1916, the Hardbrücke) -- a pier straight from addColumn's own corners.
const pierColumn = ({ x = 0, z = 0, top = 6, bottom = 0, side = 1.4 }) => {
  const half = side / 2;
  const corners = [[x - half, z - half], [x + half, z - half], [x + half, z + half], [x - half, z + half]];
  return { pieceId: 1, top: corners.map(([cx, cz]) => [cx, top, cz]), bottom: corners.map(([cx, cz]) => [cx, bottom, cz]) };
};

test('checkPier_uprightColumn_isClean', () => {
  assert.equal(checkPier(pierColumn({})), null);
});

test('checkPier_topShiftedOverTheBottom_isTilted', () => {
  const pier = pierColumn({});
  pier.top = pier.top.map(([x, y, z]) => [x + 0.6, y, z]);
  const finding = checkPier(pier);
  assert.ok(finding && Math.abs(finding.value - 0.6) < 1e-9, JSON.stringify(finding));
  assert.equal(finding.kind, 'pierTilt');
  assert.equal(finding.id, 'pier:0,0');
  assert.match(finding.text, /schief/);
});

test('checkPier_wideSlabLikeThePreFixWall_isFlaggedEvenUpright', () => {
  // #1791: the pre-fix pier was one 1.2 x 9 m wall across the deck, not square columns -- no tilt, but far from a column
  const top = [[-0.6, 6, -4.5], [0.6, 6, -4.5], [0.6, 6, 4.5], [-0.6, 6, 4.5]];
  const bottom = top.map(([x, , z]) => [x, 0, z]);
  const finding = checkPier({ pieceId: 1, top, bottom });
  assert.ok(finding && finding.value > 8, JSON.stringify(finding));
  assert.equal(finding.kind, 'pierTilt');
});

test('checkPier_realQuaibrueckePiece_everyEmittedPierIsClean', () => {
  const piece = bridges.pieces.find((p) => p.road.id === 27361247);
  assert.ok(piece, 'the Quaibrücke piece is in the fixture');
  const { piers } = bridgeBuffers([piece], [], ground);
  assert.ok(piers.length > 0, 'the piece has emitted piers');
  assert.deepEqual(piers.map(checkPier).filter(Boolean), []);
});

test('thresholds_pier_namesTheIssue', () => {
  assert.equal(THRESHOLDS.pierTilt, 0.3);
  assert.equal(THRESHOLDS.pierSide, 2.5);
  assert.equal(KIND_LABELS.pierTilt, 'Pfeiler schief');
});

// #1941: water drawn over the HB track field (#1589 / PR#1886)
const ringAbove = (level) => [{ rings: [[[-10, -10], [10, -10], [10, 10], [-10, 10]]], level }];
const groundTrack = (over = {}) => ({
  index: 0, pts: [[0, 0], [5, 0]], ys: [5, 5], raised: [false, false], hidden: [false, false], ...over
});

test('checkWaterOverRail_waterLevelOverTheSeat_fires', () => {
  const finding = checkWaterOverRail(groundTrack(), ringAbove(6));
  assert.ok(finding && Math.abs(finding.value - 1) < 1e-9, JSON.stringify(finding));
  assert.equal(finding.kind, 'waterOverRail');
  assert.equal(finding.id, 'rail:0:0,0');
  assert.match(finding.text, /über dem Gleis/);
});

test('checkWaterOverRail_raisedSample_isSilent', () => {
  assert.equal(checkWaterOverRail(groundTrack({ raised: [true, true] }), ringAbove(6)), null);
});

test('checkWaterOverRail_hiddenSample_isSilent', () => {
  assert.equal(checkWaterOverRail(groundTrack({ hidden: [true, true] }), ringAbove(6)), null);
});

test('checkWaterOverRail_levelBelowTheSeat_isSilent', () => {
  assert.equal(checkWaterOverRail(groundTrack({ ys: [10, 10] }), ringAbove(6)), null);
});

test('checkWaterOverRail_trackOutsideEveryRing_isSilent', () => {
  assert.equal(checkWaterOverRail(groundTrack({ pts: [[100, 100], [105, 100]] }), ringAbove(6)), null);
});

test('checkWaterOverRail_everyGroundTrackInTheFixture_isClean', () => {
  // #1886: the whole HB track field was once under the Limmat's level
  const tiled = tiledWorld(ALL_FIXTURE_IDS);
  const found = [];
  for (const id of ALL_FIXTURE_IDS) {
    for (const track of (tiled.tile(id).data.rail?.tracks ?? []).filter((t) => t.kind === 'ground')) {
      const finding = checkWaterOverRail(track, tiled.water);
      if (finding) found.push(finding);
    }
  }
  assert.deepEqual(found, []);
});

test('checkWaterOverRail_handMadeRingOverARealTrack_fires', () => {
  const tiled = tiledWorld(ALL_FIXTURE_IDS);
  let hit = null;
  for (const id of ALL_FIXTURE_IDS) {
    for (const track of (tiled.tile(id).data.rail?.tracks ?? []).filter((t) => t.kind === 'ground')) {
      const i = track.raised.findIndex((raised, k) => !raised && !track.hidden[k]);
      if (i !== -1) { hit = { track, i }; break; }
    }
    if (hit) break;
  }
  assert.ok(hit, 'a ground track with an unraised, unhidden sample exists in the fixture');
  const [x, z] = hit.track.pts[hit.i];
  const ring = [[x - 10, z - 10], [x + 10, z - 10], [x + 10, z + 10], [x - 10, z + 10]];
  const level = hit.track.ys[hit.i] + 1;
  const finding = checkWaterOverRail(hit.track, [...tiled.water, { rings: [ring], level }]);
  assert.ok(finding && Math.abs(finding.value - 1) < 1e-6, JSON.stringify(finding));
});

test('thresholds_waterOverRail_namesTheIssue', () => {
  assert.equal(THRESHOLDS.waterOverRail, 0.05);
  assert.equal(KIND_LABELS.waterOverRail, 'Wasser über Gleis');
});

// #2503: the drawn ground over a track (raw 4 m heights climbing beside it, at tunnel mouths and on hillsides)
const longTrack = (over = {}) => {
  const pts = Array.from({ length: 6 }, (_, i) => [i * 2, 0]);
  return { index: 3, pts, ys: pts.map(() => 5), raised: pts.map(() => false), hidden: pts.map(() => false), ...over };
};
const flags = (...on) => Array.from({ length: 6 }, (_, i) => on.includes(i));

test('checkTerrainOverRail_groundOverTheCentreLine_fires', () => {
  const finding = checkTerrainOverRail(longTrack(), (x) => (x >= 4 ? 5.4 + x / 100 : 5));
  assert.equal(finding.kind, 'terrainOverRail');
  assert.equal(finding.id, 'rail:3:0,0');
  assert.deepEqual([finding.x, finding.z], [10, 0], 'at the worst sample');
  assert.ok(Math.abs(finding.value - 0.5) < 1e-9, JSON.stringify(finding));
  assert.match(finding.text, /Gelände 0\.5 m über dem Gleis/);
});

test('checkTerrainOverRail_bankAtTheSleeperEnd_firesOverHalfAMetre', () => {
  const bank = (rise) => (x, z) => (z > 1 ? 5 + rise : 5);
  assert.ok(Math.abs(checkTerrainOverRail(longTrack(), bank(0.6)).value - 0.6) < 1e-9);
  assert.equal(checkTerrainOverRail(longTrack(), bank(0.45)), null);
});

test('checkTerrainOverRail_oneSampleAlone_isSilent', () => {
  assert.equal(checkTerrainOverRail(longTrack(), (x) => (x === 4 ? 7 : 5)), null);
});

test('checkTerrainOverRail_raisedHiddenOrUnloadedSamples_areSkipped', () => {
  const over = () => 7;
  assert.equal(checkTerrainOverRail(longTrack({ raised: flags(0, 1, 2, 3, 4, 5) }), over), null);
  assert.equal(checkTerrainOverRail(longTrack({ hidden: flags(0, 1, 2, 3, 4, 5) }), over), null);
  assert.equal(checkTerrainOverRail(longTrack({ raised: flags(1, 3), hidden: flags(5) }), over), null, 'no two in a row are left');
  assert.equal(checkTerrainOverRail(longTrack(), () => null), null, 'no fine ground loaded');
});

test('thresholds_terrainOverRail_namesTheIssue', () => {
  assert.equal(THRESHOLDS.terrainOverRail, 0.3);
  assert.equal(THRESHOLDS.terrainOverSleeper, 0.5);
  assert.equal(KIND_LABELS.terrainOverRail, 'Gelände über Gleis');
});

test('scanEntriesForTile_buriedTrack_isReported', () => {
  const tile = { box: { x0: -10, x1: 20, z0: -10, z1: 10 }, data: { buildings: [], roads: [], rail: { tracks: [{ kind: 'ground', ...longTrack() }] } } };
  const view = { ...handMadeView([]), heightAt: () => 6, detailAt: () => 6 };
  const kinds = scanEntriesForTile(tile, view, []).flatMap((entry) => entry.check()).filter(Boolean).map((finding) => finding.kind);
  assert.deepEqual(kinds, ['terrainOverRail']);
});

// #1941: water triangles outside their own ring (#1940, blue slivers on dry ground near the Ulmbergtunnel)
test('triangleCentroidsOutside_handMadeTriangleList_findsOnlyTheOneOutside', () => {
  const ring = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
  // positions: 0,1,2 make a triangle inside the ring; 3,4,5 make one near (50, 48.3), well outside it
  const positions = [-5, 0, -5, 5, 0, -5, 0, 0, 5, 45, 0, 45, 55, 0, 45, 50, 0, 55];
  const indices = [0, 1, 2, 3, 4, 5];
  const outside = triangleCentroidsOutside(ring, positions, indices);
  assert.equal(outside.length, 1);
  assert.ok(Math.abs(outside[0][0] - 50) < 1e-9 && Math.abs(outside[0][1] - 145 / 3) < 1e-9, JSON.stringify(outside));
});

// A fan triangulation (as other node tests fake three's earcut, tests/poc-zuerich-tile-mesh.test.mjs) is a correct triangulation
// of a convex ring, which is all checkWaterTriangles_convexRing_isClean needs.
class FakeVector2 { constructor(x, y) { this.x = x; this.y = y; } }
const fanLib = { THREE: { Vector2: FakeVector2, ShapeUtils: { triangulateShape: (contour) => contour.slice(2).map((_, k) => [0, k + 1, k + 2]) } } };

test('checkWaterTriangles_convexRing_isClean', () => {
  const body = { rings: [[[-10, -10], [10, -10], [10, 10], [-10, 10]]], level: 6 };
  assert.equal(checkWaterTriangles(body, fanLib), null);
});

test('checkWaterTriangles_concaveRing_fanFakeCutsOutsideTheNotch_isCaught', () => {
  // a "C" shape (a square with a notch cut from the top middle, legs at x<3 and x>7): fanned from vertex 0 the same way the
  // other node tests fake three's earcut, one triangle spans straight across the notch and its centroid lands outside it
  const notched = [[0, 0], [10, 0], [10, 10], [7, 10], [7, 3], [3, 3], [3, 10], [0, 10]];
  const finding = checkWaterTriangles({ rings: [notched], level: 6 }, fanLib);
  assert.ok(finding, 'the fan triangulation reaching into the notch is caught');
  assert.equal(finding.kind, 'waterSliver');
  assert.match(finding.text, /ausserhalb des Ufers/);
});

// #1941: landmark models floating over the drawn ground or sitting in it, after a re-tile (PR#1938, the Rathaus)
const GROUND = { min: 400, max: 420 };
const bounds = (footY, topY) => ({ min: [0, footY, 0], max: [1, topY, 1] });

test('checkLandmark_normalChurch_footUnderGround_topWellOverTheWalls_isClean', () => {
  assert.deepEqual(checkLandmark({ id: 1, bounds: bounds(GROUND.min - 3, GROUND.max + 25), ground: GROUND, inWater: false }), []);
});

test('checkLandmark_footOverGround_floats', () => {
  const found = checkLandmark({ id: 1, bounds: bounds(GROUND.min + 2, GROUND.max + 25), ground: GROUND, inWater: false });
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'landmarkFloat');
  assert.ok(Math.abs(found[0].value - 2) < 1e-9, JSON.stringify(found));
  assert.equal(found[0].id, 'landmark:1');
  assert.match(found[0].text, /über dem Gelände/);
});

test('checkLandmark_topOnlyTenMetresOverTheWalls_isBuried', () => {
  const found = checkLandmark({ id: 1, bounds: bounds(GROUND.min - 3, GROUND.max + 10), ground: GROUND, inWater: false });
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'landmarkBuried');
  assert.ok(Math.abs(found[0].value - 5) < 1e-9, JSON.stringify(found));
  assert.match(found[0].text, /im Gelände/);
});

test('checkLandmark_rathaus_inWater_footUnderTheSurface_isClean', () => {
  // the quay: ground.min lies between the foot and the water surface -- a legitimate case, not a defect
  const found = checkLandmark({ id: 2, bounds: bounds(GROUND.min - 2.8, GROUND.max + 25), ground: GROUND, inWater: true });
  assert.deepEqual(found, []);
});

test('checkLandmark_rathausCase_notInWater_isBuried', () => {
  // the same deep foot, without the water exception: now a defect
  const found = checkLandmark({ id: 2, bounds: bounds(GROUND.min - 25, GROUND.max + 25), ground: GROUND, inWater: false });
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'landmarkBuried');
  assert.ok(Math.abs(found[0].value - 5) < 1e-9, JSON.stringify(found));
});

test('thresholds_landmark_namesTheIssue', () => {
  assert.equal(THRESHOLDS.landmarkFloat, 0.5);
  assert.equal(THRESHOLDS.landmarkBuried, 15);
  assert.equal(KIND_LABELS.landmarkFloat, 'Landmark schwebt');
  assert.equal(KIND_LABELS.landmarkBuried, 'Landmark im Gelände');
});

// #1870: a lamp post (zuerich-geom.js lampSpots) standing on a road's drawn ribbon -- not only the road it was placed for.
const straightRoad = (over = {}) => ({ id: 1, cls: 'residential', w: 7, pts: [[0, 0], [100, 0]], ...over });

test('checkLamp_ownOffset_justOutsideA7mRoad_isClean', () => {
  // lampSpots' own offset for this road: (7 || 5) / 2 + 1.2 = 4.7 m, just outside the drawn half-width of 3.5 m
  assert.equal(checkLamp({ x: 50, z: 4.7 }, [straightRoad()]), null);
});

test('checkLamp_sameLamp_aSecondRoadCrossesThere_isFlagged', () => {
  const crossing = { id: 2, cls: 'secondary', w: 8, pts: [[50, -50], [50, 50]] };
  const finding = checkLamp({ x: 50, z: 4.7 }, [straightRoad(), crossing]);
  assert.ok(finding, 'the crossing road catches the lamp its own road missed');
  assert.equal(finding.kind, 'lamp');
  assert.ok(Math.abs(finding.value - 4) < 1e-9, finding.value);
  assert.match(finding.text, /auf der Fahrbahn/);
});

test('checkLamp_onAFootwayOnly_isClean', () => {
  const footway = { id: 3, cls: 'footway', w: 4, pts: [[0, 0], [100, 0]] };
  assert.equal(checkLamp({ x: 50, z: 0 }, [footway]), null);
});

test('checkLamp_pedestrianStreet_doesCount', () => {
  const pedestrian = { id: 4, cls: 'pedestrian', w: 6, pts: [[0, 0], [100, 0]] };
  const finding = checkLamp({ x: 50, z: 0 }, [pedestrian]);
  assert.ok(finding && Math.abs(finding.value - 3) < 1e-9, JSON.stringify(finding));
});

test('checkLamp_justInsideTheThreshold_isClean_justOverIsFlagged', () => {
  const road = straightRoad({ w: 6 });   // half-width 3 m
  assert.equal(checkLamp({ x: 50, z: 2.8 }, [road]), null);   // 0.2 m inside: at the threshold
  const finding = checkLamp({ x: 50, z: 2.5 }, [road]);       // 0.5 m inside
  assert.ok(finding && Math.abs(finding.value - 0.5) < 1e-9, JSON.stringify(finding));
});

test('checkLamp_roadWithNoWidth_usesFourMetres', () => {
  const road = straightRoad({ w: undefined });   // half-width 4 / 2 = 2 m
  const finding = checkLamp({ x: 50, z: 1.5 }, [road]);
  assert.ok(finding && Math.abs(finding.value - 0.5) < 1e-9, JSON.stringify(finding));
});

test('checkLamp_twoOverlappingRoads_theDeeperOneIsReported', () => {
  const shallow = { id: 5, cls: 'residential', w: 6, pts: [[0, 0], [100, 0]] };     // half 3 m, 2 m away: depth 1 m
  const deep = { id: 6, cls: 'residential', w: 10, pts: [[0, 1], [100, 1]] };       // half 5 m, 1 m away: depth 4 m
  const finding = checkLamp({ x: 50, z: 2 }, [shallow, deep]);
  assert.ok(finding && Math.abs(finding.value - 4) < 1e-9, JSON.stringify(finding));
  assert.equal(finding.id, 'lamp:50.0,2.0');
});

test('checkLamp_bridgeRoad_isIgnored', () => {
  const bridge = { id: 7, cls: 'secondary', w: 8, pts: [[0, 0], [100, 0]], bridge: true };
  assert.equal(checkLamp({ x: 50, z: 0 }, [bridge]), null);
});

test('checkLamp_namedRoad_textNamesIt', () => {
  const road = straightRoad({ n: 'Teststrasse' });
  const finding = checkLamp({ x: 50, z: 0 }, [road]);
  assert.match(finding.text, /\(Teststrasse\)/);
});

test('checkLamp_noRoadsNear_isClean', () => {
  assert.equal(checkLamp({ x: 50, z: 0 }, []), null);
});

// #2057: lampSpots drops a spot whose foot stands on another road's ribbon (checkLamp's rule, lampDepth), keeping every
// other spot as it was. The own road runs from x=20 so its walk puts a spot exactly at (50, 4.7) -- where the crossing
// road's centre line runs -- and nowhere else does a spot of either road reach the other's ribbon.
const crossingRoads = () => {
  const own = straightRoad({ pts: [[20, 0], [110, 0]] });                       // spots at x = 20, 50, 80, 110
  const crossing = { id: 2, cls: 'secondary', w: 8, pts: [[50, -50], [50, 50]] };   // spots at (44.8, -50..40)
  return [own, crossing];
};
const spotKey = (spot) => `${spot.x.toFixed(3)},${spot.z.toFixed(3)}`;

test('lampSpots_crossingRoad_dropsOnlyTheSpotOnItsRibbon', () => {
  const [own, crossing] = crossingRoads();
  const unfiltered = [...lampSpots([own]), ...lampSpots([crossing])];   // one road alone: nothing to drop
  assert.ok(unfiltered.some((s) => spotKey(s) === '50.000,4.700'), 'the walk puts a spot at (50, 4.7)');
  const withNear = lampSpots([own, crossing], 30, () => [own, crossing]);
  assert.ok(!withNear.some((s) => spotKey(s) === '50.000,4.700'), 'the spot on the crossing road is not placed');
  assert.deepEqual(withNear.map(spotKey), unfiltered.filter((s) => spotKey(s) !== '50.000,4.700').map(spotKey),
    'every other spot is unchanged, in the same order');
  assert.deepEqual(lampSpots([own, crossing]).map(spotKey), withNear.map(spotKey),
    'without the third argument the roads passed are the blockers');
  assert.deepEqual(lampSpots([own, crossing], 30, () => []).map(spotKey), unfiltered.map(spotKey),
    'no roads near: every spot is kept');
});

test('lampSpots_aSingleRoad_isUnchanged', () => {
  // the default blockers are the roads passed: alone, a road's own spots never stand on its ribbon, so today's
  // behaviour is kept (the two-road case above drops; this one must not)
  const alone = lampSpots([straightRoad()]);
  assert.deepEqual(alone.map(spotKey), ['0.000,4.700', '30.000,4.700', '60.000,4.700', '90.000,4.700']);
  assert.deepEqual(lampSpots([straightRoad()], 30, () => []).map(spotKey), alone.map(spotKey), 'no blockers: no drop');
});

// #2057 A3: a lamp whose own road is a bridge stands on the deck, so a ground road running under it is no blocker.
test('lampSpots_bridgeDeckLamp_overAGroundRoadUnderIt_isKept', () => {
  const deck = { id: 103, cls: 'residential', w: 7, pts: [[0, 0], [60, 0]], bridge: true };
  const under = { id: 104, cls: 'secondary', w: 20, pts: [[0, 4], [60, 4]] };   // reaches 9.3 m deep under the deck spots
  const kept = lampSpots([deck, under], 30, () => [deck, under]);
  assert.deepEqual(kept.map(spotKey).sort(),
    ['0.000,15.200', '0.000,4.700', '30.000,15.200', '30.000,4.700', '60.000,15.200', '60.000,4.700'],
    'the deck lamps stand on the deck; the ground road keeps its own clear spots');
});

test('thresholds_lamp_namesTheIssue', () => {
  assert.equal(THRESHOLDS.lamp, 0.3);
  assert.equal(KIND_LABELS.lamp, 'Laterne auf der Strasse');
  assert.deepEqual(Object.keys(KIND_LABELS).slice(Object.keys(KIND_LABELS).indexOf('tunnelRoad'), Object.keys(KIND_LABELS).indexOf('tunnelRoad') + 2), ['tunnelRoad', 'lamp']);
});

test('checkLamp_fixtureSlice_afterTheDropOnlyTheSihlstrasseDeckLampRemains', () => {
  // #1870 measured 747 lamps on a road over this fixture; #2057 drops them at placement (lampSpots, lampDepth). One
  // remains, by design (A3): the Sihlstrasse deck lamp (source road 526016618, bridge: true) stands 2 m deep on the
  // service road below the deck -- a lamp on a deck is never dropped, and checkLamp still flags it. More of them in
  // the real world is a separate issue.
  const view = viewFromSlice(slice, terrain, bridges);
  const spots = lampSpots(lampRoads(slice.roads, bridges), LAMP_SPACING);
  const findings = spots.map((spot) => checkLamp(spot, view.roadsNear(spot.x, spot.z, 12))).filter(Boolean);
  assert.ok(spots.length > 2500, `${spots.length} spots`);
  assert.equal(findings.length, 1, JSON.stringify(findings));
  assert.match(findings[0].id, /^lamp:-683\.[0-9],-86\.[0-9]$/, 'the Sihlstrasse deck lamp over the service road');
  assert.equal(new Set(findings.map((f) => f.id)).size, findings.length, 'every lamp id is unique');
});

// ---- #2404: the cutting ends ----
// A road beside a trench: the wall line (5.5 m off the centre line, z > 0) stands on the trench floor (|z| <= 6), the
// bank on the +z side is 7 m where the trench runs (x in [from, to]) and flat ground beside it -- so one cutting, on
// side 1, whose ends are FREE (the road runs on past both, on flat ground). A tunnel stub from `stub` drops the
// samples past it, so the run's end-side end stops dead against it.
const CUT_ROAD = { id: 91, cls: 'residential', w: 8, pts: [[0, 0], [200, 0]] };
const stepTrench = (from, to) => (x, z) => (z <= 6 || x < from || x > to ? 0 : 7);
const STUB_TUNNEL = { at: (x) => (x >= 74 ? { floor: 0 } : null), portals: [] };
const cuttingsOver = (heightAt, lists = {}) => buildCuttings({ roads: [CUT_ROAD], buildings: [], heightAt, ...lists });
const cutTrench = (lists = {}) => cuttingsOver(stepTrench(44, 74), lists).find((c) => c.side === 1);

test('checkCuttingEnd_plainFreeEnd_flagsTheStep', () => {
  // a plain free end: the bench steps out of the ground within one sample of the mouth (the smoothing leaves 4.2 m of
  // the 7 m bank on the first inner sample, 2.1 m per m) -- a finding, wherever the end is kept plain on purpose
  const cutting = cutTrench({ runInSkip: ['91:1:0'] });
  const finding = checkCuttingEnd(cutting, 0, stepTrench(44, 74));
  assert.ok(finding, 'the plain free end steps out of the ground');
  assert.equal(finding.kind, 'cuttingEnd');
  assert.ok(finding.value > 1 && finding.value < 3, `slope ${finding.value}`);
  assert.equal(finding.id, 'cuttingEnd:44.0,0.0');
  assert.match(finding.text, /Stufe/);
  assert.equal(THRESHOLDS.cuttingEnd, 1.0);
});

test('checkCuttingEnd_fadedFreeEnd_isNull', () => {
  // a free end faded over CUTTING.runIn (a 70 m run): no step over 1:1 -- null. (#2621 Task 6 shortens the fade of
  // a short two-free-ended cutting to a quarter of its length, so one this short steps within #2404's measure by
  // design; this case holds to the rule a full-length fade must keep: no step.)
  const cutting = cuttingsOver(stepTrench(34, 104)).find((c) => c.side === 1);
  assert.equal(checkCuttingEnd(cutting, 0, stepTrench(34, 104)), null, 'a faded free end does not step');
  assert.equal(checkCuttingEnd(cutting, 1, stepTrench(34, 104)), null, 'nor the other one');
});

test('checkCuttingEnd_deadEnd_isNull', () => {
  // a tunnel stub past the end: the end stops dead against it (the bake keeps its samples plain), the check skips it
  const cutting = cutTrench({ tunnels: STUB_TUNNEL });
  assert.equal(checkCuttingEnd(cutting, 1, stepTrench(44, 74)), null, 'a dead end meets something by design');
});

test('checkCuttingEnd_handMadeCuttingWithoutFreeFlags_fallsBackToTheGroundTest', () => {
  // a cutting without the baked free flags (an older bake, a hand-made index): the end top standing on the ground
  // reads as free (the bake sets the end top to the ground), one that stands over it does not
  const free = { id: '1:1:0', road: 1, hw: 4, side: 1, pts: [[0, 0, 0, 0], [2, 0, 0, 7], [4, 0, 0, 7], [6, 0, 0, 0]] };
  assert.ok(checkCuttingEnd(free, 0, () => 0), 'the end top on the ground reads as free');
  const standing = { ...free, pts: [[0, 0, 0, 4], [2, 0, 0, 7], [4, 0, 0, 7], [6, 0, 0, 4]] };
  assert.equal(checkCuttingEnd(standing, 0, () => 3), null, 'the end top standing over the ground is no free end');
});

test('kindLabels_cuttingEnd_isFollowedByTheWallKinds', () => {
  assert.equal(KIND_LABELS.cuttingEnd, 'Einschnitt endet mit Stufe');
  // #2621: the five wall kinds follow cuttingEnd, wallEndJump last; #1877: the crossfall kind after them; #2746: the two uneven-road kinds last
  const kinds = Object.keys(KIND_LABELS);
  assert.deepEqual(kinds.slice(kinds.indexOf('cuttingEnd')),
    ['cuttingEnd', 'wallMissing', 'terrainOverRoad', 'wallFree', 'wallGap', 'wallEndJump', 'roadCrossfall', 'roadEdge', 'roadBump']);
  assert.deepEqual(kinds.slice(kinds.indexOf('tunnelRoad'), kinds.indexOf('tunnelRoad') + 2), ['tunnelRoad', 'lamp']);
  assert.equal(THRESHOLDS.wallMissing, 3);
  assert.equal(THRESHOLDS.terrainOverRoad, 0.5);
  assert.equal(THRESHOLDS.wallFree, 6);
  assert.equal(THRESHOLDS.wallGap, 1.5);
  assert.equal(THRESHOLDS.wallEndJump, 2);
  assert.equal(KIND_LABELS.wallMissing, 'Stützmauer fehlt');
  assert.equal(KIND_LABELS.terrainOverRoad, 'Gelände über Fahrbahn');
  assert.equal(KIND_LABELS.wallFree, 'Mauer steht frei');
  assert.equal(KIND_LABELS.wallGap, 'Mauer hat Lücke');
  assert.equal(KIND_LABELS.wallEndJump, 'Mauerende springt');
});

test('scanEntriesSteps_cuttingsStage_yieldsTwoEntriesPerCutting', () => {
  const cuttings = cuttingsOver(stepTrench(44, 74));
  const view = { ...handMadeView([]), cuttings: createCuttingIndex(cuttings) };
  const tile = { box: { x0: 30, x1: 70, z0: -30, z1: 30 }, data: { buildings: [], roads: [], rail: { tracks: [] } } };
  const steps = scanEntriesSteps(tile, view, [], () => 'procedural', 5);
  const log = [];
  let step = steps.next();
  while (!step.done) {
    log.push(step.value);
    step = steps.next();
  }
  const entries = step.value;
  assert.ok(log.some(({ stage }) => stage === 'cuttings'), `stages: ${JSON.stringify(log.map((l) => l.stage))}`);
  const ends = entries.filter((e) => Math.abs(e.z) < 1e-6 && (Math.abs(e.x - 44) < 1e-6 || Math.abs(e.x - 74) < 1e-6));
  assert.equal(ends.length, 2, `the two ends of the cutting, at ${JSON.stringify(ends.map((e) => [e.x, e.z]))}`);
  for (const end of ends) assert.equal(end.check().length, 1, 'each end entry carries one check');
  assert.ok(ends.every((e) => e.check().every((f) => !f || f.kind === 'cuttingEnd')), 'the check is checkCuttingEnd');
  // #2621: a spike entry per cutting at its peak; no dead end here (both ends free), so no jump fires, and the two
  // ends are 30 m apart, so no pair fires either
  const cutting = cuttings.find((c) => c.side === 1);
  const peak = cutting.pts.reduce((best, pt) => (pt[3] - pt[2] > best[3] - best[2] ? pt : best));
  assert.equal(entries.filter((e) => Math.hypot(e.x - peak[0], e.z - peak[1]) < 0.2).length, 1,
    'one wallFree entry for the one cutting');
  assert.equal(entries.filter((e) => e.check().some((f) => f && f.kind === 'wallEndJump')).length, 0, 'no jump fires');
  assert.equal(entries.filter((e) => e.check().some((f) => f && f.kind === 'wallGap')).length, 0, 'no pair fires');
  // a view without cuttings (viewFromSlice of a slice without them) yields no cuttings entries
  const none = scanEntriesForTile(tile, handMadeView([]), []);
  assert.ok(none.every((e) => Math.abs(e.z) > 1e-6 || (Math.abs(e.x - 44) > 1e-6 && Math.abs(e.x - 74) > 1e-6)));
});

test('scanEntriesSteps_cuttingsStage_yieldsAWallEntryPerKindOfArtefact', () => {
  // the fixture's three cuttings: a spike entry per cutting (at its peak), a cuttingEnd entry per end, a jump entry
  // per DEAD end (the stub is dead at both ends, the wall north of the way change at its south end), and one pair
  // entry for the notch between the two near ends, homed between their wall feet
  const view = { ...handMadeView([]), cuttings: createCuttingIndex(BEFORE.cuttings) };
  const tile = { box: { x0: 100, x1: 160, z0: -720, z1: -540 }, data: { buildings: [], roads: [], rail: { tracks: [] } } };
  const entries = scanEntriesForTile(tile, view, []);
  assert.equal(entries.length, 13, JSON.stringify(entries.map((e) => [e.x, e.z])));
  const near = (x, z) => entries.filter((e) => Math.hypot(e.x - x, e.z - z) < 0.2);
  for (const cutting of BEFORE.cuttings) {
    const peak = cutting.pts.reduce((best, pt) => (pt[3] - pt[2] > best[3] - best[2] ? pt : best));
    assert.equal(near(peak[0], peak[1]).length, 1, `the spike entry for ${cutting.id} at (${peak[0]}, ${peak[1]})`);
    for (const end of [0, 1]) {
      const [x, z] = end === 0 ? cutting.pts[0] : cutting.pts[cutting.pts.length - 1];
      assert.equal(near(x, z).length, cutting.free[end] === false ? 2 : 1,
        `${cutting.id}/${end}: the end and ${cutting.free[end] === false ? 'its jump' : 'no jump'} at (${x}, ${z})`);
    }
  }
  // the notch: one pair entry between the stub's north foot and the next cutting's south foot, and it fires
  const gaps = entries.filter((e) => e.check().some((f) => f && f.kind === 'wallGap'));
  assert.equal(gaps.length, 1, JSON.stringify(gaps.map((e) => [e.x, e.z])));
  assert.ok(Math.hypot(gaps[0].x - 128.1, gaps[0].z + 607) < 2, `the pair entry at (${gaps[0].x}, ${gaps[0].z})`);
  const fired = gaps[0].check().find((f) => f && f.kind === 'wallGap');
  assert.ok(fired.value > 0.2 && fired.value < 1.5, `the notch fires: ${fired.value}`);
  // and a smaller tile keeps only what it homes: no spike entry for a cutting whose middle lies elsewhere
  const south = scanEntriesForTile({ ...tile, box: { x0: 100, x1: 160, z0: -640, z1: -540 } }, view, []);
  for (const cutting of BEFORE.cuttings) {
    const peak = cutting.pts.reduce((best, pt) => (pt[3] - pt[2] > best[3] - best[2] ? pt : best));
    const mid = cutting.pts[Math.floor((cutting.pts.length - 1) / 2)];
    const inSouth = mid[0] >= 100 && mid[0] < 160 && mid[1] >= -640 && mid[1] < -540;
    assert.equal(south.some((e) => Math.hypot(e.x - peak[0], e.z - peak[1]) < 0.5), inSouth,
      `${cutting.id}'s spike entry ${inSouth ? 'stays' : 'goes'} with its middle`);
  }
});

// ---- #2621: the Weinbergstrasse wall ----
// The bake as the issue found it: the three cuttings around the Weinbergstrasse corner at Central, kept as a fixture by
// tests/poc-zuerich-weinberg-cutting.test.mjs. The new patrol kinds fire on them (the real case); on the re-bake they
// stay quiet (the clean case is the same file's pin of the new data). The ground is the fixture terrain, as the page
// reads it (view.heightAt).
const BEFORE = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/weinberg-cuttings-before.json', import.meta.url), 'utf8'));
const before = (id) => BEFORE.cuttings.find((cutting) => cutting.id === id);

test('checkWallFree_seilergrabenTriangle_flagsTheSpike', () => {
  // Seilergraben (576802235:1:0): 22 m of real bank, both ends free, so the fade of #2404 drew it as a free-standing
  // triangle -- 9.8 m at the peak, 2 m of plateau around it (#2621 cause C)
  const finding = checkWallFree(before('576802235:1:0'));
  assert.ok(finding, 'the triangle stands free');
  assert.equal(finding.kind, 'wallFree');
  assert.ok(finding.value >= 9 && finding.value <= 10, `peak ${finding.value}`);
  assert.match(finding.id, /^wallFree:[\d.-]+,[\d.-]+$/);
  assert.match(finding.text, /steht frei/);
  assert.equal(finding.id, `wallFree:${finding.x.toFixed(1)},${finding.z.toFixed(1)}`);
});

// #2635: the trapezoid the quarter fade drew (peak 10.5 m over 22 m, both ends free) passes the plateau rule but stands as an arch
const SEILERGRABEN_NOW = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/seilergraben-cutting-before.json', import.meta.url), 'utf8'));

test('checkWallFree_seilergrabenTrapezoid_flagsTheRatio', () => {
  const finding = checkWallFree(SEILERGRABEN_NOW.cuttings[0]);
  assert.ok(finding, 'the arch stands free');
  assert.equal(finding.kind, 'wallFree');
  assert.match(finding.text, /beide Enden frei/);
});

test('checkWallFree_newBake_hasNoTallFreeEnded', () => {
  const baked = JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/cuttings.json', import.meta.url), 'utf8'));
  const flagged = baked.cuttings.filter((cutting) => checkWallFree(cutting)?.text.includes('beide Enden frei'));
  assert.deepEqual(flagged.map((cutting) => cutting.id), []);
});

test('checkWallFree_longPlateau_isNull', () => {
  // Weinbergstrasse north of the way change (560707572:1:0): 12 m at the peak over 100 m of wall -- a wall, not a spike
  assert.equal(checkWallFree(before('560707572:1:0')), null);
  // and the #2404 trench cutting: 30 m of bank between two free ends, faded in over 12 m each
  assert.equal(checkWallFree(cutTrench()), null);
});

test('checkWallGap_weinbergWayChange_flagsTheNotch', () => {
  // 4687956:1:0 ends and 560707572:1:0 starts 0.36 m apart at the OSM way change (z -607): both ends fall to the
  // ground there, so the 9.6 m wall opens a V hole (#2621 cause B2)
  const finding = checkWallGap(before('4687956:1:0'), 1, before('560707572:1:0'), 0);
  assert.ok(finding, 'the notch between the two ways');
  assert.equal(finding.kind, 'wallGap');
  assert.ok(finding.value > 0.2 && finding.value < THRESHOLDS.wallGap, `gap ${finding.value}`);
  assert.match(finding.id, /^wallGap:/);
  assert.match(finding.text, /Lücke/);
  // the other pairing of the same ends is the same notch
  assert.ok(checkWallGap(before('560707572:1:0'), 0, before('4687956:1:0'), 1));
});

// #2837: an underpass's ramp wall ends on the very end of the street cutting's wall that carries it on
test('checkWallGap_endsThatMeetAtFullHeight_isNull_butNotWhereOneFallsAway', () => {
  const wall = (id, from, step, endTop = 9) => ({ id, road: 1, hw: 3, side: Math.sign(step),
    pts: [0, 1, 2, 3].map((k) => [from + k * step, 0, 4, k === 0 ? endTop : 9]) });
  assert.equal(checkWallGap(wall('a', 0, 2), 0, wall('b', 0, -2), 0), null);
  assert.ok(checkWallGap(wall('a', 0, 2), 0, wall('b', -0.6, -2), 0), 'a gap of 0.6 m');
  assert.ok(checkWallGap(wall('a', 0, 2, 4), 0, wall('b', 0, -2, 4), 0), 'both fall to the floor: the V hole');
  assert.ok(checkWallGap(wall('a', 0, 2), 0, wall('b', 0, -2, 6), 0), 'one falls away');
});

test('checkWallGap_apartOrOne_isNull', () => {
  // one continuous cutting has its two ends 100 m apart; the Weinberg stub and the Seilergraben triangle 20 m
  assert.equal(checkWallGap(before('560707572:1:0'), 0, before('560707572:1:0'), 1), null);
  assert.equal(checkWallGap(before('4687956:1:0'), 0, before('576802235:1:0'), 1), null);
  // and the ends of a faded cutting carry no wall to speak of one sample in (#2404's fade, on the fixture terrain)
  const cutting = cutTrench();
  assert.equal(checkWallGap(cutting, 0, { ...cutting, id: 'other', pts: cutting.pts.map(([x, z, f, t]) => [x + 100, z, f, t]) }, 1), null);
});

test('checkWallEndJump_deadStub_flagsTheJump', () => {
  // the stub 4687956:1:0 starts dead at (122.95, -594.84) where the Hirschengraben tube dropped its samples: the top
  // jumps from the ground to 8.46 m within one 2 m step (#2621 cause A+B) -- 4.2 m per m, over the 2 m/m threshold
  assert.equal(THRESHOLDS.wallEndJump, 2);
  const finding = checkWallEndJump(before('4687956:1:0'), 0, ground);
  assert.ok(finding, 'the dead start jumps out of the ground');
  assert.equal(finding.kind, 'wallEndJump');
  assert.ok(finding.value > 2, `slope ${finding.value} m per m`);
  assert.match(finding.id, /^wallEndJump:12[23]\.[0-9],-59[45]\.[0-9]$/, 'the id sits at the dead start near (123, -594.8)');
  assert.match(finding.text, /springt/);
  // the same measure endRise takes, on the free end the stub's road runs on: the north end of the merged wall
  assert.equal(checkWallEndJump(before('560707572:1:0'), 1, ground), null, 'a free end is no dead end');
});

test('checkWallEndJump_sharedMeasure_endRise_isWhatCuttingEndMeasures', () => {
  // endRise is the loop checkCuttingEnd owns (#2404): the steepest rise of the top over the ground at the wall foot,
  // per metre, over the first 12 m in from the end. A free end that fades gives a slope under 1 m per m.
  const cutting = cuttingsOver(stepTrench(34, 104)).find((c) => c.side === 1);
  const worst = endRise(cutting, 0, ground);
  assert.ok(worst, 'the faded end measures a rise');
  assert.ok(worst.slope < THRESHOLDS.cuttingEnd, `slope ${worst.slope} m per m`);
  assert.equal(checkCuttingEnd(cutting, 0, ground), null, 'and checkCuttingEnd stays quiet on it');
  const plain = cutTrench({ runInSkip: ['91:1:0'] });
  assert.ok(endRise(plain, 0, ground).slope > THRESHOLDS.cuttingEnd, 'the plain end steps');
  assert.ok(checkCuttingEnd(plain, 0, ground), 'as before the extraction');
});

// ---- #2621 Task 3: the missing wall ----
// A drivable road that lies well below the ground beside it runs between retaining walls (#1989); where the
// generator dropped the samples (a tube it believed owned the ground, a house, a run short of minLength) the bank
// stands with nothing drawn on it. The kerb point (hw + kerb) sampled every RIBBON_STEP m along the centre line,
// against the road's own ground there, where no wall stands within 2 m and no tube owns the ground: a bank of
// THRESHOLDS.wallMissing over a run of CUTTING.minLength m is a missing Stützmauer.
const WALL_ROAD = { id: 92, cls: 'residential', w: 8, pts: [[0, 0], [120, 0]] };
const wallGround = (from, to) => (x, z) => (z <= 6 || x < from || x > to ? 0 : 7);
const wallOver = (from, to, lists = {}) =>
  buildCuttings({ roads: [WALL_ROAD], buildings: [], heightAt: wallGround(from, to), ...lists });

test('checkWallMissing_bankWithoutAWall_flagsTheStützmauer', () => {
  // a 60 m bank whose wall samples a house footprint drops (houseGap, #1989): the bank stands with nothing drawn
  const house = { ring: [[30, 5.5], [46, 5.5], [46, 20], [30, 20]] };
  const cuttings = wallOver(30, 90, { buildings: [house] });
  assert.ok(cuttings.length >= 1, 'the wall runs on past the house');
  const index = createCuttingIndex(cuttings);
  const finding = checkWallMissing(WALL_ROAD, { ground: wallGround(30, 90), cuttings: index });
  assert.ok(finding, 'the bank beside the house stands with no wall');
  assert.equal(finding.kind, 'wallMissing');
  assert.ok(finding.value >= 6.9, `bank ${finding.value}`);
  assert.match(finding.id, /^wallMissing:/);
  assert.match(finding.text, /Stützmauer fehlt/);
});

test('checkWallMissing_walledBank_isNull', () => {
  // the same bank with its wall drawn: the kerb samples all find a ring within 2 m
  const cuttings = wallOver(30, 90);
  assert.equal(checkWallMissing(WALL_ROAD, { ground: wallGround(30, 90), cuttings: createCuttingIndex(cuttings) }), null);
});

test('checkWallMissing_shortBank_isNull', () => {
  // an 8 m bank: the generator drops such a run on purpose (minLength, #1989), so it is no missing wall
  assert.deepEqual(wallOver(30, 38), []);
  assert.equal(checkWallMissing(WALL_ROAD, { ground: wallGround(30, 38), cuttings: createCuttingIndex([]) }), null);
});

test('thresholds_wallMissing_namesTheIssue', () => {
  assert.equal(THRESHOLDS.wallMissing, 3);
  assert.equal(THRESHOLDS.terrainOverRoad, 0.5);
});

// ---- #1877: the crossfall of a street ----
// The drawn ground's height difference between the two carriageway edges, over the road's width, every 2 m along a
// ground road the car drives: over THRESHOLDS.crossfall per m over a run of at least 6 m, the street hangs across and
// clips the body's corners (ten cells of #1877 before the road bed levelled them).
const CROSSFALL_ROAD = { id: 93, cls: 'residential', w: 5, pts: [[0, 0], [40, 0]] };

test('checkRoadCrossfall_hillsideStreet_reports', () => {
  assert.equal(THRESHOLDS.crossfall, 0.1);
  assert.equal(KIND_LABELS.roadCrossfall, 'Strasse hängt quer');
  const finding = checkRoadCrossfall(CROSSFALL_ROAD, (x, z) => 0.5 * z);
  assert.ok(finding, 'the street hangs across');
  assert.equal(finding.kind, 'roadCrossfall');
  assert.equal(finding.value, 0.5);
  assert.match(finding.id, /^roadCrossfall:93$/);
  assert.match(finding.text, /quer/);
  // the bridges and the undrivable ways the car does not drive are not measured
  assert.equal(checkRoadCrossfall({ ...CROSSFALL_ROAD, bridge: true }, (x, z) => 0.5 * z), null);
  assert.equal(checkRoadCrossfall({ ...CROSSFALL_ROAD, cls: 'footway' }, (x, z) => 0.5 * z), null);
});

test('checkRoadCrossfall_levelStreet_isNull', () => {
  assert.equal(checkRoadCrossfall(CROSSFALL_ROAD, () => 10), null);
  // and so is a street that only tilts gently (under the threshold per m)
  assert.equal(checkRoadCrossfall(CROSSFALL_ROAD, (x, z) => 0.05 * z), null);
});

test('checkRoadCrossfall_shortRun_isNull', () => {
  // a bank of 4 m in the middle of a level street: under the 6 m a run must reach, so no finding
  const bump = (x, z) => (x >= 3 && x <= 7 ? 0.5 : 0) * z;
  assert.equal(checkRoadCrossfall(CROSSFALL_ROAD, bump), null);
});

test('checkRoadCrossfall_scanEntries_measuresItPerRoad', () => {
  // the roads stage lists it beside the other per-road checks
  const view = { ...handMadeView([]), heightAt: (x, z) => 0.5 * z };
  const tile = { box: { x0: -10, x1: 50, z0: -10, z1: 10 }, data: { buildings: [], roads: [CROSSFALL_ROAD], rail: { tracks: [] } } };
  const entries = scanEntriesForTile(tile, view, []);
  const roadEntries = entries.filter((e) => Math.abs(e.x) < 40 && Math.abs(e.z) < 1e-6);
  assert.ok(roadEntries.length > 0, 'the road gives entries');
  const findings = roadEntries[0].check().filter(Boolean);
  assert.ok(findings.some((f) => f.kind === 'roadCrossfall'), JSON.stringify(findings.map((f) => f.kind)));
});

// #2746: the roads stage measures the drawn ribbon the tile record keeps (`tile.ribbon`, zuerich-tile-mesh.js): a road whose
// drawn ribbon stands over the ground beside it, and two ribbons drawn over one another, are findings of the two new kinds.
const UNEVEN_ROAD = { id: 7, cls: 'residential', w: 6, pts: [[0, 0], [40, 0]] };
const unevenTile = (lift, extraRoads = []) => {
  const roads = [UNEVEN_ROAD, ...extraRoads];
  const ribbon = { positions: [], indices: [], parts: [] };
  for (const road of roads) {
    const drawn = roadRibbon(road.pts, road.w, 2);
    const base = ribbon.positions.length / 3;
    for (let v = 0; v < drawn.positions.length; v += 3) ribbon.positions.push(drawn.positions[v], lift(drawn.positions[v], drawn.positions[v + 2], road.id), drawn.positions[v + 2]);
    for (const index of drawn.indices) ribbon.indices.push(base + index);
    ribbon.parts.push({ id: road.id, from: base, to: ribbon.positions.length / 3 });
  }
  return {
    id: '1_1', box: { x0: -10, x1: 60, z0: -30, z1: 30 }, data: { buildings: [], roads, rail: { tracks: [] } },
    ribbon: { positions: Float32Array.from(ribbon.positions), indices: Uint32Array.from(ribbon.indices), parts: ribbon.parts }
  };
};
const unevenView = (roads) => ({
  ...handMadeView(roads),
  tunnels: createTunnelIndex([]),
  cuttings: createCuttingIndex([]),
  bridges: { pieceFor: () => null, areaFor: () => null, pieces: [], surfaceAt: () => null },
  nearestRoad: (x, z) => ({ gap: roads.some((r) => !r.bridge && Math.abs(z - r.pts[0][1]) <= r.w / 2 && x >= r.pts[0][0] && x <= r.pts[r.pts.length - 1][0]) ? -1 : 1, bridge: false })
});
const unevenFindings = (tile, roads = tile.data.roads) => scanEntriesForTile(tile, unevenView(roads), [])
  .flatMap((entry) => entry.check()).filter(Boolean).filter((f) => f.kind === 'roadEdge' || f.kind === 'roadBump');

test('kindLabels_unevenKinds_followRoadCrossfall', () => {
  const kinds = Object.keys(KIND_LABELS);
  assert.deepEqual(kinds.slice(kinds.indexOf('roadCrossfall')), ['roadCrossfall', 'roadEdge', 'roadBump']);
  assert.equal(KIND_LABELS.roadEdge, 'Strassenrand passt nicht zum Boden');
  assert.equal(KIND_LABELS.roadBump, 'Buckel in der Fahrbahn');
});

test('scanEntries_roadsStage_ribbonDrawnOnTheGround_givesNoUnevenFinding', () => {
  assert.deepEqual(unevenFindings(unevenTile(() => 0.06)), []);
});

test('scanEntries_roadsStage_ribbonEndDrawnOverTheGround_givesARoadEdgeFinding', () => {
  const tile = unevenTile((x) => (x > 30 ? 0.06 + 0.2 * (x - 30) : 0.06));
  const found = unevenFindings(tile).filter((f) => f.kind === 'roadEdge');
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.ok(found[0].value > THRESHOLDS.roadEdge && found[0].x > 36, `${found[0].value} m at ${found[0].x}`);
  assert.match(found[0].text, /Strassenrand .* m über dem Boden daneben/);
});

test('scanEntries_roadsStage_ribbonWithACrest_givesARoadBumpFinding', () => {
  const tile = unevenTile((x) => 0.06 + Math.max(0, 3 - 0.6 * Math.abs(x - 20)));
  const found = unevenFindings(tile).filter((f) => f.kind === 'roadBump');
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.ok(Math.abs(found[0].x - 20) <= 3 && found[0].value > THRESHOLDS.roadBump, `${found[0].value} m at ${found[0].x}`);
});

test('scanEntries_roadsStage_twoRibbonsAtDifferentHeights_giveOneRoadBumpFinding', () => {
  const side = { id: 8, cls: 'residential', w: 6, pts: [[0, 0], [40, 0]] };   // the same strip drawn a second time, 1.4 m higher
  const found = unevenFindings(unevenTile((x, z, id) => (id === 8 ? 1.46 : 0.06), [side]), [UNEVEN_ROAD, side]).filter((f) => f.kind === 'roadBump');
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.match(found[0].text, /zwei Fahrbahnen .* m übereinander/);
});

test('scanEntries_roadsStage_noRibbonOnTheRecord_measuresNoUnevenKind', () => {
  const { ribbon, ...bare } = unevenTile(() => 5);
  assert.deepEqual(unevenFindings(bare), []);
});

test('scanEntries_roadsStage_aRoadIsMeasuredOnceNoMatterHowManyEntriesVisitIt', () => {
  const tile = unevenTile((x) => (x > 30 ? 0.06 + 0.2 * (x - 30) : 0.06));
  const entries = scanEntriesForTile(tile, unevenView(tile.data.roads), []).filter((entry) => Math.abs(entry.z) < 1e-6);
  const all = entries.flatMap((entry) => entry.check()).filter(Boolean).filter((f) => f.kind === 'roadEdge');
  assert.equal(all.length, 1);
});

// #2746: one finding per place -- an uneven-road finding is not added where an existing kind already reported the same spot
// (the road ribbon and what lies on it), nor beside another of its own kind (the neighbour tile's piece of the same road).
const spotFinding = (kind, x, z, id = `${kind}:${x},${z}`) => ({ kind, id, x, z, value: 1, text: kind });

test('createFindings_unevenKindNextToAnExistingKindOfTheSameSpot_isNotAddedTwice', () => {
  for (const old of ['road', 'terrainOverRoad', 'roadCrossfall', 'bridgeStep', 'tunnelRoad', 'cuttingEnd', 'wallEndJump', 'wallMissing']) {
    const findings = createFindings();
    assert.equal(findings.add(spotFinding(old, 100, 50)), true);
    assert.equal(findings.add(spotFinding('roadEdge', 106, 54)), false, `${old}: 7.2 m away is the same spot`);
    assert.equal(findings.add(spotFinding('roadBump', 100, 58)), false, `${old}: 8 m away is the same spot`);
    assert.equal(findings.size, 1);
    assert.equal(findings.counts.roadEdge, 0);
  }
});

test('createFindings_unevenKindFarFromEveryOtherFinding_isAdded', () => {
  const findings = createFindings();
  findings.add(spotFinding('road', 100, 50));
  assert.equal(findings.add(spotFinding('roadEdge', 112, 50)), true, '12 m away is another place');
  assert.equal(findings.add(spotFinding('roadBump', 100, 70)), true);
  assert.deepEqual([findings.counts.roadEdge, findings.counts.roadBump], [1, 1]);
});

test('createFindings_unevenKindNextToItsOwnKind_isOnePlace', () => {
  const findings = createFindings();
  assert.equal(findings.add(spotFinding('roadEdge', 0, 0)), true);
  assert.equal(findings.add(spotFinding('roadEdge', 5, 5)), false, 'the neighbour tile\'s piece of the same road');
  assert.equal(findings.add(spotFinding('roadEdge', 30, 0)), true);
});

test('createFindings_oldKindNextToAnUnevenFinding_isStillAdded', () => {
  const findings = createFindings();
  findings.add(spotFinding('roadEdge', 0, 0));
  assert.equal(findings.add(spotFinding('road', 3, 0)), true, 'the existing kinds keep their reports');
});

test('scanEntries_roadsStage_ribbonKeptAfterTheEntriesWereMade_isMeasuredWhenTheCarComes', () => {
  // the tile feed indexes a tile when it joins the world; its roads stage may run later -- the ribbon is read at check time
  const drawn = unevenTile((x) => (x > 30 ? 0.06 + 0.2 * (x - 30) : 0.06));
  const { ribbon, ...record } = drawn;
  const entries = scanEntriesForTile(record, unevenView(record.data.roads), []).filter((entry) => Math.abs(entry.z) < 1e-6);
  record.ribbon = ribbon;
  const found = entries.flatMap((entry) => entry.check()).filter(Boolean).filter((f) => f.kind === 'roadEdge');
  assert.equal(found.length, 1);
});
