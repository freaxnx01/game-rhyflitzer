// #1807: the Hochrhein's height model (#1802) -- the measured heightmap, the hand-traced hills, the drawn 16 m mesh
// and the 1 m cut / 4 m fit patches laid over it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTerrain } from '../hochrhein-terrain.js';

// a 4 x 4 sdf of 8 m samples, so terrainGrid lays 2 x 2 cells of 16 m over it (x and z from 0 to 32)
// no `data`: createTerrain hands the sdf to terrainGrid, which reads only its extent
const SDF = { x0: 0, z0: 0, step: 8, w: 4, h: 4 };

// measured terrain whose height is exactly x + 2z, so every interpolation along the way must answer that
function linearReal() {
  const hdr = { x0: 0, z0: 0, step: 8, w: 4, h: 4 }, data = new Float32Array(hdr.w * hdr.h);
  for (let j = 0; j < hdr.h; j++) for (let i = 0; i < hdr.w; i++) data[j * hdr.w + i] = i * hdr.step + 2 * j * hdr.step;
  return { hdr, data };
}

const measured = (over = {}) => createTerrain({ sdf: SDF, real: linearReal(), hasLayout: true, handFallback: false, riverDist: () => 1e9, scale: 2.54, ...over });
const filled = (n, h) => new Float32Array((n + 1) * (n + 1)).fill(h);

// where the made-up hills' Fricktal term is at full height (py = 1620 with scale 2.54), far from the water
const HILL = [0, (1620 - 500) * 2.54];

test('createTerrain: meshH interpolates a linear base exactly', () => {
  const terrain = measured();
  assert.ok(Math.abs(terrain.baseH(8, 8) - 24) < 1e-9);
  assert.ok(Math.abs(terrain.meshH(8, 8) - 24) < 1e-9, `meshH was ${terrain.meshH(8, 8)}`);
});

test('createTerrain: terrainH reads the 1 m cut patch of the cell it is in, the mesh in the next one', () => {
  const terrain = measured();
  terrain.cutCells.set('0,0', filled(terrain.CUT_N, 5));
  assert.equal(terrain.terrainH(3, 3), 5);
  assert.equal(terrain.terrainH(20, 3), terrain.meshH(20, 3));
});

test('createTerrain: terrainH reads the 4 m fit only where no cut patch is', () => {
  const terrain = measured();
  terrain.cutCells.set('0,0', filled(terrain.CUT_N, 5));
  terrain.fitCells.set('0,0', filled(terrain.FIT_N, 7));
  terrain.fitCells.set('1,0', filled(terrain.FIT_N, 7));
  assert.equal(terrain.terrainH(3, 3), 5);
  assert.equal(terrain.terrainH(20, 3), 7);
});

test('createTerrain: unfittedH answers the ground before the cut where cutBase has it', () => {
  const terrain = measured();
  terrain.cutCells.set('0,0', filled(terrain.CUT_N, 5));
  assert.equal(terrain.unfittedH(3, 3), 5);
  terrain.cutBase.set('0,0', filled(terrain.CUT_N, 2));
  assert.equal(terrain.unfittedH(3, 3), 2);
  assert.equal(terrain.terrainH(3, 3), 5);
});

test('createTerrain: terrainH outside the grid is baseH', () => {
  const terrain = measured();
  terrain.cutCells.set('0,0', filled(terrain.CUT_N, 5));
  assert.equal(terrain.terrainH(-100, -100), terrain.baseH(-100, -100));
});

// #2146: the light graphics profile halves the fit lattice density (FIT_N 4 -> 2)
test('createTerrain: FIT_N defaults to 4', () => {
  assert.equal(measured().FIT_N, 4);
});

test('createTerrain: FIT_N follows the fitN option', () => {
  assert.equal(measured({ fitN: 2 }).FIT_N, 2);
});

test('createTerrain: baseH is flat in a laid-out region without measured terrain unless it is hand-traced', () => {
  assert.equal(measured({ real: null }).baseH(...HILL), 0);
  assert.ok(measured({ real: null, handFallback: true }).baseH(...HILL) > 100);
});

test('createTerrain: the hand-traced hills are flat at the river', () => {
  const hills = (riverDist) => measured({ real: null, hasLayout: false, riverDist }).baseH(...HILL);
  assert.ok(hills(() => 1e9) > 100);
  assert.equal(hills(() => -10), 0);
});
