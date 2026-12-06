// #1366: the pure baked-AO helpers (ao.js) -- shade values, band rows/columns, concave corners, strip offset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AO, AO_ROLES, wallShade, wallRows, wallColumns, concaveCorners, stripOuter } from '../ao.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test('wallShade_zones_footEaveCornerElseOne', () => {
  assert.equal(wallShade(-2, 0, null, false), 1 - AO.foot);
  assert.equal(wallShade(AO.footH, 0, null, false), 1);
  assert.equal(wallShade(4, 0, 9, false), 1);   // flat-lit
  assert.ok(near(wallShade(9, 0, 9, false), 1 - AO.eave));
  assert.ok(near(wallShade(4, 0, 9, true), 1 - AO.corner));
});

test('wallShade_belowGround_equalsOneMinusFoot', () => {
  assert.ok(near(wallShade(-3, 0.1, null, false), 1 - AO.foot));
});

test('wallRows_midStorey_collapsesToOneBand', () => {
  const r = wallRows(5, 8, 0, 12);
  assert.equal(new Set(r).size, 2);
  assert.deepEqual([r[0], r.at(-1)], [5, 8]);
});

test('wallRows_plinthAcrossGround_cutsAtGroundAndFoot', () => {
  const r = wallRows(-3, 6.4, 0.5, 6.4);
  for (const y of [0.5, 0.5 + AO.footH, 6.4 - AO.eaveH]) assert.ok(r.some((v) => Math.abs(v - y) < 1e-9), y);
  assert.deepEqual(r, [...r].sort((a, b) => a - b));
});

test('wallColumns_concave_addsCornerColumn', () => {
  assert.deepEqual(wallColumns(10, false, false), [0, 10]);
  assert.deepEqual(wallColumns(10, true, false), [0, AO.cornerW, 10]);
  assert.deepEqual(wallColumns(10, true, true), [0, AO.cornerW, 10 - AO.cornerW, 10]);
  assert.deepEqual(wallColumns(1.5, true, true), [0, 1.5]);
});

test('concaveCorners_squareAndL_bothWindings', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]], L = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
  assert.deepEqual(concaveCorners(sq), [false, false, false, false]);
  assert.deepEqual(concaveCorners(L), [false, false, false, true, false, false]);
  assert.deepEqual(concaveCorners(L.slice().reverse()), [false, false, true, false, false, false]);
});

test('stripOuter_square_offsetOutward', () => {
  for (const [x, z] of stripOuter([[-5, -5], [5, -5], [5, 5], [-5, 5]], 1.5))
    assert.ok(near(Math.abs(x), 6.5) && near(Math.abs(z), 6.5), [x, z]);
});

test('stripOuter_spike_miterClamped', () => {
  const ring = [[0, 0], [20, 1], [0, 2]];
  stripOuter(ring, 1.5).forEach(([x, z], i) => assert.ok(Math.hypot(x - ring[i][0], z - ring[i][1]) <= 3 + 1e-9));
});

test('AO_ROLES_noSmoothTintedRole', () => {
  for (const r of ['plasterWhite', 'roof', 'roofFlat', 'glass']) assert.ok(!AO_ROLES.has(r), r);
});
