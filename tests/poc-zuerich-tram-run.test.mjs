// PoC Zürich (#2685): where a tram line's trams are, at a given clock time -- a pure function of (line, time), no
// state to sync (zuerich-tram-line.js: one line's own geometry; zuerich-tram-run.js: the schedule and kinematics
// that place trams on it). No three.js, no DOM, so node --test can load it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLine, jointsAt, modulePoses } from '../poc/webgpu-zuerich/js/zuerich-tram-line.js';
import { TRAM_CFG, runTimeline, sOfRun, tramsAt } from '../poc/webgpu-zuerich/js/zuerich-tram-run.js';

const MODULE_LENGTHS = [7.5, 6.8, 3.8, 6.8, 3.8, 6.8, 7.5];
const TRAM_LENGTH = MODULE_LENGTHS.reduce((a, b) => a + b, 0); // 43 m

// ---------------------------------------------------------------------------
// zuerich-tram-line.js
// ---------------------------------------------------------------------------

test('at_bentLine_interpolatesByArcLength', () => {
  const line = createLine({ id: 1, ref: '11', to: 'B', pts: [[0, 0], [100, 0], [100, 100]], stops: [], spans: [] });
  const p = line.at(150);
  assert.ok(Math.abs(p.x - 100) < 1e-9 && Math.abs(p.z - 50) < 1e-9, `${p.x},${p.z}`);
  assert.equal(line.length, 200);
});

test('at_beforeStart_continuesStraight', () => {
  const line = createLine({ id: 1, ref: '11', to: 'B', pts: [[0, 0], [100, 0]], stops: [], spans: [] });
  const p = line.at(-10);
  assert.ok(Math.abs(p.x - -10) < 1e-9 && Math.abs(p.z - 0) < 1e-9, `${p.x},${p.z}`);
});

test('spanAt_insideAndOutside_namesTheSpan', () => {
  const line = createLine({
    id: 1, ref: '11', to: 'B', pts: [[0, 0], [1000, 0]], stops: [],
    spans: [{ kind: 'bridge', s0: 100, s1: 200 }, { kind: 'tunnel', s0: 300, s1: 400 }],
  });
  assert.equal(line.spanAt(150), 'bridge');
  assert.equal(line.spanAt(350), 'tunnel');
  assert.equal(line.spanAt(250), null);
  assert.equal(line.spanAt(0), null);
});

test('jointsAt_straightLine_spacesByModuleLength', () => {
  const line = { pts: [[0, 0], [1000, 0]] };
  const joints = jointsAt(line, 100, MODULE_LENGTHS);
  assert.equal(joints.length, MODULE_LENGTHS.length + 1);
  assert.ok(Math.abs(joints[0].x - 100) < 1e-9);
  const rear = joints[joints.length - 1];
  assert.ok(Math.abs(rear.x - 57) < 1e-6, `rear x ${rear.x}`);
  assert.ok(Math.abs(rear.z) < 1e-9);
});

test('jointsAt_rightAngleBend_keepsStraightLineDistances', () => {
  const line = { pts: [[0, 0], [60, 0], [60, 60]] };
  const joints = jointsAt(line, 90, MODULE_LENGTHS);
  for (let i = 1; i < joints.length; i++) {
    const d = Math.hypot(joints[i].x - joints[i - 1].x, joints[i].z - joints[i - 1].z);
    assert.ok(Math.abs(d - MODULE_LENGTHS[i - 1]) < 1e-6, `joint ${i} spacing ${d} vs ${MODULE_LENGTHS[i - 1]}`);
  }
  // every joint lies on the polyline (or its straight extension before the start)
  for (const j of joints) {
    const onFirstLeg = Math.abs(j.z) < 1e-6;
    const onSecondLeg = Math.abs(j.x - 60) < 1e-6;
    assert.ok(onFirstLeg || onSecondLeg, `joint off the line: ${j.x},${j.z}`);
  }
});

test('jointsAt_frontNearTheStart_isFinite', () => {
  const line = { pts: [[0, 0], [1000, 0]] };
  const joints = jointsAt(line, 0, MODULE_LENGTHS);
  for (const j of joints) {
    assert.ok(Number.isFinite(j.x) && Number.isFinite(j.z) && Number.isFinite(j.s), JSON.stringify(j));
  }
  const rear = joints[joints.length - 1];
  assert.ok(Math.abs(rear.s - -TRAM_LENGTH) < 1e-6, `rear s ${rear.s}`);
  assert.ok(Math.abs(rear.x - -TRAM_LENGTH) < 1e-6, `rear x ${rear.x}`);
});

test('modulePoses_neighbours_shareTheirJoint', () => {
  const line = { pts: [[0, 0], [1000, 0]] };
  const joints = jointsAt(line, 100, MODULE_LENGTHS);
  const poses = modulePoses(joints);
  assert.equal(poses.length, MODULE_LENGTHS.length);
  for (let i = 0; i < poses.length; i++) {
    assert.equal(poses[i].front, joints[i]);
    assert.equal(poses[i].rear, joints[i + 1]);
  }
  // heading points from rear to front, i.e. along +x here
  for (const pose of poses) assert.ok(Math.abs(pose.th) < 1e-9, `th ${pose.th}`);
});

// ---------------------------------------------------------------------------
// zuerich-tram-run.js
// ---------------------------------------------------------------------------

test('TRAM_CFG_isFrozenWithThePlanValues', () => {
  assert.deepEqual(TRAM_CFG, {
    headway: 450, dwell: 20, vmax: 13.9, accel: 1.0, brake: 1.2,
    serviceFrom: 19800, serviceTo: 88200, radius: 600, maxTrams: 32,
  });
  assert.ok(Object.isFrozen(TRAM_CFG));
});

test('sOfRun_longLeg_acceleratesCruisesAndBrakes', () => {
  const timeline = runTimeline([1000], 1000, TRAM_CFG);
  let last = -1;
  const step = 0.5;
  for (let t = 0; t <= timeline.duration; t += step) {
    const s = sOfRun(timeline, t);
    assert.ok(s >= last - 1e-9, `s went backwards at t=${t}: ${s} < ${last}`);
    last = s;
    if (t > 0 && t < timeline.duration) {
      const v = (sOfRun(timeline, t + 0.001) - sOfRun(timeline, t - 0.001)) / 0.002;
      assert.ok(v <= TRAM_CFG.vmax + 1e-3, `v ${v} over vmax at t=${t}`);
    }
  }
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration) - 1000) < 1e-6);
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration - 19.9) - 1000) < 1e-6);
});

test('sOfRun_shortLeg_neverReachesVmax', () => {
  const timeline = runTimeline([], 50, TRAM_CFG);
  for (let t = 0; t <= timeline.duration; t += 0.25) {
    const s = sOfRun(timeline, t);
    assert.ok(s <= 50 + 1e-6, `overshoot ${s} at t=${t}`);
  }
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration) - 50) < 1e-6);
});

test('runTimeline_stopAtStartAndEnd_dwellsOnceWithoutZeroLegs', () => {
  const timeline = runTimeline([0, 500], 500, TRAM_CFG);
  assert.ok(Number.isFinite(timeline.duration));
  assert.ok(Math.abs(sOfRun(timeline, 0) - 0) < 1e-9);
  assert.ok(Math.abs(sOfRun(timeline, 19.9) - 0) < 1e-9, 'still at 0 during the start dwell');
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration) - 500) < 1e-6);
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration - 0.1) - 500) < 1e-6, 'still at 500 just before the end');
});

test('runTimeline_noStops_runsThrough', () => {
  const timeline = runTimeline([], 500, TRAM_CFG);
  assert.ok(Math.abs(sOfRun(timeline, 0)) < 1e-9);
  assert.ok(Math.abs(sOfRun(timeline, timeline.duration) - 500) < 1e-6);
  // no dwell: s must be strictly increasing just after departure
  assert.ok(sOfRun(timeline, 1) > sOfRun(timeline, 0.5));
});

function straightLine(id, length, stopS = []) {
  return { id, ref: '11', to: 'B', pts: [[0, 0], [length, 0]], stops: stopS.map((s) => ({ s })), spans: [] };
}

// A line whose run takes much longer than one headway (many dwells), so several of its own trams overlap at once:
// a reliable fixture for "is a tram running right now" tests that must not depend on landing in an empty gap.
function busyLine(id) {
  const length = 5000;
  const stopS = [];
  for (let s = 250; s < length; s += 250) stopS.push(s);
  return { line: straightLine(id, length, stopS), timeline: runTimeline(stopS, length, TRAM_CFG) };
}

test('tramsAt_oneHeadwayLater_isTheSameSet', () => {
  const { line, timeline } = busyLine(1);
  assert.ok(timeline.duration > TRAM_CFG.headway, `fixture duration ${timeline.duration} must exceed the headway`);
  const t = TRAM_CFG.serviceFrom + 3 * 3600; // well inside service, far from either edge
  const now = tramsAt(line, timeline, t, TRAM_CFG);
  const later = tramsAt(line, timeline, t + TRAM_CFG.headway, TRAM_CFG);
  assert.ok(now.length > 0, 'the fixture must have an active tram at t');
  assert.equal(now.length, later.length);
  const sNow = now.map((tram) => tram.s).sort((a, b) => a - b);
  const sLater = later.map((tram) => tram.s).sort((a, b) => a - b);
  for (let i = 0; i < sNow.length; i++) assert.ok(Math.abs(sNow[i] - sLater[i]) < 1e-6);
  assert.notDeepEqual(now.map((tram) => tram.key).sort(), later.map((tram) => tram.key).sort());
});

test('tramsAt_outsideService_isEmpty', () => {
  const line = straightLine(1, 2000, [1000]);
  const timeline = runTimeline([1000], 2000, TRAM_CFG);
  assert.deepEqual(tramsAt(line, timeline, 4 * 3600, TRAM_CFG), []);
  assert.deepEqual(tramsAt(line, timeline, 2 * 3600, TRAM_CFG), []);
});

test('tramsAt_afterMidnight_keepsTheEveningTrips', () => {
  const line = straightLine(1, 2000, [1000]);
  const timeline = runTimeline([1000], 2000, TRAM_CFG);
  const afterMidnight = tramsAt(line, timeline, 10 * 60, TRAM_CFG); // 00:10
  assert.ok(afterMidnight.length > 0);
  const direct = tramsAt(line, timeline, 87000, TRAM_CFG);
  assert.deepEqual(afterMidnight.map((tram) => tram.s).sort(), direct.map((tram) => tram.s).sort());
});

test('tramsAt_sameInput_isIdentical', () => {
  const line = straightLine(1, 2000, [1000]);
  const timeline = runTimeline([1000], 2000, TRAM_CFG);
  const a = tramsAt(line, timeline, 30000, TRAM_CFG);
  const b = tramsAt(line, timeline, 30000, TRAM_CFG);
  assert.deepEqual(a, b);
});

test('tramsAt_oppositeDirections_doNotShareThePhase', () => {
  const forward = busyLine(101);
  const backward = busyLine(102);
  const t = TRAM_CFG.serviceFrom + 3 * 3600;
  const a = tramsAt(forward.line, forward.timeline, t, TRAM_CFG);
  const b = tramsAt(backward.line, backward.timeline, t, TRAM_CFG);
  assert.ok(a.length > 0 && b.length > 0);
  const sa = a.map((tram) => tram.s).sort();
  const sb = b.map((tram) => tram.s).sort();
  assert.notDeepEqual(sa, sb);
});
