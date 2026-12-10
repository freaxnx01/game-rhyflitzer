// #1485: where the Zürich PoC puts the car -- the middle of a named street. Pure: no three.js, no DOM.
// th is in the game's convention: forward = (cos th, sin th) on the (x, z) plane.

function pieceLength(pts) {
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return length;
}

// The point half way along the piece by length, and the direction of the segment it falls on.
function midpointOf(pts) {
  const half = pieceLength(pts) / 2;
  let walked = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    const dz = pts[i][1] - pts[i - 1][1];
    const segment = Math.hypot(dx, dz);
    if (segment > 0 && walked + segment >= half) {
      const t = (half - walked) / segment;
      return { x: pts[i - 1][0] + dx * t, z: pts[i - 1][1] + dz * t, th: Math.atan2(dz, dx) };
    }
    walked += segment;
  }
  return null;
}

export function startPose(roads, street = 'Limmatquai') {
  const pieces = roads.filter((road) => road.n === street && road.pts.length >= 2);
  const longest = pieces.reduce((best, road) => (!best || pieceLength(road.pts) > pieceLength(best.pts) ? road : best), null);
  const mid = longest && midpointOf(longest.pts);
  if (mid) return mid;
  const first = roads[0]?.pts?.[0];
  return first ? { x: first[0], z: first[1], th: 0 } : { x: 0, z: 0, th: 0 };
}

/** #1551: a spot's pose from the tile index (index.json `spots`, street -> { x, z, th }), or null for a street it does not list. */
export function spotPose(spots, street) {
  const pose = spots?.[street];
  return pose ? { x: pose.x, z: pose.z, th: pose.th } : null;
}
