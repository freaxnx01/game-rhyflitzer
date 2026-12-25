import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertBakeEqual } from './helpers/bake-equal.mjs';

const CMD = 'node tools/bake.mjs';
const bake = (n) => ({ format: 1, points: Array.from({ length: n }, (_, i) => [i, -i, i / 2]) });

test('assertBakeEqual_equalBakes_passes', () => {
  assert.doesNotThrow(() => assertBakeEqual(bake(100), bake(100), CMD));
});

test('assertBakeEqual_onePointOff_namesTheIndexAndTheCommand', () => {
  const fresh = bake(100);
  fresh.points[42][2] += 1;
  assert.throws(() => assertBakeEqual(bake(100), fresh, CMD, 'data/x.json'), (error) => {
    assert.match(error.message, /1 differing entries/);
    assert.match(error.message, /\[points\]\[42\]/);
    assert.match(error.message, /node tools\/bake\.mjs/);
    assert.match(error.message, /data\/x\.json/);
    return true;
  });
});

test('assertBakeEqual_differentLength_countsTheMissingEntries', () => {
  assert.throws(() => assertBakeEqual(bake(10), bake(12), CMD), /2 differing entries/);
});

test('assertBakeEqual_half_a_million_mismatches_failsFastWithAShortMessage', () => {
  const fresh = bake(500000);
  for (const point of fresh.points) point[2] += 1;
  const started = Date.now();
  assert.throws(() => assertBakeEqual(bake(500000), fresh, CMD), (error) => {
    assert.ok(error.message.length < 2048, `message is ${error.message.length} chars`);
    assert.match(error.message, /500000 differing entries/);
    assert.match(error.message, /node tools\/bake\.mjs/);
    return true;
  });
  assert.ok(Date.now() - started < 10000, 'the comparison stays quick');
});
