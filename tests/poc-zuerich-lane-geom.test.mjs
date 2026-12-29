// #2783: the plane geometry of the lane network, against the golden vectors pipeline/lanes_geom.py wrote (tests/fixtures/lanes-geom-golden.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  laneRail, laneOffset, bezierPoints, trimPolyline, offsetPolyline, lengthOf, withTable, pointAtLength, nearestOnPolyline, wrap
} from '../poc/webgpu-zuerich/js/zuerich-lane-geom.js';

const GOLDEN = JSON.parse(readFileSync(new URL('./fixtures/lanes-geom-golden.json', import.meta.url), 'utf8'));
const close = (a, b, eps = 1e-5) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const closePoints = (got, want, eps = 1e-5) => {
  assert.equal(got.length, want.length);
  got.forEach((p, i) => { close(p[0], want[i][0], eps); close(p[1], want[i][1], eps); });
};

test('laneRail_goldenVectors_equalThePythonTwin', () => {
  for (const row of GOLDEN.rails) closePoints(laneRail(GOLDEN.centre, row.forward, row.offset, row.trimStart, row.trimEnd), row.rail);
});

test('bezierPoints_goldenVector_equalsThePythonTwin', () => {
  const b = GOLDEN.bezier;
  closePoints(bezierPoints(b.p0, b.th0, b.p3, b.th3), b.points);
});

test('laneOffset_goldenVectors_equalThePythonTwin', () => {
  for (const row of GOLDEN.offsets) close(laneOffset(row.index, row.nThis, row.nOther, row.w), row.offset);
});

test('trimPolyline_goldenVector_equalsThePythonTwin', () => {
  closePoints(trimPolyline(GOLDEN.centre, 10, 12), GOLDEN.trim);
});

test('offsetPolyline_eastHeadingLine_movesSouthForPositiveOffset', () => {
  assert.deepEqual(offsetPolyline([[0, 0], [10, 0]], 2), [[0, 2], [10, 2]]);
});

test('trimPolyline_longerThanTheLine_keepsTheMiddle', () => {
  close(lengthOf(trimPolyline([[0, 0], [4, 0]], 5, 5)), 0.2);
});

test('pointAtLength_alongAnLShape_givesPositionAndHeading', () => {
  const line = withTable([[0, 0], [10, 0], [10, 10]]);
  assert.deepEqual(pointAtLength(line, 5), { x: 5, z: 0, th: 0 });
  const turned = pointAtLength(line, 15);
  close(turned.x, 10);
  close(turned.z, 5);
  close(turned.th, Math.PI / 2);
  assert.equal(pointAtLength(line, 99).z, 10);
  assert.equal(pointAtLength(line, -3).x, 0);
});

test('nearestOnPolyline_pointBesideTheLine_givesDistanceAndArcLength', () => {
  const hit = nearestOnPolyline([[0, 0], [10, 0], [10, 10]], 12, 4);
  close(hit.d, 2);
  close(hit.s, 14);
});

test('wrap_anglesBeyondPi_comeBackIntoRange', () => {
  close(wrap(3 * Math.PI / 2), -Math.PI / 2);
  close(wrap(-3 * Math.PI / 2), Math.PI / 2);
});
