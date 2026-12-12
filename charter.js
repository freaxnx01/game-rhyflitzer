// charter.js (#758): a special Postauto run (Sonderfahrt) for marketing renders -- pure, node --test only.
// A charter file describes a polyline over the world's roads, its two stops and the display texts; the game's
// __mm.charter hook turns it into a bus route (postauto.js busRoute) and one MMT1 trip (#682) in the running fleet.
// World metres, x east / z south, like postauto.js. Nothing here is part of normal play: no line 133 bus drives this.

export const CHARTER_FORMAT = 'rhyflitzer-charter';
export const CHARTER_VERSION = 1;
// m/s the trip's timetable allows for the run: a generous bound, so the arrival call never comes due before the bus is
// there (it drives kinematically, at most PA.topKmh) and the trip's window stays open all the way (postauto.js A5).
export const CHARTER_SPEED = 8;

const STOPS = 2;   // exactly the departure and the arrival: a charter is one leg

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';

export function polylineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return len;
}

// [x, z] of two finite numbers, copied; null when the raw point is anything else
function parsePoint(raw) {
  if (!Array.isArray(raw) || raw.length < 2 || !isNum(raw[0]) || !isNum(raw[1])) return null;
  return [raw[0], raw[1]];
}

// a stop as busRoute takes it: uic as text, s metres along the polyline, x/z the kerb point, rot the sign's heading
function parseStop(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const uic = typeof raw.uic === 'number' ? String(raw.uic) : raw.uic;
  if (!isText(uic) || !isText(raw.name) || !isNum(raw.s) || !isNum(raw.x) || !isNum(raw.z)) return null;
  return { uic, name: raw.name, s: raw.s, x: raw.x, z: raw.z, rot: isNum(raw.rot) ? raw.rot : 0 };
}

// JSON text or an object -> { ok: true, charter } (a deep copy, only the known fields) or { ok: false, error }
export function parseCharter(input) {
  let raw = input;
  if (typeof input === 'string') {
    try { raw = JSON.parse(input); } catch (e) { return { ok: false, error: 'not JSON' }; }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'not a charter object' };
  if (raw.format !== CHARTER_FORMAT) return { ok: false, error: `format must be ${CHARTER_FORMAT}` };
  if (raw.version !== CHARTER_VERSION) return { ok: false, error: `version must be ${CHARTER_VERSION}` };
  if (!isText(raw.region)) return { ok: false, error: 'region must be a name' };
  const route = raw.route;
  if (!route || typeof route !== 'object' || !isText(route.id)) return { ok: false, error: 'route.id must be a name' };
  if (!Array.isArray(route.pts) || route.pts.length < 2) return { ok: false, error: 'route.pts needs at least two points' };
  const pts = route.pts.map(parsePoint);
  if (pts.some((p) => p === null)) return { ok: false, error: 'route.pts must be [x, z] pairs of finite numbers' };
  if (!Array.isArray(route.stops) || route.stops.length !== STOPS) return { ok: false, error: `route.stops needs exactly ${STOPS} stops` };
  const stops = route.stops.map(parseStop);
  if (stops.some((st) => st === null)) return { ok: false, error: 'a stop needs uic, name and finite s, x, z' };
  const len = polylineLength(pts);
  if (!(stops[0].s >= 0 && stops[0].s < stops[1].s && stops[1].s <= len + 1)) return { ok: false, error: 'the stops must ascend inside the polyline' };
  const trip = raw.trip;
  if (!trip || typeof trip !== 'object' || !isText(trip.line) || !isText(trip.to)) return { ok: false, error: 'trip.line and trip.to must be texts' };
  if (!isNum(raw.lead) || raw.lead < 0 || !isNum(raw.hold) || raw.hold < 0) return { ok: false, error: 'lead and hold must be seconds >= 0' };
  return { ok: true, charter: { format: CHARTER_FORMAT, version: CHARTER_VERSION, region: raw.region,
    route: { id: route.id, line: String(route.line ?? trip.line), pts, stops },
    trip: { line: trip.line, to: trip.to }, lead: raw.lead, hold: raw.hold } };
}

// the busRoutes entry busRoute(br, roads, graph) takes (postauto.js:76)
export function charterBusRoute(charter) {
  const { id, line, pts, stops } = charter.route;
  return { id, line, pts: pts.map((p) => [p[0], p[1]]), stops: stops.map((st) => ({ ...st })) };
}

// the MMT1 trip (#682) for a charter that departs `charter.lead` seconds after fleet time `now`: it stands at the
// departure stop until then, drives, and stays at the Plattform (no toOutside, so the bus waits out PA.layover there).
// `now` is rounded to the second first, like every call in a real feed -- the trip key carries the departure.
export function charterTrip(charter, now) {
  const dep = Math.round(now) + charter.lead;
  const arr = dep + Math.ceil(polylineLength(charter.route.pts) / CHARTER_SPEED);
  const [from, to] = charter.route.stops;
  return { line: charter.trip.line, route: charter.route.id, to: charter.trip.to, fromOutside: false, toOutside: false,
    calls: [[from.uic, dep, dep], [to.uic, arr, arr]] };
}
