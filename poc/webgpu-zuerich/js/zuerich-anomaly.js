// #2419: the pure half of the Zürich anomaly report (key X): the one-second stem, the ?at= repro link and its parser, the
// fact sheet the receiver validates and the service URL. Pure: no three.js, no DOM, so `node --test` can load it. The wiring
// (the canvas snapshot, the POST, the download fallback) lives in zuerich-anomaly-save.js and main.js.
// #2633: DEFAULT_SERVICE and serviceUrl moved to the shared anomalypose.js (re-exported below); reportStem is the
// shared manualId with the Zürich game name.
import { debugPosition } from '../../../debug.js';
import { DEFAULT_SERVICE, serviceUrl, manualId } from '../../../anomalypose.js';
import { bearingDeg } from './zuerich-map-math.js';
import { TIME_ORDER } from './poc-look.js';

export { DEFAULT_SERVICE, serviceUrl };
export const REPORT_KIND = 'zuerich-anomaly';
export const REPORT_SCHEMA = 1;

const pad2 = (n) => String(n).padStart(2, '0');

/** The report's stem, `anomalie-zuerich-<YYYYMMDD-HHMMSS>` in local time: sortable by name, one per second. */
export function reportStem(date) {
  return manualId('zuerich', date);
}

/** `?at=<x>,<z>,<th>` (1, 1 and 2 decimals, no trailing zeros) plus the time preset and `wet=1` or, raining, `rain=1`
 * (#2769: rain implies wet roads), so poseFromSearch reads it back. */
export function reproLink(base, pose, look) {
  const round = (value, dp) => String(Number(value.toFixed(dp)));
  const time = TIME_ORDER.includes(look?.time) ? `&time=${look.time}` : '';
  const wet = look?.wet ? '&wet=1' : '';
  const weather = look?.rain ? '&rain=1' : wet;
  return `${base}?at=${round(pose.x, 1)},${round(pose.z, 1)},${round(pose.th, 2)}${time}${weather}`;
}

/** `?at=<x>,<z>,<th>&time=<preset>&wet=1` (or `&rain=1`) -> { x, z, th, time, wet, rain }, or null without exactly three
 * finite numbers. */
export function poseFromSearch(search) {
  const params = new URLSearchParams(search);
  const parts = params.get('at')?.split(',');
  if (!parts || parts.length !== 3) return null;
  const numbers = parts.map((part) => (part === '' ? NaN : Number(part)));
  if (!numbers.every(Number.isFinite)) return null;
  const [x, z, th] = numbers;
  const time = params.get('time');
  const rain = params.get('rain') === '1';
  return { x, z, th, time: TIME_ORDER.includes(time) ? time : null, wet: rain || params.get('wet') === '1', rain };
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
