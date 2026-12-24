// gfxprofile.js (#2146): the light/full graphics profile -- a query override, a crash-loop guard, a stored choice
// or an iOS / low-memory default, in that order. No DOM, so node --test imports it.
import { isIos } from './iosinstall.js';

// playing: this tab's token while it plays after the load (cleared on pagehide); ran: the profile that tab ran; spare: the
// sticky spare tier
export const GFX_STORE = Object.freeze({ choice: 'mm.gfx', loading: 'mm.worldLoading', playing: 'mm.gfxPlaying', ran: 'mm.gfxRan', spare: 'mm.gfxSpare' });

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
