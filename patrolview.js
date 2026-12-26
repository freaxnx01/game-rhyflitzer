// patrolview.js -- where the Hochrhein patrol stands to look at a finding. The patrol scans what lies within reach of the
// car, so a finding can be 80 m off; its repro link and its snapshot must be about the finding, not the car. This is the
// pure half: the viewpoint on a drivable road a few metres back from the finding, and the one-frame camera aimed at it
// (the Zürich PoC's zuerich-finding-camera.js, for the game's own kinds). No DOM, no three.js, so node --test loads it.
import { makeGrid, gridAdd, gridQuery } from './world.js';

export const VIEW_DISTANCE = 16;   // m from the finding the viewpoint likes to stand
export const VIEW_REACH = 45;      // m: roads further away give no viewpoint, the viewpoint stands back toward the car
const VIEW_STEP = 2;               // m between the road points a viewpoint is picked from

/** The kinds measured on the world (the car's own events -- fall, sunk, stuck -- and manual shots keep the chase view). */
export const SHOT_KINDS = new Set(['house', 'water', 'deck', 'road', 'roadGap']);

const AIM_LIFT = { house: 2, water: 0.5, deck: 1, road: 0.5, roadGap: 0.5 };   // m the target stands over the ground at the finding
const EYE_OVER_GROUND = 4;   // m the eye stands over the ground at the viewpoint

const MAX_TRIED = 40;   // candidate spots asked `sees` about, best first

/**
 * `(finding, car) => { x, z, th }`: a spot on one of `roads` (`{ pts: [[x, z], ...] }`, the drivable ones) about
 * VIEW_DISTANCE from the finding, facing it with th = atan2(dz, dx). `sees(spot, finding)` (default: always) lets the caller
 * skip spots with a house in the line of sight; when none passes the best spot is used anyway. With no road within
 * VIEW_REACH the spot is VIEW_DISTANCE from the finding on the line toward `car` (any direction when the car is on the finding).
 */
export function createViewpointFinder(roads, sees = () => true) {
  const grid = makeGrid(32);
  const points = [];
  for (const { pts } of roads) {
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / VIEW_STEP));
      for (let k = 0; k < parts; k++) {
        const x = ax + ((bx - ax) * k) / parts, z = az + ((bz - az) * k) / parts;
        gridAdd(grid, x, z, x, z, points.length);
        points.push([x, z]);
      }
    }
  }
  const facing = (x, z, finding) => ({ x, z, th: Math.atan2(finding.z - z, finding.x - x) });
  const candidates = (finding) => {
    const found = [];
    for (const index of gridQuery(grid, finding.x, finding.z, VIEW_REACH)) {
      const distance = Math.hypot(points[index][0] - finding.x, points[index][1] - finding.z);
      if (distance <= VIEW_REACH) found.push({ index, score: Math.abs(distance - VIEW_DISTANCE) });
    }
    return found.sort((a, b) => a.score - b.score || a.index - b.index).slice(0, MAX_TRIED).map(({ index }) => facing(points[index][0], points[index][1], finding));
  };
  return (finding, car) => {
    const spots = candidates(finding);
    if (spots.length) return spots.find((spot) => sees(spot, finding)) ?? spots[0];
    const dx = car.x - finding.x, dz = car.z - finding.z, length = Math.hypot(dx, dz) || 1;
    const [ux, uz] = Math.hypot(dx, dz) > 1e-6 ? [dx / length, dz / length] : [1, 0];
    return facing(finding.x + ux * VIEW_DISTANCE, finding.z + uz * VIEW_DISTANCE, finding);
  };
}

/**
 * The one-frame camera of a finding's snapshot: `{ eye, target, grid }` in world metres, or null to keep the chase view.
 * `view` is the viewpoint (`{ x, z, th }`); `targetGround` / `eyeGround` the drawn ground under the finding and the
 * viewpoint. `grid` asks for the debug ground grid around the finding in that frame.
 */
export function findingShotCamera(finding, view, targetGround, eyeGround) {
  if (!SHOT_KINDS.has(finding.kind)) return null;
  if (!Number.isFinite(targetGround) || !Number.isFinite(eyeGround)) return null;
  const y = Number.isFinite(finding.y) ? finding.y : targetGround + AIM_LIFT[finding.kind];
  return {
    eye: { x: view.x, y: Math.max(eyeGround + EYE_OVER_GROUND, y + 1), z: view.z },
    target: { x: finding.x, y, z: finding.z },
    grid: true
  };
}
