// PoC Zürich (#1989): a street that lies well below the ground beside it runs in a cutting between retaining walls, not in a
// trench of earth mounds. A road side is a cutting where the bank at hw + 8 m, less the slope that carries on to hw + 16 m,
// reaches CUTTING.rise over at least CUTTING.minLength -- found on the 4 m terrain alone, so a plain hillside gets none.
// Synthetic height functions here; the committed data is checked in poc-zuerich-cuttings-data.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUTTING, DRIVABLE, buildCuttings, wallPoint, createCuttingIndex, tubeOwnsGround, tubeOwnsSample, standsFree } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

const ROAD = (id, pts, extra = {}) => ({ id, cls: 'residential', w: 8, pts, ...extra });
const STRAIGHT = [[0, 0], [100, 0]];
const HW = 4;                       // half of w 8: the wall line lies at hw + kerb = 5.5 m
const ROADS = [ROAD(1, STRAIGHT)];

// A flat-floored trench `depth` m deep: the floor reaches 6 m either side of the centre line, so the wall line (5.5 m) stands
// on it and the probe (12 m) and the slope check (20 m) read the ground on top.
const trench = (depth) => (x, z) => (Math.abs(z) <= 6 ? 0 : depth);
const SEVEN = trench(7);

const cuttingsOf = (options) => buildCuttings({ roads: ROADS, buildings: [], heightAt: SEVEN, ...options });
const sideOf = (cuttings, side) => cuttings.filter((cutting) => cutting.side === side);
const spanOf = (cutting) => [cutting.pts[0][0], cutting.pts[cutting.pts.length - 1][0]];
const wallPointsOf = (cutting) => cutting.pts.map((_, k) => wallPoint(cutting, k));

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

test('buildCuttings_roadInSevenMetreTrench_cuttingOnBothSides', () => {
  const cuttings = cuttingsOf();
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
  assert.deepEqual(cuttings.map((c) => c.side).sort(), [-1, 1]);
  for (const cutting of cuttings) {
    assert.equal(cutting.road, 1);
    assert.equal(cutting.hw, HW);
    assert.equal(cutting.id, `1:${cutting.side}:0`);
    assert.deepEqual(spanOf(cutting), [0, 100]);
    // the road ends are dead ends (nothing runs on past them): the top starts on the ground at the wall on the end samples and
    // rises out of it no steeper than CUTTING.endSlope (#2801, it used to stand square: 7 m within one sample), full from
    // 7 / endSlope m in
    const reach = 7 / CUTTING.endSlope;
    for (const [k, [x, , floor, top]] of cutting.pts.entries()) {
      assert.ok(Math.abs(floor - 0) < 0.05, `floor ${floor} at x ${x}`);
      const edge = Math.min(x, 100 - x);
      const want = k === 0 || k === cutting.pts.length - 1 ? 0 : Math.min(7, edge * CUTTING.endSlope);
      assert.ok(Math.abs(top - want) < 0.05 + CUTTING.sample * CUTTING.endSlope * (edge < reach ? 1 : 0), `top ${top} at x ${x}, want ${want}`);
    }
  }
});

// #2404: the run-in applies to every FREE end (the road runs on past it on the ground); the listed cuttings' dead ends
// fade as well (PR#2387), a skip-listed id stays plain, and a dead end that stops against something bakes as before.
// A one-sided 7 m bank between `from` and `to` of a 200 m road: one cutting, on side 1, its ends free unless a tunnel
// stub drops the samples past `stub`.
const LONG = [[0, 0], [200, 0]];
const BANK = (from, to) => (x, z) => (z <= 6 || x < from || x > to ? 0 : 7);
const STUB = { at: (x) => (x >= 74 ? { floor: 0 } : null), portals: [] };
const bankOver = (heightAt, lists = {}) => buildCuttings({ roads: [ROAD(1, LONG)], buildings: [], heightAt, ...lists });
const theCutting = (cuttings) => cuttings.find((c) => c.side === 1);

test('buildCuttings_runIn_freeEndsFadeIn_deadEndsTaper', () => {
  const heightAt = BANK(44, 74);
  const faded = theCutting(bankOver(heightAt));
  const plain = theCutting(bankOver(heightAt, { runInSkip: ['1:1:0'] }));
  assert.deepEqual(faded.free, [true, true], 'the road runs on past both ends');
  assert.deepEqual([...CUTTING.runInSkip], [], 'nothing is skipped yet');
  // the fade holds every top between the ground at its wall foot and the plain bake, and reaches full D m in
  // (#2621: a quarter of the length per end when both ends fade, runIn when it is shorter; #2801: and the wall's rise over
  // endSlope when that is longer, at most the half of the length that keeps a plateau)
  const length = (faded.pts.length - 1) * CUTTING.sample;
  const D = Math.min(length / 2, Math.max(Math.min(CUTTING.runIn, length / 4), 7 / CUTTING.endSlope));
  for (let i = 0; i < faded.pts.length; i++) {
    const [x, , floor, top] = faded.pts[i];
    const [wx, wz] = wallPoint(faded, i);
    assert.ok(top <= plain.pts[i][3] + 1e-9 && top >= Math.max(floor, heightAt(wx, wz)) - 1e-9,
      `x ${x}: faded ${top}, plain ${plain.pts[i][3]}, ground ${heightAt(wx, wz).toFixed(2)}`);
    if (Math.min(i, faded.pts.length - 1 - i) * CUTTING.sample >= D) {
      assert.equal(top, plain.pts[i][3], `x ${x}: past the fade the top is the plain bake's`);
    }
  }
  // a tunnel stub past the run's end: that end stops against it and tapers (#2801) -- it stood square, a 7 m wall rising out
  // of the ground within one sample -- while the plain bake of the skip list still stands square
  const stubbed = theCutting(bankOver(heightAt, { tunnels: STUB }));
  const stubbedPlain = theCutting(bankOver(heightAt, { tunnels: STUB, runInSkip: ['1:1:0'] }));
  assert.deepEqual(stubbed.free, [true, false]);
  const last = stubbed.pts.length - 1;
  assert.equal(stubbed.pts[last][3], stubbedPlain.pts[last][3], 'the dead end itself stays on the ground');
  assert.ok(stubbedPlain.pts[last - 1][3] > 6, 'the skip list keeps the old square end');
  for (let i = last; i > 0 && stubbed.pts[i][3] < stubbedPlain.pts[i][3]; i--) {
    const rise = stubbed.pts[i - 1][3] - stubbed.pts[i][3];
    assert.ok(rise <= CUTTING.endSlope * CUTTING.sample + 0.02, `sample ${i} of the dead end rises ${rise} m in one step`);
  }
  assert.ok(stubbed.pts[last - 2][3] < stubbedPlain.pts[last - 2][3], 'the dead end tapers over more than one sample');
  // a listed id fades its dead ends over runIn like a free end (PR#2387's ramps, D = CUTTING.runIn, which the data pins)
  const listed = theCutting(bankOver(heightAt, { tunnels: STUB, runInCuttings: ['1:1:0'] }));
  assert.equal(listed.pts[last][3], stubbedPlain.pts[last][3], 'the dead end itself stays on the ground');
  for (let i = last - 2; i < last; i++) {
    assert.ok(listed.pts[i][3] < stubbedPlain.pts[i][3], `sample ${i} fades in from the dead end`);
  }
});

// a bank of `height` m between `from` and `to` that rises and falls over 12 m at either end, like a hill's, not like a cliff:
// the cutting's own top is the ground read at the probe, and a cliff's smoothed steps would add their steepness to the fade's
const hill = (from, to, height) => (x, z) => (z <= 6 ? 0 : height * Math.min(1, Math.max(0, (x - from) / 12), Math.max(0, (to - x) / 12)));

test('buildCuttings_shortTwoFreeEndedCutting_keepsAPlateauAndAGentleFade', () => {
  // #2621 cause C: a short cutting with two FREE ends used to fade over half its length from each end, so it never
  // reached a plateau -- the Seilergraben's last 22 m drew a free-standing triangle (0.5 - 9.8 - 0.5 m). Both ends
  // fade over a quarter of the length each. #2801: but a quarter of 16 m is 4 m for 4.3 m of wall, 1.1 m per m, which the
  // patrol reads as a step (cuttingEnd, 20 of the frame's short walls): the fade is at least wall / endSlope long, as far
  // as that leaves a plateau of CUTTING.plateau m.
  const heightAt = hill(36, 64, 9);
  const cutting = theCutting(bankOver(heightAt));
  const plain = theCutting(bankOver(heightAt, { runInSkip: ['1:1:0'] }));
  assert.deepEqual(cutting.free, [true, true]);
  const n = cutting.pts.length;
  const length = (n - 1) * CUTTING.sample;
  assert.ok(length >= CUTTING.minLength && length <= 32, `a short cutting: ${length} m`);
  const full = cutting.pts.map((_, i) => i).filter((i) => cutting.pts[i][3] === plain.pts[i][3]);
  assert.ok(full.length > 0, 'no sample of the cutting reaches full top');
  // ... and the plateau is a plateau, not a spike: patrol checkWallFree needs 4 m of it
  const span = cutting.pts[full[full.length - 1]][0] - cutting.pts[full[0]][0];
  assert.ok(span >= CUTTING.plateau - 1e-9, `plateau ${span} m`);
  // the fade itself -- how much of the plain bake's rise over the ground is built -- rises no steeper than the limit, except
  // where the plateau forbids a gentler one
  const ground = (c, i) => heightAt(...wallPoint(c, i));
  const rise = Math.max(...plain.pts.map((pt, i) => Math.max(pt[2], pt[3]) - ground(plain, i)));
  const room = (length - CUTTING.plateau) / 1.8;
  let slope = 0;
  for (let i = 1; i < n; i++) {
    const built = (k) => (cutting.pts[k][3] - ground(cutting, k)) / Math.max(1e-9, plain.pts[k][3] - ground(plain, k));
    if (plain.pts[i][3] - ground(plain, i) < 1 || plain.pts[i - 1][3] - ground(plain, i - 1) < 1) continue;
    slope = Math.max(slope, Math.abs(built(i) - built(i - 1)) * rise / CUTTING.sample);
  }
  assert.ok(slope <= Math.max(CUTTING.endSlope, rise / room) + 0.05, `a fade of ${slope} m per m`);
  for (const [i, [x, , floor, top]] of cutting.pts.entries()) {
    if (full.includes(i)) assert.equal(top, plain.pts[i][3], `x ${x}: past the fade the top is the plain bake's`);
    assert.ok(top >= floor - 1e-9, `top ${top} under the floor ${floor} at x ${x}`);
  }
});

test('buildCuttings_shortWallWithTwoFreeEnds_fadeStaysUnderTheLimit', () => {
  // the 16 m wall of #2801 (Rämistrasse's neighbour at (1035, -293)): 5.5 m of wall, a quarter fade of 4 m was 1.4 m per m
  const heightAt = hill(34, 66, 5.5);
  const cutting = theCutting(bankOver(heightAt));
  assert.deepEqual(cutting.free, [true, true]);
  assert.ok((cutting.pts.length - 1) * CUTTING.sample <= 24, 'a short wall');
  for (let i = 1; i < cutting.pts.length; i++) {
    const step = Math.abs(cutting.pts[i][3] - cutting.pts[i - 1][3]) / CUTTING.sample;
    assert.ok(step <= 1.0, `step ${i}: ${step} m per m, the patrol's cuttingEnd limit`);
  }
});

test('buildCuttings_oneFreeEnd_fadesOverRunIn', () => {
  // one free end fades over min(runIn, length): the whole length, however short -- unchanged by #2621. The tunnel
  // stub past the run's end makes that end dead, which tapers too since #2801, over 9 / endSlope m; the free one keeps its D.
  const heightAt = (x, z) => (z <= 6 || x < 44 || x > 60 ? 0 : 9);
  const stub = { at: (x) => (x >= 62 ? { floor: 0 } : null), portals: [] };
  const tunnelled = theCutting(bankOver(heightAt, { tunnels: stub }));
  assert.deepEqual(tunnelled.free, [true, false]);
  const plain = theCutting(bankOver(heightAt, { tunnels: stub, runInSkip: ['1:1:0'] }));
  const n = tunnelled.pts.length;
  const length = (n - 1) * CUTTING.sample;
  const D = Math.min(length, Math.max(CUTTING.runIn, 9 / CUTTING.endSlope));
  for (const [i, [x, , floor, top]] of tunnelled.pts.entries()) {
    if (i * CUTTING.sample >= D && (n - 1 - i) * CUTTING.sample >= D) assert.equal(top, plain.pts[i][3], `x ${x}: past the fades the top is the plain bake's`);
    assert.ok(top >= floor - 1e-9, `top ${top} under the floor ${floor} at x ${x}`);
  }
});

test('buildCuttings_plainHillside_none', () => {
  // 1:4 up towards +z: the bank at the probe is 3 m, but the ground keeps rising to the slope check, so nothing of it is a wall
  assert.deepEqual(cuttingsOf({ heightAt: (x, z) => z / 4 }), []);
});

test('buildCuttings_bankBelowRise_none', () => {
  assert.deepEqual(cuttingsOf({ heightAt: trench(CUTTING.rise - 0.5) }), []);
});

test('buildCuttings_bankDipsToTwo_continues', () => {
  // 2 m is under `rise` but over `keep`: a run that has started carries on through the dip instead of breaking in two
  const shallow = (x, z) => (Math.abs(z) <= 6 ? 0 : (x >= 40 && x <= 50 ? 2 : 7));
  const cuttings = cuttingsOf({ heightAt: shallow });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
  for (const cutting of cuttings) assert.deepEqual(spanOf(cutting), [0, 100]);
});

test('buildCuttings_shortRun_dropped', () => {
  // a 10 m deep stretch, under minLength: a wall that short is a modelling accident, not a cutting
  const brief = (x, z) => (Math.abs(z) > 6 && x >= 40 && x <= 50 ? 7 : 0);
  assert.deepEqual(cuttingsOf({ heightAt: brief }), []);
});

// #2635: a bank `height` m tall from x 44 to `to`, on side 1 of the 200 m road
const tallBank = (height, to) => (x, z) => (z <= 6 || x < 44 || x > to ? 0 : height);

test('buildCuttings_tallShortRunWithTwoFreeEnds_dropped', () => {
  // 12 m of wall over a 28 m run (0.429) stands free like an arch: the Seilergraben case, 10.5 m over 22 m
  assert.deepEqual(bankOver(tallBank(12, 62)), []);
});

test('buildCuttings_lowerOrLongerRun_kept', () => {
  assert.equal(bankOver(tallBank(9, 62)).length, 1);    // 9 m over 28 m: 0.321
  assert.equal(bankOver(tallBank(12, 90)).length, 1);   // 12 m over 56 m: 0.214
});

test('buildCuttings_tallShortRunWithADeadEnd_kept', () => {
  const stub = { at: (x) => (x >= 62 ? { floor: 0 } : null), portals: [] };
  const cuttings = bankOver(tallBank(12, 60), { tunnels: stub });
  assert.deepEqual(cuttings.map((c) => c.free), [[true, false]]);
});

test('buildCuttings_tallShortPieceOfAChain_joinsBeforeTheRule', () => {
  // the way changes at x 66: the 22 m piece before it is part of one long wall, so the rule sees the joined 68 m
  const roads = [ROAD(1, [[0, 0], [66, 0]]), ROAD(2, [[66, 0], [200, 0]])];
  const cuttings = buildCuttings({ roads, buildings: [], heightAt: tallBank(12, 110) });
  assert.equal(cuttings.length, 1);
  assert.ok(spanOf(cuttings[0])[0] < 50 && spanOf(cuttings[0])[1] > 100, JSON.stringify(spanOf(cuttings[0])));
});

test('standsFree_withoutFreeEnds_isFalse', () => {
  const pts = [[0, 0, 0, 12], [2, 0, 0, 12]];
  assert.equal(standsFree({ pts, free: [true, true] }), true);
  assert.equal(standsFree({ pts, free: [true, false] }), false);
  assert.equal(standsFree({ pts }), false);
});

test('buildCuttings_sideStreet_splitsTheWall', () => {
  // the side street climbs out of the cutting towards -z: no wall may stand across it, and its ramp keeps the original ground
  const roads = [ROAD(1, STRAIGHT), ROAD(2, [[50, 0], [50, -60]])];
  const cuttings = buildCuttings({ roads, buildings: [], heightAt: SEVEN });
  const facing = sideOf(cuttings, -1);
  assert.equal(facing.length, 2, JSON.stringify(facing.map((c) => [c.id, spanOf(c)])));
  for (const cutting of facing) {
    for (const [x] of wallPointsOf(cutting)) {
      assert.ok(Math.abs(x - 50) > HW + CUTTING.kerb, `wall point at x ${x} stands across the side street`);
    }
  }
  // the far side of the main road is nowhere near the side street, so its wall runs on whole
  assert.equal(sideOf(cuttings, 1).length, 1);
  assert.deepEqual(spanOf(sideOf(cuttings, 1)[0]), [0, 100]);
});

test('buildCuttings_pedestrianSideStreet_splitsTheWall', () => {
  // #2654: a pedestrian way the car drives (the Schipfe, branching off the Oetenbachgasse at its floor) is a side street
  // like any other: no wall stands across it. Walls are still only looked for along DRIVABLE roads, but the side streets
  // they give way to are every way the car fits on (isDrivable, zuerich-patrol-route.js)
  const roads = [ROAD(1, STRAIGHT), ROAD(2, [[50, 0], [50, -60]], { cls: 'pedestrian', w: 5 })];
  const facing = sideOf(buildCuttings({ roads, buildings: [], heightAt: SEVEN }), -1);
  assert.equal(facing.length, 2, JSON.stringify(facing.map((c) => [c.id, spanOf(c)])));
  for (const cutting of facing) {
    for (const [x] of wallPointsOf(cutting)) {
      assert.ok(Math.abs(x - 50) >= 2.5 + CUTTING.kerb - 1e-9, `wall point at x ${x} stands across the pedestrian way`);
    }
  }
});

test('buildCuttings_footpathSideStreet_wallRunsOn', () => {
  // a footway or a lane narrower than the car is no side street for the car: the wall runs on over it
  for (const extra of [{ cls: 'footway', w: 3 }, { cls: 'pedestrian', w: 2 }]) {
    const roads = [ROAD(1, STRAIGHT), ROAD(2, [[50, 0], [50, -60]], extra)];
    const facing = sideOf(buildCuttings({ roads, buildings: [], heightAt: SEVEN }), -1);
    assert.equal(facing.length, 1, `${extra.cls} w ${extra.w}: ${JSON.stringify(facing.map((c) => [c.id, spanOf(c)]))}`);
  }
});

test('buildCuttings_twinCarriageways_noInnerWall', () => {
  // the trench floor reaches past both carriageways: each road is walled on its outer side only
  const roads = [ROAD(1, STRAIGHT), ROAD(2, [[0, 6], [100, 6]])];
  const heightAt = (x, z) => (z >= -6 && z <= 12 ? 0 : 7);
  const cuttings = buildCuttings({ roads, buildings: [], heightAt });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, c.side, spanOf(c)])));
  assert.equal(cuttings.find((c) => c.road === 1).side, -1);
  assert.equal(cuttings.find((c) => c.road === 2).side, 1);
});

test('buildCuttings_twinCarriagewaysInANarrowTrench_dropsTheInnerWall', () => {
  // the ground rises right behind the second carriageway, so the first road's probe reads the bank over it: the wall line would
  // stand in the other carriageway, and the drop rule is all that keeps it out
  const roads = [ROAD(1, STRAIGHT), ROAD(2, [[0, 6], [100, 6]])];
  const heightAt = (x, z) => (z >= -6 && z <= 11 ? 0 : 7);
  const cuttings = buildCuttings({ roads, buildings: [], heightAt });
  assert.deepEqual(cuttings.map((c) => [c.road, c.side]), [[1, -1], [2, 1]],
    JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
});

// #2837: a street along the top of the wall that comes down towards the lower one: 5 m over it at x = 0, 1 m at x = 100. Behind its lower half the hill goes on.
const upper = (x) => 5 - 0.04 * x;
const falling = (x, z) => (z <= 6 ? 0 : z <= 14 ? upper(x) : upper(x) + (x > 56 ? 8 : 0));
test('buildCuttings_streetOnTheBenchComingDown_theStartedWallRunsOnToKeep', () => {
  const beside = ROAD(2, [[0, 10], [100, 10]], { w: 7 });
  const [wall] = sideOf(cuttingsOf({ roads: [...ROADS, beside], heightAt: falling }), 1);
  assert.equal(wall?.road, 1, 'no wall between the two streets');
  const end = spanOf(wall)[1];
  assert.ok(upper(end) >= CUTTING.keep - 0.1 && upper(end) < 2, `it ends at x ${end}, the street ${upper(end).toFixed(2)} m over the floor`);
  // and it stands clear of that street's carriageway (from z = 6.5 on)
  for (const [, z] of wallPointsOf(wall)) assert.ok(z <= 6.5 - CUTTING.clear + 0.01, `${z}`);
});

test('buildCuttings_streetTwoAndAHalfMetresUp_startsNoWall', () => {
  const level = (x, z) => (z <= 6 ? 0 : 2.5);
  assert.deepEqual(sideOf(cuttingsOf({ roads: [...ROADS, ROAD(2, [[0, 10], [100, 10]], { w: 7 })], heightAt: level }), 1), []);
});

test('createCuttingIndex_roadAt_wallInsideTheCarriageway_itsRibbonStaysOnTheFloor', () => {
  const wall = { id: '1:1:0', road: 1, hw: 3, side: 1, kerbs: [-0.6, -0.6, -0.6], pts: [[0, 0, 5, 9], [2, 0, 5, 9], [4, 0, 5, 9]] };
  const index = createCuttingIndex([wall]);
  assert.equal(index.roadAt(2, 3, () => 9, 1), 5, 'the ribbon\'s own edge, 0.6 m behind the wall');
  assert.equal(index.roadAt(2, 3, () => 9, 2), 9, 'the street on the bench');
});

test('createCuttingIndex_mouthFloorAt_rightBehindAnUnderpassesMouth_isTheRampsFloor', () => {
  const ramp = { id: 'u1:0:0', road: 1, roads: [1], hw: 3, side: 1, mouth: true, pts: [[0, 0, 5, 9], [2, 0, 5.2, 9], [4, 0, 5.4, 9]] };
  const index = createCuttingIndex([ramp]);
  for (const x of [0, -0.01, -0.3]) assert.equal(index.mouthFloorAt(x, 2, 5.1), 5, `at ${x}`);
  assert.equal(index.mouthFloorAt(-0.3, 2, 9), null, 'a car up on the square');
  assert.equal(index.floorAt(-0.3, 2), null, 'and a sidewalk up there stays there');
  assert.equal(index.mouthFloorAt(-1, 2, 5.1), null, 'the tube\'s from there on');
  assert.equal(createCuttingIndex([{ ...ramp, mouth: false }]).mouthFloorAt(-0.01, 2, 5.1), null);
});

test('createCuttingIndex_pavedStripToATwin_hasNoBench', () => {
  const strip = { id: 'u1:0:0', road: 1, hw: 3, side: 1, kerbs: [0.6, 0.6, 0.6], pts: [[0, 0, 5, 4.65], [2, 0, 5, 4.65], [4, 0, 5, 4.65]] };
  const index = createCuttingIndex([strip]);
  assert.equal(index.groundAt(2, 0, () => 4), 5, 'the floor');
  assert.equal(index.groundAt(2, 8, () => 4), null, 'the other street has its own ground');
  assert.equal(index.liftAt(2, 8, 4), 4);
});

test('buildCuttings_buildingAtKerb_dropsItsSamples', () => {
  const ring = [[30, 5.5], [60, 5.5], [60, 20], [30, 20]];
  const cuttings = buildCuttings({ roads: ROADS, buildings: [{ ring }], heightAt: SEVEN });
  for (const cutting of sideOf(cuttings, 1)) {
    for (const [x, z] of wallPointsOf(cutting)) {
      assert.ok(ringGap(ring, x, z) >= CUTTING.houseGap, `wall point (${x}, ${z}) is ${ringGap(ring, x, z)} m off the house`);
    }
  }
  assert.ok(sideOf(cuttings, 1).length >= 1);
  assert.equal(sideOf(cuttings, -1).length, 1);
});

// #2684 split: a run that stops against a house keeps its top to the house -- the house carries the wall on.
test('buildCuttings_deadEndAtAHouse_keepsItsTopToTheHouse', () => {
  const ring = [[60, 5.6], [80, 5.6], [80, 20], [60, 20]];   // footprint at the side-1 wall line (5.5 m)
  const housed = sideOf(buildCuttings({ roads: ROADS, buildings: [{ ring }], heightAt: SEVEN }), 1);
  const before = housed.find((c) => c.pts.at(-1)[0] < 60);
  assert.ok(before, JSON.stringify(housed.map((c) => [c.id, spanOf(c)])));
  assert.equal(before.free[1], false, 'the end against the house is dead');
  const [, , floor, top] = before.pts.at(-1);
  assert.ok(top - floor > 6.5, `end sample top ${top} over floor ${floor}: the wall reaches the house at full height`);
  // the road's own ends (nothing runs on) stay plain, as buildCuttings_roadInSevenMetreTrench pins
  assert.ok(Math.abs(before.pts[0][3] - before.pts[0][2]) < 0.05);
});

test('buildCuttings_ends_fallToTheGround', () => {
  for (const cutting of cuttingsOf()) {
    for (const k of [0, cutting.pts.length - 1]) {
      const [, , floor, top] = cutting.pts[k];
      const [wx, wz] = wallPoint(cutting, k);
      assert.ok(Math.abs(top - Math.max(floor, SEVEN(wx, wz))) < 0.005, `end sample ${k}: top ${top}, floor ${floor}`);
    }
  }
});

// #2123: the ground at a run's end can read below the road's floor there (a dip, a culvert), and the run-in fades towards that
// ground -- the faded top has to hold the floor like every top here does, or the wall renders an inverted quad where it does not.
test('buildCuttings_groundBelowTheFloorAtARunsEnd_topHoldsTheFloor', () => {
  const culvert = (x, z) => (Math.abs(z) <= 6 ? (x <= 8 && Math.abs(z) >= 5 ? -2 : 0) : 7);
  for (const cutting of cuttingsOf({ heightAt: culvert })) {
    for (const [x, , floor, top] of cutting.pts) {
      assert.ok(top >= floor, `top ${top} under the floor ${floor} at x ${x}`);
    }
  }
});

test('buildCuttings_tunnelSamples_skipped', () => {
  // #1940 owns the ground in a tube and in a hill portal's cutting
  const tunnels = { at: (x) => (x >= 40 && x <= 60 ? { floor: 0 } : null), portals: [] };
  for (const cutting of cuttingsOf({ tunnels })) {
    for (const [x] of cutting.pts) assert.ok(x < 40 || x > 60, `sample at x ${x} lies in the tube`);
  }
  // the ring reaches a metre past the stretch asked about: a point exactly on a ring edge may fall either way (pointInRing)
  const portal = { cls: 'hill', ring: [[39, -20], [61, -20], [61, 20], [39, 20]] };
  for (const cutting of cuttingsOf({ tunnels: { at: () => null, portals: [portal] } })) {
    for (const [x] of cutting.pts) assert.ok(x < 40 || x > 60, `sample at x ${x} lies in the portal's cutting`);
  }
});

// ---- #2621 Task 4: a tube owns the ground only where it runs near the road ----
// The Hirschengraben rail tube passes 12-13 m under the Weinbergstrasse; the wall it used to knock out stands over
// it in the real street. A sample drops only where the tube's ceiling (floor + CEILING of its kind) reaches up to
// within CUTTING.rise of the road's own floor, or where a hill portal's cutting owns the ring outright.

test('buildCuttings_deepRailTube_keepsTheSamples', () => {
  // a 5 m bank with a rail tube 12 m under the road: the ceiling (-5 m) sits far under the floor, the wall runs whole
  const tube = { at: (x) => (x >= 40 && x <= 60 ? { tunnel: { kind: 'rail' }, floor: -12 } : null), portals: [] };
  const cuttings = cuttingsOf({ tunnels: tube });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
  for (const cutting of cuttings) assert.deepEqual(spanOf(cutting), [0, 100], cutting.id);
});

test('buildCuttings_shallowRailTube_ceilingWithinRise_dropsTheSamples', () => {
  // the ceiling at -3.5 + 7 = 3.5 m reaches within the rise (3 m) of the road's 0 m floor: #1940 owns the ground,
  // the wall gives way around the tube -- two runs per side, none of them crossing x 40 … 60
  const tube = { at: (x) => (x >= 40 && x <= 60 ? { tunnel: { kind: 'rail' }, floor: -3.5 } : null), portals: [] };
  const cuttings = cuttingsOf({ tunnels: tube });
  assert.equal(cuttings.length, 4, JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
  for (const cutting of cuttings) {
    for (const [x] of cutting.pts) assert.ok(x < 40 || x > 60, `${cutting.id}: sample at x ${x} lies in the tube`);
  }
});

// #2801: a rail tube lies UNDER the street, not in it. The Hirschengrabentunnel's ceiling (floor 18.3 + 7) reaches the Rämistrasse
// cutting's floor (25.3), so the centre line sits in its footprint -- but the wall stands on the hill beside it, with 13 m of
// ground over the tube's floor, and the terrain keeps its ground there (KEEP.rail 8.5 m over the floor).
const BESIDE = (floor) => ({ at: (x, z) => (x >= 40 && x <= 60 && Math.abs(z) <= 3 ? { tunnel: { kind: 'rail' }, floor } : null), portals: [] });

test('buildCuttings_railTubeUnderTheStreetOnly_theWallRunsOnBesideIt', () => {
  const heightAt = (x, z) => (Math.abs(z) <= 6 ? 0 : 12);   // the hill: 12 m over the floor of a tube at -3.5 (15.5 m of ground over it)
  const cuttings = buildCuttings({ roads: ROADS, buildings: [], heightAt, tunnels: BESIDE(-3.5) });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
  for (const cutting of cuttings) assert.deepEqual(spanOf(cutting), [0, 100], `${cutting.id} runs over the tube`);
});

test('tubeOwnsSample_railTube_ownsTheWallOnlyWhereItReachesTheFoot', () => {
  const ceiling = 7;
  const tube = (floor, reachesWall) => ({ at: (x, z) => (Math.abs(z) <= 3 || reachesWall ? { tunnel: { kind: 'rail' }, floor } : null), portals: [] });
  // the tube's footprint reaches the wall foot with 7.5 m of ground over its floor: the terrain cuts that ground away, so it owns the wall
  assert.equal(tubeOwnsSample(tube(-3.5, true), [50, 0], [50, 5.5], 0, 4), true);
  // ... with 13 m over its floor the ground stays, the wall stands on it
  assert.equal(tubeOwnsSample(tube(-3.5, true), [50, 0], [50, 5.5], 0, 12), false);
  // a footprint that does not reach the wall foot owns the centre line only, which a rail tube does not run in
  assert.equal(tubeOwnsSample(tube(-3.5, false), [50, 0], [50, 5.5], 0, 5.5), false);
  assert.equal(tubeOwnsSample(null, [50, 0], [50, 5.5], 0, 5.5), false);
  assert.ok(ceiling + -3.5 >= 0 - CUTTING.rise, 'the tube is shallow enough for tubeOwnsGround to own the centre line');
  // a road tube runs in the street: it owns the sample where it covers the centre line, whatever lies at the wall foot
  const road = { at: (x, z) => (Math.abs(z) <= 3 ? { tunnel: { kind: 'road' }, floor: -2 } : null), portals: [] };
  assert.equal(tubeOwnsSample(road, [50, 0], [50, 5.5], 0, 12), true);
  // a hill portal's cutting owns its ring outright, a rail tube there too
  const portal = { at: () => null, portals: [{ cls: 'hill', ring: [[40, -20], [60, -20], [60, 20], [40, 20]] }] };
  assert.equal(tubeOwnsSample(portal, [50, 0], [50, 5.5], 0, 12), true);
});

test('tubeOwnsGround_stubWithoutAKind_countsAsShallow', () => {
  // a tube record without a kind (the hand-made stubs of the tests) takes the road's ceiling, so it owns the ground
  // wherever it covers the point; a hit without a kind at all, likewise -- the deep rule must not throw on one
  const floor = 0;
  assert.equal(tubeOwnsGround({ at: () => ({ floor: 0 }), portals: [] }, 0, 0, floor), true);
  assert.equal(tubeOwnsGround({ at: () => ({ tunnel: { kind: 'road' }, floor: -20 }), portals: [] }, 0, 0, floor), false);
  assert.equal(tubeOwnsGround(null, 0, 0, floor), false);
});

test('buildCuttings_bridgeRoad_skipped', () => {
  assert.deepEqual(buildCuttings({ roads: [ROAD(1, STRAIGHT, { bridge: true })], buildings: [], heightAt: SEVEN }), []);
  assert.deepEqual(buildCuttings({ roads: [ROAD(1, STRAIGHT, { area: true })], buildings: [], heightAt: SEVEN }), []);
});

test('buildCuttings_undrivableClasses_skipped', () => {
  for (const cls of ['footway', 'path', 'steps', 'cycleway', 'pedestrian']) {
    assert.equal(DRIVABLE.has(cls), false, cls);
    assert.deepEqual(buildCuttings({ roads: [ROAD(1, STRAIGHT, { cls })], buildings: [], heightAt: SEVEN }), [], cls);
  }
  for (const cls of ['motorway', 'motorway_link', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified',
    'residential', 'service', 'living_street']) {
    assert.ok(DRIVABLE.has(cls), cls);
  }
});

// ---- the cutting index (Task 2) ----

const TRENCH_INDEX = createCuttingIndex(cuttingsOf());
const near = (value, want, slack = 0.05) => Math.abs(value - want) < slack;

test('createCuttingIndex_floorAt_insideTheCorridorIsTheFloor', () => {
  assert.ok(near(TRENCH_INDEX.floorAt(50, 3), 0), TRENCH_INDEX.floorAt(50, 3));
  assert.ok(near(TRENCH_INDEX.floorAt(50, -3), 0), TRENCH_INDEX.floorAt(50, -3));
  assert.equal(TRENCH_INDEX.floorAt(50, 9), null);          // past the wall line (hw 4 + kerb 1.5)
  assert.equal(TRENCH_INDEX.floorAt(200, 0), null);
});

test('createCuttingIndex_liftAt_raisesTheGroundFromBehindTheWallOutToTheProbe', () => {
  // #2621 (cause B): a grid point inside the carriageway (lat < hw) is never lifted -- the corridor clip ends square at
  // a dead end, and lifted corners there climbed out of the road as a shard. The lift starts at the carriageway edge
  // (hw) and reaches the wall line and out to the probe, so the bench behind the wall stays level at the top.
  assert.equal(TRENCH_INDEX.liftAt(50, 3, 0), 0, '1 m inside the carriageway edge (hw 4)');   // 1 m inside hw
  assert.equal(TRENCH_INDEX.liftAt(50, 1, 0), 0);
  assert.ok(near(TRENCH_INDEX.liftAt(50, 4.5, 0), 7), TRENCH_INDEX.liftAt(50, 4.5, 0));      // hw + 0.5, still lifted
  assert.ok(near(TRENCH_INDEX.liftAt(50, 10, 3), 7), TRENCH_INDEX.liftAt(50, 10, 3));
  assert.equal(TRENCH_INDEX.liftAt(50, 13, 3), 3);                                     // past hw + probe = 12
  assert.equal(TRENCH_INDEX.liftAt(50, 10, 9), 9);                                     // the ground there already stands higher
});

// #2123: the run-in -- the lift behind a cutting's wall fades in from the ground at a run's first and last sample to full at
// CUTTING.runIn m, never steeper than 0.7 m per m: at the mouth of a cutting the bench used to jump out of the ground within one
// sample, and the clip left shards of it standing (the Milchbuck ramp, between portals 40 and 49).
test('createCuttingIndex_liftAt_fadesInOverTheRunInAtARunsEnds', () => {
  const index = createCuttingIndex(cuttingsOf({ runInCuttings: ['1:-1:0', '1:1:0'] }));
  for (const [x, bound] of [[1, 0.7], [3, 0.7 * 3], [CUTTING.runIn - 1, 0.7 * (CUTTING.runIn - 1)]]) {
    const lift = index.liftAt(x, 5, 0);   // behind the wall line (hw 4 + kerb 1.5 = 5.5): the bench lift fades in
    assert.ok(lift <= bound + 0.01, `the lift ${lift.toFixed(2)} m at ${x} m from the run's end is steeper than 0.7 m per m`);
  }
  assert.ok(near(index.liftAt(CUTTING.runIn + 2, 5, 0), 7), `a point past runIn lifts fully (${index.liftAt(CUTTING.runIn + 2, 5, 0)})`);
  assert.ok(near(index.liftAt(100 - CUTTING.runIn - 2, 5, 0), 7), 'the last sample fades out the same way');
});

test('createCuttingIndex_seatAt_onADeadEndsEndEdge_seatsTheCornersOnTheirOwnGround', () => {
  // #2621 (cause B): the corridor clip ends square at a dead end; a point on that end edge inside the carriageway
  // is ground beside the corridor, so the seating moves the split's corners onto their own unlifted ground
  // instead of letting the lifted interpolation of the mesh stand a shard of terrain over the road.
  const dead = { id: '1:1:0', road: 1, hw: 3.5, side: 1, free: [false, false],
    pts: [[10, 0, 20, 20], [12, 0, 20, 24], [14, 0, 20, 24], [16, 0, 20, 24], [18, 0, 20, 24]] };
  const index = createCuttingIndex([dead]);
  const corners = [[10, 26, 0], [14, 26, 0], [12, 26, 0]];   // as the mesh built them: lifted
  const grounds = [20.8, 20.9, 20.85];                       // their own unlifted ground
  const heights = index.seatAt(10, 0, corners, grounds);     // a split point on the corridor's start edge, lat 0
  assert.deepEqual(heights, grounds, 'the corners seat onto their own ground, not their lifted heights');
  const other = index.seatAt(14, 0, corners, grounds);       // mid-corridor: not beside it, nothing to seat
  assert.equal(other, null);
});

test('createCuttingIndex_groundAt_isTheFloorInTheCorridorAndTheTopOnTheBench', () => {
  assert.ok(near(TRENCH_INDEX.groundAt(50, 3, SEVEN), 0), TRENCH_INDEX.groundAt(50, 3, SEVEN));
  assert.ok(near(TRENCH_INDEX.groundAt(50, 8, SEVEN), 7), TRENCH_INDEX.groundAt(50, 8, SEVEN));
  assert.equal(TRENCH_INDEX.groundAt(50, 30, SEVEN), null);
});

test('createCuttingIndex_groundAt_onASideStreetIsNull', () => {
  const roads = [ROAD(1, STRAIGHT), ROAD(2, [[50, 0], [50, -60]])];
  const index = createCuttingIndex(buildCuttings({ roads, buildings: [], heightAt: SEVEN }));
  // clear of the junction itself, where the side street still runs inside the main road's own carriageway
  for (const z of [-10, -20, -40]) {
    assert.equal(index.groundAt(50, z, SEVEN), null, `the side street keeps its own ground at z ${z}`);
  }
});

test('createCuttingIndex_wallsNear_isARingJustBehindTheWallLine', () => {
  const rings = TRENCH_INDEX.wallsNear(50, 5, 2);
  assert.ok(rings.length > 0, 'no collision ring beside the wall');
  for (const ring of rings) {
    for (const [, z] of ring) {
      assert.ok(z >= HW + CUTTING.kerb - 1e-6 && z <= HW + CUTTING.kerb + CUTTING.ring + 1e-6, `ring point at z ${z}`);
    }
  }
  assert.deepEqual(TRENCH_INDEX.wallsNear(50, 200, 2), []);
});

test('createCuttingIndex_shapesAt_coversTheCorridorAndNothingElse', () => {
  const shapes = TRENCH_INDEX.shapesAt(50, 3);
  assert.ok(shapes.length > 0);
  for (const shape of shapes) {
    assert.equal(shape.ring.length, 3);
    assert.equal(shape.drops(50, 3, 0), true);
    for (const [, z] of shape.ring) assert.ok(Math.abs(z) <= HW + CUTTING.kerb + 1e-6, `shape point at z ${z}`);
  }
  assert.deepEqual(TRENCH_INDEX.shapesAt(50, 300), []);
});

test('createCuttingIndex_empty_answersNothing', () => {
  const index = createCuttingIndex();
  assert.deepEqual(index.cuttings, []);
  assert.equal(index.floorAt(0, 0), null);
  assert.equal(index.groundAt(0, 0, SEVEN), null);
  assert.equal(index.liftAt(0, 0, 5), 5);
  assert.deepEqual(index.shapesAt(0, 0), []);
  assert.deepEqual(index.wallsNear(0, 0, 10), []);
  assert.deepEqual(index.inBox({ x0: -10, x1: 10, z0: -10, z1: 10 }), []);
});

// #2391: a bend. The corridor is one mitred band, so the wedge on the outside of the joint at (10, 0) belongs to it like the rest.
const BEND = { id: '1:1:0', road: 1, hw: 4, side: 1, pts: [[0, 0, 5, 12], [10, 0, 5, 12], [17, -7, 5, 12]] };
const IN_THE_WEDGE = [10 + 3 * Math.sin(Math.PI / 8), 3 * Math.cos(Math.PI / 8)];   // 3 m out along the mitre

test('createCuttingIndex_atABend_theWedgeBelongsToTheCorridor', () => {
  const index = createCuttingIndex([BEND]);
  const [x, z] = IN_THE_WEDGE;
  assert.equal(index.floorAt(x, z), 5);
  assert.ok(index.shapesAt(x, z).some((shape) => pointInRing(x, z, shape.ring)), 'the terrain is not cut in the wedge');
});

test('createCuttingIndex_atABend_theBenchBehindTheWallRunsOn', () => {
  const [x, z] = [10 + 8 * Math.sin(Math.PI / 8), 8 * Math.cos(Math.PI / 8)];
  assert.equal(createCuttingIndex([BEND]).liftAt(x, z, 0), 12);
});

test('createCuttingIndex_pastTheEndsOfACutting_answersNothing', () => {
  const index = createCuttingIndex([BEND]);
  assert.equal(index.floorAt(-0.5, 2), null);
  assert.equal(index.liftAt(-0.5, 8, 0), 0);
});

test('createCuttingIndex_inBox_putsEveryStepInExactlyOneOfTwoAdjacentBoxes', () => {
  const west = { x0: -20, x1: 50, z0: -20, z1: 20 };
  const east = { x0: 50, x1: 120, z0: -20, z1: 20 };
  const key = ({ cutting, k }) => `${cutting.id}/${k}`;
  const inWest = TRENCH_INDEX.inBox(west).map(key);
  const inEast = TRENCH_INDEX.inBox(east).map(key);
  const steps = TRENCH_INDEX.cuttings.reduce((sum, cutting) => sum + cutting.pts.length - 1, 0);
  assert.equal(inWest.length + inEast.length, steps);
  assert.deepEqual([...inWest].filter((id) => inEast.includes(id)), []);
  assert.ok(inWest.length > 0 && inEast.length > 0);
});

// ---- #2621 Task 5: cuttings join across OSM way changes ----
// The tiler files each OSM way as its own road, so a street drawn from several ways gets a cutting per way and a
// notch wherever they meet (the 0.36 m V hole at the Weinbergstrasse way change). Cuttings whose wall feet meet end
// to end, on the same physical side, join into one before they are named and faded.
const JOINED = (x, z) => (Math.abs(z) <= 6 ? 0 : 7);   // the trench runs under every way at once

test('buildCuttings_waysEndToEnd_joinIntoOneCutting', () => {
  // two roads end to end, their wall feet 0.4 m apart: one cutting per side, spanning both, no edge at the joint
  const roads = [ROAD(1, [[0, 0], [100, 0]]), ROAD(2, [[100.4, 0], [200.4, 0]])];
  const cuttings = buildCuttings({ roads, buildings: [], heightAt: JOINED });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
  for (const cutting of cuttings) {
    assert.deepEqual(spanOf(cutting), [0, 200.4], cutting.id);
    assert.deepEqual(cutting.free, [false, false], cutting.id);   // the outer ends: the roads end there
    const joint = cutting.pts.findIndex(([x]) => Math.abs(x - 100.2) < 1);
    assert.ok(joint > 0, cutting.id);
    assert.ok(Math.abs(cutting.pts[joint][3] - 7) < 0.05, `${cutting.id}: joint top ${cutting.pts[joint][3]}`);
    // the wall runs on over the joint; only the outer dead ends rise out of the ground (7 m over 7 / endSlope m, #2801)
    for (const [x, , , top] of cutting.pts) {
      if (Math.min(x, 200.4 - x) < 7 / CUTTING.endSlope + CUTTING.sample) continue;
      assert.ok(Math.abs(top - 7) < 0.05, `${cutting.id}: top ${top} at x ${x}`);
    }
  }
});

test('buildCuttings_wayDrawnTheOtherWay_joinsToo', () => {
  // the second road drawn from far to near: its east bank is side -1, and the merge reverses it into the chain
  const roads = [ROAD(1, [[0, 0], [100, 0]]), ROAD(2, [[200.4, 0], [100.4, 0]])];
  const cuttings = buildCuttings({ roads, buildings: [], heightAt: JOINED });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, c.side, spanOf(c)])));
  for (const cutting of cuttings) {
    assert.deepEqual(spanOf(cutting), [0, 200.4], cutting.id);
    const joint = cutting.pts.findIndex(([x]) => Math.abs(x - 100.2) < 1);
    assert.ok(Math.abs(cutting.pts[joint][3] - 7) < 0.05, `${cutting.id}: joint top ${cutting.pts[joint][3]}`);
  }
});

test('buildCuttings_waysMeetingInABend_joinAtTheirSharedNode', () => {
  // #2801: the Rämistrasse at (392, 348): two ways meet at one node and the street bends there, so the mitred wall feet fall
  // 2.0 m apart (5.5 m out along two normals 24 degrees apart: 2.3 m) -- more than JOIN_END -- although the centre lines end at
  // one point. The walls are one wall; before, each ended in a dead end 4 m high at the node.
  const around = [[0, 0], [100, 0], [190, 40]];
  const near = (x, z) => {
    let best = Infinity;
    for (let i = 1; i < around.length; i++) {
      const [ax, az] = around[i - 1];
      const [ex, ez] = [around[i][0] - ax, around[i][1] - az];
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
      best = Math.min(best, Math.hypot(x - ax - ex * u, z - az - ez * u));
    }
    return best;
  };
  const trough = (x, z) => (near(x, z) <= 6 ? 0 : 7);
  const roads = [ROAD(1, [around[0], around[1]]), ROAD(2, [around[1], around[2]])];
  const cuttings = buildCuttings({ roads, buildings: [], heightAt: trough });
  // the outer side of the bend (the inner one is cut short by the other way's carriageway, as a side street is): one wall over the node
  const outer = sideOf(cuttings, -1);
  assert.equal(outer.length, 1, JSON.stringify(cuttings.map((c) => [c.id, c.side, spanOf(c)])));
  assert.ok(spanOf(outer[0])[0] < 1 && spanOf(outer[0])[1] > 185, JSON.stringify(spanOf(outer[0])));
  const joint = outer[0].pts.findIndex(([x, z]) => Math.hypot(x - 100, z) < 2.5);
  assert.ok(joint > 0 && joint < outer[0].pts.length - 1, 'a joint sample at the node');
  assert.ok(Math.abs(outer[0].pts[joint][3] - 7) < 0.05, `joint top ${outer[0].pts[joint][3]}`);
});

test('buildCuttings_apartOrDifferentWidth_stayTwo', () => {
  // 3 m apart: no chain; and a road half a metre wider does not chain either (the walls would not meet)
  const apart = buildCuttings({ roads: [ROAD(1, [[0, 0], [100, 0]]), ROAD(2, [[103, 0], [203, 0]])], buildings: [], heightAt: JOINED });
  assert.equal(apart.length, 4, JSON.stringify(apart.map((c) => [c.id, spanOf(c)])));
  const wide = buildCuttings({ roads: [ROAD(1, [[0, 0], [100, 0]]), ROAD(2, [[100.4, 0], [200.4, 0]], { w: 10 })],
    buildings: [], heightAt: JOINED });
  assert.equal(wide.length, 4, JSON.stringify(wide.map((c) => [c.id, spanOf(c)])));
});

test('buildCuttings_chainOfThreeWays_isOneCutting', () => {
  const roads = [ROAD(1, [[0, 0], [100, 0]]), ROAD(2, [[100.4, 0], [200.4, 0]]), ROAD(3, [[200.8, 0], [300.8, 0]])];
  const cuttings = buildCuttings({ roads, buildings: [], heightAt: JOINED });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
  for (const cutting of cuttings) assert.deepEqual(spanOf(cutting), [0, 300.8], cutting.id);
});
