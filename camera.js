// #93: the drone chase camera -- pure, no three.js, no DOM. Unit-tested with `node --test tests/*.test.mjs`.
// rate / aimRate: lerp rates (1/s) of the camera position and of its aim point; aimAhead / aimUp: the aim point relative to the car (m);
// sway*: a small deterministic hover around the target, driven by the camera's own clock (CAM.t), so it freezes with the pause and never uses rnd()
export const DRONE = { rate: 2.5, aimRate: 4, aimAhead: 4, aimUp: 1, swaySide: 0.5, swayUp: 0.3, swaySideHz: 0.33, swayUpHz: 0.21 };

// side: along the car's right vector; up: world y
export function droneSway(t, cfg = DRONE) {
  return { side: Math.sin(2 * Math.PI * cfg.swaySideHz * t) * cfg.swaySide, up: Math.sin(2 * Math.PI * cfg.swayUpHz * t) * cfg.swayUp };
}

// #202: the walker's first-person view: the eye `eye` metres over the feet, looking along th, pitched up by `pitch` (rad)
// #408: back = true looks over the shoulder (the heading turned by half a circle, the pitch kept)
export function footView(x, y, z, th, pitch, eye, back = false) {
  if (back) th += Math.PI;
  const ey = y + eye, cp = Math.cos(pitch);
  return { eye: [x, ey, z], at: [x + Math.cos(th) * cp * 10, ey + Math.sin(pitch) * 10, z + Math.sin(th) * cp * 10] };
}

// #777: the chase cam's obstacle pull-in, eased, held and looking ahead (the old step loop snapped by up to 1.2 m a frame).
// pull is the fraction of the chase distance the camera keeps; min: the closest it gets; inRate / outRate: 1/s;
// hold: s the camera stays in after the last closer need; rise: m of extra height at pull 0; lookAhead: s of the spin
// checked ahead; samples: steps over that window; maxYawRate: rad/s clamp; still: rad/s under which only now is checked
export const PULL = { min: 0.2, inRate: 1.0, outRate: 0.4, hold: 1.5, rise: 2.5, lookAhead: 0.6, samples: 4, maxYawRate: 12, still: 0.05 };

// blocked(t): is the camera point at fraction t of the chase distance inside a solid? Returns the largest free t,
// searching inward from the ideal spot (0.05 scan, then 5 bisection steps), or cfg.min when nothing is free.
export function clearFraction(blocked, cfg = PULL) {
  if (!blocked(1)) return 1;
  let hi = 1, lo = null;
  for (let t = 0.95; t >= cfg.min - 1e-9; t -= 0.05) { if (!blocked(t)) { lo = t; break; } hi = t; }
  if (lo === null) return cfg.min;
  for (let i = 0; i < 5; i++) { const m = (lo + hi) / 2; if (blocked(m)) hi = m; else lo = m; }
  return lo;
}

// the headings to check: now and, for a turning car, where it will point within cfg.lookAhead s
export function aheadHeadings(th, yawRate, cfg = PULL) {
  if (Math.abs(yawRate) < cfg.still) return [th];
  const w = Math.max(-cfg.maxYawRate, Math.min(cfg.maxYawRate, yawRate)), out = [];
  for (let k = 0; k <= cfg.samples; k++) out.push(th + w * cfg.lookAhead * k / cfg.samples);
  return out;
}

// state { pull, hold } -> next state: in towards a closer need at cfg.inRate, re-arming the hold; out towards a farther
// need at cfg.outRate only once the hold has run out
export function pullStep(state, need, dt, cfg = PULL) {
  if (need < state.pull) return { pull: Math.max(need, state.pull - cfg.inRate * dt), hold: cfg.hold };
  const hold = state.hold - dt;
  if (hold > 0) return { pull: state.pull, hold };
  return { pull: Math.min(need, state.pull + cfg.outRate * dt), hold: 0 };
}

// #1106: the side camera -- left of the car, diagonally above and a little behind, looking at its flank. hFactor / backFactor scale the
// chase h / dist when a vehicle has no camera.side; aimUp: the look point above the origin (m); rate: lerp rate (1/s); minClear: least height over the ground (m)
export const SIDE = { hFactor: 1.6, backFactor: 0.3, aimUp: 1.2, rate: 6, minClear: 1 };

// the side offsets from a vehicle's camera block (camera.side wins as is, else derived from camera.chase) and its trailer (aimBack: the look point shifts to the middle of the rig)
export function sideOffsets(camera, trailer) {
  const c = camera.chase, o = camera.side || { dist: c.dist, h: c.h * SIDE.hFactor, back: c.dist * SIDE.backFactor };
  const aimBack = trailer ? (trailer.hitch + trailer.length) / 2 : 0;
  return { dist: o.dist, h: o.h, back: o.back, aimBack };
}

// pose { x, y, z, th }: forward (cos th, sin th), right (-sin th, cos th); s = 1 the left side, s = -1 the right
export function sideTarget(pose, off, s) {
  const fx = Math.cos(pose.th), fz = Math.sin(pose.th), rx = -fz, rz = fx, back = off.back + off.aimBack, side = off.dist * s;
  return {
    eye: [pose.x - fx * back - rx * side, pose.y + off.h, pose.z - fz * back - rz * side],
    at: [pose.x - fx * off.aimBack, pose.y + SIDE.aimUp, pose.z - fz * off.aimBack],
  };
}

// #1182: step a view index by dir (+1 forwards, -1 backwards) through count views, wrapping at both ends
export function nextView(index, dir, count) {
  return ((index + dir) % count + count) % count;
}

// #501: the steam loco's camera views, in the order C cycles them (Shift+C backwards). back / up: the eye behind and over the
// loco's origin (mid-length, so chase keeps the 14 m it has had since #462); ahead / aimUp: the look point in front of and over it;
// rate: lerp rate (1/s); eye: the driver's cab, placed by game.js from the mesh; drone: hovers on droneSway with a lagging aim
export const TRAIN_VIEWS = [
  { k: 'chase', nameKey: 'camTrainChase', back: 14, up: 5, ahead: 8, aimUp: 2, rate: 4 },
  { k: 'cab', nameKey: 'camTrainCab', eye: true },
  { k: 'near', nameKey: 'camTrainNear', back: 9, up: 3, ahead: 10, aimUp: 2.2, rate: 6 },
  { k: 'high', nameKey: 'camTrainHigh', back: 24, up: 16, ahead: 4, aimUp: 1, rate: 3 },
  { k: 'drone', nameKey: 'camTrainDrone', back: 30, up: 20, ahead: 4, aimUp: 1, rate: DRONE.rate, drone: true },
];

export function trainViewIndex(k) {
  const i = TRAIN_VIEWS.findIndex((v) => v.k === k);
  return i < 0 ? 0 : i;
}

// pose { x, y, z, th }: forward (cos th, sin th), right (-sin th, cos th); s = -1 while B is held mirrors eye and aim along forward.
// sway rides the true right vector, so B does not flip the hover.
export function trainViewTarget(pose, view, s, sway = { side: 0, up: 0 }) {
  const fx = Math.cos(pose.th), fz = Math.sin(pose.th), rx = -fz, rz = fx;
  return {
    eye: [pose.x - fx * view.back * s + rx * sway.side, pose.y + view.up + sway.up, pose.z - fz * view.back * s + rz * sway.side],
    at: [pose.x + fx * view.ahead * s, pose.y + view.aimUp, pose.z + fz * view.ahead * s],
  };
}
