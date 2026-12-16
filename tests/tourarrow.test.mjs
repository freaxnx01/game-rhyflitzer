// #2179: the tour arrow's aim point along a road route. Pure module, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOUR_ARROW, aimPoint } from '../tourarrow.js';

const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
// an L-shaped route: east 100 m, then south 100 m; the goal sits at the last point
const ROUTE = { pts: [[0, 0], [100, 0], [100, 100]], cum: [0, 100, 200], len: 200 };
const GOAL = { x: 100, z: 100 };

test('aimPoint at s = 0 looks ahead along the road, not along the beeline to the goal', () => {
  const a = aimPoint(ROUTE, 0, GOAL);
  assert.ok(near(a.x, 45) && near(a.z, 0));
  assert.ok(!near(a.x, GOAL.x) || !near(a.z, GOAL.z));
});

test('aimPoint at s = 80 is on the second leg, so the arrow turns with the road', () => {
  const a = aimPoint(ROUTE, 80, GOAL);
  assert.ok(near(a.x, 100) && near(a.z, 25));
});

test('aimPoint at s >= len - lookM points at the goal itself', () => {
  const a = aimPoint(ROUTE, 170, GOAL);
  assert.ok(near(a.x, GOAL.x) && near(a.z, GOAL.z));
});

test('aimPoint left is the remaining route length plus the gap from the route end to the goal', () => {
  const a = aimPoint(ROUTE, 50, GOAL);
  assert.ok(near(a.left, 150));
  const offGoal = { x: 100, z: 200 };
  const b = aimPoint(ROUTE, 50, offGoal);
  assert.ok(near(b.left, 150 + 100));
});

test('aimPoint with a null route returns the goal and a null left (beeline fallback)', () => {
  const a = aimPoint(null, 0, GOAL);
  assert.ok(near(a.x, GOAL.x) && near(a.z, GOAL.z));
  assert.equal(a.left, null);
});

test('TOUR_ARROW holds the look, off-route, replan and graph thresholds', () => {
  assert.equal(TOUR_ARROW.lookM, 45);
  assert.equal(TOUR_ARROW.offRouteM, 40);
  assert.equal(TOUR_ARROW.replanGapS, 2);
  assert.equal(TOUR_ARROW.graphM, 60);
});