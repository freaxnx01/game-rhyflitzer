import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadHochrheinNode, ringXZ } from '../pipeline/hochrhein-node.mjs';
import { probeValue } from '../worldprobe.js';

test('roadbuild (#2239): the module imports no three.js and touches no DOM', () => {
  const src = readFileSync(new URL('../hochrhein-roadbuild.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from 'three|\bwindow\.|\bdocument\.|\blocation\.|localStorage|ERA_COLLECT/);
});

// Node's V8 and the fingerprint-recording browser's V8 (Playwright/Chromium) take the same terrain-bake maths to
// sub-micrometre-different results (observed max 8.3e-7 m, confirmed deterministic in Node, present already in
// terrainH -- untouched by #2239) -- far below the cm precision the game and its own bake-drift check
// (pipeline/bake_terrain.mjs's `within`) already treat as the noise floor. 1e-4 m is 100x that drift and 100x
// tighter than the cm check, so a real road-stage bug (which would move a height by cm or more) still fails loud.
const HEIGHT_EPS = 1e-4;
const closeTo = (got, want, label) => assert.ok(Math.abs(got - want) <= HEIGHT_EPS, `${label}: got ${got}, want ${want} (within ${HEIGHT_EPS})`);

test('roadbuild: Node road surfaces give the fingerprint\'s roadTopH at every probe point (full, baked terrain)', async () => {
  const { HW } = await loadHochrheinNode({ fitN: 4, baked: true, roads: true });
  const fp = JSON.parse(readFileSync(new URL('./world_fingerprint/hochrhein.json', import.meta.url), 'utf8')).values;
  let onRoad = 0;
  for (let i = 0; fp[`point/${i}`]; i++) {
    const [x, z] = fp[`point/${i}`], row = fp[`row/${i}/0`];
    closeTo(HW.terrain.terrainH(x, z), row.terrainH, `terrainH at point/${i}`);
    closeTo(HW.surfaces.roadTopH(x, z), row.roadTopH, `roadTopH at point/${i}`);
    if (row.roadTopH !== row.terrainH) onRoad++;
  }
  assert.equal(onRoad, 93);
});
