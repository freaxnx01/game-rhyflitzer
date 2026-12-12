// planenitro.js — #1867: the Super Cub's nitro boost. N held multiplies the thrust while the plane's own tank lasts.
// The tank is the plane's alone: full on boarding, drained by the boost, refilled with time; the car's stays untouched.
// Pure: no DOM, no three.js, so node --test can import it (`node --test tests/planenitro.test.mjs`). game.js wires it up.
// Spec: docs/superpowers/specs/2026-12-11-plane-nitro-design.md

export const PLANE_NITRO = { thrustMul: 1.5 };   // the boost multiplies the thrust term alone; drag, lift and the stall speeds stay put

// boostCfg(cfg, boosting) — the flight config stepPlane runs on this step: a copy with the boosted thrust while the
// boost is on, the config itself otherwise. At idle throttle the copy changes nothing: 1.5 x 0 is 0 (A6).
export const boostCfg = (cfg, boosting) => (boosting ? { ...cfg, accel: cfg.accel * PLANE_NITRO.thrustMul } : cfg);

// the plane's tank runs on the car's rules (A7): a full tank is 4 s of boost, an empty one refills in 25 s and
// locks until the re-arm level. No knock bonus — a prop the car topples is the car's doing.
export { stepTank as stepPlaneTank } from './nitro.js';

// hudTank(planeOn, planeTank, carApplies, carTank) — what the HUD nitro row shows: the plane tank while flying
// (whatever the mode), the car's where it applies, nothing otherwise.
export function hudTank(planeOn, planeTank, carApplies, carTank) {
  const tank = planeOn ? planeTank : carApplies ? carTank : null;
  if (!tank) return { shown: false, level: 0, locked: false };
  return { shown: true, level: tank.level, locked: tank.locked };
}
