// PoC Zürich (#2723): trams at a day and second from the real timetable (TTT1 patterns plus start minutes). Pure modules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLine } from '../poc/webgpu-zuerich/js/zuerich-tram-line.js';
import { sOfRun } from '../poc/webgpu-zuerich/js/zuerich-tram-run.js';
import {
  TIMETABLE_CFG, departureSeconds, patternTimeline, createTimetable
} from '../poc/webgpu-zuerich/js/zuerich-tram-timetable.js';

const DAYS = [{ iso: [1, 2, 3, 4] }, { iso: [5] }, { iso: [6] }, { iso: [7] }];
const line = createLine({ id: 7, ref: '2', to: 'B', pts: [[0, 0], [2000, 0]], spans: [],
  stops: [{ s: 100 }, { s: 500 }, { s: 900 }, { s: 1900 }] });
const file = (pattern, days = DAYS) => ({ format: 'TTT1', days, lines: [{ id: 7, uics: [], patterns: [pattern] }] });
const pattern = (extra = {}) => ({ stops: [0, 1, 2], in: 0, out: 0, gaps: [2, 2], starts: [[480], [], [], []], ...extra });
const timelineOf = (extra) => patternTimeline(line, pattern(extra), TIMETABLE_CFG);

test('departureSeconds_enoughTime_leavesOnTheFullMinute', () => {
  assert.deepEqual(departureSeconds([100, 500, 900], [2, 2], TIMETABLE_CFG), [0, 120, 240]);
});

test('departureSeconds_sameMinute_slidesInsideTheMinute', () => {
  const [a, b, c] = departureSeconds([100, 300, 900], [0, 1], TIMETABLE_CFG);
  assert.equal(a, 0);
  assert.ok(b > 0 && b < 60 && c >= 60 && c < 120);
});

test('patternTimeline_standsAtTheStopUntilItsDeparture', () => {
  const { lead, ...timeline } = timelineOf();
  assert.equal(sOfRun(timeline, lead + 119), 500);
  assert.ok(sOfRun(timeline, lead + 125) > 500);
});

test('patternTimeline_legsNeverRunBackwardOrTakeZeroSeconds', () => {
  const { legs, duration, lead } = patternTimeline(line, pattern({ stops: [0, 1, 2, 3], gaps: [0, 1, 1] }), TIMETABLE_CFG);
  for (const leg of legs.filter((l) => l.type === 'drive')) assert.ok(leg.duration > 0, `drive leg ${leg.from}-${leg.to}`);
  let previous = -1;
  for (let t = 0; t <= duration; t += 1) {
    const s = sOfRun({ legs, duration }, t);
    assert.ok(s >= previous - 1e-9, `s fell at ${t}: ${s} < ${previous}`);
    previous = s;
  }
  legs.reduce((end, leg) => { assert.ok(Math.abs(leg.start - end) < 1e-9, 'hole between legs'); return leg.start + leg.duration; }, 0);
  assert.ok(lead > 0 && lead <= duration);
});

test('patternTimeline_inAndOut_runFromTheLineStartToItsEnd', () => {
  const through = timelineOf({ in: 1, out: 1 });
  assert.equal(sOfRun(through, 0), 0);
  assert.equal(sOfRun(through, through.duration), 2000);
  const inside = timelineOf();
  assert.equal(sOfRun(inside, 0), 100);
  assert.equal(sOfRun(inside, inside.duration), 900);
});

test('patternTimeline_inAtAStopAtZero_hasNoEmptyLeg', () => {
  const atZero = createLine({ id: 8, ref: '2', to: 'B', pts: [[0, 0], [2000, 0]], spans: [], stops: [{ s: 0 }, { s: 500 }] });
  const { legs } = patternTimeline(atZero, { stops: [0, 1], in: 1, out: 0, gaps: [2], starts: [[], [], [], []] }, TIMETABLE_CFG);
  assert.equal(legs.filter((l) => l.type === 'drive' && l.to - l.from < 1).length, 0);
  assert.equal(legs[0].type, 'dwell');
});

test('tramsAt_last_isTheStopTheTripEndsAtOrNullWhenItRunsOn', () => {
  // #2766: the display names a trip's real last stop
  const ending = createTimetable(file(pattern()), [line]).tramsAt(7, 28800 + 30, 2);
  assert.deepEqual(ending.map((tram) => tram.last), [2]);
  const through = createTimetable(file(pattern({ out: 1 })), [line]).tramsAt(7, 28800 + 30, 2);
  assert.deepEqual(through.map((tram) => tram.last), [null]);
});

test('tramsAt_pickTheDayType', () => {
  const timetable = createTimetable(file(pattern({ starts: [[], [], [480], []] })), [line]);
  assert.equal(timetable.tramsAt(7, 28800 + 30, 6).length, 1);
  for (const day of [1, 5, 7]) assert.equal(timetable.tramsAt(7, 28800 + 30, day).length, 0);
});

test('tramsAt_afterMidnight_isThePreviousDaysService', () => {
  const friLate = createTimetable(file(pattern({ starts: [[], [1450], [], []] })), [line]);
  assert.equal(friLate.tramsAt(7, 600, 6).length, 1);
  assert.equal(friLate.tramsAt(7, 600, 5).length, 0);
  const sunLate = createTimetable(file(pattern({ starts: [[], [], [], [1450]] })), [line]);
  assert.equal(sunLate.tramsAt(7, 600, 1).length, 1);
  assert.equal(sunLate.tramsAt(7, 600, 7).length, 0);
});

test('tramsAt_keysAreUnique', () => {
  const twin = { format: 'TTT1', days: DAYS, lines: [{ id: 7, uics: [], patterns: [pattern(), pattern({ stops: [0, 1, 3], gaps: [2, 2] })] }] };
  const trams = createTimetable(twin, [line]).tramsAt(7, 28800 + 130, 2);
  assert.equal(trams.length, 2);
  assert.equal(new Set(trams.map((t) => t.key)).size, 2);
});

test('createTimetable_unusableFile_isNull', () => {
  for (const bad of [null, {}, { format: 'X' }, { format: 'TTT1', days: DAYS, lines: [] },
    { format: 'TTT1', days: DAYS, lines: [{ id: 7, uics: [], patterns: [] }] }]) {
    assert.equal(createTimetable(bad, [line]), null);
  }
});

test('createTimetable_stopIndexOutsideTheLine_skipsThatPattern', () => {
  const mixed = { format: 'TTT1', days: DAYS,
    lines: [{ id: 7, uics: [], patterns: [pattern({ stops: [0, 1, 9], starts: [[480], [], [], []] }), pattern()] }] };
  const timetable = createTimetable(mixed, [line]);
  assert.equal(timetable.tramsAt(7, 28800 + 130, 2).length, 1);
  assert.equal(createTimetable(file(pattern({ stops: [0, 9] })), [line]), null);
});
