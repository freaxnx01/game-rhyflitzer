// #1541: the terrain surface zuerich-ground.js draws: one vertex on every point of the height data (terrain.mmh, 4 m), plus a
// ring on the edge of the drawn box where it reaches past the data (heightAt clamps there, so the ground runs on flat), split
// into triangles the way heightAt (zuerich-geom.js) interpolates them. The ground on screen is then exactly the ground the
// buildings, roads and the car are placed on. Pure: no three.js, no DOM.
import { heightAt } from './zuerich-geom.js';
import { splitTriangle, loopsOverlap, clearPart } from './zuerich-clip.js';
import { spend, spendPair } from './zuerich-step-work.js';

// The data lines inside (lo, hi), with lo and hi themselves at the ends.
function linesAlong(origin, step, count, lo, hi) {
  const lines = [lo];
  for (let k = 0; k < count; k++) {
    const line = origin + k * step;
    if (line > lo && line < hi) lines.push(line);
  }
  lines.push(hi);
  return lines;
}

/** The grid lines of the drawn terrain over `box`: { xs, zs }, the data's lines plus the box edges. */
export function terrainLines(hdr, box) {
  return {
    xs: linesAlong(hdr.x0, hdr.step, hdr.w, box.x0, box.x1),
    zs: linesAlong(hdr.z0, hdr.step, hdr.h, box.z0, box.z1)
  };
}

/**
 * The drawn terrain over `box`: { positions, indices, xs, zs }. Vertex (i, j) is at xs[i], zs[j] (row-major, x fastest); each
 * cell is two triangles (a, b, d) and (b, c, d) with a = (i, j), b = (i, j + 1), c = (i + 1, j + 1), d = (i + 1, j), as
 * THREE.PlaneGeometry splits them and as heightAt interpolates. `cut` opens the ground over a tunnel (see terrainSurfaceSteps).
 */
export function terrainSurface(terrain, box, cut = null) {
  const steps = terrainSurfaceSteps(terrain, box, cut);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * terrainSurface as a generator that yields between rows once zuerich-step-work.js says a step is full (#1551: the streamer may
 * stop between steps) and returns it: a row's heights count as samples, a row of cells' indices as vertices.
 * #1590/#1940: `cut` is `{ shapesAt(x, z) }` (zuerich-tunnels.js), each shape a convex `ring` and a `drops(x, z, y)`. A triangle
 * with a shape near its centroid is split along every one of them and the pieces `drops` accepts are left out -- that is the hole
 * the ground has over a tunnel tube, in front of its mouth and in a portal's cutting, cut exactly along those shapes rather than
 * by dropping whole 4 m triangles. #2821: a shape with a `clear(x, z, y)` keeps the part of a piece where that is not negative. New vertices are appended after the grid's, so the skirt (withSkirts) and heightAt are untouched.
 * #1989: `cut.liftAt(x, z, y)` (optional) raises a grid vertex before the triangles are built, so the ground behind a street
 * cutting's retaining wall lies level at the top of the wall instead of sagging into the cutting.
 * #2391: `cut.seatAt(x, z, corners, grounds)` (optional) then moves every point the split adds onto the ground of its own side of
 * the corridor, so the lift does not tilt the ground across the road (see seating).
 * #2858: a shape that `splits` cuts triangles without dropping any of them, and `cut.rimAt(x, z, cx, cz)` (optional, zuerich-portal-rim.js) says how high the ground lies on a portal's wall, so its edge there is the wall's top.
 */
export function* terrainSurfaceSteps(terrain, box, cut = null) {
  const { xs, zs } = terrainLines(terrain.hdr, box);
  const columns = xs.length;
  const liftAt = cut?.liftAt ?? null;
  const grid = new Float32Array(columns * zs.length * 3);
  for (let j = 0; j < zs.length; j++) {
    const z = zs[j];
    for (let i = 0; i < columns; i++) {
      const at = (j * columns + i) * 3;
      const ground = heightAt(terrain, xs[i], z);
      grid[at] = xs[i];
      grid[at + 1] = liftAt === null ? ground : liftAt(xs[i], z, ground);
      grid[at + 2] = z;
    }
    if (spend('sample', columns)) yield;
  }
  const mesh = startMesh(grid);
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const a = j * columns + i;
      const b = a + columns;
      addTriangle(mesh, terrain, cut, a, b, a + 1);
      addTriangle(mesh, terrain, cut, b, b + 1, a + 1);
      // the cut is the dear part and it falls on a handful of cells, so its work is reported per cell rather than per row
      if (mesh.tests + mesh.splits > 0) {
        const full = spendPair('clipTest', mesh.tests, 'clipSplit', mesh.splits);
        mesh.tests = 0;
        mesh.splits = 0;
        if (full) yield;
      }
    }
    if (spend('vertex', 2 * columns)) yield;
  }
  return { ...finishMesh(mesh), xs, zs };
}

// The mesh being written: the grid's vertices, the triangles so far, and the vertices the cut added, each kept once per position so
// two pieces that meet on a cut edge share it and the ground reads as one smooth surface.
const startMesh = (grid) => ({ grid, indices: [], extra: [], shared: new Map(), tests: 0, splits: 0 });

function finishMesh({ grid, indices, extra }) {
  const positions = new Float32Array(grid.length + extra.length);
  positions.set(grid);
  positions.set(extra, grid.length);
  return { positions, indices: Uint32Array.from(indices) };
}

// The index of a point of a split piece: the grid vertex it is, or an appended one (added the first time that position shows up).
function vertexOf(mesh, point) {
  const key = `${point[0]} ${point[1]} ${point[2]}`;
  let found = mesh.shared.get(key);
  if (found === undefined) {
    found = (mesh.grid.length + mesh.extra.length) / 3;
    mesh.extra.push(point[0], point[1], point[2]);
    mesh.shared.set(key, found);
  }
  return found;
}

const cornerOf = (mesh, index) => [mesh.grid[index * 3], mesh.grid[index * 3 + 1], mesh.grid[index * 3 + 2]];
const centroidOf = (triangle) => [0, 1, 2].map((axis) => (triangle[0][axis] + triangle[1][axis] + triangle[2][axis]) / 3);

/**
 * The triangle (a, b, c) written whole where no shape is near it, else split along every shape and the dropped pieces left out;
 * the points the split adds are seated by `seating` first (#2391). The whole-triangle path is indexed and allocates nothing: it
 * runs for every one of a tile's 40'000 triangles, and all but a few hundred of them lie nowhere near a tunnel.
 */
function addTriangle(mesh, terrain, cut, a, b, c) {
  const x = (mesh.grid[a * 3] + mesh.grid[b * 3] + mesh.grid[c * 3]) / 3;
  const z = (mesh.grid[a * 3 + 2] + mesh.grid[b * 3 + 2] + mesh.grid[c * 3 + 2]) / 3;
  const near = cut === null ? NO_SHAPES : cut.shapesAt(x, z);
  const corners = near.length === 0 ? null : [cornerOf(mesh, a), cornerOf(mesh, b), cornerOf(mesh, c)];
  const plan = corners === null ? null : corners.map(([cx, , cz]) => [cx, cz]);
  const shapes = plan === null ? NO_SHAPES
    : near.filter((shape) => loopsOverlap(shape.ring, plan) && (shape.splits || mayDrop(shape, corners)));
  mesh.tests += near.length;
  mesh.splits += shapes.length;
  if (shapes.length === 0) {
    mesh.indices.push(a, b, c);
    return;
  }
  for (const [point, index] of [[corners[0], a], [corners[1], b], [corners[2], c]]) {
    mesh.shared.set(`${point[0]} ${point[1]} ${point[2]}`, index);
  }
  const seated = cut.seatAt ? seating(terrain, cut, corners) : (point) => point;
  for (const piece of keptPieces(corners, shapes)) {
    for (const point of cut.rimAt ? onRims(cut, piece, corners, seated) : piece.map(seated)) mesh.indices.push(vertexOf(mesh, point));
  }
}

// #2858: the points of a kept piece, those on a portal's wall at its top and the others where `seated` puts them. The triangle's own
// corners stay: whole triangles share them.
function onRims(cut, piece, corners, seated) {
  const [cx, , cz] = centroidOf(piece);
  return piece.map((point) => {
    if (corners.some((corner) => corner[0] === point[0] && corner[2] === point[2])) return point;
    const rim = cut.rimAt(point[0], point[2], cx, cz);
    return rim === null ? seated(point) : [point[0], rim, point[2]];
  });
}

// The weights of the plan point (x, z) on the corners of the triangle (a, b, c).
function weightsOn([a, b, c], x, z) {
  const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
  const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
  return [u, v, 1 - u - v];
}

/**
 * #2391: moves a point the cut added to the triangle onto the ground of its own side of the corridor (`cut.seatAt`): a grid point
 * inside the corridor counts as lifted for the ground behind the wall and as not lifted for the ground across the road. The triangle's own
 * corners stay. The new height depends on the point and the corners it lies between only, so two triangles sharing an edge agree.
 */
function seating(terrain, cut, corners) {
  const grounds = corners.map(([x, , z]) => heightAt(terrain, x, z));
  return (point) => {
    const [x, , z] = point;
    if (corners.some((corner) => corner[0] === x && corner[2] === z)) return point;
    const heights = cut.seatAt(x, z, corners, grounds);
    if (heights === null) return point;
    const weights = weightsOn(corners, x, z);
    return [x, weights.reduce((sum, weight, k) => sum + weight * heights[k], 0), z];
  };
}

const NO_SHAPES = Object.freeze([]);

// #2621: the triangles of a drawn surface by the grid cell their centroid falls in, so surfaceHeightAt finds the one
// covering a point without walking the whole mesh (a tile holds tens of thousands of triangles). No triangle crosses
// a cell boundary -- a grid cell's two lie inside it, and every piece the cut added lies inside its source triangle.
const TRIANGLE_CELLS = new WeakMap();
const CELL_SPAN = 1e6;

// The index of the line (sorted, lo inclusive hi exclusive) `value` falls between, or -1 outside [lo, hi).
function lineAt(lines, value) {
  if (value < lines[0] || value >= lines[lines.length - 1]) return -1;
  let i = 1;
  while (i < lines.length - 1 && lines[i] <= value) i++;
  return i - 1;
}

function triangleCellsOf(surface) {
  let cells = TRIANGLE_CELLS.get(surface);
  if (cells) return cells;
  cells = new Map();
  const { positions, indices, xs, zs } = surface;
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [indices[t], indices[t + 1], indices[t + 2]];
    const cx = corners.reduce((sum, at) => sum + positions[at * 3], 0) / 3;
    const cz = corners.reduce((sum, at) => sum + positions[at * 3 + 2], 0) / 3;
    const key = lineAt(xs, cx) * CELL_SPAN + lineAt(zs, cz);
    if (key < 0) continue;   // a centroid outside the box (a skirt copy): no query reaches it either
    const here = cells.get(key);
    if (here) here.push(t);
    else cells.set(key, [t]);
  }
  TRIANGLE_CELLS.set(surface, cells);
  return cells;
}

/**
 * #2621: the height of the drawn surface (as terrainSurface builds it: the grid triangles, then the pieces the cut
 * added in their place) at (x, z): the triangle that covers the point, its corners interpolated barycentrically;
 * null where none covers it -- a tube or a cutting corridor opened the ground there. The patrol measures the drawn
 * terrain against the road ribbons with it (Gelände über Fahrbahn, zuerich-patrol-checks.js).
 */
export function surfaceHeightAt(surface, x, z) {
  const cell = lineAt(surface.xs, x) * CELL_SPAN + lineAt(surface.zs, z);
  if (cell < 0) return null;
  const { positions, indices } = surface;
  for (const t of triangleCellsOf(surface).get(cell) ?? NO_SHAPES) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
    const [ax, az] = [positions[a * 3], positions[a * 3 + 2]];
    const [bx, bz] = [positions[b * 3], positions[b * 3 + 2]];
    const [cx, cz] = [positions[c * 3], positions[c * 3 + 2]];
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-12) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
    const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
    return u * positions[a * 3 + 1] + v * positions[b * 3 + 1] + (1 - u - v) * positions[c * 3 + 1];
  }
  return null;
}

/**
 * Whether the shape could drop any part of the triangle, asked at its corners and its middle. A tube's `drops` compares the ground
 * with the tube's ceiling, both of which run flat over a triangle, so these four say it; the deep tunnels under the city would
 * otherwise have their whole length split for a surface that does not change by a millimetre.
 */
const mayDrop = (shape, corners) => [...corners, centroidOf(corners)].some(([x, y, z]) => shape.drops(x, z, y));

// The triangle cut by one shape after the other, the pieces a shape drops thrown away and the rest passed on to the next shape.
function keptPieces(triangle, shapes) {
  let pieces = [triangle];
  for (const shape of shapes) {
    const next = [];
    for (const piece of pieces) {
      const { inside, outside } = splitTriangle(piece, shape.ring);
      if (shape.clear) {
        next.push(...outside, ...inside.flatMap((part) => clearPart(part, shape.clear)));
        continue;
      }
      next.push(...outside, ...inside.filter((part) => {
        const [x, y, z] = centroidOf(part);
        return !shape.drops(x, z, y);
      }));
    }
    pieces = next;
  }
  return pieces;
}

// #1551: the perimeter of a columns x rows grid as four sides, each walked so the outside of the box is on the same hand
// (north west to east, east north to south, south east to west, west south to north). Corners appear on both of their sides.
function perimeterSides(columns, rows) {
  const at = (i, j) => j * columns + i;
  const range = (n, f) => Array.from({ length: n }, (_, k) => f(k));
  return [
    range(columns, k => at(k, 0)),
    range(rows, k => at(columns - 1, k)),
    range(columns, k => at(columns - 1 - k, rows - 1)),
    range(rows, k => at(0, rows - 1 - k)),
  ];
}

// #1657: how deep the skirts on the frame boundary reach: the horizon ring's terrain meets the frame there, and a
// grazing view along the edge must not show sky between the tiles and the ring.
export const FRAME_SKIRT = 25;

/**
 * #1657: the skirt depths of a tile `box` against the `frame`: FRAME_SKIRT on every edge that lies on the frame
 * boundary, `depth` on the others.
 */
export function frameEdgeSkirts(box, frame, depth) {
  return {
    n: box.z0 === frame.z0 ? FRAME_SKIRT : depth,
    e: box.x1 === frame.x1 ? FRAME_SKIRT : depth,
    s: box.z1 === frame.z1 ? FRAME_SKIRT : depth,
    w: box.x0 === frame.x0 ? FRAME_SKIRT : depth
  };
}

/**
 * #1551: `surface` (a columns x rows grid, as terrainSurface or coarseSurface build it) with a skirt: every perimeter vertex
 * copied `depth` metres lower (corners twice, once per side) and one quad strip per side from the edge down to the copies,
 * facing out of the box. It hides the crack between a detail tile and the coarse ground next to it. Adds 2 (columns + rows)
 * vertices and 12 (columns + rows - 2) indices on an uncut surface. #1657: `edgeDepth` ({ n, e, s, w }, as frameEdgeSkirts
 * builds it) overrides the depth per side -- the frame boundary's outer skirts reach 25 m.
 * The strip hangs off the edges the surface still draws: where a cut (a tube, a street cutting's corridor) dropped the ground at
 * the box edge, no skirt stands in the hole -- it used to hang off the grid edge through a corridor, from the road vertex up to
 * the lifted bench vertex, a vertical triangle over the carriageway at the tile seam (Weinbergstrasse). A grid edge the cut split
 * keeps its skirt on the kept pieces, each with two copies of its own.
 */
export function withSkirts(surface, columns, rows, depth, edgeDepth = null) {
  const sides = perimeterSides(columns, rows);
  const n = surface.positions.length / 3;
  const pieces = drawnEdges(surface, sides);
  const split = pieces.reduce((sum, side) => sum + side.filter((piece) => piece.k < 0).length, 0);
  const added = 2 * (columns + rows) + 2 * split;
  const positions = new Float32Array((n + added) * 3);
  positions.set(surface.positions);
  const below = (top, at, d) => positions.set([surface.positions[top * 3], surface.positions[top * 3 + 1] - d, surface.positions[top * 3 + 2]], at * 3);
  const quads = pieces.reduce((sum, side) => sum + side.length, 0);
  const indices = new Uint32Array(surface.indices.length + 6 * quads);
  indices.set(surface.indices);
  let vertex = n;
  let extra = n + 2 * (columns + rows);
  let next = surface.indices.length;
  sides.forEach((side, s) => {
    const d = edgeDepth ? edgeDepth['nesw'[s]] : depth;
    side.forEach((top, k) => below(top, vertex + k, d));
    for (const { a, b, k } of pieces[s]) {
      let [sa, sb] = [vertex + k - 1, vertex + k];
      if (k < 0) {
        [sa, sb] = [extra, extra + 1];
        below(a, sa, d);
        below(b, sb, d);
        extra += 2;
      }
      indices.set([a, b, sa, b, sb, sa], next);
      next += 6;
    }
    vertex += side.length;
  });
  return { positions, indices };
}

// The surface's triangle edges on the line of each perimeter side, each walked as the side is ({ a, b } in walk order) and sorted
// along it; `k` is the grid segment (side[k - 1], side[k]) the edge is, or -1 for a piece of one a cut split. #2845: one pass over the
// triangles for all four sides, by a mark per vertex; one pass per side and an array per edge took up to 30 ms in one step.
function drawnEdges(surface, sides) {
  const { positions, indices } = surface;
  const lines = sides.map((side) => sideLine(positions, side));
  const marks = new Uint8Array(positions.length / 3);
  for (let v = 0; v < marks.length; v++) {
    for (let s = 0; s < lines.length; s++) {
      if (Math.abs(positions[v * 3 + lines[s].axis] - lines[s].at) < 1e-4) marks[v] |= 1 << s;
    }
  }
  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const u = indices[t + e];
      const v = indices[t + (e + 1) % 3];
      const shared = marks[u] & marks[v];
      if (shared === 0) continue;
      for (let s = 0; s < lines.length; s++) if (shared & (1 << s)) addDrawnEdge(lines[s], u, v);
    }
  }
  return lines.map(({ edges }) => edges.sort((p, q) => p.from - q.from));
}

// A perimeter side as drawnEdges reads it: `axis` the coordinate its line holds fixed (0 x, 2 z) and `at` its value, `walk(v)` how far
// along the side a vertex lies, `gridAt` the grid vertices' places on it, `edges` the edges found.
function sideLine(positions, side) {
  const first = side[0];
  const last = side[side.length - 1];
  const along = [positions[last * 3] - positions[first * 3], positions[last * 3 + 2] - positions[first * 3 + 2]];
  const axis = Math.abs(along[0]) > Math.abs(along[1]) ? 2 : 0;
  const walk = (v) => (positions[v * 3] - positions[first * 3]) * along[0] + (positions[v * 3 + 2] - positions[first * 3 + 2]) * along[1];
  return { axis, at: positions[first * 3 + axis], walk, gridAt: new Map(side.map((v, k) => [v, k])), edges: [] };
}

function addDrawnEdge({ walk, gridAt, edges }, u, v) {
  if (Math.abs(walk(u) - walk(v)) < 1e-9) return;
  const [a, b] = walk(u) < walk(v) ? [u, v] : [v, u];
  const k = gridAt.get(b);
  edges.push({ a, b, k: k > 0 && gridAt.get(a) === k - 1 ? k : -1, from: walk(a) });
}
