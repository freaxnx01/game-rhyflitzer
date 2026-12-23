// #649 / #652: swissBUILDINGS3D landmarks (assets/landmarks, exported by .claude/skills/ch-landmarks) placed in the world.
// Pure: no three.js, no DOM. Landmark frame x = E - e, y = H - h, z = -(N - n) (landmarks.yaml origin); world frame
// x = E - E0, z = -(N - N0) (world origin) and y = H - base (terrain .mmh header).

// which OSM building each landmark replaces, and where; the export's index.json knows nothing of OSM
export const REPLACES = {
  'fridolinskapelle-sisseln': { osm: 171822707, region: 'hochrhein' },   // building=chapel, Schulhausstrasse 6.1, Sisseln
  'kirche-bruder-klaus-stein': { osm: 407386050, region: 'hochrhein' },  // #715: Kath. Kirche Hl. Bruder Klaus, Schulstrasse 5, Stein
  // #715: Reformierte Kirche, Gartenstrasse 9, Stein (w88836292): not in the world file (#716), so no box to replace; rect = its
  // collider, the OSM footprint through pipeline world_buildings.roof() (world frame [cx, cz, w, d, rot])
  'reformierte-kirche-stein': { osm: null, region: 'hochrhein', rect: [-1177.97, 795.86, 34.75, 26.71, -2.7343] },
  // #2508: the Sisseln school quarter; one landmark may replace several OSM ways (osm = the main one, also = the rest)
  'gemeindehaus-sisseln': { osm: 171822808, region: 'hochrhein' },
  'schulhaus-sisseln': { osm: 171822721, also: [199616274], region: 'hochrhein' },   // swisstopo's building includes the wing OSM maps apart
  'neues-schulhaus-sisseln': { osm: 282842878, region: 'hochrhein' },
  'turnhalle-sisseln': { osm: 171822870, region: 'hochrhein' },
  'kindergarten-sisseln': { osm: 282842923, region: 'hochrhein' },
};

export function landmarkOffset(lm, world, base) {
  return { x: lm.e - world.E, y: lm.h - base, z: -(lm.n - world.N) };
}

// #2558: a landmark's facade style (landmarkfacade.js) with its door moved from LV95 [E, N] into the landmark frame [x, z]
function facadeIn(origin, facade) {
  const [e, n] = facade.door.at;
  return { ...facade, door: { ...facade.door, at: [e - origin.e, -(n - origin.n)] } };
}

export function chLandmarksFor(index, regionId, world, base) {
  if (!index || !index.origin || !index.landmarks || !world || base == null) return [];
  const offset = landmarkOffset(index.origin, world, base);
  return Object.entries(index.landmarks).flatMap(([id, lm]) => {
    const r = REPLACES[id];
    if (!r || r.region !== regionId) return [];
    return [{ id, file: lm.file, offset, top: lm.bounds.max[1] + offset.y, osm: r.osm, ...(r.also ? { also: r.also } : {}), ...(r.rect ? { rect: r.rect } : {}), ...(lm.wall ? { wall: lm.wall } : {}), ...(lm.roof ? { roof: lm.roof } : {}), ...(lm.facade ? { facade: facadeIn(index.origin, lm.facade) } : {}) }];
  });
}

// #2508: every OSM way id a placement replaces: the main one plus the extras (a landmark without an OSM box has none)
export function replacedOsmIds(c) { return [c.osm, ...(c.also || [])].filter(id => id != null); }

// #2508: the wall and roof colours a model is painted in: the index entry's own '#rrggbb' when set, else the defaults
export const LANDMARK_DEFAULT_COLORS = { wall: '#ece6da', roof: '#5d4a40' };
export function landmarkColors(entry) {
  const ok = v => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
  return { wall: ok(entry && entry.wall) ? entry.wall : LANDMARK_DEFAULT_COLORS.wall, roof: ok(entry && entry.roof) ? entry.roof : LANDMARK_DEFAULT_COLORS.roof };
}

// a face whose normal points up more than ~20 degrees from vertical walls is roof
export function roofOrWall(ny) { return ny > 0.35 ? 'roof' : 'wall'; }

// #823: a building a landmark replaces gets no house-number plate: the plate goes on the OSM ring (addrLabels), and the
// model's walls do not follow it (the chapel's plate stood 4.4 m in front of the nave)
export function plateBuildings(buildings, replaced) {
  if (!replaced) return buildings;
  return buildings.filter(b => !replaced.has(b.id));
}
