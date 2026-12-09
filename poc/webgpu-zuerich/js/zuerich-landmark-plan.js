// PoC Zürich: the landmark models (swissBUILDINGS3D 3.0, assets/landmarks/) -- which OSM buildings they stand in for, how each
// one is coloured, and what every face of a model is (wall, roof or spire). Pure: no three.js, no DOM, so node --test can load it.

const SANDSTONE = 0xb0957a;   // dressed stone: redder and darker than the plaster of the houses (zuerich-facades.js); a paler one turns to concrete at noon
const TILE = 0x7a4c38;        // old clay tiles, darker than the red of the houses' roofs
const COPPER = 0x5e9683;      // weathered copper

/**
 * Per landmark: the stone of its walls, its roof, and `spire` for the roof faces that start at `spireFrom` (world y) or higher:
 * the helmet of a church tower, a dome. Colours are sRGB hex.
 */
export const LANDMARK_LOOK = {
  hauptbahnhof: { wall: 0xad8e6f, roof: 0x555b60 },                                       // sandstone; zinc and glass over the halls
  landesmuseum: { wall: 0x94836f, roof: 0x664638 },                                       // grey stone, dark tiles
  grossmuenster: { wall: 0xa89076, roof: TILE, spire: 0x7f857c, spireFrom: 55 },          // the two tower tops are stone and lead
  fraumuenster: { wall: 0x9a8a78, roof: TILE, spire: COPPER, spireFrom: 40 },
  'st-peter': { wall: 0xc4b199, roof: TILE, spire: 0x7d6a5a, spireFrom: 48 },             // plastered nave, a shingled helmet
  'eth-hauptgebaeude': { wall: SANDSTONE, roof: 0x575d62, spire: 0x7d8b84, spireFrom: 84 },
  'sternwarte-urania': { wall: 0xa18a72, roof: 0x555b60, spire: COPPER, spireFrom: 48 }
};
export const DEFAULT_LOOK = { wall: SANDSTONE, roof: TILE };

export const FACE = { wall: 0, roof: 1, spire: 2 };
// A face counts as roof when its normal points up by more than this: the helmet of the Fraumünster rises at 82 degrees
// (normal.y 0.13), and a wall is vertical to within the model's 1 cm grid.
const ROOF_NORMAL_Y = 0.04;

/** landmark id -> the buildings of `buildings` it replaces (`replaces` is assets/landmarks/replaces.json), and the rest in `kept`. */
export function splitReplaced(buildings, replaces = {}) {
  const landmarkOf = new Map(Object.entries(replaces).flatMap(([id, buildingIds]) => buildingIds.map((buildingId) => [buildingId, id])));
  const replaced = new Map(Object.keys(replaces).map((id) => [id, []]));
  const kept = [];
  for (const building of buildings) {
    const id = landmarkOf.get(building.id);
    if (id === undefined) kept.push(building);
    else replaced.get(id).push(building);
  }
  return { kept, replaced };
}

/**
 * What each triangle of a model is. `positions` holds three vertices of (x, y, z) per triangle, unindexed. Returns per vertex
 * `kind` (FACE), `normal` (the triangle's own: the models have hard edges) and `along` (metres along the wall, for the stone courses).
 */
export function classifyFaces(positions, look = DEFAULT_LOOK) {
  const count = positions.length / 3;
  const kind = new Float32Array(count);
  const along = new Float32Array(count);
  const normal = new Float32Array(positions.length);
  for (let v = 0; v < count; v += 3) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.subarray(v * 3, v * 3 + 9);
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    const flat = Math.hypot(nx, nz) || 1;
    const faceKind = ny <= ROOF_NORMAL_Y ? FACE.wall : look.spire !== undefined && Math.min(ay, by, cy) >= look.spireFrom ? FACE.spire : FACE.roof;
    for (let k = 0; k < 3; k++) {
      kind[v + k] = faceKind;
      normal.set([nx, ny, nz], (v + k) * 3);
      along[v + k] = (positions[(v + k) * 3] * nz - positions[(v + k) * 3 + 2] * nx) / flat;
    }
  }
  return { kind, along, normal };
}

/** { min, max } of unindexed positions, each [x, y, z]. */
export function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i]);
    max[i % 3] = Math.max(max[i % 3], positions[i]);
  }
  return { min, max };
}
