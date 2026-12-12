// planenitro.js — #1948: the Super Cub's nitro is endless. N held boosts for as long as it is held, like the car in
// Cruise; the plane has no tank of its own. The jet (#1946) gets an afterburner instead, out of scope here.
// Pure: no DOM, no three.js, so node --test can import it (`node --test tests/planenitro.test.mjs`). game.js wires it up.
// Spec: docs/superpowers/specs/2026-12-11-plane-nitro-design.md (the endless change is #1948).

export const PLANE_NITRO = { thrustMul: 1.5 };   // the boost multiplies the thrust term alone; drag, lift and the stall speeds stay put

// boostCfg(cfg, boosting) — the flight config stepPlane runs on this step: a copy with the boosted thrust while the
// boost is on, the config itself otherwise. At idle throttle the copy changes nothing: 1.5 x 0 is 0 (A6).
export const boostCfg = (cfg, boosting) => (boosting ? { ...cfg, accel: cfg.accel * PLANE_NITRO.thrustMul } : cfg);

// planeBoost(held) — the plane's nitro is endless: the key alone decides, nothing drains. Held is boosting, released is not.
export const planeBoost = (held) => !!held;

// hudTank(planeOn, planeTank, carApplies, carTank) — what the HUD nitro row shows: hidden while flying (the plane has no
// tank row), the car's where it applies on the ground, nothing otherwise.
export function hudTank(planeOn, planeTank, carApplies, carTank) {
  if (planeOn) return { shown: false, level: 0, locked: false };
  const tank = carApplies ? carTank : null;
  if (!tank) return { shown: false, level: 0, locked: false };
  return { shown: true, level: tank.level, locked: tank.locked };
}
