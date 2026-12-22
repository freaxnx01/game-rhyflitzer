// PoC Zürich (#2378): the yellow dashed Velostreifen line of a cycle lane -- pure geometry: quads of four corners wound up,
// 0.15 m wide, 3 m dash / 3 m gap along the offset line, 1.5 m in from the road edge on the marked side(s), none within 6 m
// of a way end, none on a road narrower than 5.5 m or on a bridge. No three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIKE_LANE, bikeLaneDashes } from '../poc/webgpu-zuerich/js/zuerich-bike-lane-marks.js';

// Twice the signed area of a quad in x/z, as crossingStripes winds its bars: > 0 when it faces up.
const upArea = (quad) => {
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    const [ax, az] = quad[k];
    const [bx, bz] = quad[(k + 1) % 4];
    sum += ax * bz - bx * az;
  }
  return -sum;
};

// A quad's longest side: its length along its own axis.
const longSide = (quad) => Math.max(
  Math.hypot(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]),
  Math.hypot(quad[2][0] - quad[1][0], quad[2][1] - quad[1][1])
);

const EAST = { pts: [[0, 0], [60, 0]], w: 7 };
const CENTRE = BIKE_LANE.lineWidth / 2;

// an east-heading road, z south: the segment normal (-dz, dx) is +z, the OSM right of the way (pipeline/geo.py:4)
test('bikeLaneDashes_eastRoadCycleRight_lineTwoMetresInOnTheOsmRight', () => {
  const dashes = bikeLaneDashes({ ...EAST, mark: 'cycle-right' });
  assert.ok(dashes.length > 0, 'no dashes');
  for (const quad of dashes) {
    for (const [x, z] of quad) {
      assert.ok(x >= BIKE_LANE.endClear - 1e-9 && x <= 60 - BIKE_LANE.endClear + 1e-9,
        `a corner at x ${x} comes within 6 m of a way end`);
      assert.ok(Math.abs(z - (EAST.w / 2 - BIKE_LANE.offsetFromEdge)) <= CENTRE + 1e-9,
        `a corner at z ${z}: the line's centre is w/2 - 1.5 = 2.0 on the OSM right`);
    }
    assert.ok(upArea(quad) > 0, 'a quad faces down');
  }
});

test('bikeLaneDashes_threeMetreDashThreeMetreGap', () => {
  const dashes = bikeLaneDashes({ ...EAST, mark: 'cycle-right' });
  const sorted = [...dashes].sort((a, b) => Math.min(...a.map(([x]) => x)) - Math.min(...b.map(([x]) => x)));
  sorted.forEach((quad, k) => {
    const xs = quad.map(([x]) => x);
    const start = BIKE_LANE.endClear + k * (BIKE_LANE.dash + BIKE_LANE.gap);
    assert.ok(Math.abs(Math.min(...xs) - start) < 1e-9, `dash ${k} starts at ${Math.min(...xs)}, not ${start}`);
    assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - BIKE_LANE.dash) < 1e-9, `dash ${k} is not 3 m long`);
    assert.ok(Math.max(...xs) <= 60 - BIKE_LANE.endClear + 1e-9, `dash ${k} ends at ${Math.max(...xs)}, past 54`);
  });
  assert.equal(sorted.length, 8, 'dashes from 6 to 51, the next would end past 54');
});

// cycle-left draws on the OSM left, cycle on both sides
test('bikeLaneDashes_cycleLeftMirrors_cycleBothSides', () => {
  for (const [mark, sides] of [['cycle-left', [-2]], ['cycle', [-2, 2]]]) {
    const dashes = bikeLaneDashes({ ...EAST, mark });
    for (const side of sides) {
      const onSide = dashes.filter((quad) => Math.abs(quad[0][1] - side) <= CENTRE + 1e-9);
      assert.ok(onSide.length > 0, `${mark}: no dashes on the z ${side} side`);
      for (const quad of onSide) {
        for (const [, z] of quad) assert.ok(Math.abs(z - side) <= CENTRE + 1e-9, `${mark}: a corner at z ${z}`);
        assert.ok(upArea(quad) > 0, `${mark}: a quad on the z ${side} side faces down`);
      }
    }
    assert.equal(dashes.length, 8 * sides.length, `${mark}: both sides carry the same dashes`);
  }
});

// a road too narrow for a car beside the lane, a bridge, another marking and a road too short for one dash get nothing
test('bikeLaneDashes_narrowBridgeOtherMarkShort_none', () => {
  assert.deepEqual(bikeLaneDashes({ ...EAST, w: 5.4, mark: 'cycle-right' }), [], 'w 5.4');
  assert.deepEqual(bikeLaneDashes({ ...EAST, mark: 'cycle-right', bridge: true }), [], 'a bridge');
  assert.deepEqual(bikeLaneDashes({ ...EAST, mark: 'centre' }), [], 'mark centre');
  assert.deepEqual(bikeLaneDashes({ ...EAST, mark: 'none' }), [], 'mark none');
  assert.deepEqual(bikeLaneDashes({ pts: [[0, 0], [11, 0]], w: 7, mark: 'cycle-right' }), [], 'shorter than two end clears and a dash');
});

// The offset line of one side: every vertex moved `off` along its averaged normal (the road ribbon's own rule,
// zuerich-geom.js ribbonNormals), so the dashes run parallel to the drawn road edge. A dash across a corner is cut into one
// quad per segment piece, so no quad is longer than one dash along its own axis.
const offsetLine = (pts, off) => pts.map((_, i) => {
  const before = pts[Math.max(i - 1, 0)];
  const after = pts[Math.min(i + 1, pts.length - 1)];
  const dx = after[0] - before[0];
  const dz = after[1] - before[1];
  const length = Math.hypot(dx, dz) || 1;
  return [pts[i][0] + (-dz / length) * off, pts[i][1] + (dx / length) * off];
});

const distanceToLine = (line, [x, z]) => Math.min(...line.slice(1).map((_, i) => {
  const [ax, az] = line[i];
  const [bx, bz] = line[i + 1];
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}));

test('bikeLaneDashes_bentRoad_followsTheOffsetLineOneQuadPerSegmentPiece', () => {
  const road = { pts: [[0, 0], [10, 0], [10, 10]], w: 7, mark: 'cycle-right' };
  const dashes = bikeLaneDashes(road);
  const line = offsetLine(road.pts, road.w / 2 - BIKE_LANE.offsetFromEdge);
  // the offset line is about 17.2 m long, so [6, 9] is the one dash that fits and it crosses the corner at about 8.6 m
  assert.equal(dashes.length, 2, 'the one dash, cut into a quad per segment piece');
  for (const quad of dashes) {
    assert.ok(longSide(quad) <= BIKE_LANE.dash + 1e-6, `a piece is ${longSide(quad)} m along its own axis`);
    assert.ok(upArea(quad) > 0, 'a piece faces down');
    for (const corner of quad) {
      assert.ok(distanceToLine(line, corner) <= CENTRE + 1e-6,
        `a corner at (${corner[0].toFixed(2)}, ${corner[1].toFixed(2)}) leaves the offset line`);
    }
  }
});

test('bikeLane_constants', () => {
  assert.deepEqual({ ...BIKE_LANE }, {
    offsetFromEdge: 1.5, lineWidth: 0.15, dash: 3, gap: 3, endClear: 6, minRoadWidth: 5.5
  });
});
