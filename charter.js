// charter.js (#758): a special Postauto run (Sonderfahrt) for marketing renders -- pure, node --test only.
// A charter is the committed description of one such run (marketing/youtube/postauto-suedspange.json): the polyline
// the bus drives, its two stops, the line and destination on its display, and how long to wait before and after.
export const CHARTER_FORMAT = 'rhyflitzer-charter';
export const CHARTER_VERSION = 1;
export const CHARTER_SPEED = 8;   // m/s: a generous bound so the timetable window never closes before the bus arrives

export function polylineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return len;
}

const bad = (error) => ({ ok: false, error });
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isText = (v) => typeof v === 'string' && v.length > 0;

export function parseCharter(json) {
  let doc = json;
  if (typeof json === 'string') { try { doc = JSON.parse(json); } catch { return bad('not valid JSON'); } }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return bad('not a charter object');
  if (doc.format !== CHARTER_FORMAT) return bad(`format must be ${CHARTER_FORMAT}`);
  if (doc.version !== CHARTER_VERSION) return bad(`version must be ${CHARTER_VERSION}`);
  if (!isText(doc.region)) return bad('region must be a non-empty string');
  const route = doc.route;
  if (!route || typeof route !== 'object') return bad('route must be an object');
  if (!isText(route.id)) return bad('route.id must be a non-empty string');
  if (!isText(route.line)) return bad('route.line must be a non-empty string');
  if (!Array.isArray(route.pts) || route.pts.length < 2
    || !route.pts.every((p) => Array.isArray(p) && isNum(p[0]) && isNum(p[1]))) return bad('route.pts needs at least two points of two finite numbers');
  const len = polylineLength(route.pts);
  if (!Array.isArray(route.stops) || route.stops.length !== 2) return bad('route.stops must hold exactly two stops');
  const [s0, s1] = route.stops;
  for (const st of route.stops) {
    if (st == null || typeof st !== 'object' || String(st.uic ?? '') === '') return bad('each stop needs a uic');
    if (!isNum(st.s) || !isNum(st.x) || !isNum(st.z)) return bad(`stop ${st.uic} needs finite s, x and z`);
  }
  if (!(0 <= s0.s && s0.s < s1.s && s1.s <= len + 1)) return bad('stops must ascend inside [0, len]');
  if (!isNum(doc.lead) || doc.lead < 0) return bad('lead must be a finite number >= 0');
  if (!isNum(doc.hold) || doc.hold < 0) return bad('hold must be a finite number >= 0');
  const trip = doc.trip;
  if (!trip || typeof trip !== 'object') return bad('trip must be an object');
  if (!isText(trip.line) || !isText(trip.to)) return bad('trip.line and trip.to must be non-empty strings');
  return { ok: true, charter: JSON.parse(JSON.stringify(doc)) };
}

export function charterBusRoute(charter) {
  return { id: charter.route.id, line: charter.route.line, pts: charter.route.pts, stops: charter.route.stops };
}

export function charterTrip(charter, now) {
  const dep = now + charter.lead;
  const arr = dep + Math.ceil(polylineLength(charter.route.pts) / CHARTER_SPEED);
  const [from, to] = charter.route.stops;
  return { line: charter.trip.line, route: charter.route.id, to: charter.trip.to, fromOutside: false, toOutside: false,
    calls: [[String(from.uic), dep, dep], [String(to.uic), arr, arr]] };
}
