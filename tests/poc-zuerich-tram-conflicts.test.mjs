// PoC Zürich (#2765): trams that share track do not stand in or drive through each other. The measure
// (tools/tram-overlap.mjs) and the solver that bakes the holds (tools/tram-conflicts.mjs), on small made-up lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLine } from '../poc/webgpu-zuerich/js/zuerich-tram-line.js';
import { createTimetable } from '../poc/webgpu-zuerich/js/zuerich-tram-timetable.js';
import { overlapsNow, measureDay, BODY } from '../poc/webgpu-zuerich/tools/tram-overlap.mjs';
import { buildZones, preparePatterns, resolveDay, holdRows } from '../poc/webgpu-zuerich/tools/tram-conflicts.mjs';

const DAYS = [{ iso: [1, 2, 3, 4] }, { iso: [5] }, { iso: [6] }, { iso: [7] }];
const raw = (id, pts, stopsAt) => ({ id, ref: String(id), to: 'X', pts, spans: [], stops: stopsAt.map((s) => ({ s })) });
// A runs east along z = 0; B comes in from the north and joins A's track at x = 500; C is the opposite track.
const rawA = raw(1, [[0, 0], [500, 0], [1000, 0], [1500, 0]], [100, 1000, 1400]);
const rawB = raw(2, [[0, 100], [500, 0], [1000, 0], [1500, 0]], [100, Math.hypot(500, 100) + 500, Math.hypot(500, 100) + 900]);
const rawC = raw(3, [[1500, 0], [1000, 0], [500, 0], [0, 0]], [100, 500, 1400]);
const rawLines = [rawA, rawB, rawC];
const lines = rawLines.map(createLine);
const pattern = (starts) => ({ stops: [0, 1, 2], in: 0, out: 0, gaps: [3, 3], starts: [starts, [], [], []] });
const file = (startsById) => ({ format: 'TTT1', days: DAYS, lines: rawLines.map((r) => ({ id: r.id, uics: [], patterns: [pattern(startsById[r.id] ?? [])] })) });
const withHolds = (f, rows) => ({ ...f, lines: f.lines.map((entry) => ({ ...entry, holds: rows.filter((row) => row.line === entry.id).map((row) => row.cells) })) });

function resolve(f) {
  const result = resolveDay({ patterns: preparePatterns(f, lines), zones: buildZones(rawLines, lines), type: 0 });
  const rows = [];
  for (const trip of result.trips) for (const cells of holdRows([trip])) rows.push({ line: trip.line.id, cells });
  return { ...result, rows };
}
const overlapsIn = (f, from, to) => {
  const timetable = createTimetable(f, lines);
  return measureDay({ lines, tramsAt: timetable.tramsAt, day: 2, step: 1, from, to }).events;
};

test('buildZones_twoLinesOverTheSameEdges_isOneZoneWithItsOffset', () => {
  const zones = buildZones(rawLines, lines).filter((z) => !z.self && z.a === 0 && z.b === 1);
  assert.equal(zones.length, 1);
  // the shared edges run 500..1500 on A; the zone also reaches back over the stretch where B's approach is still within 3 m
  assert.ok(zones[0].a0 <= 500 && zones[0].a0 > 500 - 80, `zone starts at ${zones[0].a0}`);
  assert.ok(Math.abs(zones[0].a1 - 1500) < 1e-9 || zones[0].a1 > 1500);
  assert.ok(Math.abs(zones[0].c - (Math.hypot(500, 100) - 500)) < 1e-9);
});

test('buildZones_theOppositeTrack_sharesNoEdgeOnlyTheHandoverAtTheLineEnds', () => {
  const zones = buildZones(rawLines, lines).filter((z) => !z.self && (z.a === 2 || z.b === 2));
  assert.ok(zones.length > 0);
  for (const zone of zones) {
    const first = lines[zone.a];
    assert.ok(zone.a0 < first.length - BODY, 'a stretch of the first line before its end, no track shared along the way');
  }
});

test('overlapsNow_bodiesOnTheSameTrack_areCountedUnderTheGap', () => {
  const at = (...fronts) => overlapsNow(fronts.map((s, i) => ({ key: `t${i}`, line: lines[0], s })));
  assert.equal(at(600, 620).length, 1, 'half a tram on top of the other');
  assert.equal(at(600, 600 + BODY + 1).length, 1, 'a 1 m gap is under the 2 m');
  assert.equal(at(600, 600 + BODY + 2).length, 0, 'a 2 m gap is enough');
  assert.equal(at(600, 800).length, 0);
});

test('overlapsNow_theOppositeTrack_isNeverCounted', () => {
  const trams = [{ key: 'east', line: lines[0], s: 700 }, { key: 'west', line: lines[2], s: 700 }];
  assert.equal(overlapsNow(trams).length, 0);
});

test('resolveDay_twoLinesAtOneStopInOneMinute_overlapBeforeAndNotAfter', () => {
  const f = file({ 1: [480], 2: [480] });
  const from = 480 * 60 - 60;
  const to = 480 * 60 + 600;
  assert.ok(overlapsIn(f, from, to).length > 0, 'the made-up timetable does collide');
  const { rows, unresolved } = resolve(f);
  assert.equal(unresolved.length, 0);
  assert.ok(rows.length > 0);
  assert.equal(overlapsIn(withHolds(f, rows), from, to).length, 0);
});

test('resolveDay_followerIsLateAndLeaderIsNot', () => {
  const f = file({ 1: [480], 2: [480] });
  const { trips } = resolve(f);
  const [a, b] = trips.filter((trip) => trip.line.id !== 3);
  const late = (trip) => Math.max(...[...trip.holds.values()].map((fix) => fix.hold), 0);
  assert.equal(Math.min(late(a), late(b)), 0, 'one of the two keeps the timetable');
});

test('resolveDay_theOppositeTrack_keepsItsTimetable', () => {
  const f = file({ 1: [480], 3: [480] });
  const { rows } = resolve(f);
  assert.equal(rows.filter((row) => row.line === 3).length, 0);
  assert.equal(rows.filter((row) => row.line === 1).length, 0);
});

test('resolveDay_sameLineTripsOneMinuteApart_followWithoutOverlap', () => {
  const f = file({ 1: [480, 481, 482] });
  const from = 480 * 60 - 60;
  const to = 485 * 60 + 600;
  const { rows, unresolved } = resolve(f);
  assert.equal(unresolved.length, 0);
  assert.equal(overlapsIn(withHolds(f, rows), from, to).length, 0);
});

test('resolveDay_twice_givesTheSameRows', () => {
  const f = file({ 1: [480, 483], 2: [480, 482] });
  assert.deepEqual(resolve(f).rows, resolve(f).rows);
});

test('resolveDay_aHeldTramNeverJumpsOrRunsBackward', () => {
  const f = file({ 1: [480], 2: [480] });
  const held = createTimetable(withHolds(f, resolve(f).rows), lines);
  const previous = new Map();
  for (let t = 480 * 60 - 60; t < 480 * 60 + 900; t += 0.5) {
    for (const line of lines) for (const tram of held.tramsAt(line.id, t, 2)) {
      const before = previous.get(tram.key);
      if (before !== undefined) {
        assert.ok(tram.s >= before - 1e-9, `${tram.key} ran back at ${t}`);
        assert.ok(tram.s - before < 12, `${tram.key} jumped ${tram.s - before} m at ${t}`);
      }
      previous.set(tram.key, tram.s);
    }
  }
});
