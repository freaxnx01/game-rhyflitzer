// #1547: R resets the car, Shift+R toggles wet roads (the Zürich copy of poc-look.js; F/Shift+F follow the same pattern).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLookKey } from '../poc/webgpu-zuerich/js/poc-look.js';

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
