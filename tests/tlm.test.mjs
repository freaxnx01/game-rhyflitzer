import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tlmProfile, bridgeDeckAt, bridgeSurfaceAt, bridgeDeckOffset, DECK_OFFSET, tlmUnderAt, tlmFloorTarget, fineWeight, FINE_BANK, profileY, UNDERPASS, TLM_RAIL_TOP, TLM_CLEAR_MIN, TLM_FINE, TLM_UNDER_REACH, EMBANK, embankAt, streamBankCap } from '../world.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('tlm constants', () => {
  assert.equal(TLM_RAIL_TOP, 0.3); assert.equal(TLM_CLEAR_MIN, 3.0); assert.equal(TLM_UNDER_REACH, 8);
  assert.deepEqual(TLM_FINE, { inner: 16, outer: 28, r: 4 });
});
test('tlmProfile_pinsEnds_andKeepsMiddle', () => {
  const p = tlmProfile([[0, 5], [10, 5], [20, 5], [30, 5], [40, 5]], 40, 3, 4);
  assert.equal(p[0][0], 0); assert.equal(p[0][1], 3); assert.equal(p.at(-1)[0], 40); assert.equal(p.at(-1)[1], 4);
  close(profileY(p, 20), 5); close(profileY(p, 8), 5); close(profileY(p, 32), 5);
});
test('tlmProfile_shortDeck_blendIsQuarter', () => {
  const p = tlmProfile([[0, 5], [4, 5], [8, 5], [12, 5], [16, 5]], 16, 3, 3);
  close(profileY(p, 4), 5); close(profileY(p, 12), 5); close(profileY(p, 2), 4);
});
test('tlmProfile_gapInSamples_interpolates', () => {
  const p = tlmProfile([[30, 6], [0, 2], [10, 4], [40, 8]], 40, 2, 8);
  const y = profileY(p, 20); assert.ok(y > 4 && y < 6, String(y));
  assert.deepEqual(p.map(q => q[0]), [...p.map(q => q[0])].sort((a, b) => a - b));
});
test('bridgeSurfaceAt_withProf_followsProfile', () => {
  const b = { len: 20, prof: [[0, 1], [20, 3]] };
  close(bridgeSurfaceAt(b, 10), 2); close(bridgeDeckAt(b, 10), 2 - DECK_OFFSET);
});
test('bridgeSurfaceAt_withoutProf_unchanged', () => {
  const b = { len: 20, h0: 1, h1: 3 };
  close(bridgeDeckAt(b, 10), 2); close(bridgeSurfaceAt(b, 10), 2 + bridgeDeckOffset(b, 10)); close(bridgeSurfaceAt(b, 10), 2.3);
});
test('tlmUnderAt_twoCandidates_picksNearestRoad', () => {
  assert.equal(tlmUnderAt([[3, 0, 4, 'road'], [6, 0, 9, 'road'], [1, 0, 7, 'rail']], 0, 0), 4);
});
test('tlmUnderAt_beyondReach_null', () => {
  assert.equal(tlmUnderAt([[9, 0, 4, 'road']], 0, 0), null);
  assert.equal(tlmUnderAt([], 0, 0), null);
});
test('tlmFloorTarget_realRoadWins', () => {
  close(tlmFloorTarget(30, 20, 21), 20 - 0.04);
});
test('tlmFloorTarget_lowUnderpass_keepsClearMin', () => {
  close(tlmFloorTarget(24, 21, 10), 24 - 1.2 - 3.0 - 0.04);
});
test('fineWeight_perCentreRadii', () => {
  const c = [{ x: 0, z: 0, inner: 16, outer: 28 }];
  assert.equal(fineWeight(10, 0, c), 1); assert.equal(fineWeight(30, 0, c), 0);
  assert.equal(fineWeight(40, 0, [[0, 0]]), 1); assert.equal(fineWeight(FINE_BANK.outer, 0, [[0, 0]]), 0);
});
test('fineCells_objectCentres_useOwnOuter', async () => {
  const { fineCells } = await import('../world.js');
  const G = { x0: 0, z0: 0, dx: 16, dz: 16, nx: 20, nz: 20 };
  const small = fineCells([{ x: 160, z: 160, inner: 16, outer: 28 }], G);
  const big = fineCells([{ x: 160, z: 160, inner: 48, outer: 72 }], G);
  assert.ok(small.length > 0 && small.length < big.length, `${small.length} vs ${big.length}`);
  assert.deepEqual(fineCells([[160, 160]], G), big);
  const both = fineCells([{ x: 160, z: 160, inner: 16, outer: 28 }, [160, 160]], G, 72);
  const key = (a) => a.map(String).sort();
  assert.deepEqual(key(both), key(big));
});
test('roadwayGround_takesTheHighestPointAcrossTheCarriageway', async () => {
  const { roadwayGround } = await import('../world.js');
  const pts = [[0, 0], [0, 100]];                       // a road along +z; the ground rises 0.5 m per m to +x
  close(roadwayGround((x) => 10 + 0.5 * x, pts, 40, 3), 11.5);
  close(roadwayGround((x, z) => 10 + 0.1 * z, pts, 40, 3), 14);   // flat across: the centre line's own height
});
test('armTail_continuesTheRampUntilItClearsTheCarriageway', async () => {
  const { armTail, cutFloor, UNDERPASS } = await import('../world.js');
  const a = { t: 0, flat: 0, f0: 0, reach: [0, 10], stop: ['end', 'ground'], grade: 0.08, pts: [[0, 0], [0, 100]], hw: 3 };   // floor 0.8 at the reach end
  const [t0, t1] = armTail(a, () => 1.6, 100, []);
  assert.equal(t0, 0);                                  // a side that stops on its piece end gets no tail
  assert.ok(cutFloor(a, 10 + t1) >= 1.6 - 1e-9 && cutFloor(a, 10 + t1 - 1) < 1.6, String(t1));   // 10 m of tail
  assert.equal(armTail(a, (s) => cutFloor(a, s), 100, [])[1], 0);   // nothing above the floor: no tail
  const [, cut] = armTail(a, () => 1.6, 100, [[0, 20]]);            // a junction 10 m into the tail ends it a half width plus margin before
  assert.ok(cut <= 10 - UNDERPASS.margin - a.hw && cut > 0, String(cut));
  assert.equal(armTail(a, () => 1.6, 100, [[0, 40]])[1], 10);      // one 30 m in leaves enough
  assert.equal(armTail(a, () => 9, 100, [])[1], 40);                // capped
});
test('tlmNoCut_roadAlreadyWithinToleranceOfTheMeasuredOne', async () => {
  const { tlmNoCut } = await import('../world.js');
  assert.equal(tlmNoCut(20.4, 20, 30), true);            // the highest road point is 0.4 m above the measured road: within 0.5 m
  assert.equal(tlmNoCut(20.6, 20, 30), false);           // 0.6 m: cut
  assert.equal(tlmNoCut(20.4, 20, 24), false);           // under the clearance bound (24 - 1.2 - 3.0 = 19.8): the clearance needs the cut
});
// #1202: the embankment the bare-earth DTM lost under a TLM rail deck
const DECK = { pts: [[0, 0], [20, 0]], len: 20, hw: 2.75, prof: [[0, 10], [20, 12]] };
test('embankAt_alongTheSpan_staysALipUnderTheSurface', () => {
  close(embankAt(DECK, 10, 1), 11 - EMBANK.lip);
});
test('embankAt_besideTheSpan_fallsFromTheLip', () => {
  close(embankAt(DECK, 10, DECK.hw + 3), 11 - EMBANK.lip - 3 * EMBANK.fall);
});
test('embankAt_pastAnEnd_carriesTheEndSurfaceRunOn', () => {
  close(embankAt(DECK, -2, 0), 10); close(embankAt(DECK, 20 + EMBANK.run, 0), 12);
});
test('embankAt_pastTheRun_falls', () => {
  close(embankAt(DECK, -EMBANK.run - 4, 0), 10 - 4 * EMBANK.fall);
  close(embankAt(DECK, 20 + EMBANK.run + 2, DECK.hw + 1), 12 - 3 * EMBANK.fall);
});
test('embankAt_nearAnEnd_easesTheLipIn', () => {
  close(embankAt(DECK, 0.5, 0), 10.05 - EMBANK.lip / 2);
});
// #1416: a stream keeps its bed under a TLM rail embankment
test('streamBankCap_inTheBed_givesNoFill', () => {
  assert.equal(streamBankCap(0, 1.5, 8), -Infinity);
  assert.equal(streamBankCap(1.5 + EMBANK.bed - 0.01, 1.5, 8), -Infinity);
});
test('streamBankCap_pastTheBed_risesAtTheFall', () => {
  close(streamBankCap(1.5 + EMBANK.bed, 1.5, 8), 8);
  close(streamBankCap(1.5 + EMBANK.bed + 3, 1.5, 8), 8 + 3 * EMBANK.fall);
});
test('EMBANK_bed_isOneMetre', () => { assert.equal(EMBANK.bed, 1); });
