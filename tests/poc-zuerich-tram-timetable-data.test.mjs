// PoC Zürich (#2723): the baked tram timetable (data/tram-timetable.json) against the lines file and against the
// GTFS departures in tests/fixtures/zuerich-tram-gtfs.json, which were read straight from the GTFS file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createLine } from '../poc/webgpu-zuerich/js/zuerich-tram-line.js';
import { createTimetable } from '../poc/webgpu-zuerich/js/zuerich-tram-timetable.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const read = (url) => JSON.parse(readFileSync(url, 'utf8'));
const linesFile = read(new URL('tram-lines.json', DATA));
const timetableFile = read(new URL('tram-timetable.json', DATA));
const fixture = read(new URL('../../../tests/fixtures/zuerich-tram-gtfs.json', DATA));
const rawById = new Map(linesFile.lines.map((line) => [line.id, line]));
const lines = linesFile.lines.map(createLine);
const timetable = createTimetable(timetableFile, lines);

const minutesOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const nextDay = (day) => (day % 7) + 1;
const AT_STOP = 0.01;

// The minutes (of the service day) in [fromMinute, toMinute) in which a tram of `lineId` leaves a stop with this UIC,
// found by stepping the timetable second by second, starting one second early.
function departures(lineId, uic, day, fromMinute, toMinute) {
  const stopS = rawById.get(lineId).stops.filter((stop) => stop.uic === uic).map((stop) => stop.s);
  const at = (second) => (second >= 86400 ? timetable.tramsAt(lineId, second - 86400, nextDay(day)) : timetable.tramsAt(lineId, second, day));
  const atStop = (s) => stopS.some((value) => Math.abs(s - value) <= AT_STOP);
  const furtherOn = (s) => stopS.some((value) => s > value + AT_STOP);
  const found = [];
  for (let second = fromMinute * 60 - 1; second < toMinute * 60; second++) {
    const now = new Map(at(second).map((tram) => [tram.key, tram.s]));
    for (const tram of at(second + 1)) {
      const before = now.get(tram.key);
      if (before !== undefined && atStop(before) && furtherOn(tram.s) && Math.floor(second / 60) >= fromMinute) found.push(Math.floor(second / 60));
    }
  }
  return found.sort((a, b) => a - b);
}

const startsPerDay = () => [0, 1, 2, 3].map((type) => timetableFile.lines.reduce((sum, line) =>
  sum + line.patterns.reduce((inner, pattern) => inner + pattern.starts[type].length, 0), 0));

test('file_matchesTheLinesFile', () => {
  assert.equal(timetableFile.format, 'TTT1');
  assert.equal(timetableFile.feed.version, '20261219');
  assert.equal(linesFile.timetable, 'tram-timetable.json');
  assert.ok(timetable, 'the file is usable');
  for (const entry of timetableFile.lines) {
    const raw = rawById.get(entry.id);
    assert.ok(raw, `line ${entry.id} exists`);
    assert.deepEqual(entry.uics, raw.stops.map((stop) => stop.uic), `line ${entry.id} stops`);
  }
});

test('file_hasTheTripsOfAllFourDayTypes', () => {
  assert.deepEqual(startsPerDay(), [4228, 4300, 3943, 2922]);
});

test('file_isSmall', () => {
  assert.ok(statSync(new URL('tram-timetable.json', DATA)).size < 200000);
});

test('samples_leaveInTheirMinute', () => {
  for (const sample of fixture.samples) {
    const minute = minutesOf(sample.at);
    assert.ok(departures(sample.line, sample.uic, sample.day, minute, minute + 1).length >= 1,
      `line ${sample.line} stop ${sample.uic} day ${sample.day} at ${sample.at}`);
  }
});

test('boards_haveExactlyThePublishedDepartures', () => {
  for (const board of fixture.boards) {
    const found = departures(board.line, board.uic, board.day, minutesOf(board.from), minutesOf(board.to)).map(hhmm);
    assert.deepEqual(found, board.departures, `line ${board.line} stop ${board.uic} day ${board.day} ${board.from}-${board.to}`);
  }
});
