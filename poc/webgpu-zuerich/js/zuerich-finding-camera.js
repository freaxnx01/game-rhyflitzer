// #2661: the patrol's finding shots -- where the camera stands when a finding is photographed. The chase view behind the
// car shows the road; a defect off the road (a tilted pier under a deck, a floating roof, a bridge step) is not in frame,
// so the snapshot the reporter posts must be rendered from a camera aimed at the finding. This module is the pure half: it
// computes that one-frame camera from the finding, the viewpoint and the drawn ground -- no three.js, no DOM, so
// `node --test` loads it; main.js aims the camera with it in the very frame whose canvas is the finding's snapshot.

/** The kinds whose defect lies on the road the car drives (or is the car itself): the chase view already shows them. */
export const CHASE_KINDS = new Set([
  'road', 'terrainOverRoad', 'tunnelRoad', 'lamp',
  'fall', 'sunk', 'sinking', 'stuck', 'roadThroughBuilding',
  'waterOverRail', 'terrainOverRail', 'wallMissing', 'roadCrossfall', 'roadEdge', 'roadBump'
]);

/** Metres the target is lifted over the drawn ground at the finding, per kind (the findings carry no height). */
export const AIM_LIFT = {
  default: 2,
  roof: 8,
  floating: 6,
  houseInWater: 3,
  houseInTube: 3,
  pierTilt: 4,
  bridgeStep: 1.5,
  landmarkFloat: 10
};

/** Metres the eye stands behind the target along the viewpoint's heading, per kind. */
export const AIM_DISTANCE = {
  default: 14,
  roof: 24,
  floating: 20,
  pierTilt: 18,
  landmarkFloat: 30,
  landmarkBuried: 30
};

const EYE_RISE = 0.3;   // of the distance: the eye stands this much higher than the target
const EYE_MIN_OVER_GROUND = 2;   // m: the eye never sinks into the drawn ground

/**
 * The one-frame camera for a finding's snapshot: `{ eye, target }` in world metres, or null to keep the chase view.
 * `finding` is the patrol's `{ kind, id, x, z, ... }` -- a finite `y` (a check that knows its height) wins over the lift.
 * `view` is the viewpoint `Hin` beams the car to (`{ x, z, th }`, zuerich-patrol-checks.js createViewpoints), whose
 * heading th -- the game's convention, forward = (cos th, sin th) (zuerich-carsim.js) -- faces the finding: the eye
 * stands behind the target along it, so the road side is the view side. `groundY` is the drawn ground under the finding
 * (`view.heightAt`); without a finite one (the coarse ground outside the loaded tiles) there is nothing to aim over.
 */
export function findingCamera(finding, view, groundY) {
  if (CHASE_KINDS.has(finding.kind)) return null;
  if (!Number.isFinite(groundY)) return null;
  const distance = AIM_DISTANCE[finding.kind] ?? AIM_DISTANCE.default;
  const target = {
    x: finding.x,
    y: Number.isFinite(finding.y) ? finding.y : groundY + (AIM_LIFT[finding.kind] ?? AIM_LIFT.default),
    z: finding.z
  };
  return {
    eye: {
      x: target.x - Math.cos(view.th) * distance,
      y: Math.max(target.y + EYE_RISE * distance, groundY + EYE_MIN_OVER_GROUND),
      z: target.z - Math.sin(view.th) * distance
    },
    target
  };
}
