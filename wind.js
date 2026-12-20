// #2183: the windsock at Flugplatz Schupfart -- live wind rules, pure (no three.js, no DOM), tested with `node --test tests/wind.test.mjs`.
// Units m/s, degrees for a compass direction (wind_direction_10m: where the wind blows FROM, clockwise from north), radians elsewhere.
// World axes: x east, z south, th = heading (0 = +x, matching plane.js/game.js's moved()/stepPlane convention).
// Spec: docs/superpowers/specs/2026-12-19-windsock-design.md, docs/superpowers/specs/2026-12-20-windsock-readable-design.md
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

// #2330: the sock's cone yaw (eased towards the towards-vector's bearing), lift (how clearly the wind has raised it,
// see sockLift) and a gust flutter around the cone's tilt. prev carries the last pose plus a running clock for the flutter.
export const SOCK = { yawRate: 1.2, droopMinV: 4, gustScale: 6, flutterFreq: 6, flutterAmp: 0.15 };

// #2330: 0 limp at 0 m/s, clearly lifted (0.44) already at 1 m/s, fully horizontal (1) from droopMinV -- a short,
// eased ramp so light and strong wind still read apart (1 - (1 - v/droopMinV)^2, clamped) instead of a straight line.
export function sockLift(speed, cfg = SOCK) {
  const t = clamp(speed / cfg.droopMinV, 0, 1);
  return 1 - (1 - t) * (1 - t);
}

export function sockPose(wind, prev = { yaw: 0, droop: 1, flutter: 0, t: 0 }, dt, cfg = SOCK) {
  const speed = wind ? wind.speed : 0;
  const t = (prev.t ?? 0) + dt;
  const target = speed > 0 ? Math.atan2(windTowards(wind.from).z, windTowards(wind.from).x) : prev.yaw ?? 0;
  const diff = wrap(target - (prev.yaw ?? 0));
  const yaw = (prev.yaw ?? 0) + diff * Math.min(1, cfg.yawRate * dt);
  const droop = 1 - sockLift(speed, cfg);
  const gustiness = wind ? clamp((wind.gust - wind.speed) / cfg.gustScale, 0, 1) : 0;
  const flutter = Math.sin(t * cfg.flutterFreq) * cfg.flutterAmp * gustiness;
  return { yaw, droop, flutter, t };
}

// #2330: the tube's own centreline, mouth at the local origin, +x downwind -- straight at droop 0 (full wind), each
// segment pitching down a little more than the last as it goes limp (droop 1, k growing 0.35 at the mouth to 1 at
// the tip), so it sags along its length like the reference photo's bend rather than one rigid tilt at the mouth.
// flutter (the gust wobble) only bends the tip half. Returns segments+1 points {x, y} in metres.
export function sockSpine(droop, flutter, segments, length) {
  const segLen = length / segments, points = [{ x: 0, y: 0 }];
  for (let j = 1; j <= segments; j++) {
    const k = 0.35 + 0.65 * (j / segments);
    const angle = -(droop * Math.PI / 2) * k + (j > segments / 2 ? flutter : 0);
    const prev = points[j - 1];
    points.push({ x: prev.x + segLen * Math.cos(angle), y: prev.y + segLen * Math.sin(angle) });
  }
  return points;
}

// #2330: the mast position beside the end's take-off threshold, offset to the LEFT of the roll direction (so it is
// ahead and to the left in the cockpit whichever end the plane starts from) -- left of heading (ux, uz) is (uz, -ux).
// setback 70 = 45 m ahead of the 25 m take-off position: at 5 m ahead (setback 30) the mast sat ~76 deg off to the left, outside every camera view.
export const SOCK_PLACE = { setback: 70, lateral: 20 };
export function sockPlacement(runway, end, cfg = SOCK_PLACE) {
  const pose = endPose(runway, end, cfg.setback);
  const left = { x: Math.sin(pose.th), z: -Math.cos(pose.th) };
  return { x: pose.x + left.x * cfg.lateral, z: pose.z + left.z * cfg.lateral, th: pose.th };
}

// #2330: the board sits on whichever side of the centreline the apron stand is on (so it faces the stand and the
// car park), at the stand's own along-track position, facing back towards the stand.
export const BOARD_PLACE = { lateral: 28 };
export function boardPlacement(runway, stand, cfg = BOARD_PLACE) {
  const [ax, az] = runway.a, [bx, bz] = runway.b, len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const dx = stand.x - ax, dz = stand.z - az;
  const along = dx * ux + dz * uz, cross = -dx * uz + dz * ux;
  const side = Math.sign(cross) || 1;
  const x = ax + ux * along + side * -uz * cfg.lateral;
  const z = az + uz * along + side * ux * cfg.lateral;
  return { x, z, th: Math.atan2(stand.z - z, stand.x - x) };
}

// the HUD's one-line wind readout, or '' with no reading yet
export function windText(wind, lang) {
  if (!wind) return '';
  const speed = Math.round(wind.speed), from = Math.round(wind.from);
  return lang === 'de' ? `Wind ${speed} m/s aus ${from}°` : `Wind ${speed} m/s from ${from}°`;
}

// #2330: 16-point compass, for the wind board's more precise bearing (the HUD's windText keeps the plain degree number)
const COMPASS_EN = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const COMPASS_DE = ['N', 'NNO', 'NO', 'ONO', 'O', 'OSO', 'SO', 'SSO', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
function compassPoint(fromDeg, lang) {
  const idx = Math.round((((fromDeg % 360) + 360) % 360) / 22.5) % 16;
  return (lang === 'de' ? COMPASS_DE : COMPASS_EN)[idx];
}

export const STALE_MS = 30 * 60 * 1000;
export const CALM_V = 0.5;

// #2330: the airfield wind board's text -- strength, compass direction and the take-off direction into the wind; no
// number with no reading yet, offline, or a reading older than STALE_MS (never a stale or made-up value on the board).
// The airfield has one runway, so the board names the direction to roll, not a runway number nobody sees painted.
const TAKEOFF_WAY = { '07': { de: 'Osten', en: 'east' }, '25': { de: 'Westen', en: 'west' } };   // 07 rolls to ~074°, 25 to ~254°
export function windBoardLines(wind, lang, ageMs, runway) {
  const de = lang === 'de';
  if (!wind || !(ageMs <= STALE_MS)) return { wind: de ? 'Wind unbekannt' : 'Wind unknown', takeoff: '' };
  if (wind.speed < CALM_V) return { wind: de ? 'Windstill' : 'Calm', takeoff: de ? 'Start in beide Richtungen' : 'Take off either way' };
  const speed = Math.round(wind.speed), pt = compassPoint(wind.from, lang), way = TAKEOFF_WAY[intoWindEnd(runway, wind)];
  return { wind: de ? `Wind ${speed} m/s aus ${pt}` : `Wind ${speed} m/s from ${pt}`,
    takeoff: de ? `Start nach ${way.de}` : `Take off to the ${way.en}` };
}
