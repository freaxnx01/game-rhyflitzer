// PoC Zürich (#2723): the baked tram timetable (data/tram-timetable.json) against the lines file and against the
// GTFS departures in tests/fixtures/zuerich-tram-gtfs.json, which were read straight from the GTFS file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createLine } from '../poc/webgpu-zuerich/js/zuerich-tram-line.js';
import { createTimetable } from '../poc/webgpu-zuerich/js/zuerich-tram-timetable.js';
import { measureDay } from '../poc/webgpu-zuerich/tools/tram-overlap.mjs';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const read = (url) => JSON.parse(readFileSync(url, 'utf8'));
const linesFile = read(new URL('tram-lines.json', DATA));
const timetableFile = read(new URL('tram-timetable.json', DATA));
const fixture = read(new URL('../../../tests/fixtures/zuerich-tram-gtfs.json', DATA));
const rawById = new Map(linesFile.lines.map((line) => [line.id, line]));
const lines = linesFile.lines.map(createLine);
// The published timetable: the baked `holds` (#2765) only make a trip wait for the tram ahead, so the published minutes are
// checked without them, and the held one is checked against it below.
const published = { ...timetableFile, lines: timetableFile.lines.map(({ holds, ...entry }) => entry) };
const timetable = createTimetable(published, lines);
const held = createTimetable(timetableFile, lines);

const minutesOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const nextDay = (day) => (day % 7) + 1;
const AT_STOP = 0.01;
const LIMIT_BYTES = 700000;   // the trips and the holds; the trips alone were under 200000 before #2765
const LIMIT_GZIP = 120000;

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
  assert.ok(statSync(new URL('tram-timetable.json', DATA)).size < LIMIT_BYTES);
  assert.ok(gzipSync(readFileSync(new URL('tram-timetable.json', DATA))).length < LIMIT_GZIP);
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

test('holds_everyRowFitsItsTrip', () => {
  let rows = 0;
  for (const entry of timetableFile.lines) {
    for (const [pattern, type, i, stop, hold, back] of entry.holds ?? []) {
      rows++;
      const own = entry.patterns[pattern];
      assert.ok(own, `line ${entry.id} pattern ${pattern}`);
      assert.ok(type >= 0 && type < 4 && i >= 0 && i < own.starts[type].length, `line ${entry.id} trip ${type}/${i}`);
      assert.ok(stop >= -1 && stop < own.stops.length, `line ${entry.id} stop ${stop}`);
      assert.ok(Number.isInteger(hold) && hold >= 0 && hold < 1800, `line ${entry.id} hold ${hold}`);
      assert.ok([0, 1, 2].includes(back) && hold + back > 0, `line ${entry.id} back ${back}`);
    }
  }
  assert.ok(rows > 0, 'the file has holds');
});

test('holds_aHeldTramIsNeverAheadOfThePublishedOne', () => {
  for (const day of [2, 7]) {
    for (let second = 6 * 3600; second < 22 * 3600; second += 97) {
      for (const line of lines) {
        const plain = new Map(timetable.tramsAt(line.id, second, day).map((tram) => [tram.key, tram.s]));
        for (const tram of held.tramsAt(line.id, second, day)) {
          if (plain.has(tram.key)) assert.ok(tram.s <= plain.get(tram.key) + 1e-6, `${tram.key} at ${second}: ${tram.s} > ${plain.get(tram.key)}`);
        }
      }
    }
  }
});

test('holds_busyHours_haveNoTwoTramsInEachOther', () => {
  const stops = [];
  for (const raw of linesFile.lines) for (const stop of raw.stops) { const p = createLine(raw).at(stop.s); stops.push({ name: stop.name, x: p.x, z: p.z }); }
  for (const [day, from, to] of [[2, 7.5 * 3600, 8.5 * 3600], [7, 12 * 3600, 13 * 3600]]) {
    const { events } = measureDay({ lines, tramsAt: held.tramsAt, day, step: 2, from, to, stops });
    assert.equal(events.length, 0, `day ${day}: ${events.slice(0, 3).map((e) => `${e.place} ${e.keys}`).join('; ')}`);
  }
});
