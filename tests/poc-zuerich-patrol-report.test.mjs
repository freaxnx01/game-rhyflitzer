// #1547: the patrol's findings as a clipboard list and in localStorage across a reload.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findingsReport, findingLine, stamp, storedFindings, restoredFindings, STORED_MAX, parseFindingsReport
} from '../poc/webgpu-zuerich/js/zuerich-patrol-report.js';
import { KIND_LABELS } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';

const roof = { kind: 'roof', id: 285612569, x: 42.04, z: -158.26, value: 21.37, text: 'Dach …', key: 'roof:285612569', label: 'Dach schwebt', mode: 'derived', view: { x: 1, z: 2, th: 0 } };
const buried = { kind: 'buried', id: 39514468, x: 256, z: -238, value: 7.56, text: 'Gelände …', key: 'buried:39514468', label: 'Gelände an der Fassade', mode: 'procedural', view: { x: 3, z: 4, th: 1 } };
const run = { centre: { x: 16, z: -125.5 }, r: 400 };

test('findingLine_roof_labelValueXzIdAndMode', () => {
  assert.equal(findingLine(roof), 'Dach schwebt · 21.4 m · x 42.0 z -158.3 · id 285612569 · Abgeleitet @42.0,-158.3 id=285612569 mode=derived kind=roof');
});

test('stamp_localDateAndTime', () => {
  assert.equal(stamp(new Date(2026, 11, 8, 9, 5)), '2026-12-08 09:05');
});

test('findingsReport_headerThenOneLinePerFinding_oldestFirst', () => {
  const text = findingsReport({ findings: [roof, buried], labels: KIND_LABELS, version: 'v0.2.0', date: new Date(2026, 11, 8, 14, 30), run });
  const lines = text.split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Zürich-Patrouille v0\.2\.0 · 2026-12-08 14:30 · Zentrum x 16\.0 z -125\.5 · r 400 m · 2 Funde: /);
  assert.match(lines[0], /Gelände an der Fassade 1/);
  assert.match(lines[0], /Dach schwebt 1/);
  assert.match(lines[0], /Auto versinkt 0/);
  assert.match(lines[1], /^Gelände an der Fassade · 7\.6 m · x 256\.0 z -238\.0 · id 39514468 · Prozedural @256\.0,-238\.0 id=39514468 mode=procedural kind=buried$/);
  assert.match(lines[2], /^Dach schwebt/);
});

test('findingsReport_noFindingsAndNoRun_isJustTheHeader', () => {
  const text = findingsReport({ findings: [], labels: KIND_LABELS, version: 'v0.2.0', date: new Date(2026, 0, 1), run: null });
  assert.equal(text.split('\n').length, 1);
  assert.match(text, /Zentrum \? · 0 Funde/);
});

test('storedFindings_roundTrip_keepsRunAndFindings', () => {
  const back = restoredFindings(storedFindings({ run, findings: [roof, buried] }));
  assert.deepEqual(back.run, run);
  assert.deepEqual(back.findings, [roof, buried]);
});

test('storedFindings_cappedAtTheNewest', () => {
  const many = Array.from({ length: STORED_MAX + 20 }, (_, i) => ({ ...buried, id: i, key: `buried:${i}` }));
  const back = restoredFindings(storedFindings({ run, findings: many }));
  assert.equal(back.findings.length, STORED_MAX);
  assert.equal(back.findings[0].id, 0);
});

test('restoredFindings_garbageOrBadEntries_areDropped', () => {
  assert.deepEqual(restoredFindings('not json'), { run: null, findings: [] });
  assert.deepEqual(restoredFindings(null), { run: null, findings: [] });
  const back = restoredFindings(JSON.stringify({ run: { r: 'x' }, findings: [roof, { kind: 'roof' }, 7] }));
  assert.equal(back.run, null);
  assert.deepEqual(back.findings, [roof]);
});

test('parseFindingsReport_copiedText_givesEveryFindingBack_oldestFirst', () => {
  const road = { kind: 'road', id: 'w123', x: -5, z: 7.25, value: -2, key: 'road:w123', label: 'Strasse vs. Gelände', mode: 'photo' };
  const text = findingsReport({ findings: [road, roof, buried], labels: KIND_LABELS, version: 'v0.2.0', date: new Date(2026, 11, 8), run });
  assert.deepEqual(parseFindingsReport(text).map(({ line, ...f }) => f), [
    { kind: 'buried', id: 39514468, x: 256, z: -238, mode: 'procedural' },
    { kind: 'roof', id: 285612569, x: 42, z: -158.3, mode: 'derived' },
    { kind: 'road', id: 'w123', x: -5, z: 7.3, mode: 'photo' }
  ]);
});

test('parseFindingsReport_pastedIntoChat_skipsTheHeaderAndOtherLines', () => {
  const text = 'Hier die Funde:\r\n> ' + findingLine(roof) + '\r\nsiehe oben\nSinking @1,2 id=3,4 mode=derived kind=sinking  ';
  const found = parseFindingsReport(text);
  assert.equal(found.length, 2);
  assert.equal(found[0].id, 285612569);
  assert.deepEqual({ ...found[1], line: undefined }, { kind: 'sinking', id: '3,4', x: 1, z: 2, mode: 'derived', line: undefined });
  assert.deepEqual(parseFindingsReport(''), []);
  assert.deepEqual(parseFindingsReport(null), []);
});
