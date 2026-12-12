// #1541: the drawn terrain is the height data's own triangles, and heightAt (buildings, roads, the car, the patrol) samples
// exactly those triangles. The old mesh had a vertex every 8 m over the 4 m data and heightAt was bilinear, so the drawn ground
// cut into facades and covered roads (Seilergraben, Münstergasse) that stood on the data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { sliceWorld, SLICE, MARGIN, expandBox } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { heightAt, roadRibbon } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { prepareWater } from '../poc/webgpu-zuerich/js/zuerich-water.js';
import { terrainLines, terrainSurface } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { terrainMesh, checkBuilding, checkRoad } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';

const world = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url)));
const terrain = parseMmh(fs.readFileSync(new URL('./fixtures/poc-zuerich/terrain.mmh', import.meta.url)));
const slice = sliceWorld(world);
slice.water = prepareWater(slice, terrain);
const box = expandBox(SLICE, MARGIN);
const surface = terrainSurface(terrain, box);
const ground = (x, z) => heightAt(terrain, x, z);
const drawn = { ground, mesh: terrainMesh(terrain, box) };

// mulberry32, so the random points are the same on every run
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lastAtOrBelow = (lines, value) => {
  let k = 0;
  while (k < lines.length - 2 && lines[k + 1] <= value) k++;
  return k;
};

// The height of the drawn triangles at (x, z), read from the surface's own positions and index buffer (not from heightAt's maths):
// the cell's two triangles, whichever holds the point by its barycentric weights.
function drawnHeight({ positions, indices, xs, zs }, x, z) {
  const i = lastAtOrBelow(xs, x);
  const j = lastAtOrBelow(zs, z);
  const cell = (j * (xs.length - 1) + i) * 6;
  for (const first of [cell, cell + 3]) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[first + k] * 3);
    const det = (positions[b + 2] - positions[c + 2]) * (positions[a] - positions[c]) + (positions[c] - positions[b]) * (positions[a + 2] - positions[c + 2]);
    const wa = ((positions[b + 2] - positions[c + 2]) * (x - positions[c]) + (positions[c] - positions[b]) * (z - positions[c + 2])) / det;
    const wb = ((positions[c + 2] - positions[a + 2]) * (x - positions[c]) + (positions[a] - positions[c]) * (z - positions[c + 2])) / det;
    const wc = 1 - wa - wb;
    if (wa >= -1e-9 && wb >= -1e-9 && wc >= -1e-9) return wa * positions[a + 1] + wb * positions[b + 1] + wc * positions[c + 1];
  }
  throw new Error(`no triangle holds ${x}, ${z}`);
}

test('terrainLines_zuerichBox_areTheDataLinesPlusTheBoxEdges', () => {
  const { xs, zs } = terrainLines(terrain.hdr, box);
  assert.equal(xs[0], box.x0);
  assert.equal(xs[xs.length - 1], box.x1);
  assert.equal(xs.length, terrain.hdr.w + 2);
  assert.equal(zs.length, terrain.hdr.h + 2);
  for (let k = 1; k < xs.length - 1; k++) assert.equal(xs[k], terrain.hdr.x0 + (k - 1) * terrain.hdr.step);
});

test('terrainSurface_zuerich_hasOneVertexPerDataPointPlusTheEdgeRing', () => {
  assert.equal(surface.positions.length / 3, (terrain.hdr.w + 2) * (terrain.hdr.h + 2));
  assert.equal(surface.indices.length, (terrain.hdr.w + 1) * (terrain.hdr.h + 1) * 6);
});

test('terrainSurface_randomPoints_drawnGroundAndHeightAtAgreeWithin5cm', () => {
  const next = random(1541);
  let worst = 0;
  for (let k = 0; k < 20000; k++) {
    const x = box.x0 + next() * (box.x1 - box.x0);
    const z = box.z0 + next() * (box.z1 - box.z0);
    worst = Math.max(worst, Math.abs(drawnHeight(surface, x, z) - heightAt(terrain, x, z)));
  }
  assert.ok(worst < 0.05, `worst ${worst} m`);
});

// The centre of every drawn triangle, read from the surface's own index buffer.
function centroids({ positions, indices }) {
  const out = [];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    out.push([0, 1, 2].map((axis) => (positions[a + axis] + positions[b + axis] + positions[c + axis]) / 3));
  }
  return out;
}

// #1590: over a tunnel tube the hill would cover the tube and its portal, so the terrain stage leaves out every triangle whose
// centre the tunnel index cuts away (cutsTerrain). The vertices stay: the skirt is built from the same grid.
test('terrainSurface_withCut_dropsTrianglesOverTube', () => {
  const hdr = { x0: -20, z0: -20, step: 4, w: 11, h: 11 };
  const flat = { hdr, data: new Float32Array(hdr.w * hdr.h).fill(12) };
  const plain = { x0: -20, x1: 20, z0: -20, z1: 20 };
  const whole = terrainSurface(flat, plain);
  const { xs, zs } = terrainLines(hdr, plain);
  assert.equal(whole.indices.length, (xs.length - 1) * (zs.length - 1) * 6);
  assert.ok(centroids(whole).some(([, , z]) => Math.abs(z) < 3.5), 'the whole surface covers the tube');

  const open = terrainSurface(flat, plain, (x, z, y) => Math.abs(z) < 3.5 && y === 12);
  assert.deepEqual(centroids(open).filter(([, , z]) => Math.abs(z) < 3.5), []);
  assert.ok(open.indices.length > 0, 'the ground beside the tube is still drawn');
  assert.ok(open.indices.length < whole.indices.length, 'nothing was cut away');
  assert.equal(open.positions.length, whole.positions.length);
});

test('terrainSurface_triangles_faceUp', () => {
  const { positions, indices } = surface;
  for (let t = 0; t < indices.length; t += 3 * 997) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    // y of (b - a) x (c - a)
    const ny = (positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a]) - (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]);
    assert.ok(ny > 0, `triangle ${t / 3} faces down`);
  }
});

test('heightAt_bumpOnADataPoint_isAPyramidOverItsTriangles', () => {
  const hdr = { x0: -40, z0: -40, step: 4, w: 21, h: 21 };
  const data = new Float32Array(hdr.w * hdr.h);
  data[10 * hdr.w + 11] = 4;   // x 4, z 0
  const bump = { hdr, data };
  assert.equal(heightAt(bump, 4, 0), 4);
  assert.equal(heightAt(bump, 2, 0), 2);
  // cell centres, where bilinear gives 1 m: south-west of the bump (z grows south) the cell's diagonal ends on it, 2 m halfway;
  // north-west the diagonal misses it and the centre lies on the flat triangle
  assert.ok(Math.abs(heightAt(bump, 2, 2) - 2) < 1e-9, heightAt(bump, 2, 2));
  assert.ok(Math.abs(heightAt(bump, 2, -2) - 0) < 1e-9, heightAt(bump, 2, -2));
});

test('roadRibbon_longSegment_getsAVertexPairAtLeastEvery2m', () => {
  const { positions, uvs } = roadRibbon([[0, 0], [9, 0]], 4);
  assert.equal(positions.length / 6, 6);   // 9 m in 5 parts of 1.8 m
  assert.ok(Math.abs(uvs[uvs.length - 1] - 9) < 1e-6);
  for (let k = 1; k < positions.length / 6; k++) assert.ok(positions[k * 6] - positions[(k - 1) * 6] <= 2 + 1e-9);
});

test('checkRoad_seilergrabenAndMuenstergasse_lieOnTheDrawnGround', () => {
  // the patrol from Limmatquai flagged these (Seilergraben 145204590: 2.0 m, 576802235: 4.1 m, Münstergasse 134667382: 2.5 m)
  for (const id of [145204590, 576802235, 134667382]) {
    assert.equal(checkRoad(slice.roads.find((r) => r.id === id), drawn), null, String(id));
  }
});

test('checkBuilding_nearSeilergraben_drawnGroundNoLongerClimbsTheFacade', () => {
  // the 8 m mesh stood 1.9 and 3.8 m over these houses' floors; the data itself does not
  for (const id of [104474412, 40478435]) {
    assert.deepEqual(checkBuilding(slice.buildings.find((b) => b.id === id), drawn), [], String(id));
  }
});
