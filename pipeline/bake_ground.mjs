#!/usr/bin/env node
// #2200: bakes the light ground stage's per-vertex sampling into data/bake_hochrhein_light_ground.bin (GPB1,
// groundbake.js): each ground plane and cut/fit patch vertex's bed/wood flags and bed height (groundSampler, the
// riverDist/openWaterAt/abutment/forest half of the old groundInto), and every stream's draped edge heights
// (ribbonHeights). The browser loads it only against the light terrain bake (key chained to it), takes any cell or
// stream it lacks live, and ?groundbake=0 / ?nobake=1 sample everything live. `--check` re-bakes in memory and compares
// byte for byte against the committed file instead of overwriting it (tests/groundbake-drift.test.mjs). Light only: the
// full profile samples live (its own fitN, so its own patch cells).
import { writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { loadHochrheinNode } from './hochrhein-node.mjs';
import { profileSettings } from '../gfxprofile.js';
import { bakeKey } from '../terrainbake.js';
import { encodeGroundBake, groundBakeKey, BED } from '../groundbake.js';
import { buildPatches, groundPlaneArrays, groundSampler } from '../groundpatches.js';
import { ribbonFrame, ribbonHeights } from '../hochrhein-roadbuild.js';
import { forestIndex, clearWoods, patchCells, cutBounds } from '../world.js';
import { bedDepth } from '../underwater.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RERUN = 're-run node pipeline/bake_ground.mjs';
const BUDGET = 5_000_000;   // transferred (gzip) bytes, every light bake file together
const LIGHT_BAKES = ['terrain', 'fine', 'fields', 'roads'];   // the other light bake files, for the total

export function fileFor() { return ROOT + 'data/bake_hochrhein_light_ground.bin'; }

// a sampler that records each call's flags and bed height, in call order (= vertex order)
function recorder(sample) {
  const flags = [], bedY = [], s = { h: 0, flags: 0 };
  const into = (x, z, o) => { sample(x, z, s); flags.push(s.flags); if (s.flags & BED) bedY.push(s.h); o.h = s.h; o.r = o.g = o.b = 0; };
  const take = () => { const out = { flags: Uint8Array.from(flags), bedY: Float32Array.from(bedY) }; flags.length = 0; bedY.length = 0; return out; };
  return { into, take };
}

// the patch cells in game.js's ground-stage order: the cut cells but the cave's (drawn through cellTris there), then the fit cells
function patchCellOrder(HT, HIDE) {
  const caveCells = new Set(); if (HIDE) for (const c of HIDE.cuts) for (const [i, j] of patchCells(cutBounds(c, c.u), HT.grid)) caveCells.add(i + ',' + j);
  const flipsOf = (key) => (HT.cutFlips.size && HT.cutFlips.get(key)) || null, cells = [];
  const ij = (key) => { const c = key.indexOf(','); return [+key.slice(0, c), +key.slice(c + 1)]; };
  for (const key of HT.cutCells.keys()) { if (caveCells.has(key)) continue; const [i, j] = ij(key); cells.push({ i, j, n: HT.CUT_N, flips: flipsOf(key) }); }
  for (const key of HT.fitCells.keys()) { const [i, j] = ij(key); cells.push({ i, j, n: HT.FIT_N, flips: flipsOf(key) }); }
  return cells;
}

export async function bakeGround() {
  const { fitN } = profileSettings('light');
  const t0 = performance.now();
  const { HDATA, HW, HIDE } = await loadHochrheinNode({ fitN, baked: true });
  const L = HDATA.layout, HT = HW.terrain, G = HT.grid;
  const terrainKey = bakeKey({ worldHash: HDATA.worldHash, terrainHash: HDATA.terrainHash, fitN });
  const FOREST = forestIndex(clearWoods(L.forests, HDATA.region.openWoods));
  const onBridge = HW.bridges.onBridge, abutmentAt = (x, z) => { const ob = onBridge(x, z, 1e4); return !!ob && !!(ob.b.approach || ob.fill); };
  const rec = recorder(groundSampler({ terrainH: HT.terrainH, riverDist: HW.water.riverDist, openWaterAt: HW.water.openWaterAt, bedDepth, abutmentAt, forestInside: (x, z) => FOREST.inside(x, z) }));

  const pa = groundPlaneArrays(G).position, o = { h: 0, r: 0, g: 0, b: 0 };
  for (let k = 0; k < pa.length; k += 3) rec.into(pa[k], pa[k + 2], o);
  const plane = { nx: G.nx, nz: G.nz, ...rec.take() };

  const order = patchCellOrder(HT, HIDE), cells = [];
  const cellRes = (i, j) => { const n = j * HT.cutCells.nx1 + i; return HT.cutCells.at[n] !== undefined ? HT.CUT_N : HT.fitCells.at[n] !== undefined ? HT.FIT_N : 1; };
  // one cell at a time, so each record holds exactly its own vertices' samples
  for (const cell of order) { buildPatches([cell], { grid: G, groundInto: rec.into, cellRes, flipsFor: (i, j, c) => c.flips }); cells.push({ i: cell.i, j: cell.j, n: cell.n, ...rec.take() }); }

  const terrainH = HT.terrainH, streams = L.streams.map((st, index) => {
    const frame = ribbonFrame(st.pts, st.w / 2, true, null);   // game.js: ribbonGeo(st.pts, st.w / 2, 0.02, 6, true)
    const { hl, hr } = ribbonHeights(frame, (p) => terrainH(p[0], p[1]) + 0.02, true);
    return { index, hl, hr };
  });
  const ms = performance.now() - t0;
  const encoded = encodeGroundBake({ key: groundBakeKey(terrainKey), profile: 'light', plane, cells, streams });
  const vertices = plane.flags.length + cells.reduce((s, c) => s + c.flags.length, 0);
  return { terrainKey, encoded, ms, counts: { cells: cells.length, vertices, streams: streams.length } };
}

// the ground bake is exact, so the committed file must equal the fresh encoding byte for byte
export function checkGround({ encoded }, path = fileFor()) {
  if (!existsSync(path)) { console.error(`${path} is missing -- ${RERUN}`); return false; }
  const committed = new Uint8Array(readFileSync(path));
  if (committed.byteLength !== encoded.byteLength || committed.some((v, i) => v !== encoded[i])) { console.error(`ground bake is stale -- ${RERUN}`); return false; }
  console.log('ground: matches the committed bake');
  return true;
}

async function main(check) {
  const baked = await bakeGround();
  const gz = gzipSync(baked.encoded).byteLength;
  console.log(`light ground: cells=${baked.counts.cells} vertices=${baked.counts.vertices} streams=${baked.counts.streams} bytes=${baked.encoded.byteLength} (${(baked.encoded.byteLength / 1e6).toFixed(2)}MB raw, ${(gz / 1e6).toFixed(2)}MB gzip) node=${baked.ms.toFixed(0)}ms key=${baked.terrainKey}`);
  const others = LIGHT_BAKES.map((name) => { const p = ROOT + `data/bake_hochrhein_light_${name}.bin`; return existsSync(p) ? { raw: statSync(p).size, gz: gzipSync(readFileSync(p)).byteLength } : { raw: 0, gz: 0 }; });
  const totalRaw = others.reduce((a, s) => a + s.raw, baked.encoded.byteLength), totalGz = others.reduce((a, s) => a + s.gz, gz);
  console.log(`light total (${[...LIGHT_BAKES, 'ground'].join(' + ')}): ${(totalRaw / 1e6).toFixed(2)}MB raw, ${(totalGz / 1e6).toFixed(2)}MB gzip transferred (budget ${(BUDGET / 1e6).toFixed(0)}MB)`);
  if (totalGz > BUDGET) { console.error(`the light bakes exceed the ${(BUDGET / 1e6).toFixed(0)}MB transferred budget`); process.exitCode = 1; return; }
  if (check) { if (!checkGround(baked)) process.exitCode = 1; }
  else writeFileSync(fileFor(), baked.encoded);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.includes('--check'));
