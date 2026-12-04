// #1318: snow on some winter days. Pure: whether a calendar day is a snow day (a hash, so lowland snow stays rare
// and stable across loads), and colour mixing towards snow white. index.html decides SNOW once at world build and
// routes the existing winter ground/roof/tree colours through it; this file never calls rr()/rnd() (#439).
export const SNOW_SHARE = 0.15;
export const SNOW_WHITE = '#e9edf2';
export const K = { ground: 0.65, roof: 0.75 };

// an integer hash of the local calendar day to a float in [0, 1), so the same day is a snow day on every load/device
export function snowDay(date) {
  let h = Math.imul(date.getFullYear() * 400 + date.getMonth() * 31 + date.getDate(), 0x27d4eb2d);
  h = Math.imul(h ^ h >>> 15, 0x85ebca6b); h = Math.imul(h ^ h >>> 13, 0xc2b2ae35);
  return (((h ^ h >>> 16) >>> 0) / 4294967296) < SNOW_SHARE;
}

// snow:'1' forces on, '0' forces off; otherwise an explicit ?season= (test/screenshot pages) stays reproducible,
// and the rest is auto: only in winter, only on a snow day
export function snowFor(date, season, { seasonForced = false, snow = null } = {}) {
  if (snow === '1') return true;
  if (snow === '0') return false;
  if (seasonForced) return false;
  return season === 'winter' && snowDay(date);
}

function hexToRgb(hex) { const n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function rgbToHex([r, g, b]) { return '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join(''); }

export function snowMix(hex, k) {
  const a = hexToRgb(hex), b = hexToRgb(SNOW_WHITE);
  return rgbToHex(a.map((v, i) => v + (b[i] - v) * k));
}

export function snowGround(colours, on) {
  if (!on) return colours;
  const out = {};
  for (const k of ['lo', 'mid', 'hi', 'floor']) out[k] = snowMix(colours[k], K.ground);
  return out;
}

export function snowTreeHSL(hsl, on) {
  if (!on) return hsl;
  const [h, s, l] = hsl;
  return [h, s * 0.4, Math.min(1, l + (0.88 - l) * 0.45)];
}
