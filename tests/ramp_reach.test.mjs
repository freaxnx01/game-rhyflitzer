// #1774: a point beyond a ramped road's own fit reach is not on its ramp -- onRamp checked only the arc
// position of the nearest point, so the Rütistrasse (28.3 m from the ramped bank road w51688044's start,
// beyond its outer reach) took the ramp's fitCutRoads treatment in full and its terrain dropped 3.4 m.
// The numbers are the pre-#1328 floors measured on 2ad0e6f3; fitN 4 like the full profile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHochrheinNode } from '../pipeline/hochrhein-node.mjs';

test('onRamp (#1774): a point far from a ramped road does not leak its fit', async () => {
  const { HW, PREP } = await loadHochrheinNode({ fitN: 4 });
  assert.equal(PREP.fitCutRoads(-876.5, 1118, HW.terrain.meshH(-876.5, 1118)), 0);
  const h = HW.terrain.terrainH(-876.5, 1118);
  assert.ok(h >= 15.5 && h <= 16.5, `terrain at (-876.5, 1118) should keep its ground, got ${h}`);
});

test('onRamp (#1774): the Rütistrasse keeps its pre-#1328 floor under the A3', async () => {
  const { HW } = await loadHochrheinNode({ fitN: 4 });
  const want = [[1108, 15.62], [1112, 15.62], [1114, 15.70], [1116, 15.86], [1120, 16.18], [1121, 16.18]];
  for (const [z, floor] of want) {
    const x = -875.3 - (z - 1108) * 0.1;
    const h = HW.terrain.terrainH(x, z);
    assert.ok(Math.abs(h - floor) <= 0.35, `terrain at (${x.toFixed(2)}, ${z}) should be ${floor} ± 0.35, got ${h}`);
  }
});
