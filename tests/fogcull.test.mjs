// #2200 (fps on the Tab A8): what lies wholly in the fog is not drawn -- the reach of a fog and the depth test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fogReach, sphereBeyond } from '../fogcull.js';

test('fogReach_LinearFog_IsItsFar', () => {
  assert.equal(fogReach({ isFog: true, near: 192, far: 840 }), 840);
});

test('fogReach_Exp2Fog_IsWhereItCoversAllButHalfAPercent', () => {
  const d = 0.00158, r = fogReach({ isFogExp2: true, density: d });
  assert.ok(Math.abs(1 - Math.exp(-((d * r) ** 2)) - 0.995) < 1e-9);   // three.js FogExp2: 1 - exp(-(density * depth)^2)
});

test('fogReach_NoFog_IsInfinite', () => {
  assert.equal(fogReach(null), Infinity);
});

const CAM = [0, 0, 0], FWD = [0, 0, -1];   // looking down -z

test('sphereBeyond_WhollyPastTheReachAhead_True', () => {
  assert.equal(sphereBeyond(CAM, FWD, [0, 0, -1000], 100, 840), true);
});

test('sphereBeyond_ItsNearSideInsideTheReach_False', () => {
  assert.equal(sphereBeyond(CAM, FWD, [0, 0, -900], 100, 840), false);
});

test('sphereBeyond_FarAwayButAtTheSide_FalseBecauseFogGoesByDepth', () => {
  // 1200 m away at 60 degrees off the view axis: its view depth is 600 m, inside a fog that ends at 840 m
  const a = Math.PI / 3;
  assert.equal(sphereBeyond(CAM, FWD, [1200 * Math.sin(a), 0, -1200 * Math.cos(a)], 1, 840), false);
});

test('sphereBeyond_BehindTheCamera_False', () => {
  assert.equal(sphereBeyond(CAM, FWD, [0, 0, 2000], 10, 840), false);   // the frustum culls it; the mirror may still see it
});

test('sphereBeyond_AWholeMapMesh_False', () => {
  assert.equal(sphereBeyond(CAM, FWD, [0, 0, -3000], 6000, 840), false);
});
