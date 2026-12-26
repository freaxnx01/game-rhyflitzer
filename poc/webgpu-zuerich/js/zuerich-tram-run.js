// PoC Zürich (#2685): where a line's trams are at a given Zürich-wall-time second -- a pure function of (line,
// time): no state to sync, a jump or a clock change costs nothing (spec delta, "Approaches"). First cut: fixed
// headway per line, no reaction to the car (no braking, no bell, no gap to the tram ahead). Pure: no three.js, no
// DOM, so node --test can load it.
export const TRAM_CFG = Object.freeze({
  headway: 450, dwell: 20, vmax: 13.9, accel: 1.0, brake: 1.2,
  serviceFrom: 19800, serviceTo: 88200, radius: 600, maxTrams: 32,
});

const MERGE = 1.0; // m: a stop this close to another stop, or to the start/end, merges into it (no zero-length leg)

// The trapezoid (cruises at vmax) or triangle (never reaches it) velocity profile covering `distance` metres.
function legProfile(distance, cfg) {
  const { vmax, accel, brake } = cfg;
  const accelDist = (vmax * vmax) / (2 * accel);
  const brakeDist = (vmax * vmax) / (2 * brake);
  if (accelDist + brakeDist <= distance) {
    const accelT = vmax / accel;
    const brakeT = vmax / brake;
    const cruiseDist = distance - accelDist - brakeDist;
    const cruiseT = cruiseDist / vmax;
    return { kind: 'trapezoid', accel, brake, accelT, cruiseT, accelDist, cruiseDist, vmax, duration: accelT + cruiseT + brakeT };
  }
  const peak = Math.sqrt((2 * distance * accel * brake) / (accel + brake));
  const accelT = peak / accel;
  const brakeT = peak / brake;
  return { kind: 'triangle', accel, brake, accelT, peak, duration: accelT + brakeT };
}

// The distance covered `te` seconds into a leg of the given profile (0 <= te <= profile.duration).
function legDistance(profile, te) {
  const { accel, brake } = profile;
  if (profile.kind === 'trapezoid') {
    const { accelT, cruiseT, accelDist, cruiseDist, vmax } = profile;
    if (te <= accelT) return 0.5 * accel * te * te;
    if (te <= accelT + cruiseT) return accelDist + vmax * (te - accelT);
    const tb = te - accelT - cruiseT;
    return accelDist + cruiseDist + vmax * tb - 0.5 * brake * tb * tb;
  }
  const { accelT, peak } = profile;
  if (te <= accelT) return 0.5 * accel * te * te;
  const tb = te - accelT;
  const accelDist = (peak * peak) / (2 * accel);
  return accelDist + peak * tb - 0.5 * brake * tb * tb;
}

/**
 * The waypoints a run stops at, built from `stopS` (merged within `MERGE` m of each other and of 0/`length`): a
 * dwell of `cfg.dwell` s happens only at an actual stop, including one at the very start or end -- a run with no
 * stops near 0 or `length` just starts/ends moving, no leg is ever zero length.
 */
export function runTimeline(stopS, length, cfg) {
  const sorted = [...new Set(stopS)].filter((s) => s >= 0 && s <= length).sort((a, b) => a - b);
  const merged = [];
  for (const s of sorted) {
    if (merged.length && s - merged[merged.length - 1] < MERGE) continue;
    merged.push(s);
  }
  const startsAtStop = merged.length > 0 && merged[0] < MERGE;
  const endsAtStop = merged.length > 0 && length - merged[merged.length - 1] < MERGE;
  const interior = merged.filter((s, i) => {
    if (i === 0 && startsAtStop) return false;
    if (i === merged.length - 1 && endsAtStop) return false;
    return true;
  });
  const waypoints = [0, ...interior, length];
  const dwellAt = waypoints.map((_, i) => {
    if (i === 0) return startsAtStop;
    if (i === waypoints.length - 1) return endsAtStop;
    return true;
  });

  const legs = [];
  let duration = 0;
  if (dwellAt[0]) {
    legs.push({ kind: 'dwell', s: waypoints[0], t0: duration, duration: cfg.dwell });
    duration += cfg.dwell;
  }
  for (let i = 0; i < waypoints.length - 1; i++) {
    const s0 = waypoints[i];
    const s1 = waypoints[i + 1];
    const profile = legProfile(s1 - s0, cfg);
    legs.push({ kind: 'leg', s0, s1, t0: duration, duration: profile.duration, profile });
    duration += profile.duration;
    if (dwellAt[i + 1]) {
      legs.push({ kind: 'dwell', s: s1, t0: duration, duration: cfg.dwell });
      duration += cfg.dwell;
    }
  }
  return { legs, duration };
}

/** The arc length a run (`runTimeline`'s result) is at `t` seconds after it departed (0 <= t <= `timeline.duration`). */
export function sOfRun(timeline, t) {
  const legs = timeline.legs;
  if (!legs.length) return 0;
  if (t <= 0) return legs[0].kind === 'dwell' ? legs[0].s : legs[0].s0;
  for (const leg of legs) {
    if (t <= leg.t0 + leg.duration) {
      return leg.kind === 'dwell' ? leg.s : leg.s0 + legDistance(leg.profile, t - leg.t0);
    }
  }
  const last = legs[legs.length - 1];
  return last.kind === 'dwell' ? last.s : last.s1;
}

// A deterministic phase in [0, headway) from the line's id, so its trips do not all depart on the same second as
// every other line's (djb2-style string hash).
function phaseOf(id, headway) {
  const str = String(id);
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = (Math.imul(hash, 31) + str.charCodeAt(i)) >>> 0;
  return hash % headway;
}

/**
 * The trams of `line` running `timeline` that are on the road at wall-clock second `seconds` (0-86399, wraps at
 * midnight): `[{ key, s }]`. Trips depart at `serviceFrom + phase + n * headway` and exist for `timeline.duration`;
 * a trip is active while its whole window is inside `[serviceFrom, serviceTo]`. `seconds` just after midnight is
 * also evaluated as `seconds + 86400`, so the evening's trips (service runs past midnight to `serviceTo`) are not
 * lost to the wall clock wrapping back to 0.
 */
export function tramsAt(line, timeline, seconds, cfg) {
  const phase = phaseOf(line.id, cfg.headway);
  const candidates = [seconds];
  if (seconds < cfg.serviceTo - 86400) candidates.push(seconds + 86400);

  const out = [];
  for (const t of candidates) {
    if (t < cfg.serviceFrom || t > cfg.serviceTo) continue;
    const maxN = Math.floor((t - cfg.serviceFrom - phase) / cfg.headway);
    const minN = Math.ceil((t - cfg.serviceFrom - phase - timeline.duration) / cfg.headway);
    for (let n = minN; n <= maxN; n++) {
      const departure = cfg.serviceFrom + phase + n * cfg.headway;
      const elapsed = t - departure;
      if (elapsed < 0 || elapsed > timeline.duration) continue;
      out.push({ key: `${line.id}:${departure}`, s: sOfRun(timeline, elapsed) });
    }
  }
  return out;
}
