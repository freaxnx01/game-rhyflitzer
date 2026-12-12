// #1541: the terrain surface zuerich-ground.js draws: one vertex on every point of the height data (terrain.mmh, 4 m), plus a
// ring on the edge of the drawn box where it reaches past the data (heightAt clamps there, so the ground runs on flat), split
// into triangles the way heightAt (zuerich-geom.js) interpolates them. The ground on screen is then exactly the ground the
// buildings, roads and the car are placed on. Pure: no three.js, no DOM.
import { heightAt } from './zuerich-geom.js';
import { spend } from './zuerich-step-work.js';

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
 * THREE.PlaneGeometry splits them and as heightAt interpolates. `cut` (#1590) leaves triangles out, see terrainSurfaceSteps.
 */
export function terrainSurface(terrain, box, cut = null) {
  const steps = terrainSurfaceSteps(terrain, box, cut);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

// #1590: whether the centre of triangle (a, b, c) lies where the ground is cut away -- over a tunnel tube, where the hill would
// otherwise cover the tube and its portal (zuerich-tunnels.js cutsTerrain).
function centreIsCut(positions, a, b, c, cut) {
  return cut(
    (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3,
    (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3,
    (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1]) / 3
  );
}

/**
 * terrainSurface as a generator that yields between rows once zuerich-step-work.js says a step is full (#1551: the streamer may
 * stop between steps) and returns it: a row's heights count as samples, a row of cells' indices as vertices.
 * With `cut(x, z, y)` (#1590) a triangle whose centre it holds is left out of the index buffer; the vertices stay, so the skirt
 * (withSkirts) is built from the same grid either way.
 */
export function* terrainSurfaceSteps(terrain, box, cut = null) {
  const { xs, zs } = terrainLines(terrain.hdr, box);
  const columns = xs.length;
  const positions = new Float32Array(columns * zs.length * 3);
  for (let j = 0; j < zs.length; j++) {
    const z = zs[j];
    for (let i = 0; i < columns; i++) {
      const at = (j * columns + i) * 3;
      positions[at] = xs[i];
      positions[at + 1] = heightAt(terrain, xs[i], z);
      positions[at + 2] = z;
    }
    if (spend('sample', columns)) yield;
  }
  const indices = new Uint32Array((columns - 1) * (zs.length - 1) * 6);
  let next = 0;
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const a = j * columns + i;
      const b = a + columns;
      if (!cut || !centreIsCut(positions, a, b, a + 1, cut)) {
        indices[next] = a;
        indices[next + 1] = b;
        indices[next + 2] = a + 1;
        next += 3;
      }
      if (!cut || !centreIsCut(positions, b, b + 1, a + 1, cut)) {
        indices[next] = b;
        indices[next + 1] = b + 1;
        indices[next + 2] = a + 1;
        next += 3;
      }
    }
    if (spend('vertex', 2 * columns)) yield;
  }
  return { positions, indices: next === indices.length ? indices : indices.subarray(0, next), xs, zs };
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
