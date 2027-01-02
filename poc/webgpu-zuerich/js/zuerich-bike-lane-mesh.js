// PoC Zürich (#2378): the Velostreifen lines of one tile -- the yellow dashed lane line along the road side, laid on the
// road surface as the roads stage drew it: #1902's ribbon laying (addBarOnRibbon, cut to the ribbon triangles a street
// reaches), so the dashes lie 0.04 m over the drawn road everywhere, never past its edge, never on an overhead bridge
// deck. One `bike-lane` group per tile on the shared crossing material -- whatever the yellow tuning does to the zebras
// applies to the lanes too. three.js is not installed in node: the node tests inject fakes through `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { bikeLaneDashes } from './zuerich-bike-lane-marks.js';
import { ribbonCellSteps, addBarOnRibbon, CELL, ROAD_LIFT, MARK_LIFT } from './zuerich-crossing-mesh.js';
import { emptySurface, surfaceGeometrySteps } from './zuerich-surface.js';
import { startStep, spend, spendPair } from './zuerich-step-work.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

const DASH_VERTICES = 4;

// m: a zebra crossing replaces the line within this reach of its centre -- no dash is painted over the bars' approach.
// The markings stage also grows the tile's box by it to pick the crossings a tile's dashes can reach (inBox).
export const CROSSING_CLEAR = 3;

// A quad's centre on the road: the midpoint of its diagonal.
const centreOf = (quad) => [(quad[0][0] + quad[2][0]) / 2, (quad[0][1] + quad[2][1]) / 2];

// The grid cells the dashes' boxes reach -- all the triangles a dash can be cut to.
function dashCells(dashes) {
  const cells = new Set();
  for (const quad of dashes) {
    const xs = quad.map(([x]) => x);
    const zs = quad.map(([, z]) => z);
    for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++) {
      for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++) cells.add(`${i},${j}`);
    }
  }
  return cells;
}

// Without a ribbon (a tile built without its roads stage): one dash as one quad (two triangles), its four corners on the
// ground plus the ribbon's lift and the mark lift, wound as bikeLaneDashes winds them: facing up. Returns the vertices added.
function addDash(out, corners, roadAt) {
  const base = out.positions.length / 3;
  for (const [x, z] of corners) out.positions.push(x, roadAt(x, z) + MARK_LIFT, z);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  return DASH_VERTICES;
}

/**
 * The Velostreifen lines of one tile as a Group named `bike-lane`: one `bike-lane-lines` mesh on the shared yellow
 * crossing material, 0.04 m over the road surface as drawn (#1902's laying, shared): `roads` the tile's roads (the ones
 * with `mark` = cycle-left | cycle-right | cycle carry the line, none on a bridge or a road too narrow or too short),
 * `crossings` the zebra centres near the tile (`[[x, z, deg, width], ...]`, data/crossings.json CRX1 -- the markings
 * stage passes the index's inBox of the tile's box grown by CROSSING_CLEAR) -- a dash whose middle lies within 3 m of
 * one is left out, the crossing replaces the line. `ribbon` the roads stage's plain surface
 * ({ positions, indices }); without one each dash is one quad on `groundAt`, the ground the roads stage hands its
 * ribbon, plus the ribbon's lift. `cell` stamps the geometry for the tile fade. Null where no dash is left. A generator
 * that yields between bounded steps (a road's lane line, every dash's crossing check, every dash laid) and returns
 * the group.
 */
export function* bikeLaneTileSteps(roads, crossings = [], groundAt, materials, cell, lib = threeLib, ribbon = null) {
  startStep();
  const perRoad = [];
  for (const road of roads || []) {
    const drawn = bikeLaneDashes(road);
    if (drawn.length === 0) continue;
    if (spend('point', (road.pts ?? []).length)) yield;   // the lane line: the road's points offset along their normals
    const dashes = [];
    for (const quad of drawn) {
      const [mx, mz] = centreOf(quad);
      let clear = true;
      let tests = 0;
      for (const [x, z] of crossings || []) {
        tests += 1;
        if (Math.hypot(x - mx, z - mz) < CROSSING_CLEAR) { clear = false; break; }
      }
      if (clear) dashes.push(quad);
      if (spend('segment', tests)) yield;   // one distance test per crossing the dash asked
    }
    if (dashes.length > 0) perRoad.push(dashes);
  }
  if (perRoad.length === 0) return null;
  const cells = ribbon ? yield* ribbonCellSteps(ribbon, dashCells(perRoad.flat())) : null;
  const surface = emptySurface();
  const onGround = (x, z) => groundAt(x, z) + ROAD_LIFT;
  for (const dashes of perRoad) {
    for (const quad of dashes) {
      const [mx, mz] = centreOf(quad);
      const street = onGround(mx, mz);
      const added = ribbon
        ? addBarOnRibbon(surface, quad, ribbon, cells, street, onGround)
        : addDash(surface, quad, onGround);
      if (spendPair('vertex', added, 'bar', 1)) yield;
    }
  }
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib);
  if (!geometry) return null;   // every dash was clipped away
  const group = new lib.THREE.Group();
  group.name = 'bike-lane';
  const mesh = new lib.THREE.Mesh(geometry, materials.get('crossing', 'detail', () => city.createCrossingMaterial()));
  mesh.name = 'bike-lane-lines';
  mesh.receiveShadow = true;
  mesh.castShadow = false;   // flat markings take the shadows, they do not cast any
  group.add(mesh);
  return group;
}