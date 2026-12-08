// #1531: beaming the car to a double-clicked map point. Pure: no three.js, no DOM, so node --test can load it.

export const SNAP_M = 40;   // a click this close to a drivable road lands on the road
const UNDRIVABLE = new Set(['footway', 'steps', 'path', 'cycleway']);

function insideRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** The nearest point on a drivable road: { x, z, th, name, distance } or null. */
export function nearestRoadPoint(x, z, roads) {
  let best = null;
  for (const road of roads) {
    if (UNDRIVABLE.has(road.cls)) continue;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, az] = road.pts[i - 1];
      const dx = road.pts[i][0] - ax;
      const dz = road.pts[i][1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const px = ax + dx * t;
      const pz = az + dz * t;
      const distance = Math.hypot(x - px, z - pz);
      if (!best || distance < best.distance) best = { x: px, z: pz, th: Math.atan2(dz, dx), name: road.n || null, distance };
    }
  }
  return best;
}

/**
 * Where a click at world (x, z) puts the car: the nearest drivable road point within SNAP_M, heading along that road,
 * else the clicked point itself -- unless that lies inside a building or in water, then null (no beam).
 * `world` is { roads, buildings, water } of the slice.
 */
export function beamTarget({ x, z }, { roads, buildings, water }) {
  const road = nearestRoadPoint(x, z, roads);
  if (road && road.distance <= SNAP_M) return { x: road.x, z: road.z, th: road.th, name: road.name };
  const blocked = buildings.some((b) => insideRing(x, z, b.ring)) || water.some((w) => w.rings.some((r) => insideRing(x, z, r)));
  return blocked ? null : { x, z, th: road ? road.th : 0, name: null };
}

/**
 * #1547: where R puts the car: on the nearest drivable road point, heading along the road in the direction nearer the car's
 * own heading `th`. Without a drivable road the pose stays as it is.
 */
export function resetPose({ x, z, th }, roads) {
  const road = nearestRoadPoint(x, z, roads);
  if (!road) return { x, z, th };
  const ahead = Math.cos(road.th - th) >= 0;
  return { x: road.x, z: road.z, th: ahead ? road.th : road.th + Math.PI };
}
