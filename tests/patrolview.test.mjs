// patrolview.js: where the Hochrhein patrol stands to look at a finding -- the viewpoint on a drivable road near it and
// the one-frame camera of its snapshot. Pure, so node --test covers it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createViewpointFinder, findingShotCamera, SHOT_KINDS } from '../patrolview.js';

const road = (pts) => ({ pts });

test('viewpoint_roadNearFinding_standsOnRoadFacingIt', () => {
  const find = createViewpointFinder([road([[0, 0], [100, 0]])]);
  const view = find({ x: 50, z: 10 }, { x: 500, z: 500 });
  assert.ok(Math.abs(view.z) < 1e-9, 'on the road');
  const distance = Math.hypot(50 - view.x, 10 - view.z);
  assert.ok(distance >= 14 && distance <= 18, `distance ${distance}`);
  assert.ok(Math.abs(view.th - Math.atan2(10 - view.z, 50 - view.x)) < 1e-9, 'heading = atan2(dz, dx) toward the finding');
});

test('viewpoint_findingFarFromAnyRoad_fallsBackToStandingBackTowardTheCar', () => {
  const find = createViewpointFinder([road([[0, 0], [100, 0]])]);
  const view = find({ x: 50, z: 400 }, { x: 50, z: 500 });
  assert.ok(Math.abs(view.x - 50) < 1e-6 && Math.abs(view.z - 416) < 1e-6, JSON.stringify(view));
  assert.ok(Math.abs(view.th - -Math.PI / 2) < 1e-9);
});

test('viewpoint_noRoadsAndCarOnTheFinding_stillFinite', () => {
  const view = createViewpointFinder([])({ x: 5, z: 5 }, { x: 5, z: 5 });
  assert.ok(Number.isFinite(view.x) && Number.isFinite(view.z) && Number.isFinite(view.th));
});

test('shotCamera_roadGap_looksAtFindingFromViewpoint', () => {
  const shot = findingShotCamera({ kind: 'roadGap', x: 50, z: 30 }, { x: 40, z: 30, th: 0 }, 400, 401);
  assert.deepEqual([shot.target.x, shot.target.z], [50, 30]);
  assert.ok(shot.target.y >= 400 && shot.target.y < 405);
  assert.ok(Math.abs(shot.eye.x - 40) < 1e-9 && Math.abs(shot.eye.z - 30) < 1e-9);
  assert.ok(shot.eye.y >= 401 + 2, 'eye stands above the ground at the viewpoint');
  assert.equal(shot.grid, true);
});

test('shotCamera_carEvents_keepTheChaseView', () => {
  for (const kind of ['fall', 'sunk', 'stuck', 'manual']) {
    assert.equal(findingShotCamera({ kind, x: 1, z: 2 }, { x: 0, z: 0, th: 0 }, 400, 400), null, kind);
  }
});

test('shotCamera_nonFiniteGround_keepsTheChaseView', () => {
  assert.equal(findingShotCamera({ kind: 'house', x: 1, z: 2 }, { x: 0, z: 0, th: 0 }, NaN, 400), null);
});

test('SHOT_KINDS_areTheMeasuredKinds', () => {
  assert.deepEqual([...SHOT_KINDS].sort(), ['deck', 'house', 'road', 'roadGap', 'water']);
});

test('viewpoint_spotWithoutSight_isSkippedForTheNextBestOne', () => {
  const find = createViewpointFinder([road([[0, 0], [100, 0]])], (spot) => spot.x > 55);   // a house hides everything west of x = 55
  const view = find({ x: 50, z: 10 }, { x: 0, z: 0 });
  assert.ok(view.x > 55, JSON.stringify(view));
});

test('viewpoint_noSpotSees_usesTheBestAnyway', () => {
  const view = createViewpointFinder([road([[0, 0], [100, 0]])], () => false)({ x: 50, z: 10 }, { x: 0, z: 0 });
  assert.ok(Math.abs(view.z) < 1e-9);
});
