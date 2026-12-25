// #2445: the ground colour map's coordinates and weights, as pure functions (the shader re-encodes the same maths in
// TSL, zuerich-materials.js). The bake's MAP_PX texel centres sit on the tile box edges -- the first centre is the
// box corner, the last one the opposite corner -- so the UV maps the clamped position to the texel centres, not to
// the [0, 1] of the texture. A road belongs to one tile but may run past its box (by up to 202 m): the position then
// clamps to the tile's own edge -- never the far side, which a fract() would show -- and the weight fades the colour
// back to today's procedural one over EDGE_FADE_M metres outside.
import { TILE } from './zuerich-tile-grid.js';

/** The bake's texel count per tile edge (pipeline/ground_photo.py MAP_PX). */
export const MAP_PX = 512;

/** Metres past the tile box over which the aerial colour fades back to today's procedural colour. */
export const EDGE_FADE_M = 4;

/**
 * The tile colour map's UV at world (x, z): `clamp((p - origin) / size, 0, 1)` mapped to the bake's texel centres,
 * `(0.5 + 511 t) / 512`. `origin` is the tile's own box corner ({x, z} = x0, z0); v grows with z, as the bake's rows.
 */
export function tileUv(x, z, origin, size = TILE.size, px = MAP_PX) {
  const t = (p, o) => Math.min(Math.max((p - o) / size, 0), 1);
  return { u: (0.5 + t(x, origin.x) * (px - 1)) / px, v: (0.5 + t(z, origin.z) * (px - 1)) / px };
}

/**
 * The aerial colour's weight at world (x, z): 1 inside the tile's box, fading to 0 over EDGE_FADE_M metres outside
 * (the larger outside distance of the two axes; a corner never weighs more than its far axis).
 */
export function boxWeight(x, z, origin, size = TILE.size, fade = EDGE_FADE_M) {
  const outside = (p, o) => Math.max(o - p, p - (o + size), 0);
  return Math.min(Math.max(1 - Math.max(outside(x, origin.x), outside(z, origin.z)) / fade, 0), 1);
}

/**
 * The coarse ground map's UV at world (x, z) over the whole frame's box: plain `(p - frame origin) / frame size`, no
 * half texel -- the map is cell-averaged, its texels are not tied to world positions the way the tile maps' are.
 */
export function coarseUv(x, z, frame) {
  return { u: (x - frame.x0) / (frame.x1 - frame.x0), v: (z - frame.z0) / (frame.z1 - frame.z0) };
}

/**
 * The coarse ground's aerial weight of a tile's index entry: 1 where the bake has a map for it, 0 without one (the
 * bake leaves such a tile black in the coarse map, which must not recolour the far ground).
 */
export const coarseWeight = (entry) => (entry && entry.gnd ? 1 : 0);

/** The road surface's asphalt pair (createRoadSurfaceMaterial, #1577: dark and a touch warm, r >= b), as sRGB hex. */
export const ASPHALT_DARK = 0x3a3732;
export const ASPHALT_LIGHT = 0x5e5953;

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearChannels = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => srgbToLinear(c / 255));

function asphaltWarmth() {
  const dark = linearChannels(ASPHALT_DARK);
  const light = linearChannels(ASPHALT_LIGHT);
  const [r, g, b] = dark.map((c, k) => (c + light[k]) / 2);
  return { g: g / r, b: b / r };
}

/**
 * The asphalt pair's warmth in linear colour: its mean's green and blue as shares of its red (about 0.90 and 0.77).
 * The shader gets the same numbers (zuerich-materials.js).
 */
export const ROAD_WARMTH = asphaltWarmth();

/**
 * #2445: the aerial road colour, never bluer than the asphalt it replaces -- green and blue capped at ROAD_WARMTH's
 * shares of red (linear colour). The photo's roads are near-neutral grey (and blue-cast in the photo's own shadows);
 * under the blue sky fill of a canyon's shade such a grey reads blue, which the warm asphalt pair was tuned against
 * (#1577). Red and any warmer texel stay as they are, so the photo's brightness and its warm surfaces survive.
 */
export function warmRoadColour({ r, g, b }, warmth = ROAD_WARMTH) {
  return { r, g: Math.min(g, r * warmth.g), b: Math.min(b, r * warmth.b) };
}
