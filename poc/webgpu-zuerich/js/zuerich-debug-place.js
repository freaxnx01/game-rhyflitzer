// #1783: what the debug window says about the place: the street, Kreis and Quartier at the car (or the flying camera), the PLZ (the
// PoC's data has none: said so, not guessed), the area of the drawn frame, and the landmarks near enough to be labelled.
// Pure: no three.js, no DOM, so node --test can load it.
import { districtsOfPoints, districtLabel } from './zuerich-districts.js';

export const STREET_REACH = 40;      // m: a road further from the car than this is not "the street" it is on
export const LANDMARK_RANGE = 500;   // m: landmarks within this get a label
export const LANDMARK_LABELS = 6;    // the nearest this many

function segmentGap(x, z, [ax, az], [bx, bz]) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

/** The nearest named road to (x, z) within `reach` metres of its centre line: { name, gap }, or null. `roads` are the tiles' roads (n, pts). */
export function streetAt(roads, x, z, reach = STREET_REACH) {
  let best = null;
  for (const road of roads) {
    if (!road.n || !Array.isArray(road.pts)) continue;
    for (let i = 1; i < road.pts.length; i++) {
      const gap = segmentGap(x, z, road.pts[i - 1], road.pts[i]);
      if (gap <= reach && (!best || gap < best.gap)) best = { name: road.n, gap };
    }
  }
  return best;
}

/**
 * The lines for the place: street, Kreis and Quartier, PLZ. `districts` is the prepared directory of jump.json (null while it loads).
 * The PLZ line stays: the PoC's data (tiles, jump.json, districts, GWR rows) carries no postcode.
 */
export function placeLines({ street, x, z, districts }) {
  const found = districts ? districtLabel(districtsOfPoints([[x, z]], districts)) : null;
  const kreis = districts === null || districts === undefined ? 'Kreis: lädt …' : found || 'Kreis: ausserhalb';
  return [`Strasse: ${street ? street.name : '-'}`, kreis, 'PLZ: nicht in den Daten'];
}

/** The drawn frame's area: `Fläche 8.5 × 6.5 km = 55.25 km²`. */
export function frameAreaLine(box) {
  const width = (box.x1 - box.x0) / 1000;
  const height = (box.z1 - box.z0) / 1000;
  return `Fläche ${width.toFixed(1)} × ${height.toFixed(1)} km = ${(width * height).toFixed(2)} km²`;
}

/** The landmarks within `range` metres of (x, z), nearest first, at most `limit`: { name, x, y, z, distance }. */
export function nearbyLandmarks(landmarks, x, z, range = LANDMARK_RANGE, limit = LANDMARK_LABELS) {
  return landmarks
    .map((landmark) => ({ ...landmark, distance: Math.hypot(landmark.x - x, landmark.z - z) }))
    .filter((landmark) => landmark.distance <= range)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
}

/**
 * Where each model landmark of assets/landmarks/index.json gets its label: over the middle of its bounds, `rise` metres above the top.
 * `yOffset` lifts the model's own heights onto the frame's ground (the same offset the models are placed with).
 */
export function landmarkAnchors(index, yOffset, rise = 3) {
  return Object.values(index?.landmarks ?? {}).map(({ name, bounds }) => ({
    name, x: (bounds.min[0] + bounds.max[0]) / 2, y: bounds.max[1] + yOffset + rise, z: (bounds.min[2] + bounds.max[2]) / 2
  }));
}
