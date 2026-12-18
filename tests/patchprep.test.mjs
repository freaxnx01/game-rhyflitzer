import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHochrheinWorld } from '../hochrhein-world.js';
import { makeHide, prepareTerrainInputs, runTerrainPatches } from '../hochrhein-patchprep.js';
import { loadHochrheinData } from '../hochrhein-load.js';
import { decodeMmh2 } from '../mmh2.js';
import { REGIONS } from '../regions.js';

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

// #2215: loads the real Hochrhein terrain (fitN 2, like loadHochrheinNode) without going through the pipeline module,
// so the test controls each run's `baked` argument directly
const ROOT = new URL('../', import.meta.url);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; const t = clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1); return Math.hypot(px - ax - dx * t, pz - az - dz * t); }
async function nodeFetch(url) {
  let buf; try { buf = readFileSync(new URL(url.replace(/^\.\//, ''), ROOT)); } catch (e) { return { ok: false }; }
  return { ok: true, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
}
async function loadHochrheinPrep() {
  const HDATA = await loadHochrheinData({ search: '', href: 'http://localhost/', regions: REGIONS, idbGet: async () => null, parseMmh: (b) => decodeMmh2(new Uint8Array(b)), fetch: nodeFetch });
  const { region: REGION, real: REAL, layout: L } = HDATA;
  let HIDE = null;
  const hooks = { eraOn: () => false, futureOn: () => false, futureDecks: () => [], pontoonDecks: () => [], hideout: () => HIDE, ramp: () => null,
    handRiver: () => ({ hw: 100, pts: [[-1000, 0], [1000, 0]] }), handBridges: () => [], scale: 2.54 };
  const HW = createHochrheinWorld(HDATA, hooks, { fitN: 2 });
  const meshH = HW.terrain.meshH, NO_PROFILE = !REAL;
  HIDE = makeHide({ L, REAL, REGION, meshH, found: false });
  const PREP = prepareTerrainInputs({ HW, L, REAL, ROADS: L ? L.roads : [], NO_PROFILE, HIDE, clamp, segDist });
  return { HW, PREP };
}

test('patchprep (#2215): runTerrainPatches(P, baked) applies the given cells instead of recomputing them', async () => {
  const live = await loadHochrheinPrep();
  runTerrainPatches(live.PREP);
  const HT = live.HW.terrain;
  assert.ok(HT.cutCells.size > 0, 'live run produced cut cells');
  assert.ok(HT.fitCells.size > 0, 'live run produced fit cells');
  const cut = [...HT.cutCells].map(([key, p]) => ({ key, p, base: HT.cutBase.get(key) ?? null, flips: HT.cutFlips.get(key) ?? null }));
  const fit = [...HT.fitCells].map(([key, p]) => ({ key, p }));
  // poison one cell of each kind with a value the live computation would never produce, so a baked run that silently
  // recomputes instead of applying the given data (as an unmodified runTerrainPatches(P, baked) would) is caught
  const poisonedCut = { ...cut[0], p: Float32Array.from(cut[0].p, (v) => v + 999) };
  const poisonedFit = { ...fit[0], p: Float32Array.from(fit[0].p, (v) => v + 999) };
  const bakedInput = { cut: [poisonedCut, ...cut.slice(1)], fit: [poisonedFit, ...fit.slice(1)] };

  const baked = await loadHochrheinPrep();
  runTerrainPatches(baked.PREP, bakedInput);
  const HT2 = baked.HW.terrain;
  assert.deepEqual([...HT2.cutCells.keys()].sort(), [...HT.cutCells.keys()].sort());
  assert.deepEqual(Array.from(HT2.cutCells.get(poisonedCut.key)), Array.from(poisonedCut.p));
  for (const { key, p } of cut.slice(1)) assert.deepEqual(Array.from(HT2.cutCells.get(key)), Array.from(p));
  assert.deepEqual([...HT2.fitCells.keys()].sort(), [...HT.fitCells.keys()].sort());
  assert.deepEqual(Array.from(HT2.fitCells.get(poisonedFit.key)), Array.from(poisonedFit.p));
  for (const { key, p } of fit.slice(1)) assert.deepEqual(Array.from(HT2.fitCells.get(key)), Array.from(p));
  assert.deepEqual([...HT2.cutBase.keys()].sort(), [...HT.cutBase.keys()].sort());
  assert.deepEqual([...HT2.cutFlips.keys()].sort(), [...HT.cutFlips.keys()].sort());
});
