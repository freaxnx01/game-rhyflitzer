// #1536: F flies, as in the game: heli.js is the game's own flight model (speed, climb, lean, chase camera), this file is
// the PoC's glue -- keys from the held-key Set, take-off from the parked car, and the bounds. Pure: no three.js, no DOM.
import { HELI, heliInput, heliStart, stepHeli } from '../../../heli.js';
import { SLICE } from './zuerich-slice.js';

export const FLY_INSET = 40;   // m: the machine turns back this far inside the slice edge, where the drawn city still has houses

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

// m over the ground the take-off climbs to: just above the roofs (the game's helicopter goes to 120)
export const FLY_TAKEOFF_AGL = 30;
const FLY = Object.freeze({ ...HELI, takeoffAgl: FLY_TAKEOFF_AGL });

/** heliInput over the held-key Set: W/S speed, A/D turn, Q/E slide sideways, Space climbs, Alt or Shift sinks, N is nitro. */
export function flyInput(down) {
  const keys = {};
  for (const code of down) keys[code === 'AltLeft' ? 'ShiftLeft' : code] = true;
  return heliInput(keys, {});
}

/** The flight state at the parked car's pose, with the take-off climb to FLY_TAKEOFF_AGL armed. `groundAt(x, z)` is the terrain height. */
export function takeOff({ x, z, y, th }, groundAt) {
  return heliStart(x, z, y, th, groundAt(x, z), FLY);
}

/** #1781: the flight state after a jump (J) to `pose` ({ x, z, th? }): the take-off state on the ground there, kept inside the box. */
export function flyTo(pose, groundAt, box = SLICE, th = 0) {
  const x = clamp(pose.x, box.x0 + FLY_INSET, box.x1 - FLY_INSET);
  const z = clamp(pose.z, box.z0 + FLY_INSET, box.z1 - FLY_INSET);
  return takeOff({ x, z, y: groundAt(x, z), th: Number.isFinite(pose.th) ? pose.th : th }, groundAt);
}

/** One step of the flight: the game's stepHeli over the terrain (floor = ground + clearance), then the slice bounds. */
export function flyStep(state, down, dt, groundAt, box = SLICE) {
  const ground = groundAt(state.x, state.z);
  const next = stepHeli(state, flyInput(down), dt, ground, ground + HELI.clearance, HELI, ground + HELI.maxAgl);
  next.x = clamp(next.x, box.x0 + FLY_INSET, box.x1 - FLY_INSET);
  next.z = clamp(next.z, box.z0 + FLY_INSET, box.z1 - FLY_INSET);
  const here = groundAt(next.x, next.z) + HELI.clearance;
  if (next.y < here) {
    next.y = here;
    next.vy = Math.max(next.vy, 0);
  }
  return next;
}
