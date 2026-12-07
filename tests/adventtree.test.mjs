// #1422: the Christmas tree's geometry placements -- baubles and lights on the cone, the star's outline, the ring of
// gift boxes. Pure numbers, so node --test can check them without three.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TREE, conePoints, starShape, boxRing } from '../adventtree.js';
import { mulberry32 } from '../delivery.js';

const radiusAt = (y, cfg) => cfg.r * (1 - (y - cfg.trunkH) / cfg.h);

test('conePoints_SeededDraw_SitsOnTheConeSurface', () => {
  const pts = conePoints(TREE.baubles, TREE, mulberry32(1422));
  assert.equal(pts.length, 120);
  for (const [x, y, z] of pts) {
    assert.ok(y >= TREE.trunkH + 0.5 - 1e-9 && y <= TREE.trunkH + TREE.h - 1 + 1e-9, `y ${y}`);
    assert.ok(Math.hypot(x, z) <= radiusAt(y, TREE) + 0.05, `r ${Math.hypot(x, z)} at y ${y}`);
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
  assert.equal(pts.length, 10);
  pts.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 0.5 : 1.2)) < 1e-9, `point ${i}`));
});

test('boxRing_SixBoxes_StandEvenlyAroundTheTrunk', () => {
  const ring = boxRing(TREE);
  assert.equal(ring.length, 6);
  for (const b of ring) assert.ok(Math.abs(Math.hypot(b.x, b.z) - TREE.boxR) < 1e-9, `${b.x},${b.z}`);
  assert.equal(new Set(ring.map(b => `${b.x.toFixed(3)},${b.z.toFixed(3)}`)).size, 6);
});
