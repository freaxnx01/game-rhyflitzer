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
import { terrainLines, terrainSurface, withSkirts } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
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

// #1590: a flat 4 m grid at y = 12 over a 16 m box, and the centroids of its triangles.
const FLAT = { hdr: { x0: -8, z0: -8, step: 4, w: 5, h: 5 }, data: new Float32Array(25).fill(12) };
const FLAT_BOX = { x0: -8, z0: -8, x1: 8, z1: 8 };

function centroids({ positions, indices }) {
  const out = [];
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [0, 1, 2].map((k) => indices[t + k] * 3);
    const mean = (offset) => corners.reduce((sum, at) => sum + positions[at + offset], 0) / 3;
    out.push([mean(0), mean(1), mean(2)]);
  }
  return out;
}

// #1940: the cut is a list of shapes, each a convex ring plus a `drops` that says whether the ground inside it would show inside
// a tunnel. The ground is cut exactly along the ring, not by dropping whole 4 m triangles by their centroid.
const SQUARE = [[-3, -3], [3, -3], [3, 3], [-3, 3]];
const shapesOf = (ring, drops) => ({ shapesAt: () => [{ ring, drops }] });
const planArea = ({ positions, indices }) => {
  let sum = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    sum += Math.abs((positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2])
      - (positions[c] - positions[a]) * (positions[b + 2] - positions[a + 2])) / 2;
  }
  return sum;
};
// On the line one of the square's four edges lies on. A convex ring is cut off one half-plane at a time, so a piece beside the
// square can be split on an edge's line a little past the edge itself -- same surface, one triangle more. What may not happen is a
// new vertex inside the square: that would be a saw-tooth hole edge again.
const onSquareEdge = (x, z) => Math.abs(Math.abs(x) - 3) < 1e-9 || Math.abs(Math.abs(z) - 3) < 1e-9;

test('terrainSurface_withADroppingShape_cutsTheGroundExactlyAlongIt', () => {
  const cut = terrainSurface(FLAT, FLAT_BOX, shapesOf(SQUARE, () => true));
  // the 16 x 16 m box less the 6 x 6 m square, to the metre of a 36 m2 hole
  assert.ok(Math.abs(planArea(cut) - (256 - 36)) < 1e-9, `${planArea(cut)} m2 of ground, expected ${256 - 36}`);
  for (const [x, , z] of centroids(cut)) {
    assert.ok(Math.abs(x) > 3 - 1e-9 || Math.abs(z) > 3 - 1e-9, `triangle at (${x}, ${z}) stands over the tube`);
  }
});

test('terrainSurface_withADroppingShape_putsEveryNewVertexOnItsEdge', () => {
  const grid = terrainLines(FLAT.hdr, FLAT_BOX);
  const cut = terrainSurface(FLAT, FLAT_BOX, shapesOf(SQUARE, () => true));
  const added = cut.positions.length / 3 - grid.xs.length * grid.zs.length;
  assert.ok(added > 0, 'the cut added no vertices at all');
  for (let v = grid.xs.length * grid.zs.length; v < cut.positions.length / 3; v++) {
    const [x, y, z] = [cut.positions[v * 3], cut.positions[v * 3 + 1], cut.positions[v * 3 + 2]];
    assert.ok(onSquareEdge(x, z), `new vertex (${x}, ${z}) is not on an edge of the shape`);
    assert.ok(Math.abs(x) >= 3 - 1e-9 || Math.abs(z) >= 3 - 1e-9, `new vertex (${x}, ${z}) lies inside the hole`);
    assert.equal(y, 12, `new vertex (${x}, ${z}) is off the terrain plane`);
  }
});

test('terrainSurface_withAShapeThatDoesNotDrop_leavesTheAreaWhole', () => {
  const cut = terrainSurface(FLAT, FLAT_BOX, shapesOf(SQUARE, () => false));
  assert.ok(Math.abs(planArea(cut) - 256) < 1e-9, `${planArea(cut)} m2 of ground`);
});

test('terrainSurface_withADroppingShape_stillTakesSkirts', () => {
  const grid = terrainLines(FLAT.hdr, FLAT_BOX);
  const cut = terrainSurface(FLAT, FLAT_BOX, shapesOf(SQUARE, () => true));
  const skirted = withSkirts(cut, grid.xs.length, grid.zs.length, 3);
  // the skirt hangs off the box edge, which the cut never touches
  const lowest = Math.min(...Array.from({ length: skirted.positions.length / 3 }, (_, v) => skirted.positions[v * 3 + 1]));
  assert.equal(lowest, 9);
  assert.ok(skirted.indices.length > cut.indices.length);
});

test('terrainSurface_withoutCut_keepsEveryTriangle', () => {
  const lines = terrainLines(FLAT.hdr, FLAT_BOX);
  const whole = terrainSurface(FLAT, FLAT_BOX);
  assert.equal(whole.indices.length, (lines.xs.length - 1) * (lines.zs.length - 1) * 6);
  assert.equal(terrainSurface(FLAT, FLAT_BOX, null).indices.length, whole.indices.length);
});

// ---------------------------------------------------------------- #1989: the street cuttings in the terrain
import { createCuttingIndex } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';

// A trench in the 4 m grid: the ground is 0 inside |z| <= 6 and 3 beyond it, the road runs along +x from -40 to 40,
// and a cutting on each side digs it 7 m deep under a wall 7 m high.
const TRENCH_HDR = { x0: -48, z0: -48, step: 4, w: 25, h: 25 };
const TRENCH = {
  hdr: TRENCH_HDR,
  data: Float32Array.from({ length: 25 * 25 }, (_, k) => {
    const z = -48 + 4 * Math.floor(k / 25);
    return Math.abs(z) <= 6 ? 0 : 3;
  })
};
const TRENCH_BOX = { x0: -48, x1: 48, z0: -48, z1: 48 };
const trenchCuttings = [1, -1].map((side) => ({
  id: `1:${side}:0`, road: 1, hw: 4, side,
  pts: Array.from({ length: 41 }, (_, k) => [-40 + 2 * k, 0, 0, 7])
}));
const trenchIndex = createCuttingIndex(trenchCuttings);
const withTrench = (lift) => terrainSurface(TRENCH, TRENCH_BOX, {
  shapesAt: (x, z) => trenchIndex.shapesAt(x, z),
  liftAt: lift ? (x, z, y) => trenchIndex.liftAt(x, z, y) : undefined
});

test('terrainSurfaceSteps_withALift_liftsTheBenchBehindTheWall', () => {
  const lifted = withTrench(true);
  let liftedCount = 0;
  for (let v = 0; v < lifted.positions.length / 3; v++) {
    const [x, y, z] = [lifted.positions[v * 3], lifted.positions[v * 3 + 1], lifted.positions[v * 3 + 2]];
    const lat = Math.abs(z);   // both sides of the trench carry a cutting
    if (x < -40 - 1e-9 || x > 40 + 1e-9) continue;
    if (lat >= 1.5 - 1e-9 && lat <= 12 + 1e-9) {
      liftedCount++;
      assert.ok(y >= 7 - 1e-6, `vertex (${x}, ${z}) left at ${y}`);
    }
  }
  assert.ok(liftedCount >= 60, `${liftedCount} lifted vertices`);
});

test('terrainSurfaceSteps_corridorsAreCutOutExactly', () => {
  const lifted = withTrench(true);
  for (const [x, , z] of centroids(lifted)) {
    assert.ok(x < -40 - 1e-6 || x > 40 + 1e-6 || Math.abs(z) > 5.5 + 1e-6,
      `triangle centroid (${x}, ${z}) lies in a corridor`);
  }
  // the box, less both corridors (|z| <= 5.5 over x -40 .. 40): cut exactly along the walls, nothing more
  const expected = 96 * 96 - 80 * 11;
  assert.ok(Math.abs(planArea(lifted) - expected) < 1e-3, `${planArea(lifted)} m2 of ground, expected ${expected}`);
});

test('terrainSurfaceSteps_withoutALift_keepsTheGridHeights', () => {
  const plain = withTrench(false);
  const lifted = withTrench(true);
  // the bench vertex (x 0, z 8) keeps the terrain's 3 m without the lift, and stands at the wall's 7 m with it
  const at = (surface, x, z) => {
    for (let v = 0; v < surface.positions.length / 3; v++) {
      if (Math.abs(surface.positions[v * 3] - x) < 1e-9 && Math.abs(surface.positions[v * 3 + 2] - z) < 1e-9) {
        return surface.positions[v * 3 + 1];
      }
    }
    return null;
  };
  assert.equal(at(plain, 0, 8), 3, 'the bench keeps the terrain height without the lift');
  assert.equal(at(lifted, 0, 8), 7, 'the lift raises the bench to the wall top');
  // and nothing else changed: every original grid vertex outside the corridors keeps its own terrain height
  const gridCount = terrainLines(TRENCH_HDR, TRENCH_BOX).xs.length * terrainLines(TRENCH_HDR, TRENCH_BOX).zs.length;
  for (let v = 0; v < Math.min(gridCount, plain.positions.length / 3); v++) {
    const [x, z] = [plain.positions[v * 3], plain.positions[v * 3 + 2]];
    if (Math.abs(z) <= 5.5 + 1e-6 && x >= -40 - 1e-6 && x <= 40 + 1e-6) continue;   // inside the corridor: dropped
    assert.ok(Math.abs(plain.positions[v * 3 + 1] - heightAt(TRENCH, x, z)) < 1e-4, `vertex (${x}, ${z})`);
  }
});
