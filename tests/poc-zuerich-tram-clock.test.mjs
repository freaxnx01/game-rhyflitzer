// PoC Zürich (#2685): the clock that places trams -- Zürich wall time by default, `?t=HH:MM` starts there and runs
// on in real time, freezable for deterministic tests/screenshots. Thin wrapper over postauto.js's own clock
// (zurichSeconds, parsePatime) so the two games agree on what "now" means.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTramClock, tramsWanted } from '../poc/webgpu-zuerich/js/zuerich-tram-clock.js';

test('seconds_noOverride_isZurichWallTime', () => {
  const clock = createTramClock('', Date.parse('2026-01-15T06:30:00Z'));
  assert.equal(clock.seconds(Date.parse('2026-01-15T06:30:00Z')), 7.5 * 3600); // CET, UTC+1
  assert.equal(clock.seconds(Date.parse('2026-07-15T06:30:00Z')), 8.5 * 3600); // CEST, UTC+2
});

test('seconds_tOverride_startsThereAndRunsOn', () => {
  const start = Date.parse('2026-07-15T12:00:00Z');
  const clock = createTramClock('?t=08:00', start);
  assert.equal(clock.seconds(start), 8 * 3600);
  assert.equal(clock.seconds(start + 5000), 8 * 3600 + 5);
});

test('seconds_tOverrideOverMidnight_wrapsTo0', () => {
  const start = Date.parse('2026-07-15T12:00:00Z');
  const clock = createTramClock('?t=23:59', start);
  assert.equal(clock.seconds(start + 120_000), 60); // 23:59 + 2:00 -> 00:01, wrapped
});

test('seconds_badOverride_isWallTime', () => {
  const start = Date.parse('2026-01-15T06:30:00Z');
  const clock = createTramClock('?t=25:99', start);
  assert.equal(clock.seconds(start), 7.5 * 3600);
});

test('freeze_number_standsStill_null_runsOn', () => {
  const start = Date.parse('2026-07-15T12:00:00Z');
  const clock = createTramClock('?t=08:00', start);
  clock.freeze(12345);
  assert.equal(clock.seconds(start), 12345);
  assert.equal(clock.seconds(start + 999_000), 12345);
  clock.freeze(null);
  assert.equal(clock.seconds(start), 8 * 3600);
  assert.equal(clock.seconds(start + 5000), 8 * 3600 + 5);
});

test('tramsWanted_onlyTrams0_isFalse', () => {
  assert.equal(tramsWanted(''), true);
  assert.equal(tramsWanted('?foo=1'), true);
  assert.equal(tramsWanted('?trams=0'), false);
  assert.equal(tramsWanted('?trams=1'), true);
});
