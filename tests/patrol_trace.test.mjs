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

// add() is called once per frame: a car moves at most about 4 m between two calls
const drive = (t, ...xs) => xs.forEach((x) => t.add(x, 0));

test('points closer than step are dropped', () => {
  const t = create();
  drive(t, 0, 3, 6, 9);
  assert.deepEqual(t.segments(), [[[0, 0], [9, 0]]]);
});

test('a move no car makes in one frame cuts, though the last stored point is near', () => {
  const t = create();
  drive(t, 0, 4, 8, 12, 22, 26, 30);   // 12 -> 22: a 10 m autopilot snap
  assert.deepEqual(t.segments(), [[[0, 0], [8, 0]], [[22, 0], [30, 0]]]);
});

test('jump sets the longest move between two frames', () => {
  const t = create({ jump: 40 });
  drive(t, 0, 10, 500, 510);
  assert.deepEqual(t.segments(), [[[0, 0], [10, 0]], [[500, 0], [510, 0]]]);
});

test('cut starts a new segment, single points are left out', () => {
  const t = create();
  t.add(0, 0); t.cut(); t.add(5, 0);
  assert.deepEqual(t.segments(), []);
});

test('coordinates are kept with one decimal', () => {
  const t = create({ jump: 40 });
  t.add(1.04, -2.26); t.add(11.96, -2.26);
  assert.deepEqual(t.segments(), [[[1, -2.3], [12, -2.3]]]);
});
