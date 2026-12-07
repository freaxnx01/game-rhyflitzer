// #347: the car body's pitch from two ground samples, reach m ahead of and behind its centre -- pure, no three.js, no DOM.
// A sample further than step from the ground under the car is a deck edge, a quay or a kerb (the same 1 m as the landing code's
// lift > 1 in game.js), not the slope the car stands on: it is left out, and the slope runs one-sided from the centre to the
// other sample, or is level if both are out. Without this a car against the Holzbruecke wall sampled the riverbed 6 m below the
// deck and tipped 46 deg nose-down towards the river.
export const BODY_PITCH = { reach: 2, step: 1 };

const onSurface = (centre, h) => Math.abs(h - centre) <= BODY_PITCH.step;

// rise per metre along the heading, positive = nose up
export function bodySlope(centre, fore, aft, reach) {
  const ahead = onSurface(centre, fore), behind = onSurface(centre, aft);
  if (ahead && behind) return (fore - aft) / (2 * reach);
  if (behind) return (centre - aft) / reach;
  if (ahead) return (fore - centre) / reach;
  return 0;
}
