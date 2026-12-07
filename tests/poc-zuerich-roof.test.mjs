/* #1494: the gable roof on the footprint ring -- ridge axis, height rule, the split at the ridge and the wall tops.
   Pure maths of zuerich-roof.js; the three.js geometry only triangulates and lifts what this module computes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ridgeAxis, acrossRidge, ringHalfWidth, roofHeight, wallTopProfile, splitTriangle, gableRoof } from '../poc/webgpu-zuerich/js/zuerich-roof.js';
import { ridgeRise } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

function insideOrOn(x, z, ring, eps = 1e-6) {
  let inside = false;
  let onEdge = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    const length = Math.hypot(xj - xi, zj - zi);
    const cross = ((x - xi) * (zj - zi) - (z - zi) * (xj - xi)) / length;
    const dot = (x - xi) * (xj - xi) + (z - zi) * (zj - zi);
    if (Math.abs(cross) < eps && dot >= -eps && dot <= length * length + eps) onEdge = true;
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside || onEdge;
}

// hand triangulations (the page uses three's ShapeUtils)
const rectangle = { ring: [[0, 0], [10, 0], [10, 8], [0, 8]], rect: [5, 4, 10, 8, 0], faces: [[0, 1, 2], [0, 2, 3]] };
const lShape = {
  ring: [[0, 0], [12, 0], [12, 4], [5, 4], [5, 9], [0, 9]], rect: [6, 4.5, 12, 9, 0],
  faces: [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5]]
};
const angle = 0.5;
const skewed = (() => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const p = ([u, v]) => [100 + u * c - v * s, 50 + u * s + v * c];
  return { ring: [p([-6, -2.5]), p([5, -3.5]), p([7, 2]), p([-5, 3.5])], rect: [100, 50, 12, 6, angle], faces: [[0, 1, 2], [0, 2, 3]] };
})();

test('roofHeight_acrossTheHouse_risesLinearlyToTheRidge', () => {
  near(roofHeight(0, 4, 20, 3), 23);
  near(roofHeight(4, 4, 20, 3), 20);
  near(roofHeight(-2, 4, 20, 3), 21.5);
  near(roofHeight(9, 4, 20, 3), 20);
});

test('ringHalfWidth_ofARectangleRing_isHalfTheShortSide', () => {
  const axis = ridgeAxis(rectangle.rect);
  near(ringHalfWidth(rectangle.ring, axis), 4);
  near(acrossRidge(axis, 3, 4), 0);
  near(acrossRidge(axis, 3, 8), 4);
});

test('wallTopProfile_acrossTheRidge_getsAVertexOnTheRidgeLine', () => {
  const axis = ridgeAxis(rectangle.rect);
  const profile = wallTopProfile([0, 0], [0, 8], axis, 4, 10, 3);
  assert.equal(profile.length, 3);
  assert.deepEqual(profile.map((p) => p.y.toFixed(3)), ['10.000', '13.000', '10.000']);
  near(profile[1].z, 4);
  const side = wallTopProfile([0, 0], [10, 0], axis, 4, 10, 3);
  assert.equal(side.length, 2);
  assert.deepEqual(side.map((p) => p.y), [10, 10]);
});

test('splitTriangle_acrossTheRidge_givesTrianglesOnOneSideEach', () => {
  const axis = ridgeAxis(rectangle.rect);
  const parts = splitTriangle([[0, 0], [10, 0], [10, 8]], axis);
  assert.ok(parts.length >= 2);
  let area = 0;
  for (const tri of parts) {
    const sides = tri.map(([x, z]) => acrossRidge(axis, x, z));
    assert.ok(sides.every((v) => v >= -1e-9) || sides.every((v) => v <= 1e-9));
    area += Math.abs((tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1]) - (tri[2][0] - tri[0][0]) * (tri[1][1] - tri[0][1])) / 2;
  }
  near(area, 40);
});

test('gableRoof_overARectangle_isTheClassicGable', () => {
  const { triangles, rise } = gableRoof(rectangle.ring, rectangle.rect, 10, rectangle.faces);
  near(rise, ridgeRise(8));
  const heights = triangles.flat().map((p) => p[1]);
  near(Math.min(...heights), 10);
  near(Math.max(...heights), 10 + rise);
  for (const p of triangles.flat()) near(p[1], 10 + rise * (1 - Math.abs(p[2] - 4) / 4));
  const area = triangles.reduce((sum, t) => sum + Math.abs((t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[2][0] - t[0][0]) * (t[1][2] - t[0][2])) / 2, 0);
  near(area, 80);   // the roof covers exactly the footprint seen from above
});

for (const [name, shape] of [['lShape', lShape], ['skewed', skewed]]) {
  test(`gableRoof_over_${name}_keepsEveryVertexInsideTheRing`, () => {
    const { triangles } = gableRoof(shape.ring, shape.rect, 7, shape.faces);
    for (const [x, , z] of triangles.flat()) assert.ok(insideOrOn(x, z, shape.ring), `${x},${z} hangs outside`);
  });

  test(`gableRoof_over_${name}_meetsTheWallTopAtEveryRingVertex`, () => {
    const axis = ridgeAxis(shape.rect);
    const hw = ringHalfWidth(shape.ring, axis);
    const { triangles, rise } = gableRoof(shape.ring, shape.rect, 7, shape.faces);
    for (const [x, z] of shape.ring) {
      const wall = roofHeight(acrossRidge(axis, x, z), hw, 7, rise);
      const matching = triangles.flat().filter((p) => Math.hypot(p[0] - x, p[2] - z) < 1e-6);
      assert.ok(matching.length > 0, `no roof vertex at ring vertex ${x},${z}`);
      for (const p of matching) near(p[1], wall);
    }
  });

  test(`gableRoof_over_${name}_isFacingUp`, () => {
    const { triangles } = gableRoof(shape.ring, shape.rect, 7, shape.faces);
    for (const t of triangles) {
      const normalY = (t[1][2] - t[0][2]) * (t[2][0] - t[0][0]) - (t[1][0] - t[0][0]) * (t[2][2] - t[0][2]);
      assert.ok(normalY > 0);
    }
  });
}
