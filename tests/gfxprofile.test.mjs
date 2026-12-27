// #2146: the light/full graphics profile rules -- a query override, a crash-loop guard, a stored choice, or an
// iOS / low-memory default, in that order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickProfile, profileSettings, pixelOverride, spareTier, spareSettings, GFX_STORE, openGuard, withSpare, shownProfile } from '../gfxprofile.js';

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
test('GFX_STORE_keys', () => assert.deepEqual({ ...GFX_STORE }, { choice: 'mm.gfx', loading: 'mm.worldLoading', playing: 'mm.gfxPlaying', ran: 'mm.gfxRan', spare: 'mm.gfxSpare', crash: 'mm.gfxCrash' }));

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

// #2748: a crash is stored apart from the player's choice and ends after a clean run
const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); }, remove: (k) => { m.delete(k); } };
};
const open = (store, over = {}) => openGuard({ store, token: 'A', query: '', discarded: false, ...over });
const picked = (store, guard, over = {}) => pickProfile({ ...DESK, stored: store.get('mm.gfx'), loadingLeft: guard.forced, ...over });
const cleanRun = (store, over) => { const g = open(store, over); g.loaded(); g.left(); return g; };
const crashedRun = (store, over) => { const g = open(store, over); g.loaded(); return g; };   // killed: left() never runs

test('openGuard_crashWhilePlaying_lightCrashAndChoiceUntouched', () => {
  const s = memory(); crashedRun(s);
  const g = open(s);
  assert.equal(g.crashed, true);
  assert.deepEqual(picked(s, g), { profile: 'light', reason: 'crash' });
  assert.equal(s.get('mm.gfx'), null);
  assert.equal(s.get('mm.gfxCrash'), 'light');
});
test('openGuard_killedDuringTheLoad_isACrash', () => {
  const s = memory(); open(s);
  assert.equal(open(s).crashed, true);
});
test('openGuard_cleanRunAfterACrash_nextLoadIsTheDefault', () => {
  const s = memory(); crashedRun(s); cleanRun(s);
  assert.equal(s.get('mm.gfxCrash'), 'retry');
  const g = open(s);
  assert.equal(g.crashed, false);
  assert.deepEqual(picked(s, g), { profile: 'full', reason: 'default' });
});
test('openGuard_cleanRunAfterACrash_thePlayersOwnFullIsBack', () => {
  const s = memory({ 'mm.gfx': 'full' }); crashedRun(s);
  assert.equal(picked(s, cleanRun(s)).reason, 'crash');
  assert.deepEqual(picked(s, open(s)), { profile: 'full', reason: 'choice' });
});
test('openGuard_secondCrashOnTheRetry_staysLight', () => {
  const s = memory(); crashedRun(s); cleanRun(s); crashedRun(s);
  for (let i = 0; i < 3; i++) assert.deepEqual(picked(s, cleanRun(s)), { profile: 'light', reason: 'crash' });
  assert.equal(s.get('mm.gfxCrash'), 'held');
  assert.equal(s.get('mm.gfx'), null);
});
test('openGuard_crashOnTheForcedLightRun_isHeld', () => {
  const s = memory(); crashedRun(s); crashedRun(s); open(s);
  assert.equal(s.get('mm.gfxCrash'), 'held');
});
test('openGuard_cleanRetry_forgetsTheCrash', () => {
  const s = memory(); crashedRun(s); cleanRun(s); cleanRun(s);
  assert.equal(s.get('mm.gfxCrash'), null);
});
test('openGuard_reloadDuringTheLoad_isNoCrashAndKeepsTheState', () => {
  const s = memory(); open(s).left();
  assert.equal(open(s).crashed, false);
  const t = memory(); crashedRun(t); open(t).left();
  const g = open(t);
  assert.equal(g.crashed, false);
  assert.equal(g.forced, true);
  assert.equal(t.get('mm.gfxCrash'), 'light');
});
test('openGuard_discardedTab_isNoCrash', () => {
  const s = memory(); crashedRun(s);
  assert.equal(open(s, { discarded: true }).crashed, false);
  assert.equal(s.get('mm.gfxCrash'), null);
  const t = memory(); open(t);                                      // discarded while it was still loading
  assert.equal(open(t, { discarded: true }).crashed, false);
});
test('openGuard_discardedForcedLightRun_countsAsClean', () => {
  const s = memory(); crashedRun(s); crashedRun(s);                // the second run is the forced light one, state 'light'
  assert.equal(open(s, { discarded: true }).forced, false);
  assert.equal(s.get('mm.gfxCrash'), 'retry');
});
test('openGuard_leftTwice_movesOneStep', () => {
  const s = memory(); crashedRun(s);
  const g = cleanRun(s); g.left();
  assert.equal(s.get('mm.gfxCrash'), 'retry');
});
test('openGuard_choiceDuringTheRun_isNotOverwrittenOnLeaving', () => {
  const s = memory(); crashedRun(s);
  const g = open(s); g.loaded();
  s.set('mm.gfx', 'full'); s.remove('mm.gfxCrash');                 // what the Settings select does
  g.left();
  assert.equal(s.get('mm.gfxCrash'), null);
  assert.deepEqual(picked(s, open(s)), { profile: 'full', reason: 'choice' });
});
test('openGuard_fixedQuery_leavesTheStateAlone', () => {
  for (const state of ['light', 'retry', 'held']) {
    const s = memory({ 'mm.gfxCrash': state, 'mm.gfxPlaying': 'A' });
    cleanRun(s, { query: '?gfx=full' });
    assert.equal(s.get('mm.gfxCrash'), state);
  }
});
test('openGuard_otherTabsToken_isNoCrashAndIsNotCleared', () => {
  const s = memory({ 'mm.worldLoading': 'B' });
  const g = open(s);
  assert.equal(g.crashed, false);
  s.set('mm.worldLoading', 'B'); g.loaded();
  assert.equal(s.get('mm.worldLoading'), 'B');
  s.set('mm.gfxPlaying', 'B'); g.left();
  assert.equal(s.get('mm.gfxPlaying'), 'B');
});
test('openGuard_noTokenOrNoStorage_isNoCrash', () => {
  const s = memory(); cleanRun(s, { token: null });
  assert.equal(s.m.size, 0);
  const blocked = { get: () => null, set() {}, remove() {} };
  crashedRun(blocked);
  assert.deepEqual(picked(blocked, open(blocked)), { profile: 'full', reason: 'default' });
});
test('openGuard_junkState_isIgnored', () => assert.equal(open(memory({ 'mm.gfxCrash': '1' })).forced, false));

test('withSpare_forcesLightAndSaysWhy', () => {
  const full = { profile: 'full', reason: 'default' }, device = { profile: 'light', reason: 'device' };
  assert.deepEqual(withSpare(full, { spare: false, query: '' }), full);
  assert.deepEqual(withSpare(device, { spare: true, query: '' }), device);
  assert.deepEqual(withSpare(full, { spare: true, query: '' }), { profile: 'light', reason: 'crash' });
  assert.deepEqual(withSpare(full, { spare: true, query: '?spare=1' }), { profile: 'light', reason: 'query' });
});
test('shownProfile_forcedLightHidesTheChoice', () => {
  const shown = (over) => shownProfile({ choice: null, crash: null, spare: null, running: 'full', ...over });
  assert.equal(shown({}), 'full');
  assert.equal(shown({ choice: 'light' }), 'light');
  assert.equal(shown({ choice: 'ultra' }), 'full');
  assert.equal(shown({ choice: 'full', crash: 'light', running: 'light' }), 'light');
  assert.equal(shown({ choice: 'full', crash: 'held', running: 'light' }), 'light');
  assert.equal(shown({ choice: 'full', spare: '1', running: 'light' }), 'light');
  assert.equal(shown({ choice: 'full', crash: 'retry', running: 'light' }), 'full');
});

test('game_onlySettingsWritesTheChoice', () => {
  const writes = readFileSync(new URL('../game.js', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('setItem(GFX_STORE.choice'));
  assert.equal(writes.length, 1);
  assert.ok(writes[0].startsWith("$('setgfx').onchange"));
});
