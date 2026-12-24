#!/usr/bin/env node
// #2215: bakes the terrain cut/fit patches for both graphics profiles (full fitN 4, light fitN 2) into
// data/bake_hochrhein_<profile>_terrain.bin (TPB1) -- the browser's `terrain` stage (game.js) loads these instead
// of filling them live, falling back to a live build if the key doesn't match (G5). `--check` re-bakes in memory
// and compares against the committed files instead of overwriting them, for CI's drift check (C6).
// #2200: the light profile also writes data/bake_hochrhein_light_fine.bin (TFB1): the fine cells prepareTerrainInputs draws
// before the cuts, exact, recorded during the same live build; `--check` compares it byte for byte.
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { loadHochrheinNode } from './hochrhein-node.mjs';
import { profileSettings } from '../gfxprofile.js';
import { bakeKey, encodeTerrainBake, decodeTerrainBake, fineBakeKey, encodeFineBake } from '../terrainbake.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RERUN = 're-run node pipeline/bake_terrain.mjs';

export function fileFor(profile) { return ROOT + `data/bake_hochrhein_${profile}_terrain.bin`; }
export function fineFileFor(profile) { return ROOT + `data/bake_hochrhein_${profile}_fine.bin`; }
export const FINE_PROFILES = ['light'];   // #2200: the profile the tablets load; full builds its fine cells live

export async function bakeProfile(profile) {
  const { fitN } = profileSettings(profile);
  const t0 = performance.now(), calls = [];
  const fine = { record: (call, key, p) => { (calls[call] ??= []).push({ key, p: p.slice() }); } };   // a copy: the live build seals some of these cells in place later
  const { HDATA, HW, PATCHES } = await loadHochrheinNode({ fitN, fine });
  const ms = performance.now() - t0;
  const key = bakeKey({ worldHash: HDATA.worldHash, terrainHash: HDATA.terrainHash, fitN });
  const HT = HW.terrain;
  const cut = new Map();
  for (const [k, p] of HT.cutCells) cut.set(k, { p, base: HT.cutBase.get(k) ?? null, flips: HT.cutFlips.get(k) ?? null });
  const conflict = PATCHES.conflictKeys();
  const encoded = encodeTerrainBake({ key, profile, fitN, CUT_N: HT.CUT_N, grid: HT.grid, cut, fit: HT.fitCells, conflict });
  const fineEncoded = FINE_PROFILES.includes(profile) ? encodeFineBake({ key: fineBakeKey(key), profile, CUT_N: HT.CUT_N, calls: Array.from(calls, (c) => c ?? []) }) : null;
  return { profile, fitN, key, encoded, fineEncoded, ms, counts: { cut: cut.size, fit: HT.fitCells.size, conflict: conflict.length, fine: calls.reduce((s, c) => s + (c?.length ?? 0), 0) } };
}

const within = (a, b, eps) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps);
const byKey = (recs) => new Map(recs.map((r) => [r.key, r]));
const sameKeySet = (a, b) => { const A = [...a.keys()].sort(), B = [...b.keys()].sort(); return A.length === B.length && A.every((k, i) => k === B[i]); };

// compares the just-baked, in-memory encoding against the committed file: same key, same cell keys, every value
// within 0.01 m (G6) -- a difference means the committed file is stale against the current inputs or patch code
export function checkProfile({ profile, key, encoded }, path = fileFor(profile)) {
  if (!existsSync(path)) { console.error(`${profile}: ${path} is missing -- ${RERUN}`); return false; }
  const committed = decodeTerrainBake(new Uint8Array(readFileSync(path)));
  const fresh = decodeTerrainBake(encoded);
  if (committed.header.key !== key) { console.error(`${profile}: terrain bake is stale (committed key ${committed.header.key}, live ${key}) -- ${RERUN}`); return false; }
  if (JSON.stringify(committed.header.conflict ?? []) !== JSON.stringify(fresh.header.conflict ?? [])) { console.error(`${profile}: terrain bake is stale (conflict cells differ) -- ${RERUN}`); return false; }
  const cCut = byKey(committed.cut), fCut = byKey(fresh.cut), cFit = byKey(committed.fit), fFit = byKey(fresh.fit);
  if (!sameKeySet(cCut, fCut) || !sameKeySet(cFit, fFit)) { console.error(`${profile}: terrain bake is stale (cell keys differ) -- ${RERUN}`); return false; }
  for (const [k, r] of fCut) if (!within(r.p, cCut.get(k).p, 0.01)) { console.error(`${profile}: terrain bake is stale (cut cell ${k} differs by more than 0.01 m) -- ${RERUN}`); return false; }
  for (const [k, r] of fFit) if (!within(r.p, cFit.get(k).p, 0.01)) { console.error(`${profile}: terrain bake is stale (fit cell ${k} differs by more than 0.01 m) -- ${RERUN}`); return false; }
  console.log(`${profile}: matches the committed bake (key ${key})`);
  return true;
}

// #2200: the fine bake is exact, so the committed file must equal the fresh encoding byte for byte
export function checkFine({ profile, fineEncoded }, path = fineFileFor(profile)) {
  if (!existsSync(path)) { console.error(`${profile}: ${path} is missing -- ${RERUN}`); return false; }
  const committed = new Uint8Array(readFileSync(path));
  if (committed.byteLength !== fineEncoded.byteLength || committed.some((v, i) => v !== fineEncoded[i])) { console.error(`${profile}: fine bake is stale -- ${RERUN}`); return false; }
  console.log(`${profile}: matches the committed fine bake`);
  return true;
}

async function main(check) {
  let ok = true;
  for (const profile of ['full', 'light']) {
    const baked = await bakeProfile(profile);
    const mb = baked.encoded.byteLength / (1024 * 1024);
    console.log(`${profile} (fitN ${baked.fitN}): cut=${baked.counts.cut} fit=${baked.counts.fit} conflict=${baked.counts.conflict} bytes=${baked.encoded.byteLength} (${mb.toFixed(2)}MB) node=${baked.ms.toFixed(0)}ms key=${baked.key}`);
    if (check) { if (!checkProfile(baked)) ok = false; }
    else writeFileSync(fileFor(baked.profile), baked.encoded);
    if (!baked.fineEncoded) continue;
    console.log(`${profile} fine: cells=${baked.counts.fine} bytes=${baked.fineEncoded.byteLength} (${(gzipSync(baked.fineEncoded).byteLength / 1e6).toFixed(2)}MB gzip)`);
    if (check) { if (!checkFine(baked)) ok = false; }
    else writeFileSync(fineFileFor(baked.profile), baked.fineEncoded);
  }
  if (check && !ok) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.includes('--check'));
