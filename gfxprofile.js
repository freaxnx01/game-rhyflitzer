// gfxprofile.js (#2146): the light/full graphics profile -- a query override, a crash-loop guard, a stored choice
// or an iOS / low-memory default, in that order. No DOM, so node --test imports it.
import { isIos } from './iosinstall.js';

export const GFX_STORE = Object.freeze({ choice: 'mm.gfx', loading: 'mm.worldLoading' });

// #2203: light trims the view (fog/forest cull), the tree/prop density and drops the shadow map; full is unchanged.
// #2200: light also skips drawing what lies wholly in its fog (fogcull.js), and draws its big role meshes as tiles (tiles.js).
const PROFILES = Object.freeze({
  light: Object.freeze({ fitN: 2, fieldRefine: false, shadows: false, shadowMap: 1024, pixelRatio: 1, view: 0.6, treeCull: 1000, treeKeep: 0.5, propKeep: 0.5, fogCull: true, tiles: true }),
  full: Object.freeze({ fitN: 4, fieldRefine: true, shadows: true, shadowMap: 2048, pixelRatio: null, view: 1, treeCull: Infinity, treeKeep: 1, propKeep: 1, fogCull: false, tiles: false }),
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

// #2435: may the hint offer the full profile? Only on iOS, where light is a guess (Safari does not tell the memory), and
// only while the player has not chosen. The reason alone is not enough: 'device' is also a low-memory Android tablet.
export function offerFull({ reason, stored, ua, platform, maxTouchPoints }) {
  if (reason !== 'device' || stored === 'light' || stored === 'full') return false;
  return isIos({ ua, platform, maxTouchPoints });
}

// #2200: ?px=0.75 renders at that pixel ratio instead of the profile's -- a measurement switch for the Tab A8, to tell a
// fill-rate bound frame from the rest; 0.25..2, anything else is ignored
export function pixelOverride(query) {
  const m = /[?&]px=([0-9.]+)\b/.exec(query || ''), v = m ? Number(m[1]) : NaN;
  return v >= 0.25 && v <= 2 ? v : null;
}
