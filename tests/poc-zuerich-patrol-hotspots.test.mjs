// #2795: the wrong alarms of the first patrol night. A road on the hill over a tunnel is no road drawn in the tunnel (tunnelRoad), a ribbon
// inside a road tube is meant to lie under the ground that stays over the tube (terrainOverRoad), and the car on an open cutting's floor is
// not in the ground (sunk, sinking). Each test pins the case the night reported and its counterpart that stays a finding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTunnelRoad, checkTerrainOverRoad, checkCarInGround, checkCarBody, carGroundOf, createFallWatch, portalPoints } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
import { readFileSync } from 'node:fs';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { createCuttingIndex } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';

// a rail tube 200 m long (rail keeps 8.5 m of ground over its floor, KEEP.rail); the floor lies 10 m under y 0
const RAIL = { id: 1, kind: 'rail', name: 'Normalspur', cls: 'rail', gallery: false, w: 8, pts: [[0, 0, -10], [200, 0, -10]], portals: [true, true] };
const rail = createTunnelIndex([RAIL]);
const railMouths = portalPoints([RAIL]);
const road = [[50, 0], [150, 0]];

test('checkTunnelRoad_hillStaysOverTheTube_silent', () => {
  // the night's 13 findings: 10.8 to 17.5 m of ground over a rail tube, the hill is not cut, the road lies on it
  assert.equal(checkTunnelRoad(road, rail, railMouths, () => 0), null);
});

test('checkTunnelRoad_hillCutAwayOverTheTube_reports', () => {
  // the 4 real ones (Sihlfeld, 5.5 to 7.1 m over the floor): the ground is dropped over the tube, the ribbon hangs over the open cut
  const finding = checkTunnelRoad(road, rail, railMouths, () => -4);
  assert.ok(finding, 'ground 6 m over a rail tube whose hill is cut away at 8.5 m is a finding');
  assert.equal(finding.kind, 'tunnelRoad');
});

test('checkTunnelRoad_withoutGround_asBefore', () => {
  assert.ok(checkTunnelRoad(road, rail, railMouths), 'no ground given: the tube alone decides, as before');
});

// the Bahnhofquai underpass: a road tube 7 m wide, its floor at 12 m, the ground 16.1 m: 4.1 m over the floor, over the 3.6 m the tube keeps
const UNDER = { id: 92, kind: 'road', name: 'Bahnhofquai', cls: '4m Strasse', gallery: false, w: 7, underpass: true, pts: [[0, 0, 12], [60, 0, 12]], portals: [true, true] };
const underpass = createTunnelIndex([UNDER]);
const streetInTube = { id: 7, cls: 'residential', w: 7, pts: [[10, 0], [50, 0]] };

test('checkTerrainOverRoad_ribbonInsideARoadTube_silent', () => {
  // the night's (-75, -539) and (-59, -586): the street's ribbon lies on the tube floor, the ground that stays over the tube is meant
  const finding = checkTerrainOverRoad(streetInTube, { drawnAt: () => 16.1, ribbonAt: () => 12, inTube: (x, z, y) => underpass.inTube(x, z, y) });
  assert.equal(finding, null);
});

test('checkTerrainOverRoad_ribbonOutsideAnyTube_reports', () => {
  const finding = checkTerrainOverRoad(streetInTube, { drawnAt: () => 16.1, ribbonAt: () => 12, inTube: () => false });
  assert.ok(finding, 'the same ground over a ribbon in no tube is a finding');
  assert.equal(finding.kind, 'terrainOverRoad');
});

test('checkTerrainOverRoad_withoutInTube_asBefore', () => {
  assert.ok(checkTerrainOverRoad(streetInTube, { drawnAt: () => 16.1, ribbonAt: () => 12 }));
});

// the Bahnhofquai's ramp as baked (data/underpasses.json): the grid there is the raised level behind the ramp's walls (16.19 m at the
// night's (-64, -504)), the ramp's floor the car drives on 14.26 m; the car 1.9 m under the grid is on the floor, not in a hill
const ramps = createCuttingIndex(JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/underpasses.json', import.meta.url), 'utf8')).cuttings);
const grid = () => 16.19;
const view = { cuttings: ramps, heightAt: grid };

test('carGroundOf_insideAnOpenRamp_isTheFloor', () => {
  assert.ok(Math.abs(carGroundOf(view)(-64, -504) - 14.26) < 0.05, 'the floor of the ramp');
  assert.equal(carGroundOf(view)(300, 300), 16.19, 'away from any ramp the grid');
  assert.equal(carGroundOf({ heightAt: grid })(-64, -504), 16.19, 'a view without cuttings: the grid');
});

test('checkCarInGround_onTheRampFloor_silent', () => {
  const car = { x: -64, z: -504, y: 14.3 };
  assert.ok(checkCarInGround(car, grid), 'against the raised grid the car reads as 1.9 m under it (the old measure)');
  assert.equal(checkCarInGround(car, carGroundOf(view)), null);
});

test('checkCarBody_onTheRampFloor_silent', () => {
  const car = { x: -64, z: -504, y: 14.3 + 0.06, th: 0.09 };
  assert.ok(checkCarBody(car, grid), 'against the raised grid a corner reads as 1.9 m under it');
  assert.equal(checkCarBody(car, carGroundOf(view)), null);
});

// #2868: at a cutting's edge a corner of the car reaches past the floor's corridor. The grid there holds the level behind the wall, but the
// ground is cut open: nothing is drawn that the car could sink into (Hofstrasse (1476, -274), Hauserstrasse (1819, -73)).
const beside = { cuttings: { floorAt: (x, z) => (Math.abs(z) <= 0.5 ? 14.26 : null) }, heightAt: grid };
const besideCar = { x: 0, z: 0, y: 14.26 + 0.06, th: 0 };

test('checkCarBody_cornerOverGroundThatIsCutOpen_silent', () => {
  assert.ok(checkCarBody(besideCar, carGroundOf(beside)), 'against the grid behind the wall the corner reads as 1.9 m in the ground');
  assert.equal(checkCarBody(besideCar, carGroundOf(beside, () => null)), null);
});

test('checkCarBody_cornerInGroundThatIsDrawn_stillReports', () => {
  const finding = checkCarBody(besideCar, carGroundOf(beside, () => 15));
  assert.ok(finding && Math.abs(finding.value - (15 - besideCar.y)) < 1e-9, JSON.stringify(finding));
});

test('carGroundOf_tileNotDrawnYet_isTheGrid', () => {
  assert.equal(carGroundOf(beside, () => undefined)(300, 300), 16.19);
});

test('checkCarInGround_underTheHillOutsideTheRamp_stillReports', () => {
  assert.ok(checkCarInGround({ x: 300, z: 300, y: 14.3 }, carGroundOf(view)), 'no ramp there: the car 1.9 m under the ground is in the hill');
});

test('createFallWatch_carPutOnLowerGroundByASnap_isNoFall', () => {
  const watch = createFallWatch();
  assert.equal(watch.sample({ x: 0, z: 0, y: 24.8, ground: 17 }), null);   // on a deck 7.8 m over the ground beside it
  watch.reset();
  assert.equal(watch.sample({ x: 9, z: 0, y: 17, ground: 17 }), null);
});

test('createFallWatch_carDropsOffADeck_stillReportsTheFall', () => {
  const watch = createFallWatch();
  assert.equal(watch.sample({ x: 0, z: 0, y: 24.8, ground: 17 }), null);
  const found = watch.sample({ x: 9, z: 0, y: 17, ground: 17 });
  assert.equal(found?.kind, 'fall');
});
