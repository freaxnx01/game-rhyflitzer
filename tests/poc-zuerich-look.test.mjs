// #1547: R resets the car, Shift+R toggles wet roads (the Zürich copy of poc-look.js; F/Shift+F follow the same pattern).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLookKey, roadWetness } from '../poc/webgpu-zuerich/js/poc-look.js';

// #1983: "trocken" (Shift+R off) caps every preset's wetness at Mittag's own 0.08, so the HUD's claim of a dry road holds at
// Golden Hour, Dämmerung and Mitternacht too -- only this Zürich copy of poc-look.js caps the dry side; the New York copy
// (tests/poc-look.test.mjs) keeps the preset as it is when dry.
test('roadWetness_dry_capsEveryPresetAtMidday', () => {
  for (const preset of [0.28, 0.08, 0.55, 0.62]) assert.equal(roadWetness(preset, false), Math.min(preset, 0.08));
});

test('roadWetness_wet_staysAtTheFloor', () => {
  for (const preset of [0.28, 0.08, 0.55, 0.62]) assert.equal(roadWetness(preset, true), 0.9);
});

test('roadWetness_dryAfterWet_capsAgain', () => {
  assert.equal(roadWetness(0.28, false), 0.08);   // Golden Hour, Shift+R twice
});

test('isLookKey_plainR_reset', () => {
  assert.equal(isLookKey({ code: 'KeyR' }), 'reset');
});

test('isLookKey_shiftR_wet', () => {
  assert.equal(isLookKey({ code: 'KeyR', shiftKey: true }), 'wet');
});

test('isLookKey_plainT_time_andModifiersOrRepeat_ignored', () => {
  assert.equal(isLookKey({ code: 'KeyT' }), 'time');
  for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }]) {
    assert.equal(isLookKey({ code: 'KeyR', ...mod }), null);
  }
});
