// gfxprofile.js (#2146): the light/full graphics profile -- a query override, a crash-loop guard, a stored choice
// or an iOS / low-memory default, in that order. No DOM, so node --test imports it.
// #2748: a detected crash is kept apart from the player's choice (mm.gfxCrash) and ends after a clean run.
import { isIos } from './iosinstall.js';

// crash: the crash-loop guard's own state (#2748), kept apart from the player's choice; playing: this tab's token
// while it plays after the load (cleared on pagehide); ran: the profile that tab ran; spare: the sticky spare tier
export const GFX_STORE = Object.freeze({ choice: 'mm.gfx', crash: 'mm.gfxCrash', loading: 'mm.worldLoading', playing: 'mm.gfxPlaying', ran: 'mm.gfxRan', spare: 'mm.gfxSpare' });

// #2203: light trims the view (fog/forest cull), the tree/prop density and drops the shadow map; full is unchanged.
// #2200: light also skips drawing what lies wholly in its fog (fogcull.js), and draws its big role meshes as tiles (tiles.js).
// #2200: light composes the matrices of what never moves (the forest and the ground tiles) once, not every frame (staticfreeze.js).
// #2200: light uploads what lies just past its fog before the drive reaches it (preupload.js).
const PROFILES = Object.freeze({
  light: Object.freeze({ fitN: 2, fieldRefine: false, shadows: false, shadowMap: 1024, pixelRatio: 1, view: 0.6, treeCull: 1000, treeKeep: 0.5, propKeep: 0.5, fogCull: true, tiles: true, freeze: true, preUpload: true }),
  full: Object.freeze({ fitN: 4, fieldRefine: true, shadows: true, shadowMap: 2048, pixelRatio: null, view: 1, treeCull: Infinity, treeKeep: 1, propKeep: 1, fogCull: false, tiles: false, freeze: false, preUpload: false }),
});

export function profileSettings(profile) {
  return { ...PROFILES[profile] };
}

// query wins over everything (a fixed profile for tests and measurements); then the crash-loop guard; then a
// stored choice; then the iOS / low-memory default; otherwise full
export function pickProfile({ query, stored, loadingLeft, ua, platform, maxTouchPoints, deviceMemory }) {
  const fromQuery = /[?&]gfx=(light|full)\b/.exec(query || '');
  if (fromQuery) return { profile: fromQuery[1], reason: 'query' };
  if (loadingLeft) return { profile: 'light', reason: 'crash' };
  if (stored === 'light' || stored === 'full') return { profile: stored, reason: 'choice' };
  if (isIos({ ua, platform, maxTouchPoints }) || deviceMemory < 4) return { profile: 'light', reason: 'device' };
  return { profile: 'full', reason: 'default' };
}

// #2748: the crash state's two steps, so the table reads off the code -- after a crash light once, held from the
// second on; a clean run walks light -> retry -> missing (a retry that ran clean forgets the crash), held stays held
const CRASH_STATES = Object.freeze(['light', 'retry', 'held']);
const crashStep = (state) => (CRASH_STATES.includes(state) ? 'held' : 'light');
const cleanStep = (state) => (state === 'light' ? 'retry' : state === 'held' ? 'held' : null);
const writeCrash = (store, state) => { if (state) store.set(GFX_STORE.crash, state); else store.remove(GFX_STORE.crash); };

// #2748: the crash-loop guard, its store injected. A detected crash lives in its own key (GFX_STORE.crash), never in
// the player's choice: the states `light` and `held` force light for this load (pickProfile's loadingLeft), `retry`
// runs the normal order again. A clean run is a page that finished loading (loaded()) and then left through pagehide
// (left()); a reload or a closed tab during the load clears this tab's tokens but does not move the state. A tab the
// system discarded is no crash -- document.wasDiscarded says so on the load that brings it back, and a discard after
// the load counts as the clean run. A fixed ?gfx= load never changes the state.
export function openGuard({ store, token, query, discarded }) {
  const mine = (key) => token !== null && store.get(key) === token;
  const fixed = /[?&]gfx=(light|full)\b/.test(query || '');
  const wasPlaying = mine(GFX_STORE.playing);
  const crashed = !discarded && (mine(GFX_STORE.loading) || wasPlaying);
  const stored = store.get(GFX_STORE.crash);
  let state = CRASH_STATES.includes(stored) ? stored : null;
  if (discarded && wasPlaying) state = cleanStep(state);
  if (!fixed) {
    if (crashed) state = crashStep(state);
    writeCrash(store, state);
  }
  // only this tab's own leftover playing token -- a second tab playing keeps its flag, and from here it is neither
  // a crash of this tab's nor cleared by it (#2161)
  if (wasPlaying) store.remove(GFX_STORE.playing);
  if (token !== null) store.set(GFX_STORE.loading, token);
  let loaded = false;
  return {
    crashed,
    forced: state === 'light' || state === 'held',
    loaded() {
      loaded = true;
      // only this tab's own flag -- a second tab still mid-load has overwritten the loading key with its own
      // token, and clearing it unconditionally would erase that still-in-progress flag out from under it (#2161)
      if (mine(GFX_STORE.loading)) store.remove(GFX_STORE.loading);
      // while it plays, the tab's token marks it as running; a kill (no pagehide) leaves it for the next load to find
      if (token !== null) store.set(GFX_STORE.playing, token);
    },
    left() {
      if (mine(GFX_STORE.loading)) store.remove(GFX_STORE.loading);
      if (mine(GFX_STORE.playing)) store.remove(GFX_STORE.playing);
      // the clean run ends here -- but only if the page finished loading, the query is not fixed, and the stored
      // state is still the one this tab started with: a choice in Settings is never overwritten on the way out
      if (loaded && !fixed && store.get(GFX_STORE.crash) === state) writeCrash(store, cleanStep(state));
    },
  };
}

// #2200: ?px=0.75 renders at that pixel ratio instead of the profile's -- a measurement switch for the Tab A8, to tell a
// fill-rate bound frame from the rest; 0.25..2, anything else is ignored
export function pixelOverride(query) {
  const m = /[?&]px=([0-9.]+)\b/.exec(query || ''), v = m ? Number(m[1]) : NaN;
  return v >= 0.25 && v <= 2 ? v : null;
}

// The spare tier (an iPad or a 2 GB tablet whose memory runs out on light): light again with less -- no far houses (the stage-2
// houses beyond 1.5 km from the start), fewer trees and props, the fog nearer. Only after a crash while running light (a kill
// during the load or while playing), then sticky; a fixed ?gfx= query skips it unless ?spare=1 asks for it (tests, measuring).
export function spareTier({ query, crashed, ranProfile, stored }) {
  if (/[?&]spare=1\b/.test(query || '')) return true;
  if (/[?&]gfx=(light|full)\b/.test(query || '')) return false;
  return stored === '1' || (crashed && ranProfile === 'light');
}

export function spareSettings() {
  return { view: 0.45, treeKeep: 0.3, propKeep: 0.3, farHouses: false };
}

// #2748: the spare tier runs light with less, never full -- a crash no longer turns the choice into light, so spare
// can now meet a pick of full; it runs light and says why ('query' when ?spare=1 asked for it)
export function withSpare(pick, { spare, query }) {
  if (!spare || pick.profile !== 'full') return pick;
  return { ...pick, profile: 'light', reason: /[?&]spare=1\b/.test(query || '') ? 'query' : 'crash' };
}

// #2748: the profile the Settings row shows -- while a crash (light, held) or the stored spare tier forces light,
// the select shows light whatever the stored choice, so a stored full can be picked again; otherwise the stored
// choice, else the running profile
export function shownProfile({ choice, crash, spare, running }) {
  if (running === 'light' && (crash === 'light' || crash === 'held' || spare === '1')) return 'light';
  return choice === 'light' || choice === 'full' ? choice : running;
}
