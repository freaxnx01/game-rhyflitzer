// #1661 part 2: the baked roof mesh a building carries in its tile as `rm` -- nodes in decimetres from ring[0], triangles
// over the ring vertices and those nodes, and the tops of the walls that rise to it (the gables). Part 3 bakes the key; a
// building without it is drawn as before. Pure: no three.js, no DOM (zuerich-buildings.js builds the geometry from here).
const DECIMETRE = 0.1;

/** Whether `building` carries a baked roof mesh: `rm.n` and `rm.t` are arrays and `rm.t` is not empty. */
export const hasRoofMesh = (building) => Array.isArray(building?.rm?.n) && Array.isArray(building?.rm?.t) && building.rm.t.length > 0;

/** One mesh index: a ring vertex at the eaves (index < ring.length), else a node in decimetres from ring[0] above them. */
function pointAt(building, eaves, index) {
  const { ring } = building;
  if (!Number.isInteger(index) || index < 0 || index >= ring.length + building.rm.n.length / 3) {
    throw new RangeError(`roof mesh index ${index} out of range (building ${building.id})`);
  }
  if (index < ring.length) return [ring[index][0], eaves, ring[index][1]];
  const at = (index - ring.length) * 3;
  return [ring[0][0] + building.rm.n[at] * DECIMETRE, eaves + building.rm.n[at + 2] * DECIMETRE, ring[0][1] + building.rm.n[at + 1] * DECIMETRE];
}

/** The mesh's triangles as positions (x y z per vertex, nine numbers per triangle), each wound so its normal points up. */
export function roofMeshPositions(building, eaves) {
  const triangles = building.rm.t;
  const positions = new Float32Array(triangles.length * 3);
  for (let k = 0; k < triangles.length; k += 3) {
    const a = pointAt(building, eaves, triangles[k]);
    const b = pointAt(building, eaves, triangles[k + 1]);
    const c = pointAt(building, eaves, triangles[k + 2]);
    // the winding says nothing about the facing (the bake may store either): a triangle faces up when this is positive
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0;
    positions.set(up ? [...a, ...b, ...c] : [...a, ...c, ...b], k * 3);
  }
  return positions;
}

/**
 * The tops of the walls of a meshed roof: `(from, to) => [{ x, z, y }, ...] | null` -- the top of the wall between two
 * neighbouring ring points, in the direction asked (`rm.w` stores it along the stored ring), or null for a level wall.
 * The page's own ring may be the stored one reversed, so an edge is looked up by its end points in both directions.
 */
export function roofMeshWallTop(building, eaves) {
  const { ring } = building;
  const topAt = (index) => {
    const [x, y, z] = pointAt(building, eaves, index);
    return { x, z, y };
  };
  const tops = new Map();
  for (const wall of building.rm.w ?? []) {
    const [edge, ...indices] = wall;
    const a = ring[edge];
    const b = ring[(edge + 1) % ring.length];
    tops.set(`${a[0]},${a[1]}|${b[0]},${b[1]}`, indices.map(topAt));
  }
  return (from, to) => {
    const forward = tops.get(`${from[0]},${from[1]}|${to[0]},${to[1]}`);
    if (forward) return forward;
    const backward = tops.get(`${to[0]},${to[1]}|${from[0]},${from[1]}`);
    return backward ? [...backward].reverse() : null;
  };
}
