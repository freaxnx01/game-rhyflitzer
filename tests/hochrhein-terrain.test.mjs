// #1807: the Hochrhein's height model (#1802) -- the measured heightmap, the hand-traced hills, the drawn 16 m mesh
// and the 1 m cut / 4 m fit patches laid over it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTerrain } from '../hochrhein-terrain.js';
import { patchH } from '../world.js';
import { mulberry32 } from '../delivery.js';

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

// #2186: terrainH's body before the cell-number index -- kept here only as the equality test's reference, reading
// the same cutCells/fitCells/cutFlips registries by the string key it builds itself
function referenceTerrainH(t, x, z) {
  const G = t.grid, fx = (x - G.x0) / G.dx, fz = (z - G.z0) / G.dz;
  if ((t.cutCells.size || t.fitCells.size) && fx >= 0 && fz >= 0 && fx <= G.nx && fz <= G.nz) {
    const i = Math.min(Math.floor(fx), G.nx - 1), j = Math.min(Math.floor(fz), G.nz - 1), key = i + ',' + j, p = t.cutCells.get(key);
    if (p) return patchH(p, t.CUT_N, fx - i, fz - j, t.cutFlips.get(key));
    const q = t.fitCells.get(key); if (q) return patchH(q, t.FIT_N, fx - i, fz - j);
  }
  return t.meshH(x, z);
}

test('createTerrain: cutCells and fitCells are still plain Maps to the outside (instanceof, has, keys, iteration)', () => {
  const t = measured();
  t.cutCells.set('0,0', filled(t.CUT_N, 5));
  t.fitCells.set('1,0', filled(t.FIT_N, 7));
  assert.ok(t.cutCells instanceof Map);
  assert.ok(t.fitCells instanceof Map);
  assert.equal(t.cutCells.has('0,0'), true);
  assert.deepEqual([...t.cutCells.keys()], ['0,0']);
  assert.deepEqual([...t.cutCells].map(([k]) => k), ['0,0']);
  t.cutCells.delete('0,0');
  assert.equal(t.cutCells.size, 0);
  assert.equal(t.terrainH(3, 3), t.meshH(3, 3));
});

test('createTerrain: terrainH matches its pre-#2186 body bit-for-bit after random set/delete/clear on the patch registries', () => {
  const rng = mulberry32(2186);
  const t = measured();
  const cells = ['0,0', '1,0', '0,1', '1,1'];
  for (let step = 0; step < 60; step++) {
    const key = cells[Math.floor(rng() * cells.length)];
    const r = rng();
    if (r < 0.35) t.cutCells.set(key, filled(t.CUT_N, rng() * 20 - 10));
    else if (r < 0.45) t.cutCells.delete(key);
    else if (r < 0.75) t.fitCells.set(key, filled(t.FIT_N, rng() * 20 - 10));
    else if (r < 0.85) t.fitCells.delete(key);
    else if (r < 0.9) t.fitCells.clear();
    else if (rng() < 0.5 && t.cutCells.has(key)) t.cutFlips.set(key, new Uint8Array(t.CUT_N * t.CUT_N));
    else t.cutFlips.delete(key);
    for (let q = 0; q < 2000 / 60; q++) {
      const x = (rng() - 0.5) * 100, z = (rng() - 0.5) * 100;   // the grid spans 0..32; this reaches cell borders and outside too
      const got = t.terrainH(x, z), want = referenceTerrainH(t, x, z);
      assert.ok(Object.is(got, want), `terrainH(${x}, ${z}) = ${got}, reference = ${want}`);
    }
  }
});
