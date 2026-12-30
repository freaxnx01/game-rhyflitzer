// The driven trace of the screenshot patrol (poc/webgpu-zuerich/tools/patrol_trace.js): a classic script the runner injects
// into the page, loaded here into a fresh context. node --test tests/patrol_trace.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../poc/webgpu-zuerich/tools/patrol_trace.js', import.meta.url), 'utf8');

function create(options) {
  const context = {};
  vm.runInNewContext(SOURCE, context);
  const trace = context.patrolTrace.create(options);
  // the arrays come from the other context: copied over, so deepStrictEqual compares values, not prototypes
  return { add: trace.add, cut: trace.cut, segments: () => JSON.parse(JSON.stringify(trace.segments())) };
}

test('points closer than step are dropped', () => {
  const t = create();
  t.add(0, 0); t.add(3, 0); t.add(9, 0);
  assert.deepEqual(t.segments(), [[[0, 0], [9, 0]]]);
});

test('a jump starts a new segment', () => {
  const t = create();
  t.add(0, 0); t.add(10, 0); t.add(500, 0); t.add(510, 0);
  assert.deepEqual(t.segments(), [[[0, 0], [10, 0]], [[500, 0], [510, 0]]]);
});

test('cut starts a new segment, single points are left out', () => {
  const t = create();
  t.add(0, 0); t.cut(); t.add(5, 0);
  assert.deepEqual(t.segments(), []);
});

test('coordinates are kept with one decimal', () => {
  const t = create();
  t.add(1.04, -2.26); t.add(11.96, -2.26);
  assert.deepEqual(t.segments(), [[[1, -2.3], [12, -2.3]]]);
});
