// #2139: sayings on take-off/departure. Pure module, so node --test can import it without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAYINGS, SAYING_RULES, pickSaying, sayingDue, sayingOpen } from '../sayings.js';

test('every occasion has rules and entries with a de and an en text', () => {
  for (const [occ, list] of Object.entries(SAYINGS)) {
    assert.ok(SAYING_RULES[occ], occ);
    assert.ok(list.length >= 1, occ);
    for (const s of list) { assert.ok(s.de.trim() && s.en.trim(), occ); }
  }
  assert.deepEqual(Object.keys(SAYINGS).sort(), Object.keys(SAYING_RULES).sort());
});

test('the water saying keeps its wording in both languages', () => {
  assert.equal(pickSaying('water', 'de', () => 0, -1).text, 'Grüss mir die Fische!');
  assert.equal(pickSaying('water', 'en', () => 0, -1).text, 'Sleep with the fishes!');
});

test('pickSaying follows rand, falls back to en and never repeats the avoided index', () => {
  assert.equal(pickSaying('cubTakeoff', 'de', () => 0, -1).index, 0);
  assert.equal(pickSaying('cubTakeoff', 'fr', () => 0, -1).text, 'Only flying is finer.');
  for (let i = 0; i < 20; i++) assert.notEqual(pickSaying('cubTakeoff', 'en', Math.random, 1).index, 1);
  assert.equal(pickSaying('cubLanding', 'en', () => 0.9, 0).index, 0);   // one entry: repeat allowed
  assert.equal(pickSaying('nope', 'en', () => 0, -1), null);
});

test('sayingDue honours the cooldown', () => {
  const r = { coolS: 45 };
  assert.equal(sayingDue(r, null, 1000), true);
  assert.equal(sayingDue(r, 1000, 30000), false);
  assert.equal(sayingDue(r, 1000, 46000), true);
  assert.equal(sayingDue({ coolS: 0 }, 1000, 1000), true);
});

test('the in-flight sayings come once per flight, the others only by their cooldown', () => {
  for (const o of ['cubTakeoff', 'venomTakeoff', 'venomBurner']) {
    assert.equal(sayingOpen(o, SAYING_RULES[o], new Set()), true, o);
    assert.equal(sayingOpen(o, SAYING_RULES[o], new Set([o])), false, o);
  }
  assert.equal(sayingOpen('heliTakeoff', SAYING_RULES.heliTakeoff, new Set(['heliTakeoff'])), true);
  assert.equal(sayingOpen('cubLanding', SAYING_RULES.cubLanding, new Set(['cubLanding'])), true);
});
