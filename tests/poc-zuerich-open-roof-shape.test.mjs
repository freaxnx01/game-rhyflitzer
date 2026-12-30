// #2853: the triangles of one free-standing roof -- a slab with a top, an underside and an edge, on posts -- and the posts
// as car obstacles. Pure: the triangulation is injected (three's ShapeUtils in the browser, a fan here: the rings are convex).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KIND, LOOK } from '../poc/webgpu-zuerich/js/zuerich-open-roofs.js';
import { roofShape, ROOF_STYLE, HERTER } from '../poc/webgpu-zuerich/js/zuerich-open-roof-shape.js';

const fan = (contour) => contour.slice(2).map((_, k) => [0, k + 1, k + 2]);
const flat = () => 400;
const shelter = { id: 'w1', k: KIND.stop, h: 3.4, r: [0, 0, 8, 0, 8, 2, 0, 2], p: [1, 1, 7, 1] };

const ys = (shape) => shape.positions.filter((_, k) => k % 3 === 1);
const triangles = (shape) => Array.from({ length: shape.indices.length / 3 }, (_, t) => [0, 1, 2].map((c) => {
  const v = shape.indices[t * 3 + c];
  return shape.positions.slice(v * 3, v * 3 + 3);
}));
const normalY = ([a, b, c]) => (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);

test('roofShape_theSlabsTopStandsItsHeightOverTheGround_andHasThickness', () => {
  const shape = roofShape(shelter, flat, fan);
  const style = ROOF_STYLE[KIND.stop];
  assert.ok(Math.abs(Math.max(...ys(shape)) - 403.4) < 1e-9);
  assert.ok(ys(shape).some((y) => Math.abs(y - (403.4 - style.thickness)) < 1e-9));
  assert.equal(Math.min(...ys(shape)), 400);
});

test('roofShape_hasFacesUpDownAndSideways', () => {
  const tris = triangles(roofShape(shelter, flat, fan));
  const top = tris.filter((tri) => tri.every((p) => Math.abs(p[1] - 403.4) < 1e-9));
  const under = tris.filter((tri) => tri.every((p) => Math.abs(p[1] - (403.4 - ROOF_STYLE[KIND.stop].thickness)) < 1e-9));
  assert.equal(top.length, 2);
  assert.equal(under.length, 2);
  for (const tri of top) assert.ok(normalY(tri) > 0, 'the top faces up');
  for (const tri of under) assert.ok(normalY(tri) < 0, 'the underside faces down');
  const edge = tris.filter((tri) => Math.abs(normalY(tri)) < 1e-9 && tri.every((p) => p[1] > 403));
  assert.equal(edge.length, 8, 'two triangles per edge of the outline');
});

test('roofShape_theEdgeFacesOutwards_whateverTheRingsWinding', () => {
  for (const r of [shelter.r, [0, 2, 8, 2, 8, 0, 0, 0]]) {
    const tris = triangles(roofShape({ ...shelter, r, p: [] }, flat, fan));
    for (const [a, b, c] of tris.filter((tri) => Math.abs(normalY(tri)) < 1e-9)) {
      const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
      const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const mid = [(a[0] + b[0] + c[0]) / 3 - 4, (a[2] + b[2] + c[2]) / 3 - 1];
      assert.ok(nx * mid[0] + nz * mid[1] > 0, 'the normal points away from the middle of the roof');
    }
  }
});

test('roofShape_standsOnTheHighestGroundUnderItsOutline_eachPostOnItsOwn', () => {
  const slope = (x) => 400 + x / 4;
  const shape = roofShape(shelter, slope, fan);
  assert.ok(Math.abs(Math.max(...ys(shape)) - 405.4) < 1e-9);
  assert.deepEqual(shape.props.map((prop) => prop.y0), [400.25, 401.75]);
});

test('roofShape_thePostsAreObstaclesFromTheirFootToTheUnderside', () => {
  const { props } = roofShape(shelter, flat, fan);
  const style = ROOF_STYLE[KIND.stop];
  assert.deepEqual(props, [
    { kind: 'roofPost', x: 1, z: 1, r: style.post, y0: 400, y1: 403.4 - style.thickness },
    { kind: 'roofPost', x: 7, z: 1, r: style.post, y0: 400, y1: 403.4 - style.thickness }
  ]);
});

test('roofShape_coloursAndGlowComeOnePerVertex_onlyTheUndersideGlows', () => {
  const shape = roofShape(shelter, flat, fan);
  const count = shape.positions.length / 3;
  assert.equal(shape.colours.length, count * 3);
  assert.equal(shape.glow.length, count);
  const under = 403.4 - ROOF_STYLE[KIND.stop].thickness;
  shape.glow.forEach((value, v) => {
    if (value > 0) assert.ok(shape.positions[v * 3 + 1] <= under + 1e-9, 'nothing above the underside glows');
  });
  assert.ok(shape.glow.some((value) => value > 0));
  assert.ok(roofShape({ ...shelter, k: KIND.bike }, flat, fan).glow.every((value) => value === 0));
});

test('roofShape_aHoleIsLeftOpen_andWalledDownToTheUnderside', () => {
  const withHole = { id: 'r1', k: KIND.stop, h: 4, r: [0, 0, 30, 0, 30, 30, 0, 30], o: [[10, 10, 20, 10, 20, 20, 10, 20]] };
  const seen = [];
  const shape = roofShape(withHole, flat, (contour, holes) => { seen.push(holes.length); return fan(contour); });
  assert.deepEqual(seen, [1, 1]);
  const walls = triangles(shape).filter((tri) => Math.abs(normalY(tri)) < 1e-9);
  assert.equal(walls.length, 16, 'four edges outside, four round the hole');
});

test('roofShape_theHerterLook_thinsOutToItsRim_andStandsOnMushroomColumns', () => {
  const round = Array.from({ length: 24 }, (_, k) => [20 * Math.cos((k * Math.PI) / 12), 20 * Math.sin((k * Math.PI) / 12)]).flat();
  const shape = roofShape({ id: 'r3082962', k: KIND.stop, s: LOOK.herter, h: 4.4, r: round, p: [14, 0] }, flat, fan);
  const levels = new Set(ys(shape).map((y) => Math.round((404.4 - y) * 100) / 100));
  assert.ok(levels.has(HERTER.rim), 'a thin rim');
  assert.ok(levels.has(HERTER.belly), 'a deeper belly inside it');
  assert.ok(HERTER.rim < 0.2 && HERTER.belly > HERTER.rim * 2);
  assert.equal(shape.props[0].y1, 404.4 - HERTER.belly);
  assert.equal(shape.props[0].r, HERTER.column);
  const wide = shape.positions.filter((_, k) => k % 3 === 0).some((x, v) => Math.abs(x - 14) > HERTER.column * 2 && Math.abs(x - 14) <= HERTER.head + 1e-9
    && Math.abs(shape.positions[v * 3 + 2]) < HERTER.head && Math.abs(shape.positions[v * 3 + 1] - (404.4 - HERTER.belly)) < 1e-9);
  assert.ok(wide, 'the column flares out under the slab');
  assert.ok(shape.glow.some((value) => value === 1));
});

test('roofShape_aPostFacesOutwards', () => {
  const tris = triangles(roofShape({ ...shelter, p: [4, 1] }, flat, fan));
  const post = tris.filter((tri) => tri.some((p) => p[1] === 400));
  assert.equal(post.length, ROOF_STYLE[KIND.stop].sides * 2);
  for (const [a, b, c] of post) {
    const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const mid = [(a[0] + b[0] + c[0]) / 3 - 4, (a[2] + b[2] + c[2]) / 3 - 1];
    assert.ok(nx * mid[0] + nz * mid[1] > 0, 'the normal points away from the post\'s axis');
  }
});
