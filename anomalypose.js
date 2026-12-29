// anomalypose.js — #2633 / #2631: the shared, pure helpers of both games' anomaly reports. The service URL with its
// host allowlist (moved here from poc/webgpu-zuerich/js/zuerich-anomaly.js, which re-exports it), the manual report
// id, the `?at=` repro link of the main game and its parser, and the pose the reporter sends. Pure: no DOM, no
// three.js, so `node --test` covers both games' use without a browser.
import { debugPosition } from './debug.js';

export const DEFAULT_SERVICE = 'https://anomaly.home.freaxnx01.ch';
const SERVICE_HOST = new URL(DEFAULT_SERVICE).hostname;

const pad2 = (n) => String(n).padStart(2, '0');

/** The manual report's id, `anomalie-<game>-<YYYYMMDD-HHMMSS>` in local time: sortable by name, one per second. */
export function manualId(game, date) {
  return `anomalie-${game}-${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`
    + `-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
}

/** `<base>?at=<x>,<z>,<th>&debug=1` (1, 1 and 2 decimals, no trailing zeros) -- what atFromSearch reads back. */
export function atLink(base, { x, z, th }) {
  const round = (value, dp) => String(Number(value.toFixed(dp)));
  return `${base}?at=${round(x, 1)},${round(z, 1)},${round(th, 2)}&debug=1`;
}

/** `?at=<x>,<z>,<th>` -> { x, z, th }, or null without exactly three finite numbers. */
export function atFromSearch(search) {
  const parts = new URLSearchParams(search).get('at')?.split(',');
  if (!parts || parts.length !== 3) return null;
  const numbers = parts.map((part) => (part === '' ? NaN : Number(part)));
  if (!numbers.every(Number.isFinite)) return null;
  const [x, z, th] = numbers;
  return { x, z, th };
}

/**
 * The report service's base URL: the `?reportservice=` query beats the stored value, the stored value the fallback. Only
 * https on the receiver's host (any port) and http on localhost / 127.0.0.1 (a dev receiver on this machine) are accepted,
 * so a crafted link cannot point the report -- and the stored bearer token -- at another host; `javascript:`, other
 * schemes and other hosts are ignored. The fallback is code, not input.
 */
export function serviceUrl(search, stored, fallback = DEFAULT_SERVICE) {
  const queried = new URLSearchParams(search).get('reportservice');
  for (const candidate of [queried, stored]) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      if (url.protocol === 'https:' && url.hostname === SERVICE_HOST) return candidate;
      if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return candidate;
    } catch {   // not a URL: ignored
    }
  }
  return fallback;
}

/**
 * The debug panel's status of the report service: 'off' (no URL), 'noToken', 'unreachable' (the /health call failed, or
 * the authenticated call answered neither 401 nor 200/404), 'badToken' (401) or 'connected' (200, or 404 for the unknown
 * probe fingerprint). Pure: the caller makes the two requests and passes `healthOk` and `authStatus` (0 = no answer).
 */
export function serviceState({ url, token, healthOk = false, authStatus = 0 }) {
  if (!url) return 'off';
  if (!token) return 'noToken';
  if (!healthOk) return 'unreachable';
  if (authStatus === 401) return 'badToken';
  return authStatus === 200 || authStatus === 404 ? 'connected' : 'unreachable';
}

/**
 * The pose one report describes: world metres, the height from the caller, the heading as th, and the spot's LV95 /
 * WGS84 (null without an origin). `spot` is { x, z }, `th` the heading the view faces the spot from.
 */
export function reportPose(spot, { origin = null, y = null, th = null }) {
  const position = debugPosition(origin, spot.x, spot.z);
  return {
    x: spot.x, z: spot.z, y, heading: th,
    lv95: { E: position.E, N: position.N },
    wgs84: { lat: position.lat, lon: position.lon },
  };
}
