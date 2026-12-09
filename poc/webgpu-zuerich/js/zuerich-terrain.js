// #1541: the terrain surface zuerich-ground.js draws: one vertex on every point of the height data (terrain.mmh, 4 m), plus a
// ring on the edge of the drawn box where it reaches past the data (heightAt clamps there, so the ground runs on flat), split
// into triangles the way heightAt (zuerich-geom.js) interpolates them. The ground on screen is then exactly the ground the
// buildings, roads and the car are placed on. Pure: no three.js, no DOM.
import { heightAt } from './zuerich-geom.js';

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
 * THREE.PlaneGeometry splits them and as heightAt interpolates.
 */
export function terrainSurface(terrain, box) {
  const steps = terrainSurfaceSteps(terrain, box);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

// #1551: rows of the surface per step of terrainSurfaceSteps (a tile's 146 rows in a handful of short steps)
const ROW_BATCH = 24;

/** terrainSurface as a generator that yields every ROW_BATCH rows (the streamer may stop between steps) and returns it. */
export function* terrainSurfaceSteps(terrain, box) {
  const { xs, zs } = terrainLines(terrain.hdr, box);
  const columns = xs.length;
  const positions = new Float32Array(columns * zs.length * 3);
  for (let j = 0; j < zs.length; j++) {
    const z = zs[j];
    xs.forEach((x, i) => positions.set([x, heightAt(terrain, x, z), z], (j * columns + i) * 3));
    if ((j + 1) % ROW_BATCH === 0) yield;
  }
  const indices = new Uint32Array((columns - 1) * (zs.length - 1) * 6);
  let next = 0;
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const a = j * columns + i;
      const b = a + columns;
      indices.set([a, b, a + 1, b, b + 1, a + 1], next);
      next += 6;
    }
  }
  return { positions, indices, xs, zs };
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

/**
 * #1551: `surface` (a columns x rows grid, as terrainSurface or coarseSurface build it) with a skirt: every perimeter vertex
 * copied `depth` metres lower (corners twice, once per side) and one quad strip per side from the edge down to the copies,
 * facing out of the box. It hides the crack between a detail tile and the coarse ground next to it. Adds 2 (columns + rows)
 * vertices and 12 (columns + rows - 2) indices.
 */
export function withSkirts(surface, columns, rows, depth) {
  const sides = perimeterSides(columns, rows);
  const n = surface.positions.length / 3;
  const added = 2 * (columns + rows);
  const positions = new Float32Array((n + added) * 3);
  positions.set(surface.positions);
  const indices = new Uint32Array(surface.indices.length + 12 * (columns + rows - 2));
  indices.set(surface.indices);
  let vertex = n;
  let next = surface.indices.length;
  for (const side of sides) {
    side.forEach((top, k) => {
      positions.set([surface.positions[top * 3], surface.positions[top * 3 + 1] - depth, surface.positions[top * 3 + 2]], (vertex + k) * 3);
      if (k === 0) return;
      const [p, q, sp, sq] = [side[k - 1], top, vertex + k - 1, vertex + k];
      indices.set([p, q, sp, q, sq, sp], next);
      next += 6;
    });
    vertex += side.length;
  }
  return { positions, indices };
}
