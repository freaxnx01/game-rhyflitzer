// PoC Zürich (#2685): where every tram on a line is, for a given clock time. Pure modules -- no three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLine, jointsAt, modulePoses } from '../poc/webgpu-zuerich/js/zuerich-tram-line.js';
import { TRAM_CFG, runTimeline, sOfRun, tramsAt } from '../poc/webgpu-zuerich/js/zuerich-tram-run.js';

const MODULE_LENGTHS = [7.5, 6.8, 3.8, 6.8, 3.8, 6.8, 7.5];
const TRAM_LENGTH = MODULE_LENGTHS.reduce((a, b) => a + b, 0);

function straightLine(id, length, extra = {}) {
  return createLine({ id, ref: '7', to: 'Nowhere', pts: [[0, 0], [length, 0]], stops: [], spans: [], ...extra });
}

// ---------------------------------------------------------------------------
// createLine: at / spanAt
// ---------------------------------------------------------------------------

test('at_bentLine_interpolatesByArcLength', () => {
  const line = createLine({ id: 1, ref: '7', to: 'X', pts: [[0, 0], [100, 0], [100, 100]], stops: [], spans: [] });
  assert.deepEqual(line.at(50), { x: 50, z: 0 });
  assert.deepEqual(line.at(150), { x: 100, z: 50 });
  assert.equal(line.length, 200);
});

test('at_beforeStart_continuesStraight', () => {
  const line = straightLine(1, 100);
  assert.deepEqual(line.at(-10), { x: -10, z: 0 });
});

test('spanAt_insideAndOutside_namesTheSpan', () => {
  const line = createLine({
    id: 1, ref: '7', to: 'X', pts: [[0, 0], [1000, 0]], stops: [],
    spans: [{ kind: 'bridge', s0: 100, s1: 200 }],
  });
  assert.equal(line.spanAt(150), 'bridge');
  assert.equal(line.spanAt(50), null);
  assert.equal(line.spanAt(250), null);
});

// ---------------------------------------------------------------------------
// jointsAt / modulePoses
// ---------------------------------------------------------------------------

test('jointsAt_straightLine_spacesByModuleLength', () => {
  const line = straightLine(1, 300);
  const joints = jointsAt(line, 100, MODULE_LENGTHS);
  assert.equal(joints.length, MODULE_LENGTHS.length + 1);
  assert.equal(joints[0].s, 100);
  assert.ok(Math.abs(joints[joints.length - 1].s - 57) < 1e-9, joints[joints.length - 1].s);
  for (let i = 0; i < joints.length - 1; i++) {
    const d = Math.hypot(joints[i].x - joints[i + 1].x, joints[i].z - joints[i + 1].z);
    assert.ok(Math.abs(d - MODULE_LENGTHS[i]) < 1e-9, `gap ${i}: ${d}`);
  }
});

test('jointsAt_rightAngleBend_keepsStraightLineDistances', () => {
  const line = createLine({ id: 1, ref: '7', to: 'X', pts: [[0, 0], [100, 0], [100, 100]], stops: [], spans: [] });
  const joints = jointsAt(line, 120, MODULE_LENGTHS);
  for (let i = 0; i < joints.length - 1; i++) {
    const d = Math.hypot(joints[i].x - joints[i + 1].x, joints[i].z - joints[i + 1].z);
    assert.ok(Math.abs(d - MODULE_LENGTHS[i]) < 1e-6, `gap ${i}: ${d}`);
  }
  for (const joint of joints) {
    const onLeg1 = Math.abs(joint.z) < 1e-6 && joint.x >= -1 && joint.x <= 101;
    const onLeg2 = Math.abs(joint.x - 100) < 1e-6 && joint.z >= -1 && joint.z <= 101;
    assert.ok(onLeg1 || onLeg2, `joint off the line: ${JSON.stringify(joint)}`);
  }
});

test('jointsAt_frontNearTheStart_isFinite', () => {
  const line = straightLine(1, 300);
  const joints = jointsAt(line, 0, MODULE_LENGTHS);
  for (const joint of joints) {
    assert.ok(Number.isFinite(joint.x) && Number.isFinite(joint.z) && Number.isFinite(joint.s));
  }
  assert.ok(Math.abs(joints[joints.length - 1].s - (-TRAM_LENGTH)) < 1e-9);
});

test('modulePoses_neighbours_shareTheirJoint', () => {
  const line = straightLine(1, 300);
  const joints = jointsAt(line, 150, MODULE_LENGTHS);
  const poses = modulePoses(joints);
  assert.equal(poses.length, MODULE_LENGTHS.length);
  assert.equal(poses[0].rear, poses[1].front);
});

test('modulePoses_th_pointsFromRearToFront', () => {
  const line = straightLine(1, 300);
  const joints = jointsAt(line, 150, MODULE_LENGTHS);
  const [pose] = modulePoses(joints);
  assert.ok(Math.abs(pose.th) < 1e-9, pose.th);   // running in +x: th = 0
});

// ---------------------------------------------------------------------------
// runTimeline / sOfRun
// ---------------------------------------------------------------------------

test('sOfRun_longLeg_acceleratesCruisesAndBrakes', () => {
  const timeline = runTimeline([1000], 1000, TRAM_CFG);
  let last = -1;
  for (let t = 0; t <= timeline.duration; t += 0.5) {
    const s = sOfRun(timeline, t);
    assert.ok(s >= last - 1e-9, `s went backwards at t=${t}`);
    last = s;
  }
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration) - 1000) < 1e-6);
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration - 0.001) - 1000) < 1e-3);
  // never faster than vmax: no two samples 1 s apart more than vmax + epsilon apart
  for (let t = 0; t < timeline.duration - 1; t += 1) {
    const d = sOfRun(timeline, t + 1) - sOfRun(timeline, t);
    assert.ok(d <= TRAM_CFG.vmax + 1e-6, `${d} > vmax at t=${t}`);
  }
});

test('sOfRun_shortLeg_neverReachesVmax', () => {
  const timeline = runTimeline([], 50, TRAM_CFG);
  for (let t = 0; t <= timeline.duration; t += 0.1) {
    const s = sOfRun(timeline, t);
    assert.ok(s >= -1e-9 && s <= 50 + 1e-6, `overshoot: ${s}`);
  }
});

test('runTimeline_stopAtStartAndEnd_dwellsOnceWithoutZeroLegs', () => {
  const timeline = runTimeline([0, 500], 500, TRAM_CFG);
  assert.ok(Number.isFinite(timeline.duration));
  assert.equal(sOfRun(timeline, 0), 0);
  assert.equal(sOfRun(timeline, 10), 0);               // still dwelling at the start
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration) - 500) < 1e-9);
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration - 1) - 500) < 1e-9);   // dwelling at the end
});

test('runTimeline_noStops_runsThrough', () => {
  const timeline = runTimeline([], 500, TRAM_CFG);
  assert.ok(sOfRun(timeline, 0) > -1e-9 && sOfRun(timeline, 0) < 1e-9);
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration) - 500) < 1e-6);
});

// ---------------------------------------------------------------------------
// tramsAt
// ---------------------------------------------------------------------------

const LINE_A = { id: 101, ref: '7', to: 'X' };
const LINE_B = { id: 202, ref: '7', to: 'Y' };
// A run longer than one headway, so two trips are always on the road at once (no coincidental empty samples).
const LONG_RUN = runTimeline([], 7000, TRAM_CFG);

test('tramsAt_oneHeadwayLater_isTheSameSet', () => {
  const now = tramsAt(LINE_A, LONG_RUN, 43200, TRAM_CFG);
  const later = tramsAt(LINE_A, LONG_RUN, 43200 + TRAM_CFG.headway, TRAM_CFG);
  assert.ok(now.length > 0);
  assert.deepEqual(now.map((t) => t.s).sort(), later.map((t) => t.s).sort());
  assert.notDeepEqual(now.map((t) => t.key).sort(), later.map((t) => t.key).sort());
});

test('tramsAt_twoTramsOfARun_areOneHeadwayApart', () => {
  const trams = tramsAt(LINE_A, LONG_RUN, 43200, TRAM_CFG);
  const departures = trams.map((t) => Number(t.key.split(':')[1])).sort((a, b) => a - b);
  assert.ok(departures.length >= 1);
  for (let i = 1; i < departures.length; i++) {
    const gap = departures[i] - departures[i - 1];
    assert.ok(Math.abs(gap % TRAM_CFG.headway) < 1e-9, `gap ${gap} is not a multiple of the headway`);
  }
});

test('tramsAt_outsideService_isEmpty', () => {
  const timeline = runTimeline([], 1000, TRAM_CFG);
  assert.deepEqual(tramsAt(LINE_A, timeline, 4 * 3600, TRAM_CFG), []);
  assert.deepEqual(tramsAt(LINE_A, timeline, 2 * 3600, TRAM_CFG), []);
});

test('tramsAt_afterMidnight_keepsTheEveningTrips', () => {
  const afterMidnight = tramsAt(LINE_A, LONG_RUN, 600, TRAM_CFG);
  assert.ok(afterMidnight.length > 0);
  const lateEvening = tramsAt(LINE_A, LONG_RUN, 87000, TRAM_CFG);
  assert.deepEqual(afterMidnight, lateEvening);
});

test('tramsAt_sameInput_isIdentical', () => {
  const timeline = runTimeline([500], 1000, TRAM_CFG);
  assert.deepEqual(tramsAt(LINE_A, timeline, 30000, TRAM_CFG), tramsAt(LINE_A, timeline, 30000, TRAM_CFG));
});

test('tramsAt_twoDirections_doNotShareAPhase', () => {
  const a = tramsAt(LINE_A, LONG_RUN, 30000, TRAM_CFG).map((t) => t.s).sort();
  const b = tramsAt(LINE_B, LONG_RUN, 30000, TRAM_CFG).map((t) => t.s).sort();
  assert.ok(a.length > 0 && b.length > 0);
  assert.notDeepEqual(a, b);
});

test('TRAM_CFG_isFrozenWithSpecValues', () => {
  assert.deepEqual(TRAM_CFG, {
    headway: 450, dwell: 20, vmax: 13.9, accel: 1.0, brake: 1.2,
    serviceFrom: 19800, serviceTo: 88200, radius: 600, maxTrams: 32,
  });
  assert.ok(Object.isFrozen(TRAM_CFG));
});
