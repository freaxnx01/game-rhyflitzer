// #2200 (fps on the Tab A8): what lies wholly in the fog is not drawn -- the reach of a fog and the depth test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fogReach, sphereBeyond, fogPass } from '../fogcull.js';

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

// #2200: the timer's pass gives back what came out of the fog every 0.2 s; the sweep over the whole scene that hides
// anew is the expensive half and runs only when its own, slower clock ran out -- or at once after a jump or a turn
test('fogPass_ClocksRunningAndCameraStill_None', () => {
  assert.equal(fogPass({ t: 0.1, sweepT: 0.4, moved: false }), 'none');
});

test('fogPass_PassClockOutSweepClockRunning_RestoreOnly', () => {
  assert.equal(fogPass({ t: 0, sweepT: 0.4, moved: false }), 'restore');
});

test('fogPass_BothClocksOut_Full', () => {
  assert.equal(fogPass({ t: -0.01, sweepT: 0, moved: false }), 'full');
});

test('fogPass_CameraJumpedOrTurned_FullWhateverTheClocks', () => {
  assert.equal(fogPass({ t: 0.1, sweepT: 0.5, moved: true }), 'full');
});
