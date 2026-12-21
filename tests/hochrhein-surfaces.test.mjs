// #1808: the Hochrhein's drawn surfaces (#1802) -- the road ribbons, the centre-line streams and the junction discs
// the world build registers, and the heights they answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridAdd } from '../world.js';
import { createSurfaces } from '../hochrhein-surfaces.js';

// a straight 20 m strip along +z, 8 m wide, rising from 1 m on its left edge to 3 m on its right one
const strip = (over = {}) => ({ pts: [[0, 0], [0, 20]], hw: 4, hl: [1, 1], hr: [3, 3], ...over });

// a flat 12 x 12 m square at y = 3, as two triangles -- #2275: a junction disc registers its unique vertices
// (verts) plus the shared index into them, not every triangle corner expanded
const FLAT_VERTS = Float64Array.from([-6, 3, -6, 6, 3, -6, -6, 3, 6, 6, 3, 6]);
const FLAT_INDEX = Uint16Array.from([0, 1, 2, 1, 3, 2]);

test('createSurfaces: a registered strip answers its height between its edges', () => {
  const surfaces = createSurfaces({ terrainH: () => -Infinity, eraOn: () => false });
  surfaces.registerSurface(strip());
  assert.ok(Math.abs(surfaces.roadSurfH(0, 10) - 2) < 1e-9, `mid height was ${surfaces.roadSurfH(0, 10)}`);
  assert.equal(surfaces.roadSurfH(9, 10), -Infinity);   // 5 m off the strip's own edge
});

test('createSurfaces: a modern strip vanishes while the era is on, live', () => {
  let era = false;
  const surfaces = createSurfaces({ terrainH: () => -Infinity, eraOn: () => era });
  surfaces.registerSurface(strip({ modern: true }));
  assert.ok(surfaces.roadSurfH(0, 10) > -Infinity);
  era = true;
  assert.equal(surfaces.roadSurfH(0, 10), -Infinity);
});

test('createSurfaces: roadTopH is the higher of the terrain and the ribbon', () => {
  const low = createSurfaces({ terrainH: () => 0, eraOn: () => false });
  low.registerSurface(strip());
  assert.ok(Math.abs(low.roadTopH(0, 10) - 2) < 1e-9);
  const high = createSurfaces({ terrainH: () => 10, eraOn: () => false });
  high.registerSurface(strip());
  assert.equal(high.roadTopH(0, 10), 10);
});

test('createSurfaces: a disc answers inside its radius only', () => {
  const surfaces = createSurfaces({ terrainH: () => -Infinity, eraOn: () => false });
  const d = { x: 0, z: 0, r: 5, verts: FLAT_VERTS, index: FLAT_INDEX, modern: false };
  gridAdd(surfaces.discGrid, -5, -5, 5, 5, d);
  assert.equal(surfaces.discSurfH(0, 0), 3);
  assert.equal(surfaces.discSurfH(8, 0), -Infinity);
});

test('createSurfaces: streamNameAt names the stream within its half width', () => {
  const surfaces = createSurfaces({ terrainH: () => -Infinity, eraOn: () => false });
  surfaces.registerSurface(strip({ name: 'Sissle' }), surfaces.streamGrid);
  assert.equal(surfaces.streamNameAt(1, 10), 'Sissle');
  assert.equal(surfaces.streamNameAt(10, 10), '');
  assert.equal(surfaces.roadSurfH(0, 10), -Infinity);   // a stream is not a road surface
  assert.ok(surfaces.streamH(0, 10) > -Infinity);
});
