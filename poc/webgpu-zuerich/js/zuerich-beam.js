// #1531: beaming the car to a double-clicked map point. Pure: no three.js, no DOM, so node --test can load it.

export const SNAP_M = 40;   // a click this close to a drivable road lands on the road
export const ROAD_REACH = 200;   // m: the roads a beam or a reset looks among (the heading of an off-road beam comes from them)
const UNDRIVABLE = new Set(['footway', 'steps', 'path', 'cycleway']);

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
 * `view` is the WorldView (zuerich-worldview.js); the roads within ROAD_REACH count.
 */
export function beamTarget({ x, z }, view) {
  const road = nearestRoadPoint(x, z, view.roadsNear(x, z, ROAD_REACH));
  if (road && road.distance <= SNAP_M) return { x: road.x, z: road.z, th: road.th, name: road.name };
  const blocked = view.buildingsNear(x, z, 0).length > 0 || view.waterRingsNear(x, z, 0).length > 0;
  return blocked ? null : { x, z, th: road ? road.th : 0, name: null };
}

/**
 * #1547: where R puts the car: on the nearest drivable road point, heading along the road in the direction nearer the car's
 * own heading `th`. Without a drivable road the pose stays as it is. Callers pass `view.roadsNear(x, z, ROAD_REACH)`.
 */
export function resetPose({ x, z, th }, roads) {
  const road = nearestRoadPoint(x, z, roads);
  if (!road) return { x, z, th };
  const ahead = Math.cos(road.th - th) >= 0;
  return { x: road.x, z: road.z, th: ahead ? road.th : road.th + Math.PI };
}
