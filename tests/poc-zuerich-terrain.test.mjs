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
import { terrainLines, terrainSurface, withSkirts, surfaceHeightAt } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { createCuttingIndex } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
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

// #1989: a street cutting lifts the grid points behind its wall to the top and the corridor between the walls is cut out
// exactly, as a tunnel's footprint is. The ditch is a flat 4 m grid at y = 5 over a 40 m box with one cutting along x whose top
// stands at 12: the wall line lies at lat = hw + kerb = 5.5 and the probe the top was read at 12 m out.
const DITCH = { hdr: { x0: -20, z0: -20, step: 4, w: 11, h: 11 }, data: new Float32Array(121).fill(5) };
const DITCH_BOX = { x0: -20, z0: -20, x1: 20, z1: 20 };
const DITCH_CUTTING = { id: '1:1:0', road: 1, hw: 4, side: 1, pts: [[-20, 0, 5, 12], [0, 0, 5, 12], [20, 0, 5, 12]] };
const ditchIndex = createCuttingIndex([DITCH_CUTTING]);
const ditchCut = { shapesAt: ditchIndex.shapesAt, liftAt: ditchIndex.liftAt };

test('terrainSurface_withACuttingLift_raisesEveryGridPointBehindTheWall', () => {
  const lifted = terrainSurface(DITCH, DITCH_BOX, ditchCut);
  const grid = terrainLines(DITCH.hdr, DITCH_BOX);
  let raised = 0;
  for (let v = 0; v < grid.xs.length * grid.zs.length; v++) {
    const [, y, z] = [lifted.positions[v * 3], lifted.positions[v * 3 + 1], lifted.positions[v * 3 + 2]];
    if (z >= 1.5 && z <= 12) {
      assert.equal(y, 12, `the grid point at z ${z} was not lifted to the top of the wall`);
      raised++;
    } else {
      assert.equal(y, 5, `the grid point at z ${z} was lifted and should not have been`);
    }
  }
  assert.ok(raised > 20, `${raised} grid points lifted`);
});

test('terrainSurface_withACuttingLift_leavesNoGroundInTheCorridor', () => {
  const lifted = terrainSurface(DITCH, DITCH_BOX, ditchCut);
  for (const [x, , z] of centroids(lifted)) {
    assert.ok(z <= -4 || z >= 5.5 || x < -20 || x > 20, `a triangle stands at (${x}, ${z}), inside the corridor`);
  }
});

test('terrainSurface_withoutALift_keepsTheGridHeights', () => {
  const plain = terrainSurface(DITCH, DITCH_BOX, { shapesAt: ditchIndex.shapesAt });
  const grid = terrainLines(DITCH.hdr, DITCH_BOX);
  for (let v = 0; v < grid.xs.length * grid.zs.length; v++) assert.equal(plain.positions[v * 3 + 1], 5);
});

// #2391: a narrow cutting whose grid row at z = 4 stands inside the corridor (lat 1.5). It is lifted for the bench behind the wall
// (z = 6 on), but its triangles also reach over the far carriageway edge (z = 0.5): the ground there must not tilt up with it.
const NARROW = createCuttingIndex([{ id: '1:1:0', road: 1, hw: 2, side: 1, pts: [[-20, 2.5, 5, 12], [0, 2.5, 5, 12], [20, 2.5, 5, 12]] }]);

test('terrainSurface_withANarrowCutting_theGroundAcrossTheRoadStaysAndTheBenchIsLevel', () => {
  const { positions, indices } = terrainSurface(DITCH, DITCH_BOX, NARROW);
  const heights = { across: [], bench: [] };
  for (const v of indices) {
    const [y, z] = [positions[v * 3 + 1], positions[v * 3 + 2]];
    if (z <= 0.5 + 1e-3) heights.across.push(y);
    if (z >= 6 - 1e-3 && z <= 12) heights.bench.push(y);
  }
  assert.ok(heights.across.length > 0 && heights.bench.length > 0);
  assert.ok(heights.across.every((y) => Math.abs(y - 5) < 1e-3), `the ground across the road rises to ${Math.max(...heights.across)}`);
  assert.ok(heights.bench.every((y) => Math.abs(y - 12) < 1e-3), `the bench sags to ${Math.min(...heights.bench)}`);
});

// Two triangles that share an edge move its cut points alike: no two drawn vertices at one plan point differ in height.
test('terrainSurface_withANarrowCutting_opensNoCrack', () => {
  const { positions, indices } = terrainSurface(DITCH, DITCH_BOX, NARROW);
  const seen = new Map();
  for (const v of new Set(indices)) {
    const key = `${positions[v * 3].toFixed(3)} ${positions[v * 3 + 2].toFixed(3)}`;
    const y = positions[v * 3 + 1];
    assert.ok(Math.abs((seen.get(key) ?? y) - y) < 1e-3, `a crack at ${key}: ${seen.get(key)} against ${y}`);
    seen.set(key, y);
  }
});

// Weinbergstrasse wedge: a skirt hangs off the drawn ground's edge only. A cutting that crosses the box edge cut the
// corridor out of the surface, but the skirt still hung off the grid edge through it -- from the road vertex up to the
// lifted bench vertex -- and stood as a vertical triangle over the carriageway at the tile seam.
const skirtTops = (skirted, n, from) => {
  const tops = [];
  for (let k = from; k < skirted.indices.length; k += 3) {
    const corners = [skirted.indices[k], skirted.indices[k + 1], skirted.indices[k + 2]];
    const top = corners.filter((v) => v < n);
    if (top.length === 2) tops.push(top.map((v) => [skirted.positions[v * 3], skirted.positions[v * 3 + 1], skirted.positions[v * 3 + 2]]));
  }
  return tops;
};

test('withSkirts_cuttingAcrossTheBoxEdge_hangsNoSkirtOverTheCorridor', () => {
  const lifted = terrainSurface(DITCH, DITCH_BOX, ditchCut);
  const n = lifted.positions.length / 3;
  const skirted = withSkirts(lifted, lifted.xs.length, lifted.zs.length, 3);
  const tops = skirtTops(skirted, n, lifted.indices.length);
  for (const edge of tops) {
    for (const [x, y, z] of edge) {
      assert.ok(z <= -4 + 1e-6 || z >= 5.5 - 1e-6, `a skirt hangs from (${x}, ${y}, ${z}), inside the corridor`);
    }
  }
  // and it still closes the whole drawn edge: on the east edge 40 m of box less the 9.5 m corridor
  const east = tops.filter((edge) => edge.every(([x]) => Math.abs(x - 20) < 1e-6));
  const length = east.reduce((sum, [a, b]) => sum + Math.abs(b[2] - a[2]), 0);
  assert.ok(Math.abs(length - 30.5) < 1e-6, `${length} m of skirt on the east edge, expected 30.5`);
});

// ---- #2621: surfaceHeightAt ----
// The height of the drawn surface at a point -- the patrol's measure against the road ribbons (Gelände über
// Fahrbahn, zuerich-patrol-checks.js): the triangle that covers the point, interpolated barycentrically; null
// where the cut opened the ground (a tube, a corridor). One test per half of that contract:
test('surfaceHeightAt_flatGround_isTheHeightAt', () => {
  const whole = terrainSurface(terrain, box);
  for (const [x, z] of [[3, -7], [-44, 23], [100.3, -212.8], [7.7, 3.1]]) {
    assert.ok(Math.abs(surfaceHeightAt(whole, x, z) - ground(x, z)) < 1e-6,
      `(${x}, ${z}): ${surfaceHeightAt(whole, x, z)} against ${ground(x, z)}`);
  }
  assert.equal(surfaceHeightAt(whole, 2000, 2000), null, 'a point outside the box');
});

test('surfaceHeightAt_cutHole_isNullInsideAndTheGroundOutside', () => {
  const cut = terrainSurface(FLAT, FLAT_BOX, shapesOf(SQUARE, () => true));
  assert.equal(surfaceHeightAt(cut, 0, 0), null, 'the hole is open');
  assert.equal(surfaceHeightAt(cut, 2.9, 2.9), null, 'inside the square');
  assert.ok(Math.abs(surfaceHeightAt(cut, 4, 4) - 12) < 1e-6, 'the ground beside the cut');
  assert.ok(Math.abs(surfaceHeightAt(cut, 7, 0) - 12) < 1e-6, 'the ground beyond the cut');
  assert.equal(surfaceHeightAt(cut, 20, 20), null, 'outside the box');
});
