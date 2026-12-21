// PoC Zürich (#1902): the stripes of a zebra crossing and the tile index over the baked crossings. Pure geometry,
// checked on exact corners and half-open tile boxes. No three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRIPE, crossingStripes, createCrossingIndex } from '../poc/webgpu-zuerich/js/zuerich-crossing-marks.js';

const at = (stripe, k) => stripe[k];
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];

// a stripe: 4 corners wound to face up, the long side (c1 -> c2) along the road axis
test('crossingStripes_width7_sixStripesAcrossTheRoad', () => {
  const stripes = crossingStripes({ x: 100, z: -20, deg: 0, width: 7 });
  assert.equal(stripes.length, 6);
  for (const stripe of stripes) {
    assert.equal(dist(at(stripe, 0), at(stripe, 1)), 0.5, 'a stripe is 0.5 m across');
    assert.equal(dist(at(stripe, 1), at(stripe, 2)), 3.0, 'a stripe is 3.0 m long');
    const long = [at(stripe, 3)[0] - at(stripe, 0)[0], at(stripe, 3)[1] - at(stripe, 0)[1]];
    assert.ok(Math.abs(long[1]) < 1e-9, `the long side follows the axis, not ${JSON.stringify(long)}`);
    for (const corner of stripe) {
      const lateral = Math.abs(corner[1] + 20);
      assert.ok(lateral <= 7 / 2 - STRIPE.margin + 1e-9, `a corner reaches ${lateral.toFixed(2)} m from the centre line`);
    }
  }
  // centred on the node: the whole band's centroid is the crossing's centre, the stripes pack from -2.75 to 2.75 m
  const centre = stripes.flat().reduce((sum, p) => [sum[0] + p[0], sum[1] + p[1]], [0, 0]).map((v) => v / 24);
  assert.deepEqual(centre, [100, -20]);
  const gaps = stripes.map((stripe) => mid(at(stripe, 0), at(stripe, 1))[1]).sort((a, b) => a - b);
  for (let k = 1; k < gaps.length; k++) assert.ok(gaps[k] - gaps[k - 1] > 0.99 && gaps[k] - gaps[k - 1] < 1.01, 'a 0.5 m gap between stripes');
  assert.equal(STRIPE.width, 0.5);
  assert.equal(STRIPE.gap, 0.5);
  assert.equal(STRIPE.length, 3.0);
  assert.equal(STRIPE.margin, 0.3);
});

test('crossingStripes_width3AtLeast2_width20AtMost20_narrowRoadNone', () => {
  assert.ok(crossingStripes({ x: 0, z: 0, deg: 45, width: 3 }).length >= 2);
  assert.ok(crossingStripes({ x: 0, z: 0, deg: 45, width: 20 }).length <= 20);
  assert.deepEqual(crossingStripes({ x: 0, z: 0, deg: 0, width: 1.2 }), [], 'a lane too narrow for one stripe');
});

// exact corners, both axes of the frame's grid
test('crossingStripes_deg0_exactCorners', () => {
  const stripes = crossingStripes({ x: 100, z: -20, deg: 0, width: 7 });
  assert.deepEqual(stripes[0], [[98.5, -22.75], [98.5, -22.25], [101.5, -22.25], [101.5, -22.75]]);
  assert.deepEqual(stripes.at(-1), [[98.5, -17.75], [98.5, -17.25], [101.5, -17.25], [101.5, -17.75]]);
});

test('crossingStripes_deg90_exactCorners', () => {
  const stripes = crossingStripes({ x: 100, z: -20, deg: 90, width: 7 });
  // the road runs along +z, so the stripes march along -x and each is 3 m in z
  assert.deepEqual(stripes[0], [[102.75, -21.5], [102.25, -21.5], [102.25, -18.5], [102.75, -18.5]]);
  assert.deepEqual(stripes.at(-1), [[97.75, -21.5], [97.25, -21.5], [97.25, -18.5], [97.75, -18.5]]);
});

// every corner wound counter-clockwise seen from above: the mesh quads face up whichever way the road runs
test('crossingStripes_cornersFaceUp', () => {
  for (const deg of [0, 17, 90, 134, 179]) {
    for (const stripe of crossingStripes({ x: 5, z: 8, deg, width: 8 })) {
      const [a, b, c] = stripe;
      const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
      assert.ok(up > 0, `deg ${deg}: a stripe faces down: ${JSON.stringify(stripe)}`);
    }
  }
});

// a crossing belongs to the tile holding its centre (half-open boxes, like tileOf): one tile edge, one drawing
test('createCrossingIndex_crossingOnATileEdge_isInExactlyOneOfTwoTouchingBoxes', () => {
  const index = createCrossingIndex([[-100, -100, 0, 7, 0], [10, 5, 90, 5.5, 1]]);
  const west = { x0: 0, x1: 10, z0: 0, z1: 20 };
  const east = { x0: 10, x1: 20, z0: 0, z1: 20 };
  assert.deepEqual(index.inBox(west), [], 'the half-open west box ends before the crossing');
  assert.deepEqual(index.inBox(east), [[10, 5, 90, 5.5, 1]]);
});

test('createCrossingIndex_empty_givesNothing', () => {
  const box = { x0: 0, x1: 500, z0: 0, z1: 500 };
  assert.deepEqual(createCrossingIndex().inBox(box), []);
  assert.deepEqual(createCrossingIndex([]).inBox(box), []);
});
