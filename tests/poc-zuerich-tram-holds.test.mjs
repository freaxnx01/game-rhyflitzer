// PoC Zürich (#2765): a trip may be held at a stop so it does not drive into the tram ahead. The hold is a floor on
// the departure delay at that stop; the delay then runs down through the later stops' spare dwell.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLine } from '../poc/webgpu-zuerich/js/zuerich-tram-line.js';
import { sOfRun } from '../poc/webgpu-zuerich/js/zuerich-tram-run.js';
import { TIMETABLE_CFG, patternTimeline, createTimetable } from '../poc/webgpu-zuerich/js/zuerich-tram-timetable.js';
import { applyHolds, BACK } from '../poc/webgpu-zuerich/js/zuerich-tram-holds.js';

const line = createLine({ id: 7, ref: '2', to: 'B', pts: [[0, 0], [4000, 0]], spans: [],
  stops: [{ s: 100 }, { s: 600 }, { s: 1100 }, { s: 1600 }, { s: 2100 }] });
const planned = (extra = {}) => patternTimeline(line,
  { stops: [0, 1, 2, 3, 4], in: 0, out: 0, gaps: [3, 3, 3, 3], starts: [[480], [], [], []], ...extra }, TIMETABLE_CFG);
const departureAt = (timeline, s) => {
  const leg = timeline.legs.find((l) => l.type === 'drive' && l.from === s);
  return leg.start;
};

test('applyHolds_noHolds_isThePlannedTimeline', () => {
  const base = planned();
  const resolved = applyHolds(base, new Map(), TIMETABLE_CFG);
  assert.equal(resolved.shift, 0);
  assert.equal(resolved.duration, base.duration);
  assert.deepEqual(resolved.legs.map((l) => [l.type, l.start, l.duration]), base.legs.map((l) => [l.type, l.start, l.duration]));
});

test('applyHolds_holdAtAStop_leavesThatMuchLater', () => {
  const base = planned();
  const resolved = applyHolds(base, new Map([[1, { hold: 30, back: 0 }]]), TIMETABLE_CFG);
  assert.ok(Math.abs(departureAt(resolved, 600) - (departureAt(base, 600) + 30)) < 1e-9);
  assert.equal(sOfRun(resolved, departureAt(base, 600) + 29), 600);
});

test('applyHolds_laterStopWithSpareDwell_runsTheDelayDown', () => {
  const base = planned();
  const resolved = applyHolds(base, new Map([[1, { hold: 40, back: 0 }]]), TIMETABLE_CFG);
  const spare = base.legs.find((l) => l.type === 'dwell' && l.stop === 2).duration - TIMETABLE_CFG.minDwell;
  assert.ok(spare > 0);
  const late2 = departureAt(resolved, 1100) - departureAt(base, 1100);
  assert.ok(Math.abs(late2 - Math.max(0, 40 - spare)) < 1e-9, `late ${late2}`);
  const late4 = departureAt(resolved, 1600) - departureAt(base, 1600);
  assert.ok(late4 <= late2 + 1e-9 && late4 >= 0);
});

test('applyHolds_holdsNeverMakeATramLeaveEarlyOrRunBackward', () => {
  const base = planned();
  const resolved = applyHolds(base, new Map([[2, { hold: 15, back: 0 }], [3, { hold: 5, back: 0 }]]), TIMETABLE_CFG);
  let previous = -1;
  for (let t = 0; t <= resolved.duration; t += 0.5) {
    const s = sOfRun(resolved, t);
    assert.ok(s >= previous - 1e-9, `s fell at ${t}`);
    previous = s;
  }
  resolved.legs.reduce((end, leg) => { assert.ok(Math.abs(leg.start - end) < 1e-9, 'hole between legs'); return leg.start + leg.duration; }, 0);
  for (const leg of resolved.legs.filter((l) => l.type === 'drive')) {
    const plannedLeg = base.legs.find((l) => l.type === 'drive' && l.from === leg.from);
    assert.ok(leg.duration <= plannedLeg.duration + 1e-9, `leg ${leg.from} is not slower than planned`);
    assert.ok(leg.duration >= plannedLeg.profile.duration - 1e-9, `leg ${leg.from} is not faster than its profile`);
  }
});

test('applyHolds_holdAtTheFirstStop_shiftsTheWholeTrip', () => {
  const base = planned();
  const resolved = applyHolds(base, new Map([[-1, { hold: 90, back: 0 }]]), TIMETABLE_CFG);
  assert.equal(resolved.shift, 90);
  assert.equal(resolved.duration, base.duration);
  assert.equal(resolved.lead, base.lead);
});

test('applyHolds_stopWithoutDwellLeg_getsOne', () => {
  const tight = planned({ gaps: [1, 1, 1, 1] });
  const stopsWithDwell = new Set(tight.legs.filter((l) => l.type === 'dwell').map((l) => l.stop));
  const bare = [1, 2, 3].find((k) => !stopsWithDwell.has(k));
  if (bare === undefined) return;
  const resolved = applyHolds(tight, new Map([[bare, { hold: 12, back: 0 }]]), TIMETABLE_CFG);
  assert.ok(resolved.legs.some((l) => l.type === 'dwell' && l.stop === bare && l.duration >= 12 - 1e-9));
});

test('applyHolds_reportsTheDepartureDelayPerStop', () => {
  const resolved = applyHolds(planned(), new Map([[1, { hold: 40, back: 0 }]]), TIMETABLE_CFG);
  assert.equal(resolved.delays.get(1), 40);
  assert.ok(resolved.delays.get(2) < 40);
});

const DAYS = [{ iso: [1, 2, 3, 4] }, { iso: [5] }, { iso: [6] }, { iso: [7] }];
const filePattern = (holds, starts = [480, 6]) => ({ format: 'TTT1', days: DAYS, lines: [{ id: 7, uics: [], holds,
  patterns: [{ stops: [0, 1, 2, 3, 4], in: 0, out: 0, gaps: [3, 3, 3, 3], starts: [starts, [], [], []] }] }] });
const sAt = (timetable, seconds, day = 2) => timetable.tramsAt(7, seconds, day).map((tram) => tram.s);
const MINUTE = 60;

test('createTimetable_withoutHolds_isUnchanged', () => {
  const plain = createTimetable(filePattern(undefined), [line]);
  const empty = createTimetable(filePattern([]), [line]);
  for (let t = 28000; t < 30500; t += 7) assert.deepEqual(sAt(empty, t), sAt(plain, t));
});

test('tramsAt_holdAtAStop_standsThereLonger', () => {
  const base = planned();
  const second = 480 * MINUTE - base.lead + departureAt(base, 600);
  const plain = createTimetable(filePattern([]), [line]);
  const held = createTimetable(filePattern([[0, 0, 0, 1, 30, 0]]), [line]);
  assert.ok(sAt(plain, second + 20)[0] > 600);
  assert.equal(sAt(held, second + 20)[0], 600);
  assert.ok(sAt(held, second + 31)[0] > 600);
});

test('tramsAt_holdAtTheFirstStop_appearsLater', () => {
  const base = planned();
  const appears = 480 * MINUTE - base.lead;
  const plain = createTimetable(filePattern([]), [line]);
  const held = createTimetable(filePattern([[0, 0, 0, -1, 90, 0]]), [line]);
  assert.equal(sAt(plain, appears + 10).length, 1);
  assert.equal(sAt(held, appears + 10).length, 0);
  assert.equal(sAt(held, appears + 100).length, 1);
});

test('tramsAt_aHeldTripStillShowsAtItsEnd', () => {
  const base = planned();
  const end = 480 * MINUTE - base.lead + base.duration;
  const held = createTimetable(filePattern([[0, 0, 0, 3, 400, 0]], [480]), [line]);
  assert.equal(sAt(held, end + 5).length, 1, 'still on the line 5 s after the planned end');
  assert.equal(sAt(held, end + 600).length, 0);
});

test('tramsAt_holdOfAnotherTripOrBadRow_isLeftAlone', () => {
  const base = planned();
  const second = 480 * MINUTE - base.lead + departureAt(base, 600) + 20;
  const bad = [[0, 0, 1, 1, 30, 0], [9, 0, 0, 1, 30, 0], [0, 0, 0, 9, 30, 0], [0, 0, 0, 1, -5, 0], [0, 0, 0, 1, 5, 7], [0, 0, 0, 1, 0, 0], 'x', [0, 0, 0, 1]];
  const timetable = createTimetable(filePattern(bad), [line]);
  const plain = createTimetable(filePattern([]), [line]);
  assert.deepEqual(sAt(timetable, second), sAt(plain, second));
  const rowForSecondTrip = createTimetable(filePattern([[0, 0, 1, 1, 30, 0]]), [line]);
  const atSecond = 486 * MINUTE - base.lead + departureAt(base, 600) + 20;
  const secondTrip = rowForSecondTrip.tramsAt(7, atSecond, 2).find((tram) => tram.key.endsWith(':486'));
  assert.equal(secondTrip.s, 600, 'the second trip (start index 1) is held there, by the row for it');
});

test('applyHolds_holdOnAStretchedLeg_isDrivenOffByTheNextLegs', () => {
  const base = planned();
  const stretched = base.legs.find((l) => l.type === 'drive' && l.fromStop === 1);
  assert.ok(stretched.duration > stretched.profile.duration + 1, 'the test needs a stretched leg');
  const resolved = applyHolds(base, new Map([[1, { hold: 5, back: 0 }]]), TIMETABLE_CFG);
  const own = resolved.legs.find((l) => l.type === 'drive' && l.fromStop === 1);
  assert.ok(Math.abs(own.duration - (stretched.duration - 5)) < 1e-9);
  assert.ok(Math.abs(own.rate - own.profile.duration / own.duration) < 1e-12);
});

test('applyHolds_queued_standsBehindTheStopAndLeavesAtTheSameSecond', () => {
  const base = planned();
  const resolved = applyHolds(base, new Map([[2, { hold: 0, back: 1 }]]), TIMETABLE_CFG);
  const dwell = resolved.legs.find((l) => l.type === 'dwell' && l.stop === 2);
  assert.equal(dwell.s, 1100 - BACK);
  const planDwell = base.legs.find((l) => l.type === 'dwell' && l.stop === 2);
  assert.ok(Math.abs((dwell.start + dwell.duration) - (planDwell.start + planDwell.duration)) < 1e-9, 'same departure second');
  const into = resolved.legs.find((l) => l.type === 'drive' && l.toStop === 2);
  assert.equal(into.to, 1100 - BACK);
  const out = resolved.legs.find((l) => l.type === 'drive' && l.fromStop === 2);
  assert.equal(out.from, 1100 - BACK);
  assert.ok(out.duration > base.legs.find((l) => l.type === 'drive' && l.fromStop === 2).duration, 'the longer way takes longer');
});

test('applyHolds_queued_stillReachesTheNextStopAndTheEnd', () => {
  const base = planned();
  const resolved = applyHolds(base, new Map([[2, { hold: 0, back: 2 }]]), TIMETABLE_CFG);
  assert.equal(sOfRun(resolved, resolved.duration), 2100);
  let previous = -1;
  for (let t = 0; t <= resolved.duration; t += 0.5) {
    const s = sOfRun(resolved, t);
    assert.ok(s >= previous - 1e-9, `s fell at ${t}`);
    previous = s;
  }
  resolved.legs.reduce((end, leg) => { assert.ok(Math.abs(leg.start - end) < 1e-9, 'hole between legs'); return leg.start + leg.duration; }, 0);
});

test('createTimetable_rowWithBack_isRead', () => {
  const base = planned();
  const second = 480 * MINUTE - base.lead + base.legs.find((l) => l.type === 'dwell' && l.stop === 2).start + 5;
  const queued = createTimetable(filePattern([[0, 0, 0, 2, 0, 1]], [480]), [line]);
  assert.equal(sAt(queued, second)[0], 1100 - BACK);
});

test('applyHolds_queueBehindAFirstStopCloserThanTheLevels_appearsAtTheQueuePlaceWithoutNaN', () => {
  const near = createLine({ id: 8, ref: '3', to: 'B', pts: [[0, 0], [4000, 0]], spans: [], stops: [{ s: 40 }, { s: 600 }] });
  const base = patternTimeline(near, { stops: [0, 1], in: 0, out: 0, gaps: [3], starts: [[480], [], [], []] }, TIMETABLE_CFG);
  const resolved = applyHolds(base, new Map([[0, { hold: 0, back: 2 }]]), TIMETABLE_CFG);
  assert.ok(Number.isFinite(resolved.duration) && resolved.duration > 0);
  assert.ok(resolved.legs.every((leg) => Number.isFinite(leg.start) && Number.isFinite(leg.duration)));
  assert.equal(sOfRun(resolved, 0), 40 - 2 * BACK);
});
