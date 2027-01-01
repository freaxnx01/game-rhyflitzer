// The speed effect of the chase camera -- pure, no three.js, no DOM. Unit-tested with `node --test tests/*.test.mjs`.
// Driving fast widens the field of view and nitro adds a push that settles; the camera stays closer meanwhile, so the car keeps
// its size in the picture instead of shrinking. Used by the Zürich PoC (zuerich-car.js); written to fit the main game's camera too.

// from / full: m/s where the widening starts and where it is complete; wide: degrees added at `full`;
// kick: degrees nitro adds when it is pressed, kickStay: the share that stays while it is held, kickFade: s the rest takes to settle;
// openRate / closeRate / kickRate: easing (1/s); back / up: m the camera moves away per m/s (without the effect: 0.09 / 0.03 plus the easing's lag)
export const SPEED_VIEW = Object.freeze({
  from: 14, full: 42, wide: 10, kick: 7, kickStay: 0.45, kickFade: 0.7, openRate: 4, closeRate: 2.5, kickRate: 9, back: 0.03, up: 0.012
});

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** 0 below cfg.from, 1 from cfg.full on, smooth between. `speed` in m/s. */
export function speedShare(speed, cfg = SPEED_VIEW) {
  const t = clamp01((speed - cfg.from) / (cfg.full - cfg.from));
  return t * t * (3 - 2 * t);
}

export const restView = () => ({ wide: 0, kick: 0, held: 0 });

/** The degrees to add to the camera's own field of view. */
export const extraFov = (state) => state.wide + state.kick;

const ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));

/** The next state after dt seconds at `speed` (m/s) with nitro pressed or not. Nitro at a standstill pushes nothing. */
export function stepSpeedView(state, { speed, nitro }, dt, cfg = SPEED_VIEW) {
  const wide = cfg.wide * speedShare(speed, cfg);
  const held = nitro ? state.held + dt : 0;
  const settled = cfg.kickStay + (1 - cfg.kickStay) * Math.exp(-held / cfg.kickFade);
  const kick = nitro ? cfg.kick * settled * clamp01(speed / cfg.from) : 0;
  return {
    wide: ease(state.wide, wide, wide > state.wide ? cfg.openRate : cfg.closeRate, dt),
    kick: ease(state.kick, kick, kick > state.kick ? cfg.kickRate : cfg.closeRate, dt),
    held
  };
}

/** How far (s of travel) to aim the eased camera ahead, so that easing at `rate` (1/s) in steps of dt leaves no lag at a steady speed. */
export const lagLead = (rate, dt) => dt * Math.exp(-rate * dt) / (1 - Math.exp(-rate * dt));
