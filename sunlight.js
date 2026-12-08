// #1435: the Original sun-shadow light mix -- pure math, no three.js. A shadow only removes the sun's share of
// the light, so a stronger sun and a dimmer hemisphere (hemi 0.76, sunI 1.0) make the shadow visible where the
// old mix (0.95 / 0.75) hid it, while flat-ground brightness stays the same: 0.95 + 0.75*cosUp = 1.5071 today,
// 0.76 + 1.0*cosUp = 1.5028 after, cosUp = 0.7428 from the sun offset (-300, 400, -200) of camTail (game.js).
// Spec: docs/superpowers/specs/2026-12-08-original-sun-shadows-design.md.
export const SUN_OFFSET = Object.freeze([-300, 400, -200]);
export const ORIGINAL_LIGHT = Object.freeze({ hemi: 0.76, sunI: 1.0, shadowRadius: 3, carShadow: 0.3, stripOpacity: 0.6 });

// the sun's cosine to the up vector: y / length of the offset, the share of the sun's light a flat ground sees.
export function sunCosUp(offset = SUN_OFFSET) {
  const [x, y, z] = offset;
  return y / Math.hypot(x, y, z);
}

// the light on flat ground: the hemisphere's share plus the sun's, weighted by its elevation.
export function upIrradiance(hemi, sunI) {
  return hemi + sunI * sunCosUp();
}

// the share of flat-ground light a shadow removes there: the sun's part over the whole.
export function shadowShare(hemi, sunI) {
  return sunI * sunCosUp() / upIrradiance(hemi, sunI);
}
