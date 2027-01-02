// #1590: the pure tunnel index -- the floor under the car inside a tube, the tube's walls, where the terrain has to open over a
// tube, and how much of a polyline runs underground. Straight tubes of 100 m, so every expected number can be read off by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTunnelIndex, withJoins, prepareTube, ceilingAt, CEILING, COVER, BELOW, WALL_THICK, MOUTH, ROAD_SIDE, ROAD_LEAD,
  MIN_CLEAR, SLAB, KEEP } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { buildPortals, PORTAL, toWorld } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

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
  assert.equal(MIN_CLEAR, 4);
  assert.equal(SLAB, 0.5);
  assert.deepEqual(KEEP, { road: 4.5, rail: 8.5 });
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

// #1940: the ground is cut along the shapes of the tube footprints and the hill portals' cuttings, not by a centroid test any
// more. A shape covers the point when its ring holds it and its `drops` says the ground there would show inside the tunnel.
const dropsAt = (index, x, z, y) => [...index.shapesAt(x, z)].some((shape) => pointInRing(x, z, shape.ring) && shape.drops(x, z, y));

test('shapesAt_awayFromEveryTube_isEmpty', () => assert.deepEqual([...idx.shapesAt(50, 200)], []));

// #1984: the ground over a road tube is cut where it lies less than KEEP.road m over the floor, not where it lies less than the
// 5.5 m ceiling plus COVER -- that trenched every tube running under a street with its 5 to 7 m of cover.
test('shapesAt_lowCover_drops_highCover_doesNot', () => {
  assert.equal(dropsAt(idx, 5, 0, 10.1 + KEEP.road - 0.1), true);
  assert.equal(dropsAt(idx, 50, 0, 11 + KEEP.road + 0.1), false);
});

test('shapesAt_besideTheTube_dropsNothing', () => assert.equal(dropsAt(idx, 50, 10, 11), false));

test('shapesAt_railTubeUsesItsOwnCeiling', () => {
  assert.equal(dropsAt(railIdx, 50, 0, 11 + CEILING.rail + COVER - 0.1), true);
  assert.equal(dropsAt(railIdx, 50, 0, 11 + CEILING.rail + COVER + 0.1), false);
});

// A flat tube of its own, so the one threshold can be read off the floor without interpolating it first.
const flatIdx = createTunnelIndex([tube({ pts: [[0, 0, 10], [100, 0, 10]] })]);
const flatRailIdx = createTunnelIndex([tube({ kind: 'rail', name: 'R', cls: 'Normalspur', w: 5, pts: [[0, 0, 10], [100, 0, 10]] })]);

test('shapesAt_roadTube_keepsGroundFromFourAndAHalfMetresOverTheFloor', () => {
  assert.equal(dropsAt(flatIdx, 50, 0, 10 + KEEP.road - 0.01), true);
  assert.equal(dropsAt(flatIdx, 50, 0, 10 + KEEP.road), false);
  assert.equal(dropsAt(flatIdx, 50, 0, 10 + CEILING.road + COVER - 0.1), false);
});

test('shapesAt_railTube_keepsTheCeilingPlusCoverRule', () => {
  assert.equal(dropsAt(flatRailIdx, 50, 0, 10 + KEEP.rail - 0.01), true);
  assert.equal(dropsAt(flatRailIdx, 50, 0, 10 + KEEP.rail), false);
});

// The window has to end exactly where the ground starts being kept: ground that stays is never inside a tube, so the car keeps
// the street over a shallow tube as its ground and drops only where the hole is drawn.
test('floorAt_groundKeptOverTheTube_isNotInTheTube', () => {
  assert.equal(flatIdx.floorAt(50, 0, 10 + KEEP.road - 0.01), 10);
  assert.equal(flatIdx.floorAt(50, 0, 10 + KEEP.road), null);
});

test('wallsNear_streetOverAShallowTube_hasNoWalls', () => {
  assert.deepEqual(flatIdx.wallsNear(50, 0, 5, 10 + KEEP.road + 0.1), []);
  assert.ok(flatIdx.wallsNear(50, 0, 5, 11).length > 0, 'no walls inside the tube');
});

// #1984: where the street stays over a road tube, the tube is drawn with as much clear height as fits under its roof slab.
test('ceilingAt_roadTube_followsCloseGroundDownToMinClear', () => {
  const road = prepareTube(tube());
  assert.equal(ceilingAt(road, 10, 20), CEILING.road);
  assert.equal(ceilingAt(road, 10, 15.5), 5);
  assert.equal(ceilingAt(road, 10, 10 + KEEP.road), MIN_CLEAR);
  assert.equal(ceilingAt(road, 10, 10 + KEEP.road - 0.1), CEILING.road, 'ground that is cut away leaves the tube in the open');
});

test('ceilingAt_railTube_keepsItsOwnCeiling', () => {
  assert.equal(ceilingAt(prepareTube(tube({ kind: 'rail' })), 10, 15), CEILING.rail);
});

test('shapesAt_inFrontOfAnOpenMouth_reachesMouthMetresOut', () => {
  assert.equal(dropsAt(idx, 100 + MOUTH - 0.5, 0, 12), true);
  assert.equal(dropsAt(idx, 100 + MOUTH + 0.5, 0, 12), false);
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
  assert.deepEqual([...empty.shapesAt(0, 0)], []);
  assert.equal(empty.cuttingFloorAt(0, 0), null);
  assert.equal(empty.undergroundShare([[0, 0], [10, 0]], 'rail'), 0);
});

// #1940: a twin tube running east into a 1:1 hill that rises from x = 0, both mouths real portals. buildPortals makes one hill
// portal of the two ends (see tests/poc-zuerich-portals.test.mjs for the numbers), so the index gets a real cutting to answer.
const HILL = (x) => 10 + Math.max(0, x);
const twinTubes = [
  { id: 1, kind: 'road', name: 'U', cls: '4m Strasse', gallery: false, w: 7, pts: [[0, 0, 10], [100, 0, 10]], portals: [true, 'edge'] },
  { id: 2, kind: 'road', name: 'U', cls: '4m Strasse', gallery: false, w: 7, pts: [[0, 5.6, 11], [100, 5.6, 11]], portals: [true, 'edge'] }
];
const twinPortals = buildPortals(twinTubes, HILL);
const hillIdx = createTunnelIndex(twinTubes, twinPortals);
const hillPortal = twinPortals[0];

test('createTunnelIndex_withPortals_keepsThemAndPreparesTheTubes', () => {
  assert.equal(hillIdx.portals.length, 1);
  assert.equal(hillIdx.portals[0].cls, 'hill');
  assert.equal(hillIdx.tubes.length, 2);
});

test('tubes_withoutPortals_haveTheWholeTubeAsTheirShell', () => {
  const [tube] = idx.tubes;
  assert.deepEqual(tube.shell, [0, tube.lengths[tube.lengths.length - 1]]);
  assert.deepEqual(tube.daylight, [true, true]);
});

test('tubes_atAHillPortal_shellStartsAtTheFaceNotAtTheMouth', () => {
  const [tube] = hillIdx.tubes;
  const face = hillPortal.ends.find((end) => end.tunnel === 1 && end.end === 0).s;
  assert.ok(face > 1, `the face is ${face} m in`);
  assert.deepEqual(tube.shell, [face, tube.lengths[tube.lengths.length - 1]]);
  assert.deepEqual(tube.daylight, [true, false]);   // the far end is an "edge" the frame box cut: no daylight there
});

test('tubes_atABuriedEnd_haveNoDaylightThere', () => {
  const deep = [{ ...twinTubes[0], portals: [true, 'edge'] }];
  const [tube] = createTunnelIndex(deep, buildPortals(deep, () => 30)).tubes;
  assert.deepEqual(tube.daylight, [false, false]);
});

test('shapesAt_atAHillPortal_holdsTheCuttingRingWhichDropsAtAnyHeight', () => {
  const [x, z] = toWorld(hillPortal, (hillPortal.face + hillPortal.front) / 2, 0);
  const cutting = [...hillIdx.shapesAt(x, z)].filter((shape) => shape.ring.length === 4 && shape.drops(x, z, 1000));
  assert.equal(cutting.length, 1, `${cutting.length} shapes drop the ground whatever its height`);
  assert.ok(pointInRing(x, z, cutting[0].ring));
  assert.deepEqual(cutting[0].ring, hillPortal.ring);
});

// #2043 (Task 4, Milchbuck/portal 38): #1984's own KEEP.road rule (floor + 4.5 m) already keeps the ground behind a hill
// portal's face wherever it stands well over the tube -- Milchbuck's cover is 6.7 to over 11 m over it. This is the
// regression test for that: ground 1.6 m over the ceiling, dipping to 1.4 m over it in a 4 m patch, is still 2.4 m clear of
// KEEP.road and must not be dropped just behind the face; the open cutting in front of the face still drops at any height.
test('shapesAt_groundWellOverTheCeilingBehindTheFace_isNotDroppedByTheKeepRuleEither', () => {
  const end = hillPortal.ends.find((e) => e.tunnel === 1 && e.end === 0);
  const [x, z] = toWorld(hillPortal, hillPortal.face + 10, end.lat);
  const dip = end.floor + CEILING.road + 1.4;
  assert.ok(dip > end.floor + KEEP.road, `dip ${dip} is not even clear of KEEP.road (${end.floor + KEEP.road})`);
  assert.equal(dropsAt(hillIdx, x, z, dip), false, 'the ground just behind the face is dropped despite clearing KEEP.road');
  const [xCut, zCut] = toWorld(hillPortal, (hillPortal.face + hillPortal.front) / 2, end.lat);
  assert.equal(dropsAt(hillIdx, xCut, zCut, 1000), true, 'the open cutting in front of the face stopped dropping the ground');
});

test('cuttingFloorAt_insideTheRing_isTheNearestEndsFloor', () => {
  const middle = (hillPortal.face + hillPortal.front) / 2;
  for (const end of hillPortal.ends) {
    const [x, z] = toWorld(hillPortal, middle, end.lat);
    assert.equal(hillIdx.cuttingFloorAt(x, z), end.floor, `lane of tube ${end.tunnel} at (${x}, ${z})`);
  }
});

test('cuttingFloorAt_outsideTheRing_isNull', () => {
  const [x, z] = toWorld(hillPortal, hillPortal.front - 5, 0);
  assert.equal(hillIdx.cuttingFloorAt(x, z), null);
  assert.equal(hillIdx.cuttingFloorAt(50, 80), null);
});

// The road ribbons of the approach are wider than the cutting (Tunnelstrasse: two 9 m ribbons 15.6 m apart into a 12.7 m opening).
// A ribbon edge left on the hill beside the ring made the ribbon climb out of the cutting as a mound of road surface.
test('roadFloorAt_insideTheRing_isTheLaneFloorWhateverTheTerrain', () => {
  const end = hillPortal.ends[0];
  const [x, z] = toWorld(hillPortal, (hillPortal.face + hillPortal.front) / 2, end.lat);
  assert.equal(hillIdx.roadFloorAt(x, z, 30), end.floor);
  assert.equal(hillIdx.roadFloorAt(x, z, 2), end.floor);
});

test('roadFloorAt_besideTheRingUnderTheHill_staysOnTheLaneFloor', () => {
  const d = hillPortal.face - 1;
  const edge = hillPortal.openings[0][0] - PORTAL.pier - PORTAL.flare * (hillPortal.face - d);
  const [x, z] = toWorld(hillPortal, d, edge - ROAD_SIDE + 0.5);
  assert.equal(hillIdx.cuttingFloorAt(x, z), null);
  const leftmost = hillPortal.ends.reduce((best, end) => (end.lat < best.lat ? end : best));
  assert.equal(hillIdx.roadFloorAt(x, z, 25), leftmost.floor);
});

test('roadFloorAt_besideTheRingWhereTheGroundIsLower_staysOnTheGround', () => {
  const d = hillPortal.face - 1;
  const edge = hillPortal.openings[0][0] - PORTAL.pier - PORTAL.flare * (hillPortal.face - d);
  const [x, z] = toWorld(hillPortal, d, edge - ROAD_SIDE + 0.5);
  assert.equal(hillIdx.roadFloorAt(x, z, 4), 4);
});

test('roadFloorAt_awayFromTheCutting_isTheTerrain', () => {
  const d = hillPortal.face - 1;
  const edge = hillPortal.openings[0][0] - PORTAL.pier - PORTAL.flare * (hillPortal.face - d);
  const beside = toWorld(hillPortal, d, edge - ROAD_SIDE - 0.5);
  const behind = toWorld(hillPortal, hillPortal.face + 1, 0);
  const before = toWorld(hillPortal, hillPortal.front - 1, 0);
  for (const [x, z] of [beside, behind, before, [50, 80]]) assert.equal(hillIdx.roadFloorAt(x, z, 25), 25, `at (${x}, ${z})`);
  assert.equal(idx.roadFloorAt(50, 0, 25), 25);
});

test('roadFloorAt_beforeTheCuttingBesideItsWidth_staysOnTheLaneFloorUnderTheSlope', () => {
  // the approach road is wider than the cutting's front too: its outer edge would climb the slope beside the wing wall's end
  const edge = hillPortal.openings[0][0] - PORTAL.pier - PORTAL.flare * (hillPortal.face - hillPortal.front);
  const leftmost = hillPortal.ends.reduce((best, end) => (end.lat < best.lat ? end : best));
  const beside = toWorld(hillPortal, hillPortal.front - ROAD_LEAD + 0.5, edge - 1);
  assert.equal(hillIdx.roadFloorAt(...beside, 25), leftmost.floor);
  assert.equal(hillIdx.roadFloorAt(...beside, 4), 4);
  const inLine = toWorld(hillPortal, hillPortal.front - ROAD_LEAD + 0.5, edge + 1);
  assert.equal(hillIdx.roadFloorAt(...inLine, 25), 25);
  const further = toWorld(hillPortal, hillPortal.front - ROAD_LEAD - 0.5, edge - 1);
  assert.equal(hillIdx.roadFloorAt(...further, 25), 25);
});

test('wallsNear_buriedEnd_hasEndWall', () => {
  // a mouth the hill has closed over leads nowhere: without a wall the car drives out of the tube into the inside of the hill
  const deep = [tube({ pts: [[0, 0, 10], [100, 0, 10]] })];
  const buried = createTunnelIndex(deep, buildPortals(deep, () => 30));
  assert.deepEqual(buried.portals.map((portal) => portal.cls), ['buried', 'buried']);
  const walls = buried.wallsNear(0, 0, 1, 10).filter((ring) => ring.every(([x]) => x >= -1e-9 && x <= WALL_THICK + 1e-9));
  assert.equal(walls.length, 1);
});

test('wallsNear_hillPortal_addsTheTwoWingRings', () => {
  const [x, z] = toWorld(hillPortal, hillPortal.face, hillPortal.openings[0][0] - PORTAL.pier);
  const rings = hillIdx.wallsNear(x, z, 8, hillPortal.floor + 1);
  const wings = rings.filter((ring) => hillPortal.wings.some((wing) =>
    ring.some(([rx, rz]) => Math.abs(rx - wing[0][0]) < 1e-6 && Math.abs(rz - wing[0][1]) < 1e-6)));
  assert.equal(wings.length, 1, `wing rings near the left wall: ${wings.length}`);
  const far = toWorld(hillPortal, hillPortal.face, hillPortal.openings[0][1] + PORTAL.pier);
  assert.ok(hillIdx.wallsNear(far[0], far[1], 8, hillPortal.floor + 1).length > 0, 'no wall at the right wing');
});

test('insideTwin_inTheOtherCarriageway_isTrue', () => {
  assert.equal(hillIdx.insideTwin(50, 5.6, hillIdx.tubes[0]), true);
  assert.equal(hillIdx.insideTwin(50, 0, hillIdx.tubes[0]), false);
});

// #1984: TLM files the ramps of the Milchbuck junction as pieces ending 2.4 m beside the main tube, and the pipeline joins two
// pieces only when they meet within half a metre -- so three ends under the street carry `portals: true` and got a portal wall
// across the merged carriageway. An end whose probe point lies inside another road tube is a join, not a mouth.
const MAIN = { id: 1, kind: 'road', name: 'M', cls: '4m Strasse', gallery: false, w: 10, pts: [[0, 0, 10], [100, 0, 10]], portals: [true, true] };
const RAMP = { id: 2, kind: 'road', name: 'M', cls: '4m Strasse', gallery: false, w: 7, pts: [[-60, 20, 10], [2, 2.4, 10]], portals: [true, true] };

test('withJoins_rampEndingInsideMainTube_becomesJoin', () => {
  const [main, ramp] = withJoins([MAIN, RAMP]);
  assert.deepEqual(ramp.portals, [true, false]);
  assert.equal(main, MAIN, 'the main tube is returned unchanged, by identity');
});

test('withJoins_twinTubesEndingSideBySide_stayPortals', () => {
  const twins = [{ ...MAIN, w: 7 }, { ...MAIN, id: 2, w: 7, pts: [[0, 6, 10], [100, 6, 10]] }];
  assert.deepEqual(withJoins(twins).map((tunnel) => tunnel.portals), [[true, true], [true, true]]);
  assert.deepEqual(withJoins(twins), twins);
});

test('withJoins_railTube_isUntouched', () => {
  const rails = [{ ...MAIN, kind: 'rail' }, { ...RAMP, kind: 'rail' }];
  assert.deepEqual(withJoins(rails), rails);
});

test('withJoins_edgeOrFalseEnd_isUntouched', () => {
  for (const value of ['edge', false]) {
    const [, ramp] = withJoins([MAIN, { ...RAMP, portals: [true, value] }]);
    assert.deepEqual(ramp.portals, [true, value]);
  }
});

test('createTunnelIndex_exposesJoinedTunnels', () => {
  const joined = createTunnelIndex([MAIN, RAMP]);
  assert.equal(joined.tunnels[1].portals[1], false);
  assert.equal(joined.tubes[1].tunnel.portals[1], false, 'the prepared tube carries the joined end too');
});

// #2837: 3.5 m of street over a footpath's tube stay, and its ceiling goes under them; over a street's tube they are cut away
test('createTunnelIndex_footpathTubeUnderAStreet_keepsTheStreetFrom2_9MetresOn', () => {
  const [foot, road] = ['2m Weg', '4m Strasse'].map((cls) => createTunnelIndex([tube({ cls, w: 3, pts: [[0, 0, 10], [100, 0, 10]] })]));
  const drops = (index, y) => index.shapesAt(50, 0).some((shape) => pointInRing(50, 0.2, shape.ring) && shape.drops(50, 0.2, y));
  assert.equal(drops(foot, 13.5), false);
  assert.equal(drops(foot, 12.8), true);
  assert.equal(drops(road, 13.5), true);
  assert.ok(Math.abs(ceilingAt(foot.tubes[0], 10, 13.5) - 3.1) < 1e-9);
});
