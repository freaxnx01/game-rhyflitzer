// PoC Zürich (#1940): splitting a terrain triangle by a convex ring. The old cut dropped a whole 4 m triangle by its centroid,
// which left the saw-tooth edge of the issue; this is the exact cut the hole in the ground is made with now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitTriangle } from '../poc/webgpu-zuerich/js/zuerich-clip.js';

// A 4 m terrain cell's lower triangle, tilted so every height is a different value of the same plane y = 10 + 0.25 x + 0.5 z.
const plane = (x, z) => 10 + 0.25 * x + 0.5 * z;
const corner = (x, z) => [x, plane(x, z), z];
const TRIANGLE = [corner(0, 0), corner(0, 4), corner(4, 0)];
const SQUARE = [[1, 1], [3, 1], [3, 3], [1, 3]];
const AWAY = [[20, 20], [24, 20], [24, 24], [20, 24]];
const OVER = [[-10, -10], [10, -10], [10, 10], [-10, 10]];

const area = (triangles) => triangles.reduce((sum, [a, b, c]) =>
  sum + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2, 0);
const points = (triangles) => triangles.flat();

test('splitTriangle_ringFarAway_keepsTheTriangleWhole', () => {
  const { inside, outside } = splitTriangle(TRIANGLE, AWAY);
  assert.deepEqual(inside, []);
  assert.deepEqual(outside, [TRIANGLE]);
});

test('splitTriangle_ringOverTheWholeTriangle_keepsItWholeInside', () => {
  const { inside, outside } = splitTriangle(TRIANGLE, OVER);
  assert.deepEqual(outside, []);
  assert.ok(Math.abs(area(inside) - 8) < 1e-9, `inside ${area(inside)} m2`);
});

test('splitTriangle_crossingRing_keepsTheArea', () => {
  const { inside, outside } = splitTriangle(TRIANGLE, SQUARE);
  assert.ok(inside.length > 0 && outside.length > 0);
  assert.ok(Math.abs(area(inside) + area(outside) - 8) < 1e-9, `${area(inside)} + ${area(outside)} m2`);
});

test('splitTriangle_crossingRing_insideIsTheOverlapOfTriangleAndRing', () => {
  // the square's part of the triangle: the square (4 m2) less the corner beyond the hypotenuse x + z = 4, a 2 m2 triangle
  const { inside, outside } = splitTriangle(TRIANGLE, SQUARE);
  assert.ok(Math.abs(area(inside) - 2) < 1e-9, `inside ${area(inside)} m2`);
  assert.ok(Math.abs(area(outside) - 6) < 1e-9, `outside ${area(outside)} m2`);
});

test('splitTriangle_everyNewPoint_staysOnTheTrianglesPlane', () => {
  const { inside, outside } = splitTriangle(TRIANGLE, SQUARE);
  for (const [x, y, z] of points([...inside, ...outside])) {
    assert.ok(Math.abs(y - plane(x, z)) < 1e-9, `(${x}, ${y}, ${z}) is off the plane by ${y - plane(x, z)}`);
  }
});

test('splitTriangle_ringInEitherWinding_givesTheSameInsideArea', () => {
  const clockwise = splitTriangle(TRIANGLE, [...SQUARE].reverse());
  assert.ok(Math.abs(area(clockwise.inside) - 2) < 1e-9, `inside ${area(clockwise.inside)} m2`);
});

test('splitTriangle_twoTrianglesSharingAnEdge_cutItAtTheIdenticalPoints', () => {
  // the cell's upper triangle, walked the other way round: its (0, 4) .. (4, 0) edge is the lower one's hypotenuse
  const upper = [corner(0, 4), corner(4, 4), corner(4, 0)];
  const onEdge = (triangles) => points(triangles)
    .filter(([x, , z]) => Math.abs(x + z - 4) < 1e-9).map(([x, y, z]) => `${x} ${y} ${z}`);
  const lower = splitTriangle(TRIANGLE, SQUARE);
  const other = splitTriangle(upper, SQUARE);
  const shared = new Set(onEdge([...lower.inside, ...lower.outside]));
  assert.ok(shared.size > 0, 'the cut did not touch the shared edge');
  for (const point of onEdge([...other.inside, ...other.outside])) {
    assert.ok(shared.has(point), `(${point}) is on the shared edge of the upper triangle only`);
  }
});

test('splitTriangle_slivers_areDropped', () => {
  // a ring whose edge runs along the triangle's own edge: the piece beyond it is nothing and must not become a triangle
  const { inside, outside } = splitTriangle(TRIANGLE, [[0, 1], [3, 1], [3, 3], [0, 3]]);
  for (const triangle of [...inside, ...outside]) assert.ok(area([triangle]) > 1e-6, `sliver of ${area([triangle])} m2`);
});
