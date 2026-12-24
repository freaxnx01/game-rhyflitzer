// #2419: the pure half of the Zürich anomaly report (key X): the one-second stem, the ?at= repro link and its parser, the
// fact sheet the receiver validates and the service URL. Pure: no three.js, no DOM, so `node --test` can load it. The wiring
// (the canvas snapshot, the POST, the download fallback) lives in zuerich-anomaly-save.js and main.js.
import { debugPosition } from '../../../debug.js';
import { bearingDeg } from './zuerich-map-math.js';
import { TIME_ORDER } from './poc-look.js';

export const REPORT_KIND = 'zuerich-anomaly';
export const REPORT_SCHEMA = 1;
export const DEFAULT_SERVICE = 'https://anomaly.home.freaxnx01.ch';
const SERVICE_HOST = new URL(DEFAULT_SERVICE).hostname;

const pad2 = (n) => String(n).padStart(2, '0');

/** The report's stem, `anomalie-zuerich-<YYYYMMDD-HHMMSS>` in local time: sortable by name, one per second. */
export function reportStem(date) {
  return `anomalie-zuerich-${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`
    + `-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
}

/** `?at=<x>,<z>,<th>` (1, 1 and 2 decimals, no trailing zeros) plus the time preset and `wet=1`, so poseFromSearch reads it back. */
export function reproLink(base, pose, look) {
  const round = (value, dp) => String(Number(value.toFixed(dp)));
  const time = TIME_ORDER.includes(look?.time) ? `&time=${look.time}` : '';
  const wet = look?.wet ? '&wet=1' : '';
  return `${base}?at=${round(pose.x, 1)},${round(pose.z, 1)},${round(pose.th, 2)}${time}${wet}`;
}

/** `?at=<x>,<z>,<th>&time=<preset>&wet=1` -> { x, z, th, time, wet }, or null without exactly three finite numbers. */
export function poseFromSearch(search) {
  const params = new URLSearchParams(search);
  const parts = params.get('at')?.split(',');
  if (!parts || parts.length !== 3) return null;
  const numbers = parts.map((part) => (part === '' ? NaN : Number(part)));
  if (!numbers.every(Number.isFinite)) return null;
  const [x, z, th] = numbers;
  const time = params.get('time');
  return { x, z, th, time: TIME_ORDER.includes(time) ? time : null, wet: params.get('wet') === '1' };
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
 * #2631: the reporter's pose and repro link of one patrol finding. The pose describes the finding itself -- x, z, the
 * heading the view faces it from (`Hin`), LV95 and WGS84 of the spot, `y` from the caller (the car's height, or null) --
 * and the repro link beams a reproducer to the viewpoint `Hin` would use, so they see what the patrol saw. Pure, like
 * the rest of this module; the wiring lives in zuerich-patrol.js (onFinding) and main.js.
 */
export function patrolPoseAndRepro(finding, view, { origin = null, base, look = null, y = null }) {
  const position = debugPosition(origin, finding.x, finding.z);
  return {
    pose: {
      x: finding.x, z: finding.z, y,
      heading: view.th,
      lv95: { E: position.E, N: position.N },
      wgs84: { lat: position.lat, lon: position.lon }
    },
    repro: reproLink(base, view, look)
  };
}

/** Local ISO 8601 with the offset, e.g. 2026-12-21T19:30:05+01:00 (Date#toISOString would answer UTC). */
function savedAt(date) {
  const offset = date.getTimezoneOffset();
  const sign = offset <= 0 ? '+' : '-';
  const minutes = Math.abs(offset);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
    + `T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
    + `${sign}${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

/**
 * The fact sheet of one report (schema 1): position in world metres, LV95 and WGS84 (null without an origin), the heading
 * as th and compass bearing, the camera, the look, the tile and build facts, and the repro link.
 */
export function buildReport({ date, origin, pose, camera, look, tile, build, base }) {
  return {
    kind: REPORT_KIND,
    schema: REPORT_SCHEMA,
    savedAt: savedAt(date),
    position: { ...debugPosition(origin, pose.x, pose.z), y: pose.y },
    heading: { th: pose.th, bearingDeg: Math.round(bearingDeg(pose.th)) },
    camera,
    look,
    tile,
    build,
    repro: reproLink(base, pose, look)
  };
}
