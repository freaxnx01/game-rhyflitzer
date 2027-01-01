import test from 'node:test';
import assert from 'node:assert/strict';
import { isSpeedViewKey, saveSpeedView, speedViewStrings, speedViewWanted, SPEED_VIEW_STORE_KEY } from '../poc/webgpu-zuerich/js/zuerich-speed-view-settings.js';

const memory = (value = null) => ({ value, getItem() { return this.value; }, setItem(key, v) { assert.equal(key, SPEED_VIEW_STORE_KEY); this.value = v; } });
const key = (over = {}) => ({ code: 'KeyV', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...over });

test('speedViewWanted_firstVisit_isOnUnlessLessMotionIsAsked', () => {
  assert.equal(speedViewWanted(), true);
  assert.equal(speedViewWanted({ reducedMotion: true }), false);
  assert.equal(speedViewWanted({ webdriver: true }), false);
});

test('speedViewWanted_linkThenRememberedChoice_winOverTheDefault', () => {
  assert.equal(speedViewWanted({ search: '?fov=1', storage: memory('0'), reducedMotion: true }), true);
  assert.equal(speedViewWanted({ search: '?fov=0', storage: memory('1') }), false);
  assert.equal(speedViewWanted({ storage: memory('1'), reducedMotion: true }), true);
});

test('saveSpeedView_remembersAndSurvivesABlockedStorage', () => {
  const storage = memory();
  saveSpeedView(storage, false);
  assert.equal(speedViewWanted({ storage }), false);
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.doesNotThrow(() => saveSpeedView(blocked, true));
  assert.equal(speedViewWanted({ storage: blocked }), true);
});

test('isSpeedViewKey_onlyShiftV', () => {
  assert.equal(isSpeedViewKey(key()), true);
  for (const over of [{ shiftKey: false }, { repeat: true }, { ctrlKey: true }, { code: 'KeyB' }]) assert.equal(isSpeedViewKey(key(over)), false);
});

test('speedViewStrings_bothLanguages_haveTheSameKeys', () => {
  assert.deepEqual(Object.keys(speedViewStrings('de')), Object.keys(speedViewStrings('en')));
});
