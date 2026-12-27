// PoC Zürich (#2685): the trams' clock -- Zürich wall time by default, `?t=HH:MM` starts there and runs on. Pure:
// no DOM (search is passed in as a string, as the other `?query` parsers in this PoC take it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zurichSeconds } from '../postauto.js';
import { createTramClock, tramsWanted } from '../poc/webgpu-zuerich/js/zuerich-tram-clock.js';

test('seconds_noOverride_isZurichWallTime', () => {
  const winter = Date.UTC(2026, 0, 15, 10, 0, 0);   // CET, UTC+1
  const summer = Date.UTC(2026, 6, 15, 10, 0, 0);   // CEST, UTC+2
  assert.equal(createTramClock('', winter).seconds(winter), zurichSeconds(new Date(winter)));
  assert.equal(createTramClock('', summer).seconds(summer), zurichSeconds(new Date(summer)));
});

test('seconds_tOverride_startsThereAndRunsOn', () => {
  const clock = createTramClock('?t=08:00', 1000);
  assert.equal(clock.seconds(1000), 28800);
  assert.equal(clock.seconds(6000), 28805);
});

test('seconds_tOverrideOverMidnight_wrapsTo0', () => {
  const clock = createTramClock('?t=23:59', 0);
  assert.ok(Math.abs(clock.seconds(70000) - 10) < 1e-9);   // 23:59:00 + 70 s = 00:00:10
});

test('seconds_badOverride_isWallTime', () => {
  const now = Date.UTC(2026, 0, 15, 10, 0, 0);
  const clock = createTramClock('?t=25:99', now);
  assert.equal(clock.seconds(now), zurichSeconds(new Date(now)));
});

test('freeze_number_standsStill_null_runsOn', () => {
  const clock = createTramClock('?t=08:00', 1000);
  assert.equal(clock.seconds(1000), 28800);
  clock.freeze(99999);
  assert.equal(clock.seconds(50000), 99999);
  assert.equal(clock.seconds(999999999), 99999);
  clock.freeze(null);
  assert.equal(clock.seconds(6000), 28805);
});

test('tramsWanted_onlyTrams0_isFalse', () => {
  assert.equal(tramsWanted(''), true);
  assert.equal(tramsWanted('?trams=1'), true);
  assert.equal(tramsWanted('?foo=bar'), true);
  assert.equal(tramsWanted('?trams=0'), false);
});

// ---------------------------------------------------------------------------
// #2723: the weekday
// ---------------------------------------------------------------------------

const SAT = Date.UTC(2027, 0, 16, 10, 0, 0);

test('day_noOverride_isTheZurichWeekday', () => {
  assert.equal(createTramClock('', SAT).day(SAT), 6);
  const lateUtc = Date.UTC(2027, 0, 16, 23, 30, 0);   // Sunday 00:30 in Zürich
  assert.equal(createTramClock('', lateUtc).day(lateUtc), 7);
});

test('day_tOverMidnight_movesOn', () => {
  const clock = createTramClock('?t=23:59&day=7', 0);
  assert.equal(clock.day(0), 7);
  assert.equal(clock.day(70000), 1);
});

test('day_override_withoutT_followsTheWallClock', () => {
  const clock = createTramClock('?day=2', SAT);
  assert.equal(clock.day(SAT), 2);
  assert.equal(clock.day(SAT + 86400000), 3);
});

test('day_badOverride_isIgnored', () => {
  for (const bad of ['0', '8', 'x', '']) assert.equal(createTramClock(`?day=${bad}`, SAT).day(SAT), 6);
});

test('freeze_withDay_holdsBoth', () => {
  const clock = createTramClock('?t=08:00&day=1', 0);
  clock.freeze(600, 6);
  assert.deepEqual([clock.seconds(5000), clock.day(5000)], [600, 6]);
  clock.freeze(null);
  assert.equal(clock.day(5000), 1);
});
