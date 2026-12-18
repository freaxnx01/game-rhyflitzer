import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHochrheinWorld } from '../hochrhein-world.js';
import { makeHide, prepareTerrainInputs, runTerrainPatches } from '../hochrhein-patchprep.js';

test('patchprep (#2211): the module imports no three.js and touches no DOM', () => {
  const src = readFileSync(new URL('../hochrhein-patchprep.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from 'three|\bwindow\.|\bdocument\.|\blocation\.|localStorage/);
});

test('patchprep: the hand-traced world (no layout, no terrain) prepares and runs without patches', () => {
  const hooks = { eraOn: () => false, futureOn: () => false, futureDecks: () => [], pontoonDecks: () => [], hideout: () => null, ramp: () => null,
    handRiver: () => ({ hw: 100, pts: [[-1000, 0], [1000, 0]] }), handBridges: () => [], scale: 2.54 };
  const HW = createHochrheinWorld({ layout: null, real: null, region: { id: 'hochrhein', handFallback: true } }, hooks);
  const HIDE = makeHide({ L: null, REAL: null, REGION: { id: 'hochrhein' }, meshH: HW.terrain.meshH, found: false });
  assert.equal(HIDE, null);
  const P = prepareTerrainInputs({ HW, L: null, REAL: null, ROADS: [], NO_PROFILE: true, HIDE, clamp: (v, a, b) => Math.max(a, Math.min(b, v)), segDist: () => 0 });
  runTerrainPatches(P);
  assert.equal(HW.terrain.cutCells.size + HW.terrain.fitCells.size, 0);
});
