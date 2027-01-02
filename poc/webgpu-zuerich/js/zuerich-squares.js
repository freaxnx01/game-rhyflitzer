// #1719: Zürich's squares and pedestrian areas (pipeline/squares_osm.py's build/squares.json, patched into the tiles
// by tools/tile-squares.mjs) -- parsing the sidecar, clipping it into a tile's box, and which road ribbons it hides
// (its own outline, and the pedestrian/footway/path ribbons that lie wholly inside it, A5). Pure: no three.js, no DOM.
import { ringTouches, clipRing, clipToColumn, clipToRow } from './zuerich-slice.js';
import { makeGrid, gridAddSegment, gridItems } from '../../../world.js';
import { pointInRing } from './zuerich-geom.js';
import { finish } from './zuerich-surface.js';
import { spend, spendPair } from './zuerich-step-work.js';
import { linearColour } from './zuerich-ground.js';
import { ROAD_LIFT } from './zuerich-roads.js';
import { SQUARE_COLOURS, KERB_STONE_HEX } from './zuerich-paving-colours.js';

export const SQUARE_TONES = ['slabs', 'sett', 'asphalt', 'quartzite'];

// #1719 A2: flush with the roads, just under their asphalt (ROAD_LIFT) -- no raised slab, no kerb step (#1634's
// WALK_TOP is left for a future lift once that sidewalk height applies here too).
export const SQUARE_LIFT = 0.04;

// A4/A7, start values (sRGB hex): the paving surface's tone and the flat kerb-stone band along a drivable edge.
export { SQUARE_COLOURS };
export const KERB_STONE = linearColour(KERB_STONE_HEX);

// m: how far the kerb-stone band reaches in from the outline, and how long a world-aligned lattice cell's side is.
export const KERB_WIDTH = 0.15;
const LATTICE_CELL = 4;
const KERB_EDGE_STEP = 2;
const NEAR_CELL = 16;   // m: the cells of drivableNear's road pieces

// #1719 A4/A7: the street classes a car does not drive on -- used here to tell a drivable street crossing a square
// (kept) from a path running through it (hidden where it lies wholly inside), and by zuerich-square-mesh.js's
// drivableNear to decide where the kerb band belongs.
export const NON_DRIVABLE = new Set([
  'pedestrian', 'footway', 'path', 'steps', 'cycleway', 'track', 'bridleway', 'corridor', 'platform'
]);

// Only these classes' ribbons are hidden when they lie wholly inside a square (A5): a residential street crossing a
// square stays drawn regardless of its class not being drivable by this list's narrower cousin NON_DRIVABLE.
const HIDE_INSIDE_CLASSES = new Set(['pedestrian', 'footway', 'path']);

const isPoint = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const isRing = (ring) => Array.isArray(ring) && ring.length >= 3 && ring.every(isPoint);
const isHoles = (holes) => Array.isArray(holes) && holes.every(isRing);

function parseSquare(square) {
  if (!square || typeof square.id !== 'string' || !Array.isArray(square.ways) || !SQUARE_TONES.includes(square.tone)
      || !isRing(square.ring) || !isHoles(square.holes)) {
    return null;
  }
  return { id: square.id, ways: square.ways.filter(Number.isFinite), tone: square.tone, ring: square.ring, holes: square.holes };
}

/** The squares document (pipeline/squares_osm.py's `squares.json`), with broken records dropped. Throws on a
 * document this code was not written for (a future format version, or `squares` not an array at all). */
export function parseSquares(doc) {
  if (!doc || doc.version !== 1 || !Array.isArray(doc.squares)) {
    throw new Error(`unsupported squares document (version ${doc && doc.version})`);
  }
  return { squares: doc.squares.map(parseSquare).filter(Boolean) };
}

/** `squares` clipped to `box` (ring and holes), dropped where the clip leaves no ring. */
export function cutSquares(squares, box) {
  const out = [];
  for (const square of squares) {
    if (!ringTouches(square.ring, box)) continue;
    const ring = clipRing(square.ring, box);
    if (ring.length < 3) continue;
    const holes = square.holes.filter((hole) => ringTouches(hole, box)).map((hole) => clipRing(hole, box)).filter((hole) => hole.length >= 3);
    out.push({ ...square, ring, holes });
  }
  return out;
}

/** Whether (x, z) stands inside `square`'s ring and outside every one of its holes. */
export function insideSquare(square, x, z) {
  return pointInRing(x, z, square.ring) && !square.holes.some((hole) => pointInRing(x, z, hole));
}

function wholelyInside(squares, pts) {
  return squares.some((square) => pts.every(([x, z]) => insideSquare(square, x, z)));
}

/**
 * The `origId`s of the tile roads whose ribbon stops being drawn (sorted): a road that is one of a square's own
 * outline ways (`square.ways`), or a non-bridge road of class `pedestrian`/`footway`/`path` whose every point lies
 * inside a square and outside its holes (A5: a ribbon that only partly crosses a square stays). Judge against the
 * **unclipped** squares, so a road near a tile edge is judged against the whole area.
 */
export function hiddenRoads(roads, squares) {
  const outlineWays = new Set(squares.flatMap((square) => square.ways));
  const hidden = new Set();
  for (const road of roads) {
    if (outlineWays.has(road.origId)) {
      hidden.add(road.origId);
      continue;
    }
    if (road.bridge || !HIDE_INSIDE_CLASSES.has(road.cls)) continue;
    if (wholelyInside(squares, road.pts)) hidden.add(road.origId);
  }
  return [...hidden].sort((a, b) => a - b);
}

function ringBounds(ring) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

function ringArea(ring) {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    twice += ax * bz - bx * az;
  }
  return Math.abs(twice) / 2;
}

// The part of `ring` on the `side` (1 or -1) of the cell's diagonal x + z = `sum`, as the terrain splits its cells
// (heightAt, zuerich-geom.js).
function clipToDiagonal(ring, sum, side) {
  const depth = ([x, z]) => side * (x + z - sum);
  const out = [];
  ring.forEach((point, i) => {
    const next = ring[(i + 1) % ring.length];
    const [here, there] = [depth(point), depth(next)];
    if (here >= 0) out.push(point);
    if ((here > 0 && there < 0) || (here < 0 && there > 0)) {
      const t = here / (here - there);
      out.push([point[0] + (next[0] - point[0]) * t, point[1] + (next[1] - point[1]) * t]);
    }
  });
  return out;
}

// A lattice piece's two halves, one on each of the terrain cell's triangles; a half without area is left out.
function diagonalHalves({ ring, holes }, sum) {
  return [1, -1]
    .map((side) => ({ ring: clipToDiagonal(ring, sum, side), holes: holes.map((hole) => clipToDiagonal(hole, sum, side)).filter((hole) => hole.length >= 3) }))
    .filter((half) => half.ring.length >= 3 && ringArea(half.ring) > 1e-9);
}

/**
 * `square`'s ring and holes cut into every `cell`-metre world-aligned lattice cell their box touches (A9: so every
 * vertex of the surface lands on the terrain the same way the terrain mesh's own lattice does) and there into the terrain's
 * two triangles (so no ground shows through between the corners), each as `{ ring, holes }`. A cell whose centre lies inside a hole and whose clipped ring minus its clipped holes leaves no
 * area is skipped (the hole swallows it whole).
 */
export const latticePieces = (square, cell = LATTICE_CELL) => [...latticeColumns(square, cell)].flatMap(({ pieces }) => pieces);

/** latticePieces a column at a time, each `{ pieces, edges }` with the ring edges its cuts have tested: the build stops between two (#2845). */
export function* latticeColumns(square, cell = LATTICE_CELL) {
  const [minX, minZ, maxX, maxZ] = ringBounds(square.ring);
  const ci0 = Math.floor(minX / cell);
  const ci1 = Math.floor((maxX - 1e-9) / cell);
  const cj0 = Math.floor(minZ / cell);
  const cj1 = Math.floor((maxZ - 1e-9) / cell);
  const corners = square.holes.reduce((sum, hole) => sum + hole.length, square.ring.length);
  for (let ci = ci0; ci <= ci1; ci++) {
    const pieces = [];
    const column = { x0: ci * cell, x1: (ci + 1) * cell };
    const ringPart = clipToColumn(square.ring, column);
    const holeParts = square.holes.map((hole) => clipToColumn(hole, column));
    for (let cj = cj0; cj <= cj1; cj++) {
      const box = { ...column, z0: cj * cell, z1: (cj + 1) * cell };
      const ring = clipToRow(ringPart, box);
      if (ring.length < 3) continue;
      const holes = holeParts.map((part) => clipToRow(part, box)).filter((hole) => hole.length >= 3);
      const centreInHole = square.holes.some((hole) => pointInRing((box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, hole));
      const net = ringArea(ring) - holes.reduce((sum, hole) => sum + ringArea(hole), 0);
      if (centreInHole && net <= 1e-6) continue;
      pieces.push(...diagonalHalves({ ring, holes }, box.x1 + box.z0));
    }
    yield { pieces, edges: 2 * corners + 2 * (cj1 - cj0 + 1) * ringPart.length };
  }
}

// The y of the normal of triangle (a, b, c) in xz, doubled: > 0 when it faces up (as zuerich-surface.js's capSurface
// decides the same thing for the terrain caps).
function upness(positions, a, b, c) {
  const [ax, az] = [positions[a * 3], positions[a * 3 + 2]];
  return (positions[b * 3 + 2] - az) * (positions[c * 3] - ax) - (positions[b * 3] - ax) * (positions[c * 3 + 2] - az);
}

/**
 * The paving surface of one square ({ positions, indices, uvs, colors }): every lattice piece triangulated by the
 * injected `triangulate(contour, holes)` (three's ShapeUtils.triangulateShape contract: indices into
 * `[...contour, ...holes.flat()]`), vertices at `groundAt(x, z) + SQUARE_LIFT`, triangles flipped to face up, uvs
 * `(x, -z)`, a flat vertex colour from `SQUARE_COLOURS[square.tone]`.
 */
export function squareSurface(square, groundAt, triangulate) {
  const out = { positions: [], indices: [], uvs: [], colors: [] };
  const colour = linearColour(SQUARE_COLOURS[square.tone]);
  for (const piece of latticePieces(square)) appendPiece(out, piece, colour, groundAt, triangulate);
  return out;
}

/** The colour a square of `tone` is paved in (linear). */
export function squareColour(tone) {
  return linearColour(SQUARE_COLOURS[tone]);
}

/**
 * Appends one lattice piece of a square to `out` ({ positions, indices, uvs, colors }), its vertices at
 * `groundAt + SQUARE_LIFT`, every triangle wound up. Returns the vertex count it added (the ground samples it took).
 */
export function appendPiece(out, piece, colour, groundAt, triangulate) {
  const triangles = triangulate(piece.ring, piece.holes);
  const points = [...piece.ring, ...piece.holes.flat()];
  const base = out.positions.length / 3;
  for (const [x, z] of points) {
    out.positions.push(x, groundAt(x, z) + SQUARE_LIFT, z);
    out.uvs.push(x, -z);
    out.colors.push(colour.r, colour.g, colour.b);
  }
  for (const [a, b, c] of triangles) {
    const up = upness(out.positions, base + a, base + b, base + c) > 0;
    out.indices.push(...(up ? [base + a, base + b, base + c] : [base + a, base + c, base + b]));
  }
  return points.length;
}

function subdivide([ax, az], [bx, bz], maxLength) {
  const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / maxLength));
  return Array.from({ length: parts + 1 }, (_, k) => [ax + ((bx - ax) * k) / parts, az + ((bz - az) * k) / parts]);
}

function ringEdges(ring) {
  return ring.map((point, i) => [point, ring[(i + 1) % ring.length]]);
}

// The perpendicular to a -> b, `distance` long, pointing into `ring` (found by testing a short step either way: robust
// whichever way the ring winds, unlike trusting its signed area).
function inwardOffset([ax, az], [bx, bz], ring, distance) {
  const dx = bx - ax;
  const dz = bz - az;
  const length = Math.hypot(dx, dz) || 1;
  const nx = -dz / length;
  const nz = dx / length;
  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  const sign = pointInRing(mx + nx * 0.01, mz + nz * 0.01, ring) ? 1 : -1;
  return [nx * distance * sign, nz * distance * sign];
}

function distanceToSegment(x, z, [ax, az], [bx, bz]) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

/** `(x, z) => true` within `max(w, 2.5) / 2 + 1` m of a drivable road's centreline (every class outside
 * `NON_DRIVABLE`) of `roads`, the same ribbon half-width rule `roadRibbon` draws with. */
export function drivableNear(roads) {
  const near = makeGrid(NEAR_CELL);   // #2845: the road pieces by place; every kerb piece measured every road of the tile
  for (const road of roads) {
    if (NON_DRIVABLE.has(road.cls)) continue;
    const reach = Math.max(road.w || 4, 2.5) / 2 + 1;
    for (let i = 1; i < road.pts.length; i++) {
      const [a, b] = [road.pts[i - 1], road.pts[i]];
      gridAddSegment(near, a[0], a[1], b[0], b[1], reach + 0.01, { a, b, reach });
    }
  }
  return (x, z) => gridItems(near, x, z, 0).some(({ a, b, reach }) => distanceToSegment(x, z, a, b) <= reach);
}

/**
 * The kerb-stone band of one square ({ positions, indices, uvs, colors }): a flat `KERB_WIDTH`-wide quad just inside
 * every stretch of the ring's own outline (not its holes) whose midpoint `nearDrivable` says lies beside a drivable
 * street, each edge subdivided to at most `KERB_EDGE_STEP` m so it follows a sloped road. At
 * `groundAt(x, z) + SQUARE_LIFT + 0.005`, colour `KERB_STONE`.
 */
/** Whether the edge a-b lies along one side of `box` (a tile clip edge, not the square's outline). */
function onBoxSide([ax, az], [bx, bz], box) {
  const near = (u, v) => Math.abs(u - v) < 1e-6;
  return (near(ax, box.x0) && near(bx, box.x0)) || (near(ax, box.x1) && near(bx, box.x1))
    || (near(az, box.z0) && near(bz, box.z0)) || (near(az, box.z1) && near(bz, box.z1));
}

export const kerbBand = (...args) => finish(kerbBandSteps(...args));

/** kerbBand as a generator that yields between bounded steps (#2845). */
export function* kerbBandSteps(square, groundAt, nearDrivable, box = null) {
  const positions = [];
  const indices = [];
  const uvs = [];
  const colors = [];
  const kerbY = (x, z) => groundAt(x, z) + SQUARE_LIFT + 0.005;
  for (const [a, b] of ringEdges(square.ring)) {
    if (box && onBoxSide(a, b, box)) continue;
    const pts = subdivide(a, b, KERB_EDGE_STEP);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const midx = (p0[0] + p1[0]) / 2;
      const midz = (p0[1] + p1[1]) / 2;
      if (!nearDrivable(midx, midz)) continue;
      const [ox, oz] = inwardOffset(p0, p1, square.ring, KERB_WIDTH);
      const quad = [p0, p1, [p1[0] + ox, p1[1] + oz], [p0[0] + ox, p0[1] + oz]];
      const base = positions.length / 3;
      for (const [x, z] of quad) {
        positions.push(x, kerbY(x, z), z);
        uvs.push(x, -z);
        colors.push(KERB_STONE.r, KERB_STONE.g, KERB_STONE.b);
      }
      for (const [a, b, c] of [
        [0, 1, 2],
        [0, 2, 3],
      ]) {
        const up = upness(positions, base + a, base + b, base + c) > 0;
        indices.push(...(up ? [base + a, base + b, base + c] : [base + a, base + c, base + b]));
      }
      if (spendPair('sample', 4, 'edge', square.ring.length)) yield;
    }
    if (spend('sample', pts.length)) yield;
  }
  return { positions, indices, uvs, colors };
}
