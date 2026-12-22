// flighthud.js — #2133: the pure flight values the plane's HUD reads: heading on the compass, g-force from the
// velocity change per fixed step, vertical speed and their formatting. No DOM, no three.js, so `node --test
// tests/flighthud.test.mjs` runs it. game.js smooths the g per step (smoothG) and paints it into the Venom's
// green cockpit HUD (jethud.js) and the flight cells; the Cub shows only the values it always had (#2278).
// Spec: docs/superpowers/specs/2026-12-19-venom-flight-hud-design.md
import { numberLocale } from './loading.js';
import { looping } from './plane.js';

// the same math as the car's bearing() (game.js): 0 = north (-z), 90 = east (+x); rounded, 360 folds to 0
export function headingDeg(th) {
  return Math.round(((Math.atan2(Math.cos(th), -Math.sin(th)) * 180 / Math.PI) + 360) % 360) % 360;
}

// the world-frame velocity the g reads: horizontal along the nose (inside a loop the path follows the
// nose's projection, as stepAir's groundSpeed does), vertical as the state's own vy
const velocity = (s) => {
  const h = looping(s) ? s.v * Math.cos(s.pitch) : s.v;
  return { x: h * Math.cos(s.th), y: s.vy, z: h * Math.sin(s.th) };
};

// |a + g| / g from the velocity change over one fixed step: 1 in steady flight, ~1.41 in a steady 45° bank,
// above 1 in a pull-up, below 1 in a gentle push-over. On the ground it is always exactly 1, and a wild step
// (touchdown, obstacle nudge) clamps into the instrument's range -5..12.
export function loadFactor(prev, cur, dt, G = 9.81) {
  if (cur.ground) return 1;
  const now = velocity(cur), was = prev ? velocity(prev) : now;
  const a = { x: (now.x - was.x) / dt, y: (now.y - was.y) / dt, z: (now.z - was.z) / dt };
  return Math.max(-5, Math.min(12, Math.hypot(a.x, a.y + G, a.z) / G));
}

// eases the readout towards a new reading without ever overshooting it
export function smoothG(g, target, dt, rate = 6) {
  if (!(dt > 0)) return g;
  return g + (target - g) * Math.min(1, rate * dt);
}

// whole m/s, with Math.round's -0 folded back to 0
export function verticalSpeed(vy) {
  return Math.round(vy) || 0;
}

// one decimal, the OS region's decimal mark (numberLocale, loading.js)
export function formatG(g, lang, navLang) {
  return new Intl.NumberFormat(numberLocale(lang, navLang), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(g);
}

// a whole number with its sign: +4 climbs, -4 sinks, 0 is plain 0
export function formatSigned(n) {
  return n > 0 ? `+${n}` : String(n);
}

// #2399: the tour jet's own HUD values, read off its scripted path instead of a stepped flight state:
// sample(t) -> { x, y, z, yaw } (poseAlong on the shot's track, yaw in radians, game convention). Central
// differences at t ± h give the velocity and the acceleration; the g is the same |a + g| / g as loadFactor
// above, clamped the same way. The pose and v (m/s) ride along for the dials and the altitude cells.
export function tourFlightValues(sample, t, h = 0.1) {
  const at = sample(t), before = sample(t - h), after = sample(t + h);
  const vel = { x: (after.x - before.x) / (2 * h), y: (after.y - before.y) / (2 * h), z: (after.z - before.z) / (2 * h) };
  const acc = { x: (after.x - 2 * at.x + before.x) / (h * h), y: (after.y - 2 * at.y + before.y) / (h * h), z: (after.z - 2 * at.z + before.z) / (h * h) };
  const v = Math.hypot(vel.x, vel.y, vel.z);
  return {
    x: at.x, y: at.y, z: at.z, yaw: at.yaw,
    v, speed: v * 3.6, vs: verticalSpeed(vel.y), hdg: headingDeg(at.yaw),
    g: Math.max(-5, Math.min(12, Math.hypot(acc.x, acc.y + 9.81, acc.z) / 9.81)),
  };
}
