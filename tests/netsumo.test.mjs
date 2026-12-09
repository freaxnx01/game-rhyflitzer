// #1165: the pure Sumo rules. No DOM, no three.js, so node --test imports them like netrace.js.
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUMO, SUMO_SPOTS, drawSpot, ringStart, isOut, claimPlausible, createMatch, noteOut, judge, applyVerdict, forfeit } from '../netsumo.js';

const SPOT = { n: 'Test', x: 100, z: -50 };
const dist = (spot, [x, z]) => Math.hypot(x - spot.x, z - spot.z);

test('ringStart_slots_oppositeAndFacingCentre', () => {
  const a = ringStart(SPOT, 0), b = ringStart(SPOT, 1);
  assert.ok(Math.abs(dist(SPOT, a) - SUMO.startOff) < 1e-9, a);
  assert.ok(Math.abs(dist(SPOT, b) - SUMO.startOff) < 1e-9, b);
  assert.ok(Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1]) - 2 * SUMO.startOff) < 1e-9, [a, b]);
  // the heading points at the centre: one step forward comes closer (raceGrid's convention, forward = +(cos th, sin th))
  for (const p of [a, b]) {
    const ahead = [p[0] + Math.cos(p[2]), p[1] + Math.sin(p[2])];
    assert.ok(dist(SPOT, ahead) < dist(SPOT, p) - 0.9, p);
  }
});

test('isOut_onRadius_false_beyond_true', () => {
  assert.equal(isOut(SPOT, SPOT.x, SPOT.z), false);
  assert.equal(isOut(SPOT, SPOT.x + SUMO.radius, SPOT.z), false);        // on the line: still in
  assert.equal(isOut(SPOT, SPOT.x + SUMO.radius + 0.01, SPOT.z), true);
  assert.equal(isOut(SPOT, SPOT.x, SPOT.z - SUMO.radius - 5), true);
});

test('drawSpot_neverRepeatsPrevious_whenMoreThanOne', () => {
  const spots = [{ n: 'a' }, { n: 'b' }, { n: 'c' }, { n: 'd' }];
  for (let k = 0; k < 40; k++) assert.notEqual(drawSpot(spots, () => k / 40, 2), 2);
  for (const r of [0, 0.25, 0.5, 0.75, 0.999]) assert.ok(drawSpot(spots, () => r, null) >= 0 && drawSpot(spots, () => r, null) < spots.length);
  assert.equal(drawSpot([{ n: 'only' }], () => 0.9, 0), 0);              // one spot: it is drawn again
});

test('claimPlausible_poseDeepInside_false', () => {
  assert.equal(claimPlausible(SPOT, [{ x: SPOT.x, z: SPOT.z }]), false);
  assert.equal(claimPlausible(SPOT, []), false);
  assert.equal(claimPlausible(SPOT, [{ x: SPOT.x + SUMO.radius - SUMO.claimSlack, z: SPOT.z }]), true);
  assert.equal(claimPlausible(SPOT, [{ x: SPOT.x, z: SPOT.z }, { x: SPOT.x, z: SPOT.z + SUMO.radius + 4 }]), true);
});

test('judge_singleExit_waitsDrawWindow_thenOtherWins', () => {
  const m = noteOut(createMatch(0), 1, 1000);
  assert.deepEqual(judge(m, 1000, 0, [1, 25], true), { verdict: null });
  assert.deepEqual(judge(m, 1400, 0, [1, 25], true), { verdict: null });
  assert.deepEqual(judge(m, 1500, 0, [1, 25], true), { verdict: 'won', winner: 0 });
});

test('judge_twoExitsWithin500_draw', () => {
  const m = noteOut(noteOut(createMatch(0), 0, 1000), 1, 1300);
  assert.deepEqual(judge(m, 1300, 0, [25, 25], true), { verdict: 'draw' });
  // the first exit alone would have won the round for the other at 1500: the second one turns it into a draw
  assert.deepEqual(judge(m, 1600, 0, [25, 25], true), { verdict: 'draw' });
});

test('judge_twoExitsApart_firstOutLoses', () => {
  const m = noteOut(noteOut(createMatch(0), 0, 1000), 1, 3000);
  assert.deepEqual(judge(m, 3000, 0, [25, 25], true), { verdict: 'won', winner: 1 });
});

test('judge_timeLimit_closerWins', () => {
  const m = createMatch(0);
  assert.deepEqual(judge(m, SUMO.roundMs - 1, 0, [3, 9], true), { verdict: null });
  assert.deepEqual(judge(m, SUMO.roundMs, 0, [3, 9], true), { verdict: 'won', winner: 0 });
  assert.deepEqual(judge(m, SUMO.roundMs, 0, [9, 3], true), { verdict: 'won', winner: 1 });
});

test('judge_timeLimitTieWithin05m_draw', () => {
  assert.deepEqual(judge(createMatch(0), SUMO.roundMs, 0, [3, 3.4], true), { verdict: 'draw' });
  assert.deepEqual(judge(createMatch(0), SUMO.roundMs, 0, [3, 3.6], true), { verdict: 'won', winner: 0 });
});

test('judge_staleGuestPose_atTimeLimit_null', () => {
  assert.deepEqual(judge(createMatch(0), SUMO.roundMs + 5000, 0, [3, 9], false), { verdict: null });
  // an exit the host did see still decides, stale poses or not
  const m = noteOut(createMatch(0), 1, 1000);
  assert.deepEqual(judge(m, 1500, 0, [1, 25], false), { verdict: 'won', winner: 0 });
});

test('applyVerdict_secondWin_over', () => {
  let m = createMatch(2);
  m = applyVerdict(m, { verdict: 'won', winner: 1 });
  assert.deepEqual([m.phase, m.score, m.round, m.winner, m.spot], ['won', [0, 1], 2, 1, 2]);
  m = applyVerdict({ ...m, phase: 'fight' }, { verdict: 'won', winner: 1 });
  assert.deepEqual([m.phase, m.score, m.winner], ['over', [0, 2], 1]);
  assert.equal(m.forfeit, undefined);
});

test('applyVerdict_draw_replaysSameRound', () => {
  const m = applyVerdict(createMatch(0), { verdict: 'draw' });
  assert.deepEqual([m.phase, m.score, m.round], ['draw', [0, 0], 1]);
  assert.equal(m.winner, undefined);
  assert.deepEqual(m.outs, []);                                 // the replay starts with a clean sheet
});

test('forfeit_leaver_otherWins', () => {
  const m = forfeit(createMatch(0), 1);
  assert.deepEqual([m.phase, m.winner, m.forfeit], ['over', 0, true]);
  assert.equal(forfeit(createMatch(0), 0).winner, 1);
});

test('noteOut_keepsTheFirstExitPerSlot', () => {
  const m = noteOut(noteOut(createMatch(0), 1, 1000), 1, 2000);
  assert.deepEqual(m.outs, [{ slot: 1, at: 1000 }]);
  assert.deepEqual(createMatch(0).outs, []);                    // pure: the original is untouched
});

test('SUMO_the_settled_numbers_of_the_spec', () => {
  assert.deepEqual(SUMO, { radius: 20, wins: 2, roundMs: 60000, drawMs: 500, bannerMs: 3000, startOff: 12, staleMs: 2000, claimSlack: 3 });
  assert.ok(Array.isArray(SUMO_SPOTS.hochrhein) && SUMO_SPOTS.hochrhein.length >= 1);
});

// #1165 Task 2: every curated place is checked against the world data
const WORLD_URL = new URL('../data/world_hochrhein.json', import.meta.url);
const CLEAR = 30;   // m: nothing the world draws within this distance of a centre

test('spots_hochrhein_atLeastFour', () => {
  assert.ok(SUMO_SPOTS.hochrhein.length >= 4, SUMO_SPOTS.hochrhein.length);
  for (const s of SUMO_SPOTS.hochrhein) assert.ok(s.n && Number.isFinite(s.x) && Number.isFinite(s.z), s);
});

test('spots_hochrhein_clearOfBuildingsWaterRailBridges', { skip: !existsSync(WORLD_URL) }, () => {
  const w = JSON.parse(readFileSync(WORLD_URL, 'utf8'));
  const stuff = [
    ...w.buildings.flatMap((b) => b.ring.map((p) => ['building w' + b.id, p])),
    ...w.water.flatMap((a) => a.rings.flat().map((p) => ['water', p])),
    ...w.rail.flat().map((p) => ['rail', p]),
    ...w.railBridges.flatMap((r) => r.pts.map((p) => ['railBridge', p])),
    ...w.roads.flatMap((r) => r.pts.map((p) => ['road ' + r.id, p])),
  ];
  for (const s of SUMO_SPOTS.hochrhein) {
    for (const [what, [x, z]] of stuff) assert.ok(Math.hypot(x - s.x, z - s.z) > CLEAR, `${s.n}: ${what} at ${x},${z} is within ${CLEAR} m`);
  }
  for (const [i, a] of SUMO_SPOTS.hochrhein.entries()) {
    for (const b of SUMO_SPOTS.hochrhein.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 80, `${a.n} and ${b.n} are closer than 80 m`);
  }
});
