// #1784: how far the sun's shadows reach from the viewer (the shadow camera's `far`: SunLightShadow fits its two cascades to the
// view frustum up to this view depth, and the last cascade fades out over its final tenth). Pure: no three.js, no DOM.

const finite = (value) => (Number.isFinite(value) ? value : 0);

/** Driving (PoC Sisseln): 160 m at ground level, opening up with the car's height to at most 420 m. */
export function driveShadowRange(height) {
  return Math.max(160, Math.min(420, 150 + finite(height) * 1.5));
}

/**
 * Flying: the ground in view lies hundreds of metres away, so a driving range cut the shadows off in the middle of the frame and
 * the edge swept along with the camera; houses ahead grew their shadows as it passed. The range reaches well past the ground in
 * view, opening up with the height over the ground (`agl`), at most 1400 m (the far cascade's texels stay under a metre).
 */
export function flightShadowRange(agl) {
  return Math.min(1400, 700 + Math.max(0, finite(agl)) * 2);
}
