// #1493: the input sound.js wants each frame, from the PoC car. The shape and the accel smoothing are game.js's
// engineInput (game.js:4693): accel is the smoothed rate of change of the speed in m/s^2, rate 5 / s.
// Neutral here because the PoC has no such state: air, fly, dead, off (always false) and climb (0).
// Pure: no three.js, no DOM.

/** Returns a function (car, dt) -> engine input; it keeps the smoothed acceleration between calls. */
export function createEngineInput() {
  let lastSpeed = 0;
  let accel = 0;
  return ({ speed, gas, nitro }, dt) => {
    const v = Math.abs(speed);
    accel += ((dt > 0 ? (v - lastSpeed) / dt : 0) - accel) * Math.min(1, dt * 5);
    lastSpeed = v;
    return { kmh: v * 3.6, gas, nitro, air: false, fly: false, dead: false, off: false, accel, climb: 0 };
  };
}
