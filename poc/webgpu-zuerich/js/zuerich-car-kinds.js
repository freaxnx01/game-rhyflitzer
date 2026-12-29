// #2787: the kinds of car that drive through the Zürich PoC -- sizes, how often each one is met and the muted body colours of a
// European street. Pure: no three.js, no DOM, so the simulation, the mesh and node --test read one table. No brand marks, no taxi
// or police liveries: the colour is the only thing that tells two cars of one kind apart.

/**
 * One row per kind. `len`, `wid` and `hgt` are the body's size in metres (the player's car is 5.05 m long: a Bulldog), `wheelBase`
 * the axle distance, `roof` the fraction of the length the cabin takes and `cabinAt` where it starts (0 rear, 1 front), `weight`
 * how often the kind is met, `accel` the driver's comfortable acceleration in m/s2 (a van is slower than a hatchback).
 */
export const KINDS = Object.freeze([
  Object.freeze({ id: 'city', len: 3.7, wid: 1.66, hgt: 1.5, wheelBase: 2.4, wheel: 0.29, cabin: 0.62, cabinAt: 0.18, nose: 0.2, weight: 6, accel: 1.9, vmax: 1.0 }),
  Object.freeze({ id: 'hatch', len: 4.1, wid: 1.74, hgt: 1.46, wheelBase: 2.6, wheel: 0.31, cabin: 0.6, cabinAt: 0.2, nose: 0.26, weight: 28, accel: 2.0, vmax: 1.0 }),
  Object.freeze({ id: 'sedan', len: 4.7, wid: 1.82, hgt: 1.44, wheelBase: 2.8, wheel: 0.32, cabin: 0.5, cabinAt: 0.24, nose: 0.3, weight: 17, accel: 2.0, vmax: 1.02 }),
  Object.freeze({ id: 'wagon', len: 4.8, wid: 1.82, hgt: 1.5, wheelBase: 2.8, wheel: 0.32, cabin: 0.68, cabinAt: 0.1, nose: 0.28, weight: 19, accel: 1.9, vmax: 1.02 }),
  Object.freeze({ id: 'suv', len: 4.6, wid: 1.9, hgt: 1.68, wheelBase: 2.75, wheel: 0.36, cabin: 0.66, cabinAt: 0.1, nose: 0.22, weight: 22, accel: 1.9, vmax: 1.02 }),
  Object.freeze({ id: 'van', len: 5.3, wid: 1.95, hgt: 2.0, wheelBase: 3.3, wheel: 0.34, cabin: 0.82, cabinAt: 0.04, nose: 0.12, weight: 8, accel: 1.5, vmax: 0.95 })
]);

/**
 * Body colours (0xRRGGBB), muted: greys, black, silver and white lead as on the street, with some dark blue, red and green; no
 * signal colours. `metallic` gives the paint a flop, `trim` the window surrounds and door handles (1 chrome, 2 black, 3 black
 * with a black roof).
 */
export const PALETTE = Object.freeze([
  { rgb: 0xe9e9e6, weight: 13 }, { rgb: 0xcfd2d4, weight: 10, metallic: true, trim: 1 }, { rgb: 0x9a9fa5, weight: 13, metallic: true },
  { rgb: 0x5b6067, weight: 12, metallic: true, trim: 2 }, { rgb: 0x2a2d31, weight: 14, metallic: true, trim: 1 }, { rgb: 0x1d2a3f, weight: 9, metallic: true },
  { rgb: 0x3e5470, weight: 6, metallic: true, trim: 1 }, { rgb: 0x6f2a2e, weight: 6, metallic: true }, { rgb: 0x4a5a48, weight: 5, metallic: true },
  { rgb: 0xb9a98e, weight: 3, metallic: true }, { rgb: 0x7a6b58, weight: 2, metallic: true, trim: 2 }, { rgb: 0x8e9aa6, weight: 5, metallic: true, trim: 3 }
]);

const total = (rows) => rows.reduce((sum, row) => sum + row.weight, 0);
const KIND_TOTAL = total(KINDS);
const PALETTE_TOTAL = total(PALETTE);

function pick(rows, sum, u) {
  let r = u * sum;
  for (let i = 0; i < rows.length; i++) {
    r -= rows[i].weight;
    if (r < 0) return i;
  }
  return rows.length - 1;
}

/** The index into `KINDS` for a uniform random number `u` in [0, 1). */
export const pickKind = (u) => pick(KINDS, KIND_TOTAL, u);

/** The index into `PALETTE` for a uniform random number `u` in [0, 1). */
export const pickColour = (u) => pick(PALETTE, PALETTE_TOTAL, u);

/** The near model is shown within NEAR_IN m and stays until NEAR_OUT m, so a car at the border does not flicker between models. */
export const NEAR_IN = 57;
export const NEAR_OUT = 63;

/** Whether a car at `distance` m is drawn as its near model, given whether it was last frame (pure, no allocation). */
export const isNear = (wasNear, distance) => distance <= (wasNear ? NEAR_OUT : NEAR_IN);
