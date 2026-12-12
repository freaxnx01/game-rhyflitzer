// #1590: the pure tunnel index -- the floor under the car inside a tube, the tube's walls, where the terrain has to open over a
// tube, and how much of a polyline runs underground. Straight tubes of 100 m, so every expected number can be read off by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTunnelIndex, CEILING, COVER, BELOW, WALL_THICK, MOUTH } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';

const tube = (over = {}) => ({ id: 1, kind: 'road', name: 'A', cls: '4m Strasse', gallery: false, w: 7,
  pts: [[0, 0, 10], [100, 0, 12]], portals: [true, true], ...over });

const idx = createTunnelIndex([tube()]);
const railIdx = createTunnelIndex([tube({ kind: 'rail', name: 'R', cls: 'Normalspur', w: 5 })]);

const ringCentre = (ring) => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];

test('constants_matchTheSpec', () => {
  assert.deepEqual(CEILING, { road: 5.5, rail: 7 });
  assert.equal(COVER, 1.5);
  assert.equal(BELOW, 1.5);
  assert.equal(WALL_THICK, 0.6);
  assert.equal(MOUTH, 3);
});

test('at_insideFootprint_givesFloorArcLengthAndOffset', () => {
  const hit = idx.at(50, 2);
  assert.equal(hit.tunnel.name, 'A');
  assert.equal(hit.floor, 11);
  assert.ok(Math.abs(hit.s - 50) < 1e-6, `s was ${hit.s}`);
  assert.ok(Math.abs(hit.edge - 2) < 1e-6, `edge was ${hit.edge}`);
});

test('at_outsideFootprint_returnsNull', () => assert.equal(idx.at(50, 4), null));

test('floorAt_inTubeWindow_interpolatesFloor', () => assert.equal(idx.floorAt(50, 2, 11), 11));
test('floorAt_carOnHillAbove_returnsNull', () => assert.equal(idx.floorAt(50, 0, 11 + CEILING.road + 0.1), null));
test('floorAt_justUnderTheFloor_stillInTheTube', () => assert.equal(idx.floorAt(50, 0, 11 - BELOW + 0.1), 11));
test('floorAt_wellUnderTheFloor_returnsNull', () => assert.equal(idx.floorAt(50, 0, 11 - BELOW - 0.1), null));
test('floorAt_setPoseInfinity_returnsNull', () => assert.equal(idx.floorAt(50, 0, Infinity), null));
test('floorAt_outsideFootprint_returnsNull', () => assert.equal(idx.floorAt(50, 3.6, 11), null));
test('floorAt_railTube_neverGround', () => assert.equal(railIdx.floorAt(50, 0, 11), null));

test('inTube_isFloorAtNotNull', () => {
  assert.equal(idx.inTube(50, 0, 11), true);
  assert.equal(idx.inTube(50, 0, 30), false);
});

test('wallsNear_bothSides_onlyInWindow', () => {
  assert.equal(idx.wallsNear(50, 0, 10, 11).length >= 2, true);
  assert.deepEqual(idx.wallsNear(50, 0, 10, 30), []);
});

test('wallsNear_bothSides_standJustOutsideTheTube', () => {
  const offsets = idx.wallsNear(50, 0, 10, 11).map((ring) => ringCentre(ring)[1]);
  assert.ok(offsets.some((o) => o > 3.5 && o < 3.5 + WALL_THICK), `no left wall in ${offsets}`);
  assert.ok(offsets.some((o) => o < -3.5 && o > -3.5 - WALL_THICK), `no right wall in ${offsets}`);
});

test('wallsNear_railTube_neverWalls', () => assert.deepEqual(railIdx.wallsNear(50, 0, 10, 11), []));

test('wallsNear_sameNameOverlap_dropsInnerWalls', () => {
  const twin = createTunnelIndex([tube({ id: 1 }), tube({ id: 2, pts: [[0, 4, 10], [100, 4, 12]] })]);
  const between = twin.wallsNear(50, 2, 20, 11).map(ringCentre).filter(([, z]) => z > 0 && z < 4);
  assert.deepEqual(between, [], `walls between the two axes: ${JSON.stringify(between)}`);
  assert.ok(twin.wallsNear(50, 2, 20, 11).length >= 2, 'the outer walls stay');
});

test('wallsNear_otherNameOverlap_keepsTheWalls', () => {
  const crossing = createTunnelIndex([tube({ id: 1 }), tube({ id: 2, name: 'B', pts: [[0, 4, 10], [100, 4, 12]] })]);
  const between = crossing.wallsNear(50, 2, 20, 11).map(ringCentre).filter(([, z]) => z > 0 && z < 4);
  assert.ok(between.length >= 2, 'both tubes keep the wall towards the other');
});

test('wallsNear_edgeEnd_hasEndWall', () => {
  const cut = createTunnelIndex([tube({ portals: [true, 'edge'] })]);
  const across = cut.wallsNear(100, 0, 10, 12).filter((ring) => ring.some((p) => p[1] > 0) && ring.some((p) => p[1] < 0));
  assert.equal(across.length, 1, `end walls across the axis: ${across.length}`);
  assert.ok(Math.abs(ringCentre(across[0])[0] - 100) <= 1, `end wall at x ${ringCentre(across[0])[0]}`);
});

test('wallsNear_portalEnd_hasNoEndWall', () => {
  const across = idx.wallsNear(100, 0, 10, 12).filter((ring) => ring.some((p) => p[1] > 0) && ring.some((p) => p[1] < 0));
  assert.deepEqual(across, []);
});

test('cutsTerrain_lowCover_true_highCover_false', () => {
  assert.equal(idx.cutsTerrain(5, 0, 10 + 5.5 + 1), true);
  assert.equal(idx.cutsTerrain(50, 0, 11 + 5.5 + 2), false);
});

test('cutsTerrain_besideTheTube_false', () => assert.equal(idx.cutsTerrain(50, 10, 11), false));

test('cutsTerrain_railTubeUsesItsOwnCeiling', () => {
  assert.equal(railIdx.cutsTerrain(50, 0, 11 + CEILING.rail + COVER - 0.1), true);
  assert.equal(railIdx.cutsTerrain(50, 0, 11 + CEILING.rail + COVER + 0.1), false);
});

test('undergroundShare_parallelTrack_one_crossingRoad_zero', () => {
  assert.equal(railIdx.undergroundShare([[10, 1], [90, 1]], 'rail'), 1);
  assert.equal(railIdx.undergroundShare([[50, -20], [50, 20]], 'rail') < 0.5, true);
});

test('undergroundShare_trackBesideTheTube_zero', () => {
  assert.equal(railIdx.undergroundShare([[10, 20], [90, 20]], 'rail'), 0);
});

test('undergroundShare_asksTheGivenKindOnly', () => {
  assert.equal(idx.undergroundShare([[10, 1], [90, 1]], 'rail'), 0);
  assert.equal(idx.undergroundShare([[10, 1], [90, 1]], 'road'), 1);
});

test('undergroundShare_halfInsideTheTube_isAboutAHalf', () => {
  const share = railIdx.undergroundShare([[0, 1], [100, 1], [200, 1]], 'rail');
  assert.ok(share > 0.4 && share < 0.6, `share was ${share}`);
});

test('createTunnelIndex_withoutTunnels_answersEverythingEmpty', () => {
  const empty = createTunnelIndex([]);
  assert.equal(empty.at(0, 0), null);
  assert.equal(empty.floorAt(0, 0, 0), null);
  assert.deepEqual(empty.wallsNear(0, 0, 10, 0), []);
  assert.equal(empty.cutsTerrain(0, 0, 0), false);
  assert.equal(empty.undergroundShare([[0, 0], [10, 0]], 'rail'), 0);
});
