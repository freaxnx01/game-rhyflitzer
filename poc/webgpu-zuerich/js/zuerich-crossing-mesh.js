// PoC Zürich (#1902): the zebra crossings of one tile -- yellow stripes (the Swiss Fussgängerstreifen) on the road
// surface as the roads stage drew it, one `crossings` group per tile on the shared crossing material.
// The geometry is plain positions/indices; three.js is not installed in node: the node tests inject fakes through
// `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { crossingStripes, STRIPE } from './zuerich-crossing-marks.js';
import { bridgeAccepts } from '../../../world.js';
import { emptySurface, surfaceGeometrySteps } from './zuerich-surface.js';
import { startStep, spend } from './zuerich-step-work.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

const ROAD_LIFT = 0.06;   // ROAD_LIFT in zuerich-roads.js: how high the ribbon lies over its ground

/** How high the stripes lie over the ribbon, so no z-fighting shows where they meet it. */
export const MARK_LIFT = 0.04;

const STRIPE_VERTICES = 4;
const CELL = 4;            // m: the grid the ribbon triangles under the crossings are sorted into
const TRIANGLE_BATCH = 256;

// One stripe as one quad (two triangles), its four corners at the road surface they sample plus the mark lift, wound as
// crossingStripes winds them: facing up.
function addStripe(out, corners, roadAt) {
  const base = out.positions.length / 3;
  for (const [x, z] of corners) out.positions.push(x, roadAt(x, z) + MARK_LIFT, z);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

const cellKey = (i, j) => `${i},${j}`;

// The grid cells the crossings' stripes can reach: the centre and as far as half the width or half a stripe's length.
function crossingCells(crossings) {
  const cells = new Set();
  for (const [x, z, , width] of crossings) {
    const reach = Math.max(width / 2, STRIPE.length / 2) + 1;
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) cells.add(cellKey(i, j));
    }
  }
  return cells;
}

// The ribbon's triangles (their first index) sorted into the cells the crossings reach; the rest of the tile is left out.
function* ribbonCellSteps(ribbon, crossings) {
  const wanted = crossingCells(crossings);
  const cells = new Map();
  const { positions: p, indices } = ribbon;
  for (let t = 0; t < indices.length; t += 3) {
    const xs = [p[indices[t] * 3], p[indices[t + 1] * 3], p[indices[t + 2] * 3]];
    const zs = [p[indices[t] * 3 + 2], p[indices[t + 1] * 3 + 2], p[indices[t + 2] * 3 + 2]];
    for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++) {
      for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++) {
        const key = cellKey(i, j);
        if (!wanted.has(key)) continue;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(t);
      }
    }
    if ((t / 3) % TRIANGLE_BATCH === TRIANGLE_BATCH - 1 && spend('clipTest', TRIANGLE_BATCH)) yield;
  }
  return cells;
}

// The height of triangle t at (x, z), or null where (x, z) lies outside it.
function triangleHeight(ribbon, t, x, z) {
  const { positions: p, indices } = ribbon;
  const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
  const d = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]);
  if (Math.abs(d) < 1e-12) return null;
  const l1 = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / d;
  const l2 = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / d;
  const l3 = 1 - l1 - l2;
  if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) return null;
  return l1 * p[a + 1] + l2 * p[b + 1] + l3 * p[c + 1];
}

/**
 * The top of the drawn ribbon at (x, z) among the triangles a street at height `street` reaches (bridgeAccepts, as the car
 * climbs onto a deck): a deck running over the bank counts, a bridge overhead does not. Null where no such triangle lies.
 */
function ribbonTopAt(ribbon, cells, x, z, street) {
  let top = null;
  for (const t of cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
    const y = triangleHeight(ribbon, t, x, z);
    if (y !== null && bridgeAccepts(y, street) && (top === null || y > top)) top = y;
  }
  return top;
}

// Where a crossing's stripes lie: on the drawn ribbon a street at the crossing reaches (the ribbon over a dip is a chord above
// the ground, a deck piece runs over its bank), else on the ground plus the ribbon's own lift.
function roadSurfaceFor([x, z], groundAt, ribbon, cells) {
  const onGround = (px, pz) => groundAt(px, pz) + ROAD_LIFT;
  if (!ribbon) return onGround;
  const street = onGround(x, z);
  return (px, pz) => ribbonTopAt(ribbon, cells, px, pz, street) ?? onGround(px, pz);
}

/**
 * The zebra crossings of one tile as a Group named `crossings`: one `crossing-stripes` mesh (one quad per stripe,
 * heights sampled per corner) on the shared yellow crossing material, 0.04 m over the road surface as drawn: `ribbon`
 * is the roads stage's plain surface ({ positions, indices }), and a corner lies on its highest triangle a street at the
 * crossing reaches -- over a dip the ribbon is a chord above the ground, at a bridgehead the deck runs over the bank.
 * Where no ribbon lies (or without one) the corner lies on `groundAt`, the ground the roads stage hands its ribbon
 * (#1989: a street cutting's floor; #1940: a portal's apron), plus the ribbon's lift. `cell` stamps the geometry for
 * the tile fade. Null where no crossing centre lies in the box. A generator that yields between bounded steps and
 * returns the group.
 */
export function* crossingTileSteps(index, box, groundAt, materials, cell, lib = threeLib, ribbon = null) {
  startStep();
  const crossings = index.inBox(box);
  if (crossings.length === 0) return null;
  const cells = ribbon ? yield* ribbonCellSteps(ribbon, crossings) : null;
  const surface = emptySurface();
  for (const crossing of crossings) {
    const [x, z, deg, width] = crossing;
    const roadAt = roadSurfaceFor(crossing, groundAt, ribbon, cells);
    for (const corners of crossingStripes({ x, z, deg, width })) {
      addStripe(surface, corners, roadAt);
      if (spend('vertex', STRIPE_VERTICES)) yield;
    }
  }
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib);
  if (!geometry) return null;   // a crossing too narrow for a single stripe
  const group = new lib.THREE.Group();
  group.name = 'crossings';
  const mesh = new lib.THREE.Mesh(geometry, materials.get('crossing', 'detail', () => city.createCrossingMaterial()));
  mesh.name = 'crossing-stripes';
  mesh.receiveShadow = true;
  mesh.castShadow = false;   // flat markings take the shadows, they do not cast any
  group.add(mesh);
  return group;
}
