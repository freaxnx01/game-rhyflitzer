// ribbontear.js — #1958: the future tour's opening ribbon on the Südspange tears when a vehicle drives through.
// Pure functions (node --test); game.js builds the two halves and poses them with halfAngle.

// height: the ribbon over the road (as futureOpening draws it); band: a vehicle centre higher than this over the
// road passes over it; maxStep: a longer step between frames is a placement, not driving; clear: the free end
// rests this far over the road; fallTau / flap / flapHz / flapDecay: the drop and the flapping after the tear
export const RIBBON = { height: 1.15, band: 2.5, maxStep: 8, clear: 0.05, fallTau: 0.18, flap: 0.25, flapHz: 2.2, flapDecay: 1.6 };

export function ribbonLine(x, z, a, span, y0) {
  return { x, z, ux: Math.cos(a), uz: Math.sin(a), nx: -Math.sin(a), nz: Math.cos(a), span, y0 };
}

const alongOf = (rib, x, z) => (x - rib.x) * rib.ux + (z - rib.z) * rib.uz;
const acrossOf = (rib, x, z) => (x - rib.x) * rib.nx + (z - rib.z) * rib.nz;

// did the vehicle centre pass through the ribbon between prev and cur ({ x, y, z })? r: the vehicle's radius
export function ribbonCrossed(rib, prev, cur, r) {
  if (!prev) return false;
  if (Math.hypot(cur.x - prev.x, cur.z - prev.z) > RIBBON.maxStep) return false;
  const a0 = alongOf(rib, prev.x, prev.z), a1 = alongOf(rib, cur.x, cur.z);
  if (a0 * a1 > 0 || a0 === a1) return false;
  const f = a0 / (a0 - a1);
  const x = prev.x + (cur.x - prev.x) * f, z = prev.z + (cur.z - prev.z) * f, y = prev.y + (cur.y - prev.y) * f;
  if (Math.abs(acrossOf(rib, x, z)) > rib.span + r) return false;
  return y - rib.y0 < RIBBON.band;
}

// the droop at which a half's free end rests just over the road; a half shorter than the height hangs straight down
export function hangAngle(span) {
  return Math.asin(Math.min(1, (RIBBON.height - RIBBON.clear) / span));
}

// a half's droop t seconds after the tear: a quick fall toward the hang angle plus a decaying flap, never past it
export function halfAngle(t, span) {
  if (t <= 0) return 0;
  const hang = hangAngle(span);
  const fall = hang * (1 - Math.exp(-t / RIBBON.fallTau));
  const flap = hang * RIBBON.flap * Math.sin(2 * Math.PI * RIBBON.flapHz * t) * Math.exp(-RIBBON.flapDecay * t);
  return Math.min(hang, Math.max(0, fall - Math.abs(flap)));
}

export const tearLevel = (speed) => Math.min(1, Math.max(0.4, speed / 20));
