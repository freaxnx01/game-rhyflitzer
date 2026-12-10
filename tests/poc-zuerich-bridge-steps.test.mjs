// #1551 Task 25 fix round 4: a tile's bridges are built in steps bounded by counted work (a long footbridge's railing posts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bridgeBufferSteps, bridgeBuffers } from '../poc/webgpu-zuerich/js/zuerich-bridge-mesh.js';
import { bridgesFromPieces } from '../poc/webgpu-zuerich/js/zuerich-bridges.js';
import { STEP_WORK, stepTally, resetStepTally, startStep } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';

const ground = () => 400;

test('bridgeBuffers_footbridges3_1_stepsAreBoundedByWork', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/tiles/3_1.json', import.meta.url)));
  const { pieces } = bridgesFromPieces(data.bridges, ground);
  const longest = Math.max(...pieces.filter((piece) => piece.foot).map((piece) => piece.pts.length));
  assert.ok(longest >= 100, `${longest} points: a long footbridge`);
  startStep();
  const steps = bridgeBufferSteps(pieces, [], ground);
  let points = 0;
  let most = 0;
  let count = 0;
  for (let step = null; !step?.done; count++) {
    resetStepTally();
    step = steps.next();
    const laid = stepTally.units.point ?? 0;
    points += laid;
    most = Math.max(most, laid);
    assert.ok(stepTally.load <= 1 + stepTally.largest, `step ${count}: ${stepTally.load} steps of work`);
  }
  assert.ok(points > 4 * STEP_WORK.point, `${points} railing points counted: the railings are worked on`);
  // a step holds its budget plus the bar that crossed it (four offset rows of the longest deck)
  assert.ok(most <= STEP_WORK.point + 4 * longest, `${most} points in one step (a step is ${STEP_WORK.point})`);
});

test('bridgeBuffers_inSteps_sameAsInOneGo', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/tiles/3_1.json', import.meta.url)));
  const { pieces } = bridgesFromPieces(data.bridges, ground);
  const steps = bridgeBufferSteps(pieces, [], ground);
  let step;
  do step = steps.next(); while (!step.done);
  assert.deepEqual(step.value, bridgeBuffers(pieces, [], ground));
});
