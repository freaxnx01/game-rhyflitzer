// PoC Zürich (#2685): where every tram on a line is, as a pure function of (line, time) -- no state to sync, a jump
// or a clock change costs nothing (spec delta, "Approaches"). A run starts at rest at s = 0, dwells at each stop and
// at the start/end when a stop lands there, and otherwise drives straight through. Pure: no three.js, no DOM.

/** The first cut's fixed operating numbers (owner's call, 2026-12-26; the real VBZ timetable is the follow-up). */
export const TRAM_CFG = Object.freeze({
  headway: 450, dwell: 20, vmax: 13.9, accel: 1.0, brake: 1.2,
  serviceFrom: 19800, serviceTo: 88200, radius: 600, maxTrams: 32
});

const MERGE_DISTANCE = 1.0;

// `stopS` snapped to 0/`length` when within MERGE_DISTANCE of either, sorted, with near-duplicates (< MERGE_DISTANCE
// apart) collapsed to one.
function dwellPoints(stopS, length) {
  const snapped = [...stopS].sort((a, b) => a - b).map((s) => {
    if (s <= MERGE_DISTANCE) return 0;
    if (s >= length - MERGE_DISTANCE) return length;
    return s;
  });
  const merged = [];
  for (const s of snapped) {
    if (merged.length && Math.abs(s - merged[merged.length - 1]) < MERGE_DISTANCE) continue;
    merged.push(s);
  }
  return merged;
}

// The kinematic profile of one leg of `distance` metres, from rest to rest: a trapezoid (accelerate, cruise, brake)
// when `distance` is long enough to reach `vmax`, else a triangle peaking below it.
export function legProfile(distance, cfg) {
  const { accel, brake, vmax } = cfg;
  const accelDistance = (vmax * vmax) / (2 * accel);
  const brakeDistance = (vmax * vmax) / (2 * brake);
  if (distance >= accelDistance + brakeDistance) {
    const ta = vmax / accel;
    const tb = vmax / brake;
    const tc = (distance - accelDistance - brakeDistance) / vmax;
    return { vmax, accel, brake, ta, tc, duration: ta + tc + tb };
  }
  const peak = Math.sqrt((2 * distance * accel * brake) / (accel + brake));
  return { vmax: peak, accel, brake, ta: peak / accel, tc: 0, duration: peak / accel + peak / brake };
}

// The distance covered `t` seconds into a leg of this profile.
function sAlongLeg(profile, t) {
  const { accel, brake, vmax, ta, tc } = profile;
  if (t <= ta) return 0.5 * accel * t * t;
  const accelDistance = 0.5 * accel * ta * ta;
  if (t <= ta + tc) return accelDistance + vmax * (t - ta);
  const cruiseDistance = vmax * tc;
  const braking = t - ta - tc;
  return accelDistance + cruiseDistance + vmax * braking - 0.5 * brake * braking * braking;
}

/**
 * One run's timeline from s = 0 to `length`: `{ legs, duration }`. `legs` alternate `{ type: 'drive', from, to,
 * profile, start, duration }` and `{ type: 'dwell', s, start, duration }` in departure order; a stop within 1 m of
 * the start or end dwells there too (no zero-length leg), consumed by `sOfRun`.
 */
export function runTimeline(stopS, length, cfg) {
  const merged = dwellPoints(stopS, length);
  const dwellsAt = new Set(merged);
  const waypoints = [...new Set([0, length, ...merged])].sort((a, b) => a - b);
  const legs = [];
  let t = 0;
  if (dwellsAt.has(0)) {
    legs.push({ type: 'dwell', s: 0, start: t, duration: cfg.dwell });
    t += cfg.dwell;
  }
  for (let i = 0; i < waypoints.length - 1; i++) {
    const from = waypoints[i];
    const to = waypoints[i + 1];
    const profile = legProfile(to - from, cfg);
    legs.push({ type: 'drive', from, to, profile, start: t, duration: profile.duration });
    t += profile.duration;
    if (dwellsAt.has(to)) {
      legs.push({ type: 'dwell', s: to, start: t, duration: cfg.dwell });
      t += cfg.dwell;
    }
  }
  return { legs, duration: t };
}

/** The arc length `s` of a run `timeline` seconds `t` after its departure (clamped to `[0, timeline.duration]`). */
export function sOfRun(timeline, t) {
  const clamped = Math.max(0, Math.min(t, timeline.duration));
  for (const leg of timeline.legs) {
    if (clamped > leg.start + leg.duration) continue;
    return leg.type === 'dwell' ? leg.s : leg.from + sAlongLeg(leg.profile, (clamped - leg.start) * (leg.rate ?? 1));
  }
  const last = timeline.legs[timeline.legs.length - 1];
  return last.type === 'dwell' ? last.s : last.to;
}

// A small, deterministic string hash of `id`, modulo `mod` -- the run's phase within its headway (owner's call:
// trips need no fixed timetable yet, just a stable offset per line/direction).
function phaseOf(id, mod) {
  const text = String(id);
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return hash % mod;
}

// The trips of phase `phase` whose [departure, departure + duration] window covers `t`.
function tripsCovering(phase, t, duration, cfg) {
  const base = cfg.serviceFrom + phase;
  const latest = Math.floor((t - base) / cfg.headway);
  const span = Math.ceil(duration / cfg.headway) + 1;
  const trips = [];
  for (let n = latest - span; n <= latest + 1; n++) {
    const departure = base + n * cfg.headway;
    const dt = t - departure;
    if (dt >= 0 && dt <= duration) trips.push({ departure, dt });
  }
  return trips;
}

/**
 * Every tram of `line` running `timeline` at wall-clock `seconds`: `[{ key, s }]`. Deterministic: the same `seconds`
 * always gives the same list. Empty outside `[serviceFrom, serviceTo]`; a trip that departed before midnight is
 * still found by also checking `seconds + 86400` (so 00:10 sees the trip that left at 23:50).
 */
export function tramsAt(line, timeline, seconds, cfg) {
  const phase = phaseOf(line.id, cfg.headway);
  const candidates = [seconds];
  if (seconds <= cfg.serviceTo - 86400) candidates.push(seconds + 86400);
  const trams = [];
  const seen = new Set();
  for (const t of candidates) {
    if (t < cfg.serviceFrom || t > cfg.serviceTo) continue;
    for (const trip of tripsCovering(phase, t, timeline.duration, cfg)) {
      const key = `${line.id}:${trip.departure}`;
      if (seen.has(key)) continue;
      seen.add(key);
      trams.push({ key, s: sOfRun(timeline, trip.dt) });
    }
  }
  return trams;
}
