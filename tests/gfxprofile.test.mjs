// #2146: the light/full graphics profile rules -- a query override, a crash-loop guard, a stored choice, or an
// iOS / low-memory default, in that order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickProfile, profileSettings, pixelOverride, spareTier, spareSettings, GFX_STORE } from '../gfxprofile.js';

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
test('profileSettings_light', () => assert.deepEqual(profileSettings('light'), { fitN: 2, fieldRefine: false, shadows: false, shadowMap: 1024, pixelRatio: 1, view: 0.6, treeCull: 1000, treeKeep: 0.5, propKeep: 0.5, fogCull: true, tiles: true, freeze: true, preUpload: true }));
test('profileSettings_full', () => assert.deepEqual(profileSettings('full'), { fitN: 4, fieldRefine: true, shadows: true, shadowMap: 2048, pixelRatio: null, view: 1, treeCull: Infinity, treeKeep: 1, propKeep: 1, fogCull: false, tiles: false, freeze: false, preUpload: false }));
test('GFX_STORE_keys', () => assert.deepEqual({ ...GFX_STORE }, { choice: 'mm.gfx', loading: 'mm.worldLoading', playing: 'mm.gfxPlaying', ran: 'mm.gfxRan', spare: 'mm.gfxSpare' }));

test('pixelOverride_query_isTheRenderPixelRatio', () => {
  assert.equal(pixelOverride('?gfx=light&px=0.75'), 0.75);
  assert.equal(pixelOverride('?px=0.5&debug'), 0.5);
});
test('pixelOverride_outOfRangeOrMissing_null', () => {
  assert.equal(pixelOverride('?px=0.1'), null);
  assert.equal(pixelOverride('?px=abc'), null);
  assert.equal(pixelOverride('?gfx=light'), null);
});

// the spare tier: a device that already ran light and crashed (loading or playing) gets less again, sticky
test('spareTier_noCrash_notSpare', () => assert.equal(spareTier({ query: '', crashed: false, ranProfile: 'light', stored: null }), false));
test('spareTier_crashWhileLight_spare', () => assert.equal(spareTier({ query: '', crashed: true, ranProfile: 'light', stored: null }), true));
test('spareTier_crashWhileFull_lightFirstNotSpare', () => assert.equal(spareTier({ query: '', crashed: true, ranProfile: 'full', stored: null }), false));
test('spareTier_storedSticks', () => assert.equal(spareTier({ query: '', crashed: false, ranProfile: 'light', stored: '1' }), true));
test('spareTier_queryProfileWinsUnlessSpareAsked', () => {
  assert.equal(spareTier({ query: '?gfx=light', crashed: true, ranProfile: 'light', stored: '1' }), false);
  assert.equal(spareTier({ query: '?gfx=light&spare=1', crashed: false, ranProfile: null, stored: null }), true);
});
test('spareSettings_lessThanLight', () => {
  const light = profileSettings('light'), s = spareSettings();
  assert.ok(s.view < light.view && s.treeKeep < light.treeKeep && s.propKeep < light.propKeep);
  assert.equal(s.farHouses, false);
});
test('GFX_STORE_hasThePlayingAndSpareKeys', () => { assert.equal(GFX_STORE.playing, 'mm.gfxPlaying'); assert.equal(GFX_STORE.ran, 'mm.gfxRan'); assert.equal(GFX_STORE.spare, 'mm.gfxSpare'); });
