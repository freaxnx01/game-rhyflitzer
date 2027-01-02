// PoC Zürich (#1902): the zebra crossings of one tile -- yellow stripes (the Swiss Fussgängerstreifen) on the road
// surface as the roads stage drew it, one `crossings` group per tile on the shared crossing material.
// The geometry is plain positions/indices; three.js is not installed in node: the node tests inject fakes through
// `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { crossingStripes, STRIPE } from './zuerich-crossing-marks.js';
import { bridgeAccepts } from '../../../world.js';
import { emptySurface, surfaceGeometrySteps } from './zuerich-surface.js';
import { startStep, spend, spendPair } from './zuerich-step-work.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

export const ROAD_LIFT = 0.06;   // ROAD_LIFT in zuerich-roads.js: how high the ribbon lies over its ground

/** How high the stripes lie over the ribbon, so no z-fighting shows where they meet it. Also the bike-lane lines' (#2378). */
export const MARK_LIFT = 0.04;

const STRIPE_VERTICES = 4;
/** m: the grid the ribbon triangles under the markings are sorted into (#2378: shared with the bike-lane lines). */
export const CELL = 4;
const TRIANGLE_BATCH = 256;

// Without a ribbon (a tile built without its roads stage): one stripe as one quad (two triangles), its four corners on the
// ground plus the ribbon's lift and the mark lift, wound as crossingStripes winds them: facing up. Returns the vertices added.
function addStripe(out, corners, roadAt) {
  const base = out.positions.length / 3;
  for (const [x, z] of corners) out.positions.push(x, roadAt(x, z) + MARK_LIFT, z);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  return STRIPE_VERTICES;
}

const CELL_SPAN = 1e6;   // a cell (i, j) as one number: i * CELL_SPAN + j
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

/**
 * The ribbon's triangles (their first index) sorted into the cells `wanted` (a Set of "i,j", as crossingCells or the
 * bike-lane dash cells build them); the rest of the tile is left out (#2378: shared with the bike-lane lines). A generator
 * that yields between bounded clip tests and returns the Map of cell -> triangle starts.
 */
export function* ribbonCellSteps(ribbon, wanted) {
  const cells = new Map();
  const { positions: p, indices } = ribbon;
  // #2845: asked by number, so that a triangle in no wanted cell (nearly all of them) makes no key
  const asked = new Set();
  for (const key of wanted) {
    const comma = key.indexOf(',');
    asked.add(Number(key.slice(0, comma)) * CELL_SPAN + Number(key.slice(comma + 1)));
  }
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    const i1 = Math.floor(Math.max(p[a], p[b], p[c]) / CELL);
    const j0 = Math.floor(Math.min(p[a + 2], p[b + 2], p[c + 2]) / CELL);
    const j1 = Math.floor(Math.max(p[a + 2], p[b + 2], p[c + 2]) / CELL);
    for (let i = Math.floor(Math.min(p[a], p[b], p[c]) / CELL); i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        if (!asked.has(i * CELL_SPAN + j)) continue;
        const key = cellKey(i, j);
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

function boxOfBar(corners) {
  const xs = corners.map(([x]) => x);
  const zs = corners.map(([, z]) => z);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
}

// Whether triangle t lies wholly beside the bar's box: no part of the bar is over it then (#2845: nearly all triangles of its cells).
function besideBar({ positions: p, indices }, t, box) {
  const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
  return Math.max(p[a], p[b], p[c]) < box.x0 || Math.min(p[a], p[b], p[c]) > box.x1
    || Math.max(p[a + 2], p[b + 2], p[c + 2]) < box.z0 || Math.min(p[a + 2], p[b + 2], p[c + 2]) > box.z1;
}

// The triangles in the cells a bar's box meets, each once.
function trianglesUnder(cells, box) {
  const found = new Set();
  for (let i = Math.floor(box.x0 / CELL); i <= Math.floor(box.x1 / CELL); i++) {
    for (let j = Math.floor(box.z0 / CELL); j <= Math.floor(box.z1 / CELL); j++) {
      for (const t of cells.get(cellKey(i, j)) ?? []) found.add(t);
    }
  }
  return found;
}

// Twice the signed area of a polygon in x/z: > 0 when it faces up (as crossingStripes winds its bars).
function upArea(polygon) {
  let sum = 0;
  for (let k = 0; k < polygon.length; k++) {
    const [ax, az] = polygon[k];
    const [bx, bz] = polygon[(k + 1) % polygon.length];
    sum += ax * bz - bx * az;
  }
  return -sum;
}

// The part of the convex polygon `polygon` ([[x, z], ...]) inside triangle t (Sutherland-Hodgman, one edge at a time).
function clipToTriangle(polygon, ribbon, t) {
  const { positions: p, indices } = ribbon;
  let tri = [0, 1, 2].map((k) => [p[indices[t + k] * 3], p[indices[t + k] * 3 + 2]]);
  if (upArea(tri) < 0) tri = [tri[0], tri[2], tri[1]];
  let out = polygon;
  for (let k = 0; k < 3 && out.length > 0; k++) {
    const [ax, az] = tri[k];
    const [bx, bz] = tri[(k + 1) % 3];
    const side = ([x, z]) => (bz - az) * (x - ax) - (bx - ax) * (z - az);   // >= 0 inside an up-facing triangle
    const kept = [];
    for (let m = 0; m < out.length; m++) {
      const here = out[m];
      const next = out[(m + 1) % out.length];
      const sh = side(here), sn = side(next);
      if (sh >= 0) kept.push(here);
      if ((sh >= 0) !== (sn >= 0)) {
        const u = sh / (sh - sn);
        kept.push([here[0] + (next[0] - here[0]) * u, here[1] + (next[1] - here[1]) * u]);
      }
    }
    out = kept;
  }
  return out;
}

// The plane of triangle t: its height at any (x, z), inside it or not.
function trianglePlane(ribbon, t) {
  const { positions: p, indices } = ribbon;
  const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
  const d = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]);
  return (x, z) => {
    const l1 = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / d;
    const l2 = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / d;
    return l1 * p[a + 1] + l2 * p[b + 1] + (1 - l1 - l2) * p[c + 1];
  };
}

const MIN_PIECE = 1e-4;   // m²: slivers of a bar along a triangle's edge are left out

// One piece of a bar: a convex polygon on the plane of the triangle it was cut to, `lift` over it, as a fan facing up.
function addPiece(out, piece, plane, lift = MARK_LIFT) {
  const base = out.positions.length / 3;
  for (const [x, z] of piece) out.positions.push(x, plane(x, z) + lift, z);
  for (let k = 1; k < piece.length - 1; k++) out.indices.push(base, base + k, base + k + 1);
}

/**
 * #2412: whether any ribbon triangle in the cell of (x, z) contains the point, at whatever height -- the drawn road is
 * there or it is not (a deck overhead counts: the street under it is drawn too). The tram mesh asks it of a quad's
 * centre to tell a street it cannot lay onto from open ground. `cells` is what ribbonCellSteps sorted.
 */
export function ribbonHasTriangleAt(ribbon, cells, x, z) {
  for (const t of cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
    if (triangleHeight(ribbon, t, x, z) !== null) return true;
  }
  return false;
}

/**
 * One bar cut to the drawn road (#1902): its piece over each ribbon triangle a street reaches -- from `street` (the
 * crossing's centre) or from the ground under the piece, whichever is higher (`onGround`) -- on that
 * triangle's plane, so it lies exactly MARK_LIFT over the road everywhere and nowhere past the road's edge. A piece whose
 * middle lies under a higher reachable triangle (the street under the deck running over its bank) is hidden there and
 * left out. Returns the vertices added. #2378: exported for the bike-lane lines, which are laid the same way.
 * #2412: the trailing `lift` moves the bar up (the tram rails lie 0.06 m, 2 cm over the paint); the default is the
 * markings' own.
 */
export function addBarOnRibbon(out, corners, ribbon, cells, street, onGround, lift = MARK_LIFT) {
  const before = out.positions.length;
  const box = boxOfBar(corners);
  for (const t of trianglesUnder(cells, box)) {
    if (besideBar(ribbon, t, box)) continue;
    const piece = clipToTriangle(corners, ribbon, t);
    if (piece.length < 3 || upArea(piece) / 2 < MIN_PIECE) continue;
    const plane = trianglePlane(ribbon, t);
    const mx = piece.reduce((sum, [x]) => sum + x, 0) / piece.length;
    const mz = piece.reduce((sum, [, z]) => sum + z, 0) / piece.length;
    const own = plane(mx, mz);
    const reach = Math.max(street, onGround(mx, mz));   // a street climbing across the crossing reaches its own uphill side
    if (!bridgeAccepts(own, reach)) continue;
    if (ribbonTopAt(ribbon, cells, mx, mz, reach) > own + MARK_LIFT) continue;
    addPiece(out, piece, plane, lift);
  }
  return (out.positions.length - before) / 3;
}

/**
 * The zebra crossings of one tile as a Group named `crossings`: one `crossing-stripes` mesh on the shared yellow crossing
 * material, 0.04 m over the road surface as drawn: `ribbon` is the roads stage's plain surface ({ positions, indices }),
 * and each bar is cut to the ribbon triangles a street at the crossing reaches and laid on their planes (addBarOnRibbon)
 * -- over a dip the ribbon is a chord above the ground, at a bridgehead the deck runs over the bank, and where the road
 * ends the bar ends too. Without a ribbon each bar is one quad on `groundAt`, the ground the roads stage hands its ribbon
 * (#1989: a street cutting's floor; #1940: a portal's apron), plus the ribbon's lift. `cell` stamps the geometry for
 * the tile fade. Null where no crossing centre lies in the box. A generator that yields between bounded steps and
 * returns the group.
 */
export function* crossingTileSteps(index, box, groundAt, materials, cell, lib = threeLib, ribbon = null) {
  startStep();
  const crossings = index.inBox(box);
  if (crossings.length === 0) return null;
  const cells = ribbon ? yield* ribbonCellSteps(ribbon, crossingCells(crossings)) : null;
  const surface = emptySurface();
  const onGround = (px, pz) => groundAt(px, pz) + ROAD_LIFT;
  for (const [x, z, deg, width] of crossings) {
    const street = onGround(x, z);
    for (const corners of crossingStripes({ x, z, deg, width })) {
      const added = ribbon ? addBarOnRibbon(surface, corners, ribbon, cells, street, onGround) : addStripe(surface, corners, onGround);
      if (spendPair('vertex', added, 'bar', 1)) yield;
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
