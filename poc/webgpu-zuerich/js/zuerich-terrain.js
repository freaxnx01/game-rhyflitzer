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
  const { xs, zs } = terrainLines(terrain.hdr, box);
  const columns = xs.length;
  const positions = new Float32Array(columns * zs.length * 3);
  zs.forEach((z, j) => {
    xs.forEach((x, i) => positions.set([x, heightAt(terrain, x, z), z], (j * columns + i) * 3));
  });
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
