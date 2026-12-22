// PoC Zürich (#2412): the tram rails of one way and the index over the baked tram ways (data/tram.json TRM1) -- pure
// geometry, no three.js, no DOM. Zürich's trams are metre gauge: two steel strips 1.07 m centre to centre, 0.12 m wide,
// mitred at the joints so consecutive quads share their corner at a bend, wound facing up as crossingStripes winds
// its bars. The index clips each way to a tile's half-open box: two touching tiles never draw the same metre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRAM, tramRailStrips, createTramIndex } from '../poc/webgpu-zuerich/js/zuerich-tram-marks.js';

// Twice the signed area of a polygon in x/z: > 0 when it faces up (as crossingStripes winds its bars).
const upArea = (polygon) => {
  let sum = 0;
  for (let k = 0; k < polygon.length; k++) {
    const [ax, az] = polygon[k];
    const [bx, bz] = polygon[(k + 1) % polygon.length];
    sum += ax * bz - bx * az;
  }
  return -sum;
};

test('TRAM_metreGaugeRails', () => {
  assert.deepEqual(TRAM, { halfGauge: 0.535, railWidth: 0.12, lift: 0.06 });
});

test('tramRailStrips_straightWayAlongX_railsAtHalfGauge', () => {
  const quads = tramRailStrips([[0, 0], [10, 0]]);
  assert.equal(quads.length, 2, 'one quad per rail');
  const centres = quads.map((quad) => quad.map(([x, z]) => [x, z]))
    .map((rail) => rail.reduce(([sx, sz], [x, z]) => [sx + x / rail.length, sz + z / rail.length], [0, 0]))
    .sort((a, b) => a[1] - b[1]);
  // the rails' centres: z -0.535 and +0.535, x the way's middle
  for (const [cx, cz] of centres) {
    assert.ok(Math.abs(cx - 5) < 1e-9, `rail centre x ${cx}`);
  }
  assert.ok(Math.abs(centres[0][1] + TRAM.halfGauge) < 1e-9, `rail centre z ${centres[0][1]}`);
  assert.ok(Math.abs(centres[1][1] - TRAM.halfGauge) < 1e-9, `rail centre z ${centres[1][1]}`);
  for (const quad of quads) {
    const zs = quad.map(([, z]) => z);
    assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - TRAM.railWidth) < 1e-9, `rail z span ${Math.max(...zs) - Math.min(...zs)}`);
    const xs = quad.map(([x]) => x);
    assert.ok(Math.min(...xs) === 0 && Math.max(...xs) === 10, `rail x span ${Math.min(...xs)}..${Math.max(...xs)}`);
    assert.ok(upArea(quad) > 0, 'a rail quad faces down');
  }
});

// the rails follow the way, not the axes: a diagonal keeps its gauge across
test('tramRailStrips_diagonalWay_gaugeAcrossTheNormal', () => {
  const quads = tramRailStrips([[0, 0], [10, 10]]);
  assert.equal(quads.length, 2);
  const centres = quads.map((rail) => rail.reduce(([sx, sz], [x, z]) => [sx + x / rail.length, sz + z / rail.length], [0, 0]));
  const apart = Math.hypot(centres[0][0] - centres[1][0], centres[0][1] - centres[1][1]);
  assert.ok(Math.abs(apart - 2 * TRAM.halfGauge) < 1e-9, `rails ${apart} m apart, not centre to centre ${2 * TRAM.halfGauge}`);
  for (const quad of quads) assert.ok(upArea(quad) > 0, 'a rail quad faces down');
});

// the joints are mitred along the averaged normals (ribbonNormals): the quads of one rail share their corners at the
// bend, so the rail reads as one strip, not two patched squares
test('tramRailStrips_bend_mitredQuadsShareTheirCorner', () => {
  const quads = tramRailStrips([[0, 0], [10, 0], [10, 10]]);
  assert.equal(quads.length, 4, 'two segments, two rails each');
  const sharedCorners = (a, b) => {
    let count = 0;
    for (const pa of a) {
      for (const pb of b) {
        if (Math.abs(pa[0] - pb[0]) < 1e-9 && Math.abs(pa[1] - pb[1]) < 1e-9) count++;
      }
    }
    return count;
  };
  let joinedPairs = 0;
  for (let i = 0; i < quads.length; i++) {
    for (let j = i + 1; j < quads.length; j++) {
      if (sharedCorners(quads[i], quads[j]) === 2) joinedPairs++;
    }
  }
  assert.equal(joinedPairs, 2, 'only the two rails\' consecutive quads share their bend corners');
});

test('tramRailStrips_wayFewerThanTwoPoints_none', () => {
  assert.deepEqual(tramRailStrips([]), []);
  assert.deepEqual(tramRailStrips([[3, 4]]), []);
  assert.deepEqual(tramRailStrips(), []);
});

test('tramIndex_inBox_returnsThePartInside', () => {
  const index = createTramIndex([[[5, 0], [15, 0]], [[100, 100], [200, 100]]]);
  assert.deepEqual(index.inBox({ x0: 0, x1: 10, z0: -5, z1: 5 }), [[[5, 0], [10, 0]]]);
});

// a way bent inside the box is one polyline, not one piece per segment
test('tramIndex_inBox_wayBentInside_onePolyline', () => {
  const index = createTramIndex([[[2, 2], [5, 2], [5, 6]]]);
  assert.deepEqual(index.inBox({ x0: 0, x1: 10, z0: 0, z1: 10 }), [[[2, 2], [5, 2], [5, 6]]]);
});

// two touching tiles split the way at their shared edge: the pieces join there and their lengths sum to the whole way
test('tramIndex_inBox_twoTouchingBoxes_joinAtTheEdgeSumToTheWhole', () => {
  const way = [[5, 0], [15, 0]];
  const west = createTramIndex([way]).inBox({ x0: 0, x1: 10, z0: -5, z1: 5 })[0];
  const east = createTramIndex([way]).inBox({ x0: 10, x1: 20, z0: -5, z1: 5 })[0];
  assert.ok(west && east, 'both tiles hold a piece');
  assert.deepEqual(east[0], west[west.length - 1], 'the pieces do not join at the shared edge');
  const lengthOf = (pts) => pts.slice(1)
    .reduce((sum, [x, z], k) => sum + Math.hypot(x - pts[k][0], z - pts[k][1]), 0);
  assert.ok(Math.abs(lengthOf(west) + lengthOf(east) - 10) < 1e-9, 'the pieces do not sum to the way');
});

// a piece running along a tile's x1/z1 edge belongs to the tile that starts there, so it is drawn once
test('tramIndex_inBox_pieceAlongAnEdge_theTileThatStartsThereDrawsIt', () => {
  const index = createTramIndex([[[10, 0], [10, 10]]]);
  assert.deepEqual(index.inBox({ x0: 0, x1: 10, z0: -5, z1: 20 }), [], 'drawn by the west neighbour');
  assert.deepEqual(index.inBox({ x0: 10, x1: 20, z0: -5, z1: 20 }), [[[10, 0], [10, 10]]]);
});

test('tramIndex_inBox_wayLeavingAndReentering_twoPieces', () => {
  const index = createTramIndex([[[0, 5], [10, -5], [20, 5]]]);
  assert.deepEqual(index.inBox({ x0: 0, x1: 20, z0: 0, z1: 10 }), [[[0, 5], [5, 0]], [[15, 0], [20, 5]]]);
});

test('tramIndex_inBox_wayOutside_nothing', () => {
  assert.deepEqual(createTramIndex([[[100, 100], [200, 100]]]).inBox({ x0: 0, x1: 10, z0: 0, z1: 10 }), []);
  // touching the box at one corner point is no piece
  assert.deepEqual(createTramIndex([[[0, 0], [10, 0]]]).inBox({ x0: 10, x1: 20, z0: 0, z1: 10 }), []);
});

test('tramIndex_inBox_emptyIndex_answersNothing', () => {
  assert.deepEqual(createTramIndex().inBox({ x0: 0, x1: 1, z0: 0, z1: 1 }), []);
  assert.deepEqual(createTramIndex([]).inBox({ x0: 0, x1: 1, z0: 0, z1: 1 }), []);
  assert.deepEqual(createTramIndex().ways, []);
});
