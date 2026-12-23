// #2146: the light/full graphics profile rules -- a query override, a crash-loop guard, a stored choice, or an
// iOS / low-memory default, in that order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickProfile, offerFull, profileSettings, pixelOverride, GFX_STORE } from '../gfxprofile.js';

const DESK = { query: '', stored: null, loadingLeft: false, ua: 'Mozilla/5.0 (X11; Linux x86_64)', platform: 'Linux x86_64', maxTouchPoints: 0, deviceMemory: 8 };
const IPAD = { ...DESK, ua: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 };

test('pickProfile_desktop_full', () => assert.deepEqual(pickProfile(DESK), { profile: 'full', reason: 'default' }));
test('pickProfile_query_winsOverAll', () => assert.deepEqual(pickProfile({ ...IPAD, loadingLeft: true, query: '?gfx=full' }), { profile: 'full', reason: 'query' }));
test('pickProfile_flagLeft_lightCrash', () => assert.deepEqual(pickProfile({ ...DESK, stored: 'full', loadingLeft: true }), { profile: 'light', reason: 'crash' }));
test('pickProfile_stored_winsOverDevice', () => assert.deepEqual(pickProfile({ ...IPAD, stored: 'full' }), { profile: 'full', reason: 'choice' }));
test('pickProfile_ipad_lightDevice', () => assert.deepEqual(pickProfile(IPAD), { profile: 'light', reason: 'device' }));
test('pickProfile_lowMemory_lightDevice', () => assert.deepEqual(pickProfile({ ...DESK, deviceMemory: 2 }), { profile: 'light', reason: 'device' }));
test('pickProfile_noDeviceMemory_full', () => assert.equal(pickProfile({ ...DESK, deviceMemory: undefined }).profile, 'full'));
test('pickProfile_junkStored_ignored', () => assert.equal(pickProfile({ ...DESK, stored: 'ultra' }).reason, 'default'));
test('profileSettings_light', () => assert.deepEqual(profileSettings('light'), { fitN: 2, fieldRefine: false, shadows: false, shadowMap: 1024, pixelRatio: 1, view: 0.6, treeCull: 1000, treeKeep: 0.5, propKeep: 0.5, fogCull: true, tiles: true }));
test('profileSettings_full', () => assert.deepEqual(profileSettings('full'), { fitN: 4, fieldRefine: true, shadows: true, shadowMap: 2048, pixelRatio: null, view: 1, treeCull: Infinity, treeKeep: 1, propKeep: 1, fogCull: false, tiles: false }));
test('GFX_STORE_keys', () => assert.deepEqual({ ...GFX_STORE }, { choice: 'mm.gfx', loading: 'mm.worldLoading' }));

test('pixelOverride_query_isTheRenderPixelRatio', () => {
  assert.equal(pixelOverride('?gfx=light&px=0.75'), 0.75);
  assert.equal(pixelOverride('?px=0.5&debug'), 0.5);
});
test('pixelOverride_outOfRangeOrMissing_null', () => {
  assert.equal(pixelOverride('?px=0.1'), null);
  assert.equal(pixelOverride('?px=abc'), null);
  assert.equal(pixelOverride('?gfx=light'), null);
});

// #2435: the hint that full can be tried -- iOS only, and only while nobody has chosen a profile
const IPHONE = { ...DESK, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5, deviceMemory: undefined };
const offered = (device, over = {}) => offerFull({ ...device, reason: 'device', ...over });

test('offerFull_iosByDevice_true', () => {
  assert.equal(offered(IPHONE), true);
  assert.equal(offered(IPAD), true);
  assert.equal(offered(IPHONE, { stored: 'ultra' }), true);   // junk is not a choice, as in pickProfile
});
test('offerFull_lowMemoryAndroid_false', () => assert.equal(offered({ ...DESK, ua: 'Mozilla/5.0 (Linux; Android 13)', platform: 'Linux armv8l', maxTouchPoints: 5, deviceMemory: 2 }), false));
test('offerFull_chosen_false', () => {
  for (const stored of ['light', 'full']) assert.equal(offered(IPHONE, { stored }), false);
});
test('offerFull_otherReason_false', () => {
  for (const reason of ['query', 'crash', 'choice', 'default']) assert.equal(offered(IPHONE, { reason }), false);
});
