// #1700: look around in the eye views -- pure, no three.js, no DOM. Unit-tested with `node --test tests/look.test.mjs`.
// The drag offset: yaw > 0 looks right, pitch > 0 looks up; while the pointer is held it stays where the drag put
// it, released it glides back to 0 (an exponential decay, tau ~0.18 s, so it settles in about a second).
export const LOOK = { radPerPx: 0.25 * Math.PI / 180, maxYaw: 170 * Math.PI / 180, maxPitch: 70 * Math.PI / 180, tau: 0.18, snap: 0.01 };
export const lookZero = () => ({ yaw: 0, pitch: 0 });

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// a drag of dx px to the right turns the view right (yaw grows), dy px up looks up (pitch grows -- the screen y grows down)
export function lookDrag(state, dx, dy, scale = 1, cfg = LOOK) {
  const turn = cfg.radPerPx * scale;
  return {
    yaw: clamp(state.yaw + dx * turn, -cfg.maxYaw, cfg.maxYaw),
    pitch: clamp(state.pitch - dy * turn, -cfg.maxPitch, cfg.maxPitch),
  };
}

// held: the offset stays; released it decays exponentially and snaps to exactly 0 once under `snap` rad,
// so the camera is exactly at the front again, not a hair off
export function lookStep(state, held, dt, cfg = LOOK) {
  if (held) return state;
  const k = Math.exp(-dt / cfg.tau), dec = (v) => (Math.abs(v * k) < cfg.snap ? 0 : v * k);
  return { yaw: dec(state.yaw), pitch: dec(state.pitch) };
}
