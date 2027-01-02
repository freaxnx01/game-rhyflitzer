// #2661: the finding camera -- where the patrol's snapshot of a finding looks from. The chase view behind the car shows
// the road; a defect off the road (a tilted pier under a deck, a floating roof, a bridge step) is not in frame, so the
// finding's snapshot is rendered from a camera aimed at it for one frame. This is the pure half (no three.js, no DOM, so
// `node --test` loads it); main.js applies the shot in the very frame whose canvas is the snapshot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findingCamera, CHASE_KINDS, AIM_LIFT, AIM_DISTANCE } from '../poc/webgpu-zuerich/js/zuerich-finding-camera.js';

// The viewpoint `Hin` beams the car to: { x, z, th }, its th facing the finding. Headings are the game's convention
// (zuerich-carsim.js): forward = (cos th, sin th), so th = atan2(dz, dx) points from the view at the finding -- the
// same th createViewpoints picks (the patrol-checks test viewpoints_floatingHouse_... asserts it).
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('findingCamera_roofFinding_aimsAboveGround', () => {
  // the defect sits high on the building: the target is the finding's x/z lifted over the drawn ground
  assert.equal(AIM_LIFT.roof, 8);
  assert.equal(AIM_DISTANCE.roof, 24);
  const shot = findingCamera({ kind: 'roof', id: 285612569, x: 40, z: -10 }, { x: 20, z: -10, th: 0 }, 400);
  assert.ok(shot, 'the roof gets a camera');
  assert.deepEqual(shot.target, { x: 40, y: 408, z: -10 });
});

test('findingCamera_pierTilt_eyeBehindTargetAlongHeading', () => {
  // a pier under a deck: the eye stands behind the target along the viewpoint's heading -- forward = (cos th, sin th),
  // the direction the view faces the finding from -- AIM_DISTANCE.pierTilt away, so the road side is the view side
  assert.equal(AIM_LIFT.pierTilt, 4);
  assert.equal(AIM_DISTANCE.pierTilt, 18);
  const finding = { kind: 'pierTilt', id: 'pier:100,50', x: 100, z: 50 };
  const view = { x: 85, z: 60, th: Math.atan2(50 - 60, 100 - 85) };   // faces the finding, as createViewpoints picks
  const shot = findingCamera(finding, view, 402);
  assert.ok(near(shot.eye.x, finding.x - Math.cos(view.th) * 18), shot.eye.x);
  assert.ok(near(shot.eye.z, finding.z - Math.sin(view.th) * 18), shot.eye.z);
  assert.ok(near(shot.eye.y, 402 + 4 + 0.3 * 18), shot.eye.y);
  // seen from the eye, the target lies straight along the heading
  const [dx, dz] = [shot.target.x - shot.eye.x, shot.target.z - shot.eye.z];
  assert.ok(near(dx * Math.cos(view.th) + dz * Math.sin(view.th), Math.hypot(dx, dz)));
});

test('findingCamera_roadKind_returnsNull', () => {
  // the road-surface kinds (and the car's own events): the chase view already shows them
  assert.equal(findingCamera({ kind: 'road', id: 'w123', x: 3, z: 4 }, { x: 0, z: 0, th: 0 }, 400), null);
  for (const kind of CHASE_KINDS) {
    assert.equal(findingCamera({ kind, id: 'x', x: 3, z: 4 }, { x: 0, z: 0, th: 0 }, 400), null, kind);
  }
  for (const kind of ['road', 'terrainOverRoad', 'tunnelRoad', 'lamp', 'fall', 'sunk', 'sinking', 'stuck', 'waterOverRail', 'terrainOverRail', 'wallMissing', 'roadCrossfall', 'roadEdge', 'roadBump']) {
    assert.ok(CHASE_KINDS.has(kind), kind);
  }
});

test('findingCamera_finiteFindingY_overridesLift', () => {
  // a check that knows its height (a finding with a finite y) wins over ground + lift
  const shot = findingCamera({ kind: 'roof', id: 285612569, x: 40, z: -10, y: 430 }, { x: 20, z: -10, th: 0 }, 400);
  assert.equal(shot.target.y, 430);                          // not 400 + AIM_LIFT.roof
  assert.ok(near(shot.eye.y, 430 + 0.3 * AIM_DISTANCE.roof), shot.eye.y);   // the eye follows the target, not the ground
});

test('findingCamera_lowGround_eyeNeverBelowGroundPlusTwo', () => {
  // a finding whose spot lies under the drawn ground: the eye still never sinks into the ground
  const shot = findingCamera({ kind: 'bridgeStep', id: 'w5:1', x: 0, z: 5, y: 390 }, { x: -14, z: 5, th: 0 }, 400);
  assert.equal(shot.target.y, 390);                          // the finding's own height wins over the lift
  assert.ok(near(shot.eye.y, 402), shot.eye.y);              // 390 + 0.3 * 14 is below ground + 2: clamped
});

test('findingCamera_nonFiniteGround_returnsNull', () => {
  // heightAt has no fine ground everywhere (the coarse ground answers NaN): no height to lift over, the chase view stays
  const finding = { kind: 'roof', id: 1, x: 0, z: 0 };
  const view = { x: 5, z: 0, th: 0 };
  assert.equal(findingCamera(finding, view, NaN), null);
  assert.equal(findingCamera({ kind: 'pierTilt', id: 'p', x: 0, z: 0 }, view, Infinity), null);
  assert.equal(findingCamera({ kind: 'bridgeStep', id: 'b', x: 0, z: 0 }, view, -Infinity), null);
});

test('findingCamera_unknownKind_usesDefaults', () => {
  // a kind neither table names: the default lift and distance
  assert.equal(AIM_LIFT.default, 2);
  assert.equal(AIM_DISTANCE.default, 14);
  const shot = findingCamera({ kind: 'brandNew', id: 1, x: 0, z: 0 }, { x: -14, z: 0, th: 0 }, 400);
  assert.deepEqual(shot.target, { x: 0, y: 402, z: 0 });
  assert.ok(near(shot.eye.x, -14), shot.eye.x);              // 0 - cos(0) * 14: right where the view stands
  assert.equal(shot.eye.z, 0);
  assert.ok(near(shot.eye.y, 402 + 0.3 * 14), shot.eye.y);
});

test('findingCamera_liftAndDistanceTables_asSpeced', () => {
  // the tables the spec prescribes (#2661): per-kind lift over the ground and eye distance, nothing else
  assert.deepEqual(AIM_LIFT, {
    default: 2, roof: 8, floating: 6, houseInWater: 3, houseInTube: 3, pierTilt: 4, bridgeStep: 1.5, landmarkFloat: 10
  });
  assert.deepEqual(AIM_DISTANCE, {
    default: 14, roof: 24, floating: 20, pierTilt: 18, landmarkFloat: 30, landmarkBuried: 30
  });
});
