// PoC Zürich (#2073): what the two Milchbuck ramp mouths draw beside the ground -- the cutting of portal 40 and the closing wall
// of portal 49. Measured before anything was changed (docs/ai-notes/2026-12-14-milchbuck-cutting-measure.md); these are the checks
// the measured numbers turned into. Over the committed frame, like poc-zuerich-portals-data.test.mjs: data/index.json's tiles,
// data/tunnels.json, the baked data/portals.json and, since #2123, the baked data/cuttings.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PORTAL, toWorld, toLocal } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { createCuttingIndex } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { terrainSurface } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { tileOf, tileId, tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { gradeTile, gradedHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { tileHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-heights.js';
import { cutOf } from '../poc/webgpu-zuerich/js/zuerich-tile-mesh.js';
import { bakePortals } from '../poc/webgpu-zuerich/tools/portals.mjs';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const frame = JSON.parse(readFileSync(new URL('index.json', DATA), 'utf8'));
// #2858: the committed walls stand on the ground with the rail bed and the road bed in it. These checks are the batter's, on the ground without them,
// so they read the portals as that ground has them; poc-zuerich-portal-rim.test.mjs holds the finished ones on the page's ground.
const { portals } = bakePortals(undefined, { finished: false });
const rawAt = tileHeightAt(frame, (id) => {
  const file = new URL(`tiles/${id}.zth`, DATA);
  return existsSync(file) ? readFileSync(file) : null;
});
// #2876: the ground the walls are baked on has the streets beside a gallery on their own level; only where such a street lies, a cell has no four corners at the frame's edge
const gradedAt = gradedHeightAt(rawAt, { x0: frame.tile.x0, z0: frame.tile.z0, step: frame.step }, portals.flatMap((portal) => portal.street ?? []));
const groundAt = (x, z) => (touchesAStreet(x, z) ? gradedAt : rawAt)(x, z);

// #2876: the streets beside the gallery and before portal 41 lie on their own level now (`street`), not on the slope the 4 m grid smears over them. The survey
// (swissALTI3D 0.5 m) has a wall of 6 to 8 m right beside them, upright within 1 to 3 m; the grid holds it within one cell, 1.85 m per m at most. The
// limit of 1:1 stays for all ground but the cells that touch such a street point.
const STREET_WALL = 1.9;   // m per m
const streetPoints = new Set(portals.flatMap((portal) => portal.street ?? []).map(([x, z]) => `${x} ${z}`));
function touchesAStreet(x, z) {
  const [i, j] = [Math.floor((x - frame.tile.x0) / frame.step), Math.floor((z - frame.tile.z0) / frame.step)];
  return [[0, 0], [1, 0], [0, 1], [1, 1]].some(([di, dj]) => streetPoints.has(`${frame.tile.x0 + (i + di) * frame.step} ${frame.tile.z0 + (j + dj) * frame.step}`));
}
// How steep a place is by its limit: over 1 is too steep.
const overLimit = (slope, limit, ...places) => slope / (places.some(([x, z]) => touchesAStreet(x, z)) ? STREET_WALL : limit);

const MOUTH_SAMPLE = PORTAL.bake;   // m between the samples across a closing wall: the grid the bake walks itself
const ROUNDING = 0.005;             // m: half the step the baked heights are rounded to (round2), so a comparison may miss by that

// The ground under the whole width of an open portal's closing wall: the merged openings plus PORTAL.close on each side, at the
// mouth line. NaN (outside the loaded tiles) is left out, the way the bake's Math.min over the same samples skips it.
function groundUnderClosingWall(portal) {
  const from = portal.openings[0][0] - PORTAL.close;
  const to = portal.openings[portal.openings.length - 1][1] + PORTAL.close;
  const ys = [];
  const count = Math.ceil((to - from) / MOUTH_SAMPLE);   // #2876: as the bake spreads them, both ends included: an opening need not be whole metres wide
  for (let k = 0; k <= count; k++) {
    const y = groundAt(...toWorld(portal, 0, from + ((to - from) * k) / count));
    if (Number.isFinite(y)) ys.push(y);
  }
  return ys;
}

const openPortals = portals.filter((portal) => portal.cls === 'open');

/**
 * #2073: an open portal's closing wall used to stand from the tube's own floor up to `top`, whatever the ground beside the mouth
 * did. At the Milchbuck mouth (portal 49) the ground falls from 35.01 m on the hill side to 30.14 m on the valley side while the
 * floor lies at 31.53 m, so its outer pier -- 2 m wide and 6 m tall -- hung 1.39 m over the ground: the dark plate the issue
 * reports sticking out beside the right portal. The baked `foot` is where the wall really reaches down to.
 */
test('test_openPortal_closingWall_reachesDownToTheGround', () => {
  for (const portal of openPortals) {
    const ys = groundUnderClosingWall(portal);
    assert.ok(ys.length > 0, `portal ${portal.id}: no tile under its mouth`);
    const lowest = Math.min(...ys);
    assert.ok(typeof portal.foot === 'number', `portal ${portal.id}: no baked foot`);
    assert.ok(portal.foot <= lowest + ROUNDING,
      `portal ${portal.id}: the closing wall stands ${(portal.foot - lowest).toFixed(2)} m over the ground (foot ${portal.foot}, lowest ground ${lowest.toFixed(2)})`);
  }
});

// The wall is let into the ground, not sunk to the bottom of the valley: it reaches down to the lowest ground it spans and no
// further, so it is still the tube's floor that the mouth itself stands on.
test('test_openPortal_closingWall_footIsNotBelowTheGroundItSpans', () => {
  for (const portal of openPortals) {
    const lowest = Math.min(...groundUnderClosingWall(portal));
    assert.ok(portal.foot >= Math.min(lowest, portal.floor) - ROUNDING,
      `portal ${portal.id}: foot ${portal.foot} is under both the ground (${lowest.toFixed(2)}) and the floor (${portal.floor})`);
  }
});

// A buried mouth gets no wall at all, and a hill portal's head wall stands on its own cutting's apron: neither has a foot to bake.
test('test_hillAndBuriedPortals_haveNoClosingWallFoot', () => {
  for (const portal of portals.filter((p) => p.cls !== 'open')) {
    assert.equal(portal.foot, null, `portal ${portal.id} (${portal.cls}) has a closing wall foot`);
  }
});

// ---- H1: the ground beside a hill portal's wing walls ----
// The drawn terrain of the tiles, built the way the page loads them (the batter written into the heights) over the tunnel index,
// and asked for its height at a point; null where no triangle covers it (a tube or a cutting opened it).
// #2073's three tests read this build, the one they were written over: the street cuttings' corridors cross it elsewhere too (a
// needle of a clip, 1 m long and 6 mm wide, beside the Ulmberg footpath portal 36, closed since #2837) that is no business of the batter this file
// holds to its limits -- the #2123 region checks below read the page's own build instead.
const tunnelIndex = createTunnelIndex(JSON.parse(readFileSync(new URL('tunnels.json', DATA), 'utf8')).tunnels, portals);
const surfaces = new Map();

function surfaceOf(x, z) {
  const cell = tileOf(x, z, frame.tile);
  const id = tileId(cell.i, cell.j);
  if (!surfaces.has(id)) {
    const heights = parseZth(readFileSync(new URL(`tiles/${id}.zth`, DATA)));
    gradeTile(heights, portals);   // as the page loads a tile (zuerich-tiled-world.js)
    surfaces.set(id, terrainSurface(heights, tileBox(cell.i, cell.j, frame.tile), tunnelIndex));
  }
  return surfaces.get(id);
}

// The drawn triangles of `surface` whose plan box touches (x, z), as [[x, y, z] x 3].
function trianglesNear(surface, x, z, reach) {
  const { positions, indices } = surface;
  const out = [];
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [0, 1, 2].map((k) => [positions[indices[t + k] * 3], positions[indices[t + k] * 3 + 1], positions[indices[t + k] * 3 + 2]]);
    const xs = corners.map((p) => p[0]);
    const zs = corners.map((p) => p[2]);
    if (Math.min(...xs) > x + reach || Math.max(...xs) < x - reach || Math.min(...zs) > z + reach || Math.max(...zs) < z - reach) continue;
    out.push(corners);
  }
  return out;
}

// The height `surface`'s drawn triangles give at (x, z); null where none covers it.
function heightOnSurface(surface, x, z) {
  for (const [a, b, c] of trianglesNear(surface, x, z, 0)) {
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(det) < 1e-12) continue;
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
    const l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
    const l3 = 1 - l1 - l2;
    if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) return l1 * a[1] + l2 * b[1] + l3 * c[1];
  }
  return null;
}

function drawnHeight(x, z) {
  return heightOnSurface(surfaceOf(x, z), x, z);
}

const hillPortals = portals.filter((portal) => portal.cls === 'hill');
const MAX_STEP = 1.0;     // m between two 1 m samples: steeper than 1:1 reads as a cliff of 4 m triangles, not as a batter
const OUTSIDE = 1;        // m outside the cutting's side the ground is sampled at
const SAMPLE = 1;         // m between the samples from the face to the front

// A cutting's two sides in its own frame: the lateral offset of each at depth d (face left/right to front left/right, ring order).
function ringSidesOf(portal) {
  const [faceLeft, faceRight, frontRight, frontLeft] = portal.ring.map(([x, z]) => toLocal(portal, x, z));
  const at = (face, front, d) => face.lat + ((front.lat - face.lat) * (d - face.d)) / ((front.d - face.d) || 1);
  return [(d) => at(faceLeft, frontLeft, d), (d) => at(faceRight, frontRight, d)];
}

// The lines OUTSIDE m outside each side.
function sidesOf(portal) {
  const [left, right] = ringSidesOf(portal);
  return [(d) => left(d) - OUTSIDE, (d) => right(d) + OUTSIDE];
}

// The worst step between two consecutive samples of the drawn ground OUTSIDE m outside each side, from the face to the front.
function worstStepBesideWings(portal) {
  let worst = { step: 0 };
  for (const side of sidesOf(portal)) {
    let before = null;
    for (let d = portal.face; d >= portal.front - 1e-9; d -= SAMPLE) {
      const at = toWorld(portal, d, side(d));
      const here = drawnHeight(...at);
      const step = here !== null && before !== null ? overLimit(Math.abs(here - before.y), MAX_STEP, at, before.at) : 0;
      if (step > worst.step) worst = { step, d: d.toFixed(1), lat: side(d).toFixed(1) };
      before = here === null ? null : { y: here, at };
    }
  }
  return worst;
}

/**
 * #2073 H1: beside the wing walls of a hill portal the drawn ground used to be the 4 m height grid as it is -- at the Milchbuck
 * portal 40 the real cutting's scarp, falling 1.30 m within one metre beside the left wing (d 10.9) -- cut off along the ring. The
 * ground around the wings is now filled up to a batter (zuerich-portal-batter.js) and the wings' coping follows it.
 */
test('test_hillPortalCutting_groundBesideWing_noStepOverLimit', () => {
  const steep = hillPortals.map((portal) => ({ portal, worst: worstStepBesideWings(portal) }))
    .filter(({ worst }) => worst.step > MAX_STEP)
    .map(({ portal, worst }) => `portal ${portal.id} (${portal.name}): ${worst.step.toFixed(2)} m at d ${worst.d}, lat ${worst.lat}`);
  assert.deepEqual(steep, [], `steps over ${MAX_STEP} m beside a wing wall`);
});

const MAX_SLOPE = 1.0;    // m per m: a drawn triangle beside a wing steeper than 1:1 is a shard of the scarp, whatever its size
const BESIDE = 1.5;       // m outside a cutting's side whose triangles (by their centroid) are checked

// The slope (m per m) of a drawn triangle [[x, y, z] x 3]; 0 for one with no area in plan.
function slopeOf([a, b, c]) {
  const [ax, ay, az] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [bx, by, bz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const twice = ax * bz - az * bx;
  if (Math.abs(twice) < 1e-9) return 0;
  return Math.hypot((ay * bz - by * az) / twice, (ax * by - bx * ay) / twice);
}

// The drawn triangles whose centroid lies within BESIDE m outside either side of the cutting, between its face and its front.
function trianglesBesideWings(portal) {
  const [left, right] = ringSidesOf(portal);
  const [x, z] = toWorld(portal, (portal.face + portal.front) / 2, 0);
  const reach = Math.max(portal.face - portal.front, 30);
  return trianglesNear(surfaceOf(x, z), x, z, reach).filter((triangle) => {
    const [cx, cz] = [0, 2].map((axis) => (triangle[0][axis] + triangle[1][axis] + triangle[2][axis]) / 3);
    const { d, lat } = toLocal(portal, cx, cz);
    if (d > portal.face || d < portal.front) return false;
    const outLeft = left(d) - lat;
    const outRight = lat - right(d);
    return (outLeft > 0 && outLeft <= BESIDE) || (outRight > 0 && outRight <= BESIDE);
  });
}

/**
 * #2073 H1, the shards: the clip along the ring leaves small pieces at the ring's edge (a 4 m triangle cut near its corner), and
 * each lies on the plane of the triangle it was cut from. Beside the scarp those planes were 1.3 to 1.9 m per m steep, so the
 * pieces stood as near-vertical shards at the wing walls; on the batter none is steeper than 1:1.
 */
// #2837: at the Ulmbergtunnel's portal 47 the batter leaves the one grid point on the Tunnelstrasse's carriageway alone (#2762), so the bank up to
// the Angererstrasse keeps the grid's own 4.06 m in one cell there. The cutting of the footpath portal 36 used to have it filled.
const STREET_BANK = Object.freeze({ portal: 47, slope: 1.03 });
test('test_hillPortalCutting_trianglesBesideWing_noShards', () => {
  const limitOf = (portal) => (portal.id === STREET_BANK.portal ? STREET_BANK.slope : MAX_SLOPE);
  const shards = hillPortals.map((portal) => ({ portal, steepest: Math.max(0, ...trianglesBesideWings(portal).map((triangle) => overLimit(slopeOf(triangle), MAX_SLOPE, centroidOf(triangle)))) }))
    .filter(({ portal, steepest }) => steepest > limitOf(portal))
    .map(({ portal, steepest }) => `portal ${portal.id} (${portal.name}): a triangle ${steepest.toFixed(2)} m per m steep`);
  assert.deepEqual(shards, [], `shards beside a wing wall steeper than ${MAX_SLOPE}:1`);
});

// The wing walls' coping is baked over the same graded ground the tile draws once gradeTile has written the batter into it: the
// ground just outside a wing never stands over the wall it leans on, so no gap opens between the coping and the batter. Two
// roundings: the baked top and the graded heights gradeTile writes are both whole centimetres, plus the float32 tile heights.
const COPING_SLACK = 0.015;   // m
test('test_hillPortalWings_copingFollowsTheGradedGround', () => {
  const gaps = [];
  for (const portal of hillPortals) {
    for (const [x, z, , top] of portal.wings.flat()) {
      const ground = drawnHeight(x, z);
      if (ground !== null && ground > top - PORTAL.coping + COPING_SLACK) gaps.push(`portal ${portal.id}: ground ${ground.toFixed(2)} over top ${top}`);
    }
  }
  assert.deepEqual(gaps, []);
});

// ---- #2123: the crest in front of the portal 40 cutting (region A) and the ground between portals 40 and 49 (region B) ----
// Same limits as the wing checks above, over regions the #2073 batter does not reach, measured on the page's own build: the
// tunnels' shapes followed by the street cuttings' corridors and the cuttings' lift of the grid points behind a wall
// (zuerich-tile-mesh.js, cutOf) -- what the page draws is what these checks read. Measured on main first (the spec's table): A
// held 28 steps up to 1.07 m and 10 triangles up to 1.13 m per m, B 11 steps up to 1.34 m and 212 triangles steeper than 1:1,
// 203 of them slivers under 0.5 m², up to 13.69 m per m.
const cuttingIndex = createCuttingIndex(JSON.parse(readFileSync(new URL('cuttings.json', DATA), 'utf8')).cuttings);
const pageCut = cutOf({ tunnels: tunnelIndex, cuttings: cuttingIndex });
const pageSurfaces = new Map();

function pageSurfaceOf(x, z) {
  const cell = tileOf(x, z, frame.tile);
  const id = tileId(cell.i, cell.j);
  if (!pageSurfaces.has(id)) {
    const heights = parseZth(readFileSync(new URL(`tiles/${id}.zth`, DATA)));
    gradeTile(heights, portals);
    pageSurfaces.set(id, terrainSurface(heights, tileBox(cell.i, cell.j, frame.tile), pageCut));
  }
  return pageSurfaces.get(id);
}

function drawnHeightOnPage(x, z) {
  return heightOnSurface(pageSurfaceOf(x, z), x, z);
}

// Region A: the strip of portal 40's frame from the cutting's front edge out to CREST_OUT in front, within CREST_SIDE either
// side -- where the ground falls about 7 m towards the street and the crest used to fray into pieces.
const crestPortal = portals.find((portal) => portal.ends.some((end) => end.tunnel === 60));   // the Milchbuck exit's mouth, 40 before #2808
const CREST_OUT = 18;    // m in front of the mouth the crest region reaches
const CREST_SIDE = 20;   // m either side of the portal's axis

function inCrest(x, z) {
  const { d, lat } = toLocal(crestPortal, x, z);
  return d >= -CREST_OUT && d <= crestPortal.front + 1e-9 && Math.abs(lat) <= CREST_SIDE;
}

// Region B: the world box over portal 49's mouth, its closing wall and the hill to its east -- the ramp between the two portals.
const RAMP_BOX = { x0: -468, x1: -428, z0: -1486, z1: -1450 };
const inRamp = (x, z) => x >= RAMP_BOX.x0 && x <= RAMP_BOX.x1 && z >= RAMP_BOX.z0 && z <= RAMP_BOX.z1;

// The smallest whole-metre box around points.
function boxAround(points) {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  return {
    x0: Math.floor(Math.min(...xs)), x1: Math.ceil(Math.max(...xs)),
    z0: Math.floor(Math.min(...zs)), z1: Math.ceil(Math.max(...zs))
  };
}

const CREST = {
  holds: inCrest,
  box: boxAround([[crestPortal.front, -CREST_SIDE], [crestPortal.front, CREST_SIDE], [-CREST_OUT, CREST_SIDE], [-CREST_OUT, -CREST_SIDE]]
    .map(([d, lat]) => toWorld(crestPortal, d, lat)))
};
const RAMP = { holds: inRamp, box: RAMP_BOX };

// The steps over MAX_STEP between two 1 m samples of the drawn ground inside a region: every whole metre of the region's box,
// both ends of a pair inside the region and drawn (null ends -- a tube or a corridor opened the ground there -- are left out).
function worstStepInRegion({ holds, box }) {
  let worst = { step: 0, at: null };
  let count = 0;
  for (let z = box.z0; z < box.z1; z += SAMPLE) {
    for (let x = box.x0; x < box.x1; x += SAMPLE) {
      if (!holds(x, z)) continue;
      const here = drawnHeightOnPage(x, z);
      if (here === null) continue;
      for (const [nx, nz] of [[x + SAMPLE, z], [x, z + SAMPLE]]) {
        if (!holds(nx, nz)) continue;
        const there = drawnHeightOnPage(nx, nz);
        if (there === null) continue;
        const step = overLimit(Math.abs(there - here), MAX_STEP, [x, z], [nx, nz]);
        if (step > worst.step) worst = { step, at: [nx, nz] };
        if (step > MAX_STEP) count++;
      }
    }
  }
  return { count, worst };
}

// The drawn triangles whose centroid lies inside a region: every tile surface of the page's build that reaches the region's box.
function trianglesInRegion({ holds, box }) {
  const grid = frame.tile;
  const out = [];
  for (let j = Math.floor((box.z0 - grid.z0) / grid.size); j <= Math.floor((box.z1 - grid.z0) / grid.size); j++) {
    for (let i = Math.floor((box.x0 - grid.x0) / grid.size); i <= Math.floor((box.x1 - grid.x0) / grid.size); i++) {
      if (i < 0 || j < 0 || i >= grid.cols || j >= grid.rows) continue;
      const { positions, indices } = pageSurfaceOf(grid.x0 + (i + 0.5) * grid.size, grid.z0 + (j + 0.5) * grid.size);
      for (let t = 0; t < indices.length; t += 3) {
        const corners = [0, 1, 2].map((k) => [positions[indices[t + k] * 3], positions[indices[t + k] * 3 + 1], positions[indices[t + k] * 3 + 2]]);
        if (holds((corners[0][0] + corners[1][0] + corners[2][0]) / 3, (corners[0][2] + corners[1][2] + corners[2][2]) / 3)) out.push(corners);
      }
    }
  }
  return out;
}

// A triangle with less plan area than this is a clip needle (a corridor's clip leaves nearly coincident vertices, e.g. 1.14 m long
// and 6 mm wide): its "slope" is float32 cancellation noise of those vertices, not the plane of the shard it was cut from (a
// portal-33 needle on the page build: source plane 0.47 m/m, needle "1.27 m/m"), and it draws nothing. No terrain change can
// remove them, so the shard check leaves them out. 5000x smaller than the smallest sliver the issue counted.
const NEEDLE_AREA = 1e-4;   // m2 in plan

const planAreaOf = ([a, b, c]) => Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2;
const centroidOf = (triangle) => [0, 2].map((axis) => (triangle[0][axis] + triangle[1][axis] + triangle[2][axis]) / 3);

// The triangles steeper than MAX_SLOPE inside a region, and the steepest of them all -- whatever the area (a sliver takes the
// plane of the triangle it was cut from, #2073), except clip needles (NEEDLE_AREA).
function steepestTriangleInRegion(region) {
  let steepest = 0;
  let count = 0;
  let at = null;
  for (const triangle of trianglesInRegion(region)) {
    if (planAreaOf(triangle) < NEEDLE_AREA) continue;
    const slope = overLimit(slopeOf(triangle), MAX_SLOPE, centroidOf(triangle));
    if (slope > steepest) {
      steepest = slope;
      at = centroidOf(triangle);
    }
    if (slope > MAX_SLOPE) count++;
  }
  return { count, steepest, at };
}

/**
 * #2123 region A, the crest: in front of the portal 40 cutting the ground falls about 7 m towards the street, and the 4 m height
 * grid's zigzag used to break the crest into steps -- up to 1.07 m within one metre. The batter's front apron
 * (zuerich-portal-batter.js) grades it into a clean slope.
 */
test('test_milchbuckCrest_inFrontOfPortal37_noStepOverLimit', () => {
  const { count, worst } = worstStepInRegion(CREST);
  assert.ok(worst.step <= MAX_STEP,
    `${count} steps over ${MAX_STEP} m in front of portal 40's cutting, the worst ${worst.step.toFixed(2)} m at (${worst.at[0]}, ${worst.at[1]})`);
});

/** #2123 region A, the shards of the crest: no drawn triangle in front of the cutting steeper than 1:1, whatever its area. */
test('test_milchbuckCrest_inFrontOfPortal37_noShards', () => {
  const { count, steepest, at } = steepestTriangleInRegion(CREST);
  assert.ok(steepest <= MAX_SLOPE,
    `${count} triangles steeper than ${MAX_SLOPE}:1 in front of portal 40's cutting, the steepest ${steepest.toFixed(2)} m per m at (${at[0].toFixed(1)}, ${at[1].toFixed(1)})`);
});

/**
 * #2123 region B, the ramp: between and beside portals 40 and 49 (portal 49's mouth, its closing wall and the hill to its east)
 * the drawn ground held pieces -- steps up to 1.34 m and 212 triangles steeper than 1:1, most of them slivers the #1989 cutting's
 * clip left at its corridor's edge. The batter around an open portal's mouth and the cutting's run-in grade them away.
 */
test('test_milchbuckRamp_betweenPortals37And44_noStepOverLimit', () => {
  const { count, worst } = worstStepInRegion(RAMP);
  assert.ok(worst.step <= MAX_STEP,
    `${count} steps over ${MAX_STEP} m between portals 40 and 49, the worst ${worst.step.toFixed(2)} m at (${worst.at[0]}, ${worst.at[1]})`);
});

/**
 * #2123 region B, the shards of the ramp: no drawn triangle between the two portals steeper than 1:1, whatever its area, except
 * clip needles (NEEDLE_AREA). #2391: with the corridor's one mitred outline and the lift read per side of it, the seam pieces at
 * the Wasserwerkstrasse retaining wall are gone as well, so this holds over the whole ramp box.
 */
test('test_milchbuckRamp_betweenPortals37And44_noShards', () => {
  const { count, steepest, at } = steepestTriangleInRegion(RAMP);
  assert.ok(steepest <= MAX_SLOPE,
    `${count} triangles steeper than ${MAX_SLOPE}:1 between portals 40 and 49, the steepest ${steepest.toFixed(2)} m per m at (${at[0].toFixed(1)}, ${at[1].toFixed(1)})`);
});

// The convex hull of plan points (Andrew's monotone chain).
function convexHull(points) {
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (sorted) => {
    const out = [];
    for (const p of sorted) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out;
  };
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return [...half(sorted).slice(0, -1), ...half(sorted.reverse()).slice(0, -1)];
}

/**
 * #2123: a house stands at the height its footprint's centre reads, so none of the Milchbuck tile's buildings may have its
 * centre inside the hull of portal 40's batter points -- it would lift with the graded ground instead of standing on it.
 */
test('test_milchbuckCrest_noBuildingStandsOnTheBatter', () => {
  const hull = convexHull(crestPortal.batter.map(([x, z]) => [x, z]));
  const { buildings } = JSON.parse(readFileSync(new URL('tiles/13_4.json', DATA), 'utf8'));
  const lifted = [];
  for (const { id, ring } of buildings) {
    const [x, z] = [ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length];
    if (pointInRing(x, z, hull)) lifted.push(`building ${id} at (${x.toFixed(1)}, ${z.toFixed(1)})`);
  }
  assert.deepEqual(lifted, [], 'buildings whose centre lies on portal 40\'s batter');
});
