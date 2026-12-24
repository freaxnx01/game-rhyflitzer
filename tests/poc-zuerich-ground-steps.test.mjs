// #1551 Task 25 fix round 2: the ground colouring of a tile in bounded steps, counted in units (zuerich-step-work.js), no clock.
// Real tiles of the dense quarters: the rings of the field, forest and park indexes are indexed a ring at a time (their points are
// the unit), and a vertex inside a big ring tests its edges, which count too, so no step holds more than a step's work plus the
// one report that crossed it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { groundColourSteps } from '../poc/webgpu-zuerich/js/zuerich-ground.js';
import { TILE, tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { STEP_WORK, stepTally, resetStepTally, startStep } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';

const tile = (id) => JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/tiles/${id}.json`, import.meta.url)));

function ringPoints(data) {
  return ['forests', 'fields', 'parks'].flatMap((kind) => data.ground[kind] ?? []).reduce((sum, item) => sum + item.ring.length, 0);
}

for (const id of ['7_2', '10_14', '8_2']) {
  test(`groundColour_${id}_stepsAreBoundedByWork`, () => {
    const data = tile(id);
    const [i, j] = id.split('_').map(Number);
    const box = tileBox(i, j, TILE);
    const positions = [];
    for (let x = 0; x < 126; x++) for (let z = 0; z < 126; z++) positions.push(box.x0 + x * 4, 0, box.z0 + z * 4);
    startStep();
    const steps = groundColourSteps(new Float32Array(positions), { buildings: data.buildings, ...data.ground });
    const total = {};
    let count = 0;
    let firstColour = null;
    for (let step = null; !step?.done; count++) {
      resetStepTally();
      step = steps.next();
      const units = JSON.stringify(stepTally.units);
      assert.ok(stepTally.largest <= 1, `${id} step ${count}: one report of ${stepTally.largest} steps (${units})`);
      assert.ok(stepTally.load <= 1 + stepTally.largest, `${id} step ${count}: ${stepTally.load} steps of work (${units})`);
      if (firstColour === null && stepTally.units.colour) firstColour = count;
      for (const [kind, n] of Object.entries(stepTally.units)) total[kind] = (total[kind] ?? 0) + n;
    }
    assert.ok(ringPoints(data) >= 200, `${ringPoints(data)} ring points: rings to index`);
    assert.ok(total.point >= ringPoints(data), `${total.point} points counted, the rings alone have ${ringPoints(data)}`);
    assert.ok(total.colour >= 126 * 126, `${total.colour} colours counted`);
    assert.ok(total.edge > 0, 'the ring edges tested are counted');
    assert.ok(firstColour > 1, `the colours start in step ${firstColour}, after the pavement and the indexes`);
    assert.ok(STEP_WORK.edge > 0);
  });
}
