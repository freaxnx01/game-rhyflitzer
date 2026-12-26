// PoC Zürich (#2685): data/tram-lines.json, the baked tram lines (TRL1, pipeline/tram_lines_osm.py --fetch, OSM route=tram
// relations of 2026-12-26: 42 relations, 30 lines kept, 0 chain breaks).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/tram-lines.json', import.meta.url), 'utf8'));
const lengthOf = (pts) => pts.reduce((sum, pt, i) => (i === 0 ? 0 : sum + Math.hypot(pt[0] - pts[i - 1][0], pt[1] - pts[i - 1][1])), 0);

test('tramLinesFile_isTRL1With30Lines', () => {
  assert.equal(file.format, 'TRL1');
  assert.equal(file.lines.length, 30);
  assert.equal(new Set(file.lines.map((line) => line.id)).size, 30, 'one id per line and direction');
});

test('tramLinesFile_every15LinesRunsBothWays', () => {
  const byRef = new Map();
  for (const line of file.lines) byRef.set(line.ref, (byRef.get(line.ref) ?? 0) + 1);
  assert.equal(byRef.size, 15);
  for (const [ref, count] of byRef) assert.equal(count, 2, `line ${ref} runs both ways`);
});

test('tramLinesFile_everyLineHasPointsAStopsAndSpansInsideItsLength', () => {
  for (const line of file.lines) {
    assert.ok(line.pts.length >= 2 && lengthOf(line.pts) >= 500, `line ${line.id}: at least 500 m of points`);
    const length = lengthOf(line.pts);
    const stopS = line.stops.map((stop) => stop.s);
    assert.ok(stopS.length >= 2, `line ${line.id}: stops`);
    assert.deepEqual(stopS, [...stopS].sort((a, b) => a - b), `line ${line.id}: stops ascend`);
    for (const s of stopS) assert.ok(s >= 0 && s <= length + 0.5, `line ${line.id}: stop at ${s} of ${length}`);
    for (const stop of line.stops) assert.ok(stop.name && stop.uic, `line ${line.id}: stop ${stop.node} has a name and a uic`);
    for (const span of line.spans) {
      assert.ok(span.kind === 'bridge' || span.kind === 'tunnel', `line ${line.id}: span kind ${span.kind}`);
      assert.ok(span.s0 >= 0 && span.s0 < span.s1 && span.s1 <= length + 0.5, `line ${line.id}: span ${span.s0}-${span.s1} of ${length}`);
    }
  }
});

test('tramLinesFile_stopsAreMeasuredOnTheRoundedPoints', () => {
  for (const line of file.lines) {
    const length = lengthOf(line.pts);
    assert.ok(Math.abs(Math.max(...line.stops.map((stop) => stop.s)) - length) < length, `line ${line.id}`);
    for (const [x, z] of line.pts) assert.ok(Math.abs(x * 10 - Math.round(x * 10)) < 1e-6 && Math.abs(z * 10 - Math.round(z * 10)) < 1e-6, `line ${line.id}: 0.1 m`);
  }
});
