import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRID_KEY, GRID_PERIODS, isGridKey, gridStrings } from '../poc/webgpu-zuerich/js/zuerich-metre-grid.js';

test('isGridKey_plainK_true', () => assert.equal(isGridKey({ code: 'KeyK' }), true));
test('isGridKey_modifiersOrRepeat_false', () => {
  for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'repeat']) assert.equal(isGridKey({ code: 'KeyK', [mod]: true }), false);
});
test('isGridKey_otherKey_false', () => assert.equal(isGridKey({ code: 'KeyJ' }), false));
test('gridStrings_deAndEn_haveAllKeys', () => {
  for (const lang of ['de', 'en']) {
    const s = gridStrings(lang);
    for (const key of ['hint', 'label', 'on', 'off']) assert.ok(s[key], `${lang}.${key}`);
  }
});
test('gridStrings_unknownLang_en', () => assert.deepEqual(gridStrings('fr'), gridStrings('en')));
test('GRID_PERIODS_thinThenStrong', () => assert.deepEqual(GRID_PERIODS, [1, 10]));
