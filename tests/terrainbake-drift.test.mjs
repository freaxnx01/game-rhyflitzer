// #2215 (C6): the committed terrain bakes against the live build -- a change to world_hochrhein.json,
// terrain_hochrhein.mmh or the patch code that isn't re-baked (node pipeline/bake_terrain.mjs) fails this, instead
// of silently shipping a stale .bin the browser falls back from (G5 hides that from the player, not from CI).
// Light's Node load measured well under the 40 s gate (#2215 task 1), so this runs the full value comparison --
// not just the key -- against the light bake; the full bake only gets its key checked, to skip a second,
// slower (fitN 4) Node build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadHochrheinNode } from '../pipeline/hochrhein-node.mjs';
import { profileSettings } from '../gfxprofile.js';
import { bakeKey, decodeTerrainBake, fineBakeKey, encodeFineBake } from '../terrainbake.js';

const STALE = 'terrain bake is stale: run node pipeline/bake_terrain.mjs';
const ROOT = new URL('../', import.meta.url);
const readBake = (profile) => decodeTerrainBake(new Uint8Array(readFileSync(new URL(`data/bake_hochrhein_${profile}_terrain.bin`, ROOT))));
const within = (a, b, eps = 0.01) => a.length === b.length && Array.from(a).every((v, i) => Math.abs(v - b[i]) <= eps);
const byKey = (recs) => new Map(recs.map((r) => [r.key, r]));
const sameKeySet = (a, b) => { const A = [...a.keys()].sort(), B = [...b.keys()].sort(); return A.length === B.length && A.every((k, i) => k === B[i]); };

test('terrain bake drift: the committed bakes match the live build and current inputs', async () => {
  const lightFitN = profileSettings('light').fitN;
  const calls = [], fine = { record: (call, key, p) => { (calls[call] ??= []).push({ key, p: p.slice() }); } };   // #2200
  const { HDATA, HW } = await loadHochrheinNode({ fitN: lightFitN, fine });
  const { worldHash, terrainHash } = HDATA;

  const light = readBake('light');
  assert.equal(light.header.key, bakeKey({ worldHash, terrainHash, fitN: lightFitN }), STALE);

  const HT = HW.terrain;
  const liveCut = new Map([...HT.cutCells].map(([k, p]) => [k, { p, base: HT.cutBase.get(k) ?? null, flips: HT.cutFlips.get(k) ?? null }]));
  const bCut = byKey(light.cut), bFit = byKey(light.fit);
  assert.ok(sameKeySet(liveCut, bCut), STALE);
  assert.ok(sameKeySet(HT.fitCells, bFit), STALE);
  const conflict = new Set(light.header.conflict);   // #2620: a conflict cell's base is not baked, applyBaked recomputes it from the mesh
  for (const [key, live] of liveCut) {
    const baked = bCut.get(key);
    assert.ok(within(live.p, baked.p), `${STALE} (cut ${key})`);
    if (!conflict.has(key)) assert.equal(!!live.base, !!baked.base, `${STALE} (cut base presence ${key})`);
    if (live.base && !conflict.has(key)) assert.ok(within(live.base, baked.base), `${STALE} (cut base ${key})`);
    assert.equal(!!live.flips, !!baked.flips, `${STALE} (flips presence ${key})`);
    if (live.flips) assert.deepEqual(Array.from(baked.flips), Array.from(live.flips), `${STALE} (flips ${key})`);
  }
  for (const [key, p] of HT.fitCells) assert.ok(within(p, bFit.get(key).p), `${STALE} (fit ${key})`);

  // #2200: the fine cells are stored exactly, so the committed file equals a fresh encoding byte for byte
  const fresh = encodeFineBake({ key: fineBakeKey(light.header.key), profile: 'light', CUT_N: HT.CUT_N, calls: Array.from(calls, (c) => c ?? []) });
  const committedFine = new Uint8Array(readFileSync(new URL('data/bake_hochrhein_light_fine.bin', ROOT)));
  assert.ok(committedFine.byteLength === fresh.byteLength && committedFine.every((v, i) => v === fresh[i]), `${STALE} (fine cells)`);

  const fullFitN = profileSettings('full').fitN;
  const full = readBake('full');
  assert.equal(full.header.key, bakeKey({ worldHash, terrainHash, fitN: fullFitN }), STALE);
});
