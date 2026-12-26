// PoC Zürich (#2685): data/tram-lines.json must exist (a missing file is a 404 console error that fails the clean-console
// page tests) and be a TRL1 file; until the Overpass fetch lands (Task 7) it is the empty placeholder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/tram-lines.json', import.meta.url), 'utf8'));

test('tramLinesFile_isTRL1WithALinesArray', () => {
  assert.equal(file.format, 'TRL1');
  assert.ok(Array.isArray(file.lines));
});

test('tramLinesFile_everyLineHasWhatTheTramsNeed', () => {
  for (const line of file.lines) {
    assert.ok(line.pts.length >= 2, `line ${line.id}: points`);
    assert.ok(Array.isArray(line.stops) && Array.isArray(line.spans), `line ${line.id}: stops and spans`);
  }
});
