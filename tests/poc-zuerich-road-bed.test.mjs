// PoC Zürich (#1877): the rule that levels the drawn ground across a street's carriageway (zuerich-road-bed.js), over a
// hand-made slope.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownShare, ROAD_BED, bedBankedSegments, roadBedPoints, roadBedSkipped } from '../poc/webgpu-zuerich/js/zuerich-road-bed.js';
import { gradedHeightAt, gradeTile } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';

// a straight residential street along x at z = 0, 5 m wide, on a ground that climbs 0.5 m per m in z
const road = { id: 4310926, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
const slope = (x, z) => 0.5 * z;
const LATTICE = { x0: 0, z0: 0, step: 4 };
const heightOf = (points, x, z) => points.find((p) => p[0] === x && p[1] === z)?.[2] ?? null;

// #2656: a low road deck 8 m on the valley side of the street (ground -4 m there), along it, flat at -2.5 m: the
// street's fade raises that ground towards its seat (0 m), which is what lifted the ground under the Urania helix
const deck = { road: { id: 77, cls: 'service' }, foot: false, hw: 2, pts: [[-24, -8], [24, -8]], len: 48, runs: [0, 48],
  prof: [[0, -2.5], [48, -2.5]] };

test('roadBedPoints_deckProper_neverRaisesGroundIntoDeckClear', () => {
  const points = roadBedPoints([road], slope, LATTICE, { decks: [deck] });
  for (const [x, z, y] of points) {
    if (Math.abs(z + 8) > deck.hw + ROAD_BED.hold || Math.abs(x) > 24 - ROAD_BED.hold) continue;
    assert.ok(y <= Math.max(slope(x, z), -2.5 - ROAD_BED.deckClear) + 1e-9, `${x},${z} raised to ${y} under the deck`);
  }
});

test('roadBedPoints_deckEndZone_isNotMoved', () => {
  const points = roadBedPoints([road], slope, LATTICE, { decks: [deck] });
  for (const [x, z] of points) {
    const nearEnd = [[-24, -8], [24, -8]].some(([ex, ez]) => Math.hypot(x - ex, z - ez) <= LATTICE.step * Math.SQRT2);
    // the deck's end zone reaches only as far as its own hold around the end segments: a point beyond x ±30 has no `t`
    // on the piece at all, and the street's fade past the deck may move it as before
    const inZone = Math.abs(z + 8) <= deck.hw + ROAD_BED.hold && Math.abs(x) >= 24 - ROAD_BED.hold
      && Math.abs(x) <= 24 + deck.hw + ROAD_BED.hold;
    assert.ok(!nearEnd && !inZone, `${x},${z} in the deck's end zone was moved`);
  }
});

test('roadBedPoints_withoutDecks_isUnchanged', () => {
  assert.deepEqual(roadBedPoints([road], slope, LATTICE, { decks: [] }), roadBedPoints([road], slope, LATTICE));
});

test('roadBedPoints_roadOnASlope_levelsEveryPointInsideHold', () => {
  const points = roadBedPoints([road], slope, LATTICE);
  // hold is half width + one grid step = 6.5 m, so the lattice rows z = -4, 0, 4 lie on the strip (within the road's run)
  assert.equal(heightOf(points, 20, -4), 0);
  assert.equal(heightOf(points, 20, 4), 0);
  for (const [x, z, y] of points) {
    if (Math.abs(x) <= 36 && Math.abs(z) <= 4) assert.equal(y, 0, `the strip at ${x}, ${z} lies at the seat`);
  }
  const graded = gradedHeightAt(slope, LATTICE, points);
  assert.equal(graded(20, 2.5) - graded(20, -2.5), 0, 'the graded ground is level across the carriageway');
});

test('roadBedPoints_beyondHold_followsTheBankAndMovesLessThanReach', () => {
  const points = roadBedPoints([road], slope, LATTICE);
  // past the strip the ground is pulled to the seat by a fade that dies out with distance: the nearer a point, the more
  // it is pulled, never past the seat, and the far ground keeps its own steps instead of walling up at a merge
  const pulled = (x, z) => {
    const y = heightOf(points, x, z);
    const raw = slope(x, z);
    if (y === null) assert.ok(Math.hypot(Math.max(0, Math.abs(x) - 40), Math.abs(z)) > ROAD_BED.reach, `${x}, ${z} is far`);
    else {
      assert.ok(Math.abs(y) < Math.abs(raw), `${x}, ${z}: pulled toward the seat`);
      assert.ok(Math.sign(y) === Math.sign(raw), `${x}, ${z}: never past the seat`);
    }
  };
  for (const z of [-16, -12, -8, 8, 12, 16]) pulled(20, z);
  const near = Math.abs((heightOf(points, 20, 8) ?? 0) - slope(20, 8)) / Math.abs(slope(20, 8));
  const far = Math.abs((heightOf(points, 20, 12) ?? 0) - slope(20, 12)) / Math.abs(slope(20, 12));
  assert.ok(near >= far, `the pull's share dies out with distance (${near.toFixed(2)} then ${far.toFixed(2)})`);
  assert.equal(heightOf(points, 20, 48), null, 'beyond the reach the ground keeps its own steps');
  for (const [x, z, y] of points) {
    assert.ok(Math.abs(y - slope(x, z)) < ROAD_BED.reach, `the move at ${x}, ${z} is ${Math.abs(y - slope(x, z))} m`);
  }
});

test('roadBedPoints_steepHillside_keepsTheRoadDespiteTheFadeMove', () => {
  // #1877's worst cell banks at 0.725 m per m: the strip moves a lattice point 2.8 m (within maxMove) while the fade
  // beyond hold would move one 4.5 m -- the terrace is the point of the change, so the road is kept and drawn
  const steep = (x, z) => 0.7 * z;
  const points = roadBedPoints([road], steep, LATTICE);
  assert.equal(roadBedSkipped.size, 0);
  assert.equal(heightOf(points, 20, 4), 0, 'the strip lies at the seat');
  assert.ok(Math.abs(heightOf(points, 20, 8)) < Math.abs(steep(20, 8)), 'the hill side is pulled down');
  assert.ok(Math.abs(heightOf(points, 20, -8)) < Math.abs(steep(20, -8)), 'the valley side is pulled up');
});

test('roadBedPoints_centreLine_keepsItsHeight', () => {
  const points = roadBedPoints([road], slope, LATTICE);
  assert.equal(heightOf(points, 20, 0), null, 'a point already at the seat is not written');
  const graded = gradedHeightAt(slope, LATTICE, points);
  assert.ok(Math.abs(graded(20, 0) - slope(20, 0)) < 0.05, 'the centre line keeps its height');
});

test('roadBedPoints_bridgeAreaFootwayCuttingRoad_leftAlone', () => {
  assert.deepEqual(roadBedPoints([{ ...road, bridge: true }], slope, LATTICE), []);
  assert.deepEqual(roadBedPoints([{ ...road, area: true }], slope, LATTICE), []);
  assert.deepEqual(roadBedPoints([{ ...road, cls: 'footway' }], slope, LATTICE), []);
  assert.deepEqual(roadBedPoints([road], slope, LATTICE, { cuttingRoads: new Set([road.id]) }), []);
});

test('roadBedPoints_neighbourFade_leavesACuttingRoadsCarriagewayAlone', () => {
  // #2654: the Seilergraben owns a cutting, so it claims no points of its own -- and the Hirschengraben 16 m up the bank
  // used to pull its carriageway up to its own seat with its fade: 4 m of ground under a ribbon that lies on the cutting
  // floor. A cutting road keeps the ground within its hold, whoever's fade reaches it.
  const cuttingRoad = { id: 1, cls: 'tertiary', w: 7, pts: [[-40, 0], [40, 0]] };
  const upper = { id: 2, cls: 'residential', w: 5.5, pts: [[-40, 16], [40, 16]] };
  const bank = (x, z) => (z <= 6 ? 0 : 0.5 * (z - 6));
  const cutting = { road: 1, hw: 3.5, side: 1, pts: [[-40, 0, 0, 6], [40, 0, 0, 6]] };
  const points = roadBedPoints([cuttingRoad, upper], bank, LATTICE, { cuttingRoads: new Set([cuttingRoad.id]), cuttings: [cutting] });
  assert.ok(points.some(([, z]) => z >= 12), 'the upper road is still bedded');
  const hold = cuttingRoad.w / 2 + ROAD_BED.hold;
  const moved = points.filter(([x, z]) => Math.abs(x) <= 40 && Math.abs(z) <= hold);
  assert.deepEqual(moved, [], 'grid points within the cutting road\'s hold were moved');
});

test('roadBedPoints_sideStreetIntoACuttingRoad_keepsItsOwnStripLevel', () => {
  // #2654: only a neighbour's fade gives way to a cutting road's hold -- a side street that runs into it still levels its own
  // strip up to the junction, so its mouth does not bank across
  const cuttingRoad = { id: 1, cls: 'tertiary', w: 7, pts: [[-40, 0], [40, 0]] };
  const side = { id: 2, cls: 'residential', w: 5, pts: [[0, 0], [0, 40]] };
  const across = (x) => 0.5 * x;   // the ground climbs across the side street, so its whole length is treated
  const cutting = { road: 1, hw: 3.5, side: -1, pts: [[-40, 0, 0, 6], [40, 0, 0, 6]] };
  const points = roadBedPoints([cuttingRoad, side], across, LATTICE, { cuttingRoads: new Set([cuttingRoad.id]), cuttings: [cutting] });
  for (const z of [4, 8]) {
    assert.equal(heightOf(points, 4, z), heightOf(points, -4, z), `the side street's strip at z ${z} is level across`);
    assert.notEqual(heightOf(points, 4, z), null, `the side street's strip at z ${z} is bedded`);
  }
});

test('roadBedPoints_pastACuttingsRun_theNeighboursFadeNoLongerTakesALevelOpenStretch', () => {
  // #2654: only the run of the cutting is held -- the stretch of its road beyond the run's end has no floor to lie on.
  // #2684: past the run the road is an ordinary bed road, so the #2657 keep pass leaves its level carriageway at the raw
  // ground instead of letting the upper road's fade bank it (this test pinned the takeover #2684 fixes)
  const cuttingRoad = { id: 1, cls: 'tertiary', w: 7, pts: [[-40, 0], [40, 0]] };
  const upper = { id: 2, cls: 'residential', w: 5.5, pts: [[-40, 16], [40, 16]] };
  const bank = (x, z) => (z <= 6 ? 0 : 0.5 * (z - 6));
  const cutting = { road: 1, hw: 3.5, side: 1, pts: [[-40, 0, 0, 6], [0, 0, 0, 6]] };
  const points = roadBedPoints([cuttingRoad, upper], bank, LATTICE, { cuttingRoads: new Set([cuttingRoad.id]), cuttings: [cutting] });
  assert.equal(heightOf(points, -20, 0), null, 'inside the run the carriageway is held');
  assert.equal(heightOf(points, 24, 0), null, 'past the run the level carriageway keeps its ground, the fade does not bank it');
});

test('roadBedPoints_cuttingRun_levelsItsFarSideToTheFloorAndLeavesTheBench', () => {
  // #2654: in a cutting run's hold the ground takes the cutting floor on the corridor's side of the wall line -- a far side
  // bank too low for a wall of its own no longer rises at the carriageway edge -- and behind the wall line the bench is left
  // to the wall (zuerich-cuttings.js lifts the drawn ground there)
  const cuttingRoad = { id: 1, cls: 'tertiary', w: 7, pts: [[-40, 0], [40, 0]] };
  const cutting = { road: 1, hw: 3.5, side: 1, pts: [[-40, 0, 0, 6], [40, 0, 0, 6]] };   // wall line at z = +5
  const ground = (x, z) => (z <= -2 ? 2 : (z >= 5 ? 6 : 0));
  const offset = { x0: 0, z0: 2, step: 4 };   // rows z = -6, -2, 2, 6
  const points = roadBedPoints([cuttingRoad], ground, offset, { cuttingRoads: new Set([cuttingRoad.id]), cuttings: [cutting] });
  assert.equal(heightOf(points, 20, -6), 0, 'the far side within the hold lies at the floor');
  assert.equal(heightOf(points, 20, -2), 0, 'the far carriageway edge lies at the floor');
  assert.equal(heightOf(points, 20, 6), null, 'behind the wall line the bench is untouched');
});

test('roadBedPoints_beyondACuttingsRunEnd_noFloorClaim', () => {
  // #2654: the floor reaches no further than the run's own samples -- just past its end the road's ground is not pulled to
  // the end floor (a ramp and a bank across the road right after the wall)
  const cuttingRoad = { id: 1, cls: 'tertiary', w: 7, pts: [[-40, 0], [40, 0]] };
  const cutting = { road: 1, hw: 3.5, side: 1, pts: [[-40, 0, 0, 6], [0, 0, 0, 6]] };
  const raised = (x) => (x > 0 ? 1 : 0);
  const points = roadBedPoints([cuttingRoad], raised, LATTICE, { cuttingRoads: new Set([cuttingRoad.id]), cuttings: [cutting] });
  assert.equal(heightOf(points, 4, 0), null, 'a point past the run end keeps its ground');
});

test('roadBedPoints_beyondASampledCuttingRunsEnd_noFloorClaimFromItsInnerSamples', () => {
  // #2726: a baked run has a sample every 2 m, and the hold (7.5 m) reaches past its end from the inner samples too -- the
  // Weinbergstrasse's floor 2 m inside its run stood on two grid rows of the Central junction past it, a 0.9 m crest.
  // The run rises 0.2 per m here, so any floor claimed past the end lies over the ground.
  const cuttingRoad = { id: 1, cls: 'tertiary', w: 7, pts: [[-41, 0], [41, 0]] };
  const floor = (x) => 0.2 * Math.abs(x);
  for (const inward of [-1, 1]) {
    const pts = Array.from({ length: 20 }, (_, k) => [inward * (1 + 2 * k), 0, floor(1 + 2 * k), floor(1 + 2 * k) + 6]);
    for (const run of [pts, [...pts].reverse()]) {
      const cutting = { road: 1, hw: 3.5, side: 1, pts: run };
      const points = roadBedPoints([cuttingRoad], () => -1, LATTICE, { cuttingRoads: new Set([1]), cuttings: [cutting] });
      assert.ok(points.length > 0, 'the run itself claims its floor');
      const past = points.filter(([x]) => x * inward < 1);
      assert.deepEqual(past, [], `grid points past the run's open end took its floor (run towards ${inward})`);
    }
  }
});

test('roadBedPoints_cuttingRoadPastItsRun_levelsItsOwnStrip', () => {
  // #2684: a cutting road keeps its ground along its run, and gets the bed of its own beyond it -- Oetenbachgasse's
  // lower 40 m below the Urania helix had no claim, so the neighbours' strips and fades banked it (sinking 0.44-0.62 m)
  const cuttingRoad = { id: 1, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
  const across = (x, z) => 0.5 * z;   // the ground banks across the whole road
  // the run covers x -40 ... 0, sampled every 2 m like the bake's runs
  const cutting = { road: 1, hw: 2.5, side: 1, pts: Array.from({ length: 21 }, (_, k) => [-40 + 2 * k, 0, 0, 6]) };
  const points = roadBedPoints([cuttingRoad], across, LATTICE, { cuttingRoads: new Set([1]), cuttings: [cutting] });
  const graded = gradedHeightAt(across, LATTICE, points);
  assert.ok(Math.abs(graded(24, 2.5) - graded(24, -2.5)) < 0.1 * 5, 'past the run the carriageway is level across');
  assert.equal(heightOf(points, 24, 4), heightOf(points, 24, -4), 'the open stretch takes its own seat');
});

test('roadBedPoints_cuttingRoadWithoutItsRuns_isLeftAloneAsBefore', () => {
  const cuttingRoad = { id: 1, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
  assert.deepEqual(roadBedPoints([cuttingRoad], (x, z) => 0.5 * z, LATTICE, { cuttingRoads: new Set([1]) }), []);
});

test('roadBedPoints_roadOnAnotherLayer_leftAlone', () => {
  // a viaduct or an underpass (OSM layer above or below the ground) does not drive on the ground the bed would level
  assert.deepEqual(roadBedPoints([{ ...road, layer: 1 }], slope, LATTICE), []);
  assert.deepEqual(roadBedPoints([{ ...road, layer: -1 }], slope, LATTICE), []);
  assert.ok(roadBedPoints([{ ...road, layer: 0 }], slope, LATTICE).length > 0, 'layer 0 is the ground');
});

test('roadBedPoints_riverBeside_leavesTheWaterAndItsBankAlone', () => {
  // #1877 review (CI browser): the quays of the Limmat lie on its bank, and their terraces raised the carved bed over the
  // water. A river below the road on the valley side, its shore at z = -9: no grid point in it or within one cell's
  // diagonal of its outline moves, so no triangle that draws the water's bed changes; the far side is still levelled
  const river = [{ level: -6, rings: [[[-120, -9], [120, -9], [120, -60], [-120, -60]]] }];
  const points = roadBedPoints([road], slope, LATTICE, { water: river });
  const reach = LATTICE.step * Math.SQRT2;
  for (const [x, z] of points) assert.ok(z > -9 + reach, `${x}, ${z} lies in or next to the river`);
  assert.equal(heightOf(points, 20, -12), null, 'the river bed keeps its ground');
  assert.equal(heightOf(points, 20, -8), null, 'the bank point beside it too');
  assert.equal(heightOf(points, 20, 4), 0, 'the hill side is still levelled');
  assert.ok(heightOf(roadBedPoints([road], slope, LATTICE), 20, -12) !== null, 'without the river the point would move');
});

test('roadBedPoints_nearSurfaceTube_isLeftAlone', () => {
  // a road tube whose ceiling reaches up to within CUTTING.rise of the road's own floor owns the ground over it
  const shallow = { at: (x, z) => (Math.abs(x - 20) < 4 && Math.abs(z + 4) < 4 ? { tunnel: { kind: 'road' }, floor: -2 } : null), portals: [] };
  const points = roadBedPoints([road], slope, LATTICE, { tunnels: shallow });
  assert.equal(heightOf(points, 20, -4), null, 'the tube owns the ground at 20, -4');
  assert.equal(heightOf(points, 20, 4), 0, 'the far side is still levelled');
});

test('roadBedPoints_onlyTheBankedStretch_isTreated', () => {
  // a street that lies level for x < 0 and banks at 0.5 m per m for x > 0: only the banked half (and ROAD_BED.pad past it)
  // is treated, so the level half contributes nothing
  const halfAndHalf = (x, z) => 0.5 * z * (x > 0 ? 1 : 0);
  const points = roadBedPoints([road], halfAndHalf, LATTICE);
  assert.equal(heightOf(points, 36, 4), 0, 'the banked half is levelled');
  assert.equal(heightOf(points, -36, 4), null, 'the level half keeps its ground');
  assert.equal(heightOf(points, -36, 8), null, 'and its bank side');
});

test('roadBedPoints_pointOwnedByRailBed_isSkipped', () => {
  const points = roadBedPoints([road], slope, LATTICE, { railBed: [[20, -4, -1]] });
  assert.equal(heightOf(points, 20, -4), null, 'the rail bed owns the point');
  assert.equal(heightOf(points, 20, 4), 0, 'the other side is still levelled');
});

test('roadBedPoints_moveOverMaxMove_skipsTheRoadAndNamesIt', () => {
  // the road runs at z = 2, so the lattice row at z = 0 lies 2 m from its centre line -- inside the carriageway -- and a
  // 3 m per m slope would move it 6 m: more than maxMove, so the road is a cutting's job, not the bed's
  const atTwo = { ...road, id: 77, pts: [[-40, 2], [40, 2]] };
  const cliff = (x, z) => 3 * z;
  assert.deepEqual(roadBedPoints([atTwo], cliff, LATTICE), [], 'the whole road is left alone');
  assert.ok(roadBedSkipped.has(atTwo.id), `the bake names the road (${[...roadBedSkipped].join(', ')})`);
  // the list is per call: a road that fits clears it again
  roadBedPoints([road], slope, LATTICE);
  assert.equal(roadBedSkipped.size, 0);
});

test('roadBedPoints_sortedByZThenX_andRounded', () => {
  const points = roadBedPoints([road], (x, z) => 0.5125 * z, LATTICE);
  assert.deepEqual(points, [...points].sort((a, b) => a[1] - b[1] || a[0] - b[0]));
  for (const [x, z, y] of points) assert.equal(y, Math.round(y * 100) / 100 + 0);
});

test('roadBedPoints_railBedPoint_isNeverReWritten', () => {
  // the bake keeps the two apart: a lattice point the rail bed owns never appears in the road bed's points, so the
  // point takes the rail bed's value at runtime -- the road-bed one is absent
  const points = roadBedPoints([road], slope, LATTICE, { railBed: [[8, 4, 9]] });
  assert.ok(!points.some(([x, z]) => x === 8 && z === 4), 'the rail-bed point is not re-written by the road bed');
});

test('gradeTile_roadBed_isWrittenAfterTheRailBed', () => {
  // gradeTile writes the road bed's points after the rail bed's; in the committed files the two never name one point
  // (roadBedPoints skips the rail bed's), so a point both name takes the rail bed's value -- here only the rail bed's
  // point falls inside the 2x2 tile, the road bed's own lands beside it
  const heights = { hdr: { x0: 0, z0: 0, step: 4, w: 2, h: 2 }, data: new Float32Array([1, 1, 1, 1]) };
  gradeTile(heights, [{ batter: [[0, 0, 5], [4, 0, 6]] }], [[4, 0, 2]], [[4, 4, 3]]);
  assert.deepEqual([...heights.data], [5, 2, 1, 3]);
});

// #2657: a level lane beside a treated hillside street lies inside the street's strip and fade. The street's seat
// changes along the street, and without its own claim the lane took that grade sideways.
// The street climbs 0.5 per m across (z) and 0.15 per m along (x): treated. North of it the hill climbs 0.3 per m in z
// only, so the lane leaving the street northwards (along z) lies level across on the raw ground -- but the street's
// fade carries the street's own grade along x (its seat) into the lane's carriageway.
const sideHill = (x, z) => (z < 4.5 ? 0.5 * z + 0.15 * x : 2.25 + 0.3 * (z - 4.5));
const hillStreet = { id: 1, cls: 'residential', w: 5, pts: [[-40, 0], [40, 0]] };
const sideLane = { id: 2, cls: 'pedestrian', w: 4, pts: [[0, 8], [0, 40]] };

test('roadBedPoints_levelLaneBesideATreatedStreet_staysLevelAcross', () => {
  const points = roadBedPoints([hillStreet, sideLane], sideHill, LATTICE);
  const graded = gradedHeightAt(sideHill, LATTICE, points);
  for (const z of [9, 11, 13, 16]) {
    const across = Math.abs(graded(2, z) - graded(-2, z)) / 4;
    const before = Math.abs(sideHill(2, z) - sideHill(-2, z)) / 4;
    assert.ok(before <= 0.1, `the lane lies level on the raw ground at z ${z} (${before.toFixed(2)})`);
    assert.ok(across <= 0.1, `the bed leaves the lane level at z ${z}: ${across.toFixed(2)} per m`);
  }
});

test('roadBedPoints_levelLaneBesideATreatedStreet_streetStillLevelled', () => {
  const points = roadBedPoints([hillStreet, sideLane], sideHill, LATTICE);
  const graded = gradedHeightAt(sideHill, LATTICE, points);
  // x 0 is the lane's mouth: the lane's own claim yields to the street's carriageway there
  for (const x of [0, 20]) assert.equal(graded(x, 2.5) - graded(x, -2.5), 0, `the treated street is level across at x ${x} as before`);
});

test('bedBankedSegments_bankOnlyOnTheGradedGround_isProtected', () => {
  const line = [[0, 0], [2, 0], [4, 0], [6, 0], [8, 0]];
  const road = { id: 3, cls: 'pedestrian', w: 4, pts: [[0, 0], [8, 0]] };
  const flat = () => 0;
  const tilted = (x, z) => (x >= 4 ? 0.3 * z : 0);
  const protectedSegments = bedBankedSegments(road, line, flat, tilted);
  assert.ok(protectedSegments.some(Boolean), 'the bed-made bank is protected');
  assert.deepEqual(bedBankedSegments(road, line, tilted, tilted), line.map(() => false), 'a raw bank is not');
});

test('bedBankedSegments_nearTheRoadsOwnTreatedStretch_isNotProtected', () => {
  // a road whose raw ground banks over ROAD_BED.hot on part of its run: the bank its own terrace makes next to that
  // stretch is its own transition (the -3,-23 residue of #1877), not a neighbour's
  const line = Array.from({ length: 21 }, (_, k) => [k * 2, 0]);
  const road = { id: 4, cls: 'tertiary', w: 7, pts: [[0, 0], [40, 0]] };
  const raw = (x, z) => (x <= 10 ? 0.3 * z : 0);
  const graded = (x, z) => (x <= 20 ? 0.3 * z : 0);
  const flags = bedBankedSegments(road, line, raw, graded);
  line.forEach(([x], k) => { if (x <= 10 + ROAD_BED.pad) assert.equal(flags[k], false, `segment at x ${x}`); });
});

test('bedBankedSegments_bankAtOneSampleOnly_isNotProtected', () => {
  // a bed-made bank shorter than ROAD_BED.run is a junction's corner, no reason to restore the raw ground: at the #1877
  // cell 6,-17 such a bank at the start of service road 292550778 brought the hill back beside 186044685
  const line = Array.from({ length: 21 }, (_, k) => [k * 2, 0]);
  const road = { id: 5, cls: 'service', w: 4, pts: [[0, 0], [40, 0]] };
  const flat = () => 0;
  const short = (x, z) => (x >= 19 && x <= 21 ? 0.3 * z : 0);   // banks at the sample x 20 only
  assert.deepEqual(bedBankedSegments(road, line, flat, short), line.map(() => false));
  const long = (x, z) => (x >= 17 && x <= 23 ? 0.3 * z : 0);   // banks at x 18..22: three samples
  assert.ok(bedBankedSegments(road, line, flat, long).some(Boolean), 'a bank over ROAD_BED.run is protected');
});

// #2808: a ramp in its cutting 8.5 m beside a motorway and 4 m over it (Irchel, (444, -3175): 2.7 m of bump). The ramp's corridor and the fades of the ways around it reach the
// motorway's carriageway, which is 9.75 m wide now and no longer covers itself with a 14 m strip; it keeps its own level all the same.
test('roadBedPoints_motorwayBesideARampFourMetresUp_keepsItsLevel', () => {
  const lattice = { x0: 0, z0: 0, step: 4 };   // the row z = 4 lies under the motorway and in the ramp's corridor
  const ground = (x, z) => (z <= 7 ? 0 : z >= 9 ? 4 + 0.3 * (z - 9) : 2 * (z - 7)) + (Math.abs(x) <= 2 ? 0.7 : 0);   // 0.7 m of hump under a bridge
  const motorway = { id: 1, cls: 'motorway', w: 9.75, pts: [[-80, 2], [80, 2]] };
  const twin = { id: 2, cls: 'motorway', w: 9.75, pts: [[80, -9], [-80, -9]] };
  const ramp = { id: 3, cls: 'motorway_link', w: 7, pts: [[-80, 10.5], [80, 10.5]] };
  const run = (id, road, hw, from, to, z, y) => ({ id, road, hw, side: 1, pts: Array.from({ length: (to - from) / 2 + 1 }, (_, k) => [from + k * 2, z, y, y + 4]) });
  // the motorway's own wall has a 4 m hole at the hump, the ramp's runs past it
  const cuttings = [run('1:1:0', 1, 4.875, -80, -2, 2, 0), run('1:1:1', 1, 4.875, 2, 80, 2, 0), run('3:1:0', 3, 3.5, -80, 80, 10.5, 4.4)];
  const points = roadBedPoints([motorway, twin, ramp], ground, lattice, { cuttingRoads: new Set([1, 3]), cuttings });
  const graded = gradedHeightAt(ground, lattice, points);
  for (let x = -60; x <= 60; x += 2) {
    assert.ok(Math.abs(graded(x, 2) - ground(x, 2)) < 0.5, `${(graded(x, 2) - ground(x, 2)).toFixed(2)} m off its ground at x ${x}`);
  }
});

// --- #2868: a level stretch between two banked ones keeps its own height ---

test('ownShare_onItsOwnCarriageway_whole_onABankedStreets_none', () => {
  const street = { id: 1, distance: 2.5, half: 2.5 };
  const away = { id: 1, distance: 30, half: 2.5 };
  assert.equal(ownShare({ id: 2, distance: 1, half: 2 }, away), 1);
  assert.equal(ownShare({ id: 2, distance: 0, half: 2 }, street), 0, 'at the mouth the banked street has the point, however near the other line');
  assert.equal(ownShare({ id: 2, distance: 1, half: 2 }, away, street), 0, 'the second claim counts as well');
  assert.equal(ownShare({ id: 2, distance: 2 + ROAD_BED.guard + ROAD_BED.keepFade, half: 2 }, away), 0, 'and it ends without a step');
  assert.equal(ownShare({ id: 1, distance: 1, half: 2.5 }, street), 1, 'the same street takes nothing from itself');
  // Chapfstrasse (-6628, -152): the street's banked sample 0.9 m away has 213.1 m, its level stretch 7.9 m along 214.4 m
  assert.equal(ownShare({ id: 1, distance: 7.9, half: 2.75 }, { id: 1, distance: 0.9, half: 2.75 }), 0, 'of one street the nearer stretch has the point');
  assert.equal(ownShare(undefined, away), 0);
});

test('roadBedPoints_levelStretchBetweenTwoBankedOnes_isNotPulledByTheirFades', () => {
  // a bend of one street up a hill: both legs bank and are bedded, the middle lies level across and claimed nothing, so the ends of the two
  // beds met under it in a step (Kurhausstrasse (1876, -268): 142.3 against 144.5 m)
  const climb = (x) => 0.1 * x;
  const ground = (x, z) => climb(x) + (Math.abs(x) > 22 ? 0.3 * z : 0);
  const street = { id: 1, cls: 'residential', w: 5.5, pts: [[-70, 0], [70, 0]] };
  const graded = gradedHeightAt(ground, LATTICE, roadBedPoints([street], ground, LATTICE));
  for (let x = -12; x <= 12; x += 2) {
    assert.ok(Math.abs(graded(x, 0) - climb(x)) <= 0.25, `at x ${x} the street is ${(graded(x, 0) - climb(x)).toFixed(2)} m off its own height`);
  }
});

test('roadBedPoints_levelStreetUnderANeighboursFade_keepsItsOwnHeight', () => {
  const banked = { id: 1, cls: 'residential', w: 5.5, pts: [[-60, 0], [60, 0]] };
  const level = { id: 2, cls: 'residential', w: 5.5, pts: [[-60, 20], [60, 20]] };
  const ground = (x, z) => (z <= 4 ? 0.3 * z : 1.2);   // the street at z 20 lies level, 1.2 m over the banked one
  const graded = gradedHeightAt(ground, LATTICE, roadBedPoints([banked, level], ground, LATTICE));
  for (const x of [-20, 0, 20]) assert.ok(Math.abs(graded(x, 20) - 1.2) <= 0.25, `at x ${x}: ${graded(x, 20).toFixed(2)} m`);
});
