// #2183: the windsock at Flugplatz Schupfart -- live wind rules, pure (no three.js, no DOM), tested with `node --test tests/wind.test.mjs`.
// Units m/s, degrees for a compass direction (wind_direction_10m: where the wind blows FROM, clockwise from north), radians elsewhere.
// World axes: x east, z south, th = heading (0 = +x, matching plane.js/game.js's moved()/stepPlane convention).
// Spec: docs/superpowers/specs/2026-12-19-windsock-design.md
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Open-Meteo's `current` block -> { speed, from, gust } (m/s, degrees), or null on anything malformed.
// gust falls back to speed when the API omits it (calm, or a provider that doesn't report gusts).
export function parseWind(json) {
  const c = json && json.current;
  if (!c) return null;
  const speed = c.wind_speed_10m, from = c.wind_direction_10m, gust = c.wind_gusts_10m;
  if (!Number.isFinite(speed) || !Number.isFinite(from) || speed < 0) return null;
  return { speed, from, gust: Number.isFinite(gust) ? gust : speed };
}

// the unit vector the wind blows TOWARDS, fromDeg is where it blows FROM (compass, clockwise from north)
export function windTowards(fromDeg) {
  const d = fromDeg * Math.PI / 180;
  return { x: -Math.sin(d), z: Math.cos(d) };
}

// the runway end to take off from: '07' rolls a->b, '25' rolls b->a (plane.js RUNWAY/runwayFrame's own convention).
// headwind is the end whose roll direction opposes the wind's towards-vector (negative dot); calm or a tie -> '07'
export function intoWindEnd(runway, wind) {
  if (!wind || !(wind.speed > 0)) return '07';
  const [ax, az] = runway.a, [bx, bz] = runway.b, len = Math.hypot(bx - ax, bz - az);
  const towards = windTowards(wind.from);
  const dot = (bx - ax) / len * towards.x + (bz - az) / len * towards.z;
  return dot <= 0 ? '07' : '25';
}

// the pose on the chosen end's threshold, setback metres in from the mapped runway endpoint, heading along the roll direction
export function endPose(runway, end, setback = 25) {
  const [ax, az] = runway.a, [bx, bz] = runway.b, len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  if (end === '07') return { x: ax + ux * setback, z: az + uz * setback, th: Math.atan2(uz, ux) };
  return { x: bx - ux * setback, z: bz - uz * setback, th: Math.atan2(-uz, -ux) };
}

// #2183: the sock's cone yaw (eased towards the towards-vector's bearing), droop (1 limp at 0 m/s, 0 horizontal from
// droopMinV) and a gust flutter around the cone's tilt. prev carries the last pose plus a running clock for the flutter.
export const SOCK = { yawRate: 1.2, droopMinV: 6, flutterFreq: 6, flutterAmp: 0.15 };
export function sockPose(wind, prev = { yaw: 0, droop: 1, flutter: 0, t: 0 }, dt, cfg = SOCK) {
  const speed = wind ? wind.speed : 0;
  const t = (prev.t ?? 0) + dt;
  const target = speed > 0 ? Math.atan2(windTowards(wind.from).z, windTowards(wind.from).x) : prev.yaw ?? 0;
  const diff = wrap(target - (prev.yaw ?? 0));
  const yaw = (prev.yaw ?? 0) + diff * Math.min(1, cfg.yawRate * dt);
  const droop = clamp(1 - speed / cfg.droopMinV, 0, 1);
  const gustiness = wind ? clamp((wind.gust - wind.speed) / cfg.droopMinV, 0, 1) : 0;
  const flutter = Math.sin(t * cfg.flutterFreq) * cfg.flutterAmp * gustiness;
  return { yaw, droop, flutter, t };
}

// the HUD's one-line wind readout, or '' with no reading yet
export function windText(wind, lang) {
  if (!wind) return '';
  const speed = Math.round(wind.speed), from = Math.round(wind.from);
  return lang === 'de' ? `Wind ${speed} m/s aus ${from}°` : `Wind ${speed} m/s from ${from}°`;
}
