// PoC Zürich (#2073): what the two Milchbuck ramp mouths draw beside the ground -- the cutting of portal 37 and the closing wall
// of portal 44. Measured before anything was changed (docs/ai-notes/2026-12-14-milchbuck-cutting-measure.md); these are the checks
// the measured numbers turned into. Over the committed frame, like poc-zuerich-portals-data.test.mjs: data/index.json's tiles,
// data/tunnels.json and the baked data/portals.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PORTAL, toWorld, toLocal } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { terrainSurface } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { tileOf, tileId, tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { gradeTile } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { tileHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-heights.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const frame = JSON.parse(readFileSync(new URL('index.json', DATA), 'utf8'));
const { portals } = JSON.parse(readFileSync(new URL('portals.json', DATA), 'utf8'));
const groundAt = tileHeightAt(frame, (id) => {
  const file = new URL(`tiles/${id}.zth`, DATA);
  return existsSync(file) ? readFileSync(file) : null;
});

const MOUTH_SAMPLE = PORTAL.bake;   // m between the samples across a closing wall: the grid the bake walks itself
const ROUNDING = 0.005;             // m: half the step the baked heights are rounded to (round2), so a comparison may miss by that

// The ground under the whole width of an open portal's closing wall: the merged openings plus PORTAL.close on each side, at the
// mouth line. NaN (outside the loaded tiles) is left out, the way the bake's Math.min over the same samples skips it.
function groundUnderClosingWall(portal) {
  const from = portal.openings[0][0] - PORTAL.close;
  const to = portal.openings[portal.openings.length - 1][1] + PORTAL.close;
  const ys = [];
  for (let lat = from; lat <= to + 1e-9; lat += MOUTH_SAMPLE) {
    const y = groundAt(...toWorld(portal, 0, lat));
    if (Number.isFinite(y)) ys.push(y);
  }
  return ys;
}

const openPortals = portals.filter((portal) => portal.cls === 'open');

/**
 * #2073: an open portal's closing wall used to stand from the tube's own floor up to `top`, whatever the ground beside the mouth
 * did. At the Milchbuck mouth (portal 44) the ground falls from 35.01 m on the hill side to 30.14 m on the valley side while the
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
// The drawn terrain of the tiles, built the way the page builds it (the batter written into the heights, terrainSurface over the
// tunnel index), and asked for its height
// at a point; null where no triangle covers it (a tube or a cutting opened it).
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

// The drawn triangles whose plan box touches (x, z), as [[x, y, z] x 3].
function trianglesNear(x, z, reach) {
  const { positions, indices } = surfaceOf(x, z);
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

function drawnHeight(x, z) {
  for (const [a, b, c] of trianglesNear(x, z, 0)) {
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(det) < 1e-12) continue;
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
    const l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
    const l3 = 1 - l1 - l2;
    if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) return l1 * a[1] + l2 * b[1] + l3 * c[1];
  }
  return null;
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
      const here = drawnHeight(...toWorld(portal, d, side(d)));
      if (here !== null && before !== null && Math.abs(here - before.y) > worst.step) {
        worst = { step: Math.abs(here - before.y), d: d.toFixed(1), lat: side(d).toFixed(1) };
      }
      before = here === null ? null : { y: here };
    }
  }
  return worst;
}

/**
 * #2073 H1: beside the wing walls of a hill portal the drawn ground used to be the 4 m height grid as it is -- at the Milchbuck
 * portal 37 the real cutting's scarp, falling 1.30 m within one metre beside the left wing (d 10.9) -- cut off along the ring. The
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
  return trianglesNear(x, z, reach).filter((triangle) => {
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
test('test_hillPortalCutting_trianglesBesideWing_noShards', () => {
  const shards = hillPortals.map((portal) => ({ portal, steepest: Math.max(0, ...trianglesBesideWings(portal).map(slopeOf)) }))
    .filter(({ steepest }) => steepest > MAX_SLOPE)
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
