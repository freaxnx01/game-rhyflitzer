// #1422: the Christmas tree's geometry placements -- baubles and lights on the tiered crown, the garland helix, the
// star's outline, the ring of gift boxes. Pure numbers, so node --test can check them without three.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TREE, conePoints, crownRadiusAt, garlandPoints, starShape, boxRing, STAR, BAUBLE_R, LIGHT_R } from '../adventtree.js';
import { mulberry32 } from '../delivery.js';

test('TREE_IsThirtyMetres_WithAThreeMetreTrunk', () => {
  assert.equal(TREE.h, 30);
  assert.equal(TREE.r, 6);
  assert.equal(TREE.trunkH, 3);
});

test('crownRadiusAt_Tiers_WidestTierWins', () => {
  assert.ok(Math.abs(crownRadiusAt(TREE.trunkH) - TREE.r) < 1e-9);
  assert.ok(crownRadiusAt(TREE.trunkH + TREE.h) < 1e-9);
  const y2 = TREE.trunkH + TREE.tiers[1][1] * TREE.h;   // the second tier's foot: wider than the first tier's remnant there
  assert.ok(Math.abs(crownRadiusAt(y2) - TREE.r * TREE.tiers[1][0]) < 1e-9, `${crownRadiusAt(y2)}`);
  assert.ok(crownRadiusAt(y2) > TREE.r * (1 - TREE.tiers[1][1] / TREE.tiers[0][2]));
});

test('garlandPoints_Helix_ClimbsAndWindsTheTurns', () => {
  const pts = garlandPoints(TREE.lights, TREE);
  assert.equal(pts.length, 420);
  let turns = 0, prev = Math.atan2(pts[0][2], pts[0][0]);
  for (let i = 1; i < pts.length; i++) {
    assert.ok(pts[i][1] > pts[i - 1][1], `y climbs at ${i}`);
    const a = Math.atan2(pts[i][2], pts[i][0]); let d = a - prev; if (d < 0) d += Math.PI * 2; turns += d / (Math.PI * 2); prev = a;
  }
  for (const [x, y, z] of pts) assert.ok(Math.hypot(x, z) <= crownRadiusAt(y, TREE) + LIGHT_R + 0.05, `r at y ${y}`);
  assert.ok(turns >= TREE.garlandTurns - 0.1 && turns <= TREE.garlandTurns + 0.1, `turns ${turns}`);
});

test('conePoints_SeededDraw_SitsOnTheConeSurface', () => {
  const pts = conePoints(TREE.baubles, TREE, mulberry32(1422));
  assert.equal(pts.length, TREE.baubles);
  for (const [x, y, z] of pts) {
    assert.ok(y >= TREE.trunkH + 0.5 - 1e-9 && y <= TREE.trunkH + TREE.h - 1 + 1e-9, `y ${y}`);
    assert.ok(Math.hypot(x, z) <= crownRadiusAt(y, TREE) + 0.05, `r ${Math.hypot(x, z)} at y ${y}`);
  }
});

test('conePoints_SameSeed_DrawsTheSameTree', () => {
  assert.deepEqual(conePoints(20, TREE, mulberry32(1422))[0], conePoints(20, TREE, mulberry32(1422))[0]);
  assert.notDeepEqual(conePoints(20, TREE, mulberry32(1422))[0], conePoints(20, TREE, mulberry32(7))[0]);
});

test('conePoints_TheWholeHeight_IsDecorated', () => {
  const ys = conePoints(TREE.lights, TREE, mulberry32(1422)).map(p => p[1]);
  assert.ok(Math.min(...ys) < TREE.trunkH + 3, 'baubles near the foot');
  assert.ok(Math.max(...ys) > TREE.trunkH + TREE.h - 4, 'baubles near the tip');
});

test('starShape_FivePointStar_AlternatesOuterAndInnerRadius', () => {
  const pts = starShape();
  assert.equal(pts.length, STAR.points * 2);
  pts.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? STAR.inner : STAR.outer)) < 1e-9, `point ${i}`));
});

test('boxRing_EightBoxes_StandEvenlyAroundTheTrunk', () => {
  const ring = boxRing(TREE);
  assert.equal(ring.length, TREE.boxes);
  for (const b of ring) assert.ok(Math.abs(Math.hypot(b.x, b.z) - TREE.boxR) < 1e-9, `${b.x},${b.z}`);
  assert.equal(new Set(ring.map(b => `${b.x.toFixed(3)},${b.z.toFixed(3)}`)).size, TREE.boxes);
});
