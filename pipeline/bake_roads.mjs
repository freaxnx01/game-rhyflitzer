#!/usr/bin/env node
// #2240: bakes the road markings and road discs (hochrhein-roadbuild.js's markingRuns/endDiscs/junctionDiscs) into
// data/bake_hochrhein_<profile>_roads.bin (RPB1) for both profiles -- the browser's markings stage decodes it
// instead of running the strip/disc height maths live, falling back to the live build on a missing/stale/
// undecodable file or a terrain key mismatch (G5). `--check` re-bakes in memory and compares against the committed
// files instead of overwriting them, for CI's drift check (tests/roadbake-drift.test.mjs).
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { loadHochrheinNode, ringXZ } from './hochrhein-node.mjs';
import { bakeKey } from '../terrainbake.js';
import { encodeRoadBake, decodeRoadBake } from '../roadbake.js';
import { ribbonFrame, ribbonHeights, makeRoadBuild } from '../hochrhein-roadbuild.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// same as pipeline/hochrhein-node.mjs -- pure helper, not worth importing for two lines
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; const t = clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1); return Math.hypot(px - ax - dx * t, pz - az - dz * t); }
const RERUN = 're-run node pipeline/bake_roads.mjs';

export function fileFor(profile) { return ROOT + `data/bake_hochrhein_${profile}_roads.bin`; }

// reads a marking run's left/right/hl/hr samples back out of its own ribbonData pos, the same way the round-trip
// test for stripData does (A = quad i's corner 0, B = corner 1; the last quad's D/C close out the final sample)
function samplesFrom(pos) {
  const nQuads = pos.length / 18, left = [], right = [], hl = [], hr = [];
  for (let i = 0; i < nQuads; i++) {
    const b = i * 18;
    left.push([pos[b], pos[b + 2]]); hl.push(pos[b + 1]);
    right.push([pos[b + 3], pos[b + 5]]); hr.push(pos[b + 4]);
    if (i === nQuads - 1) { left.push([pos[b + 15], pos[b + 17]]); hl.push(pos[b + 16]); right.push([pos[b + 6], pos[b + 8]]); hr.push(pos[b + 7]); }
  }
  return { left, right, hl, hr };
}

// the centre line's own arc length (as ribbonData's own `dist`), recomputed from the resampled points markData laid
// the strip on (data.surf.pts) -- same formula, so it reproduces ribbonData's dist exactly
function distFrom(pts) {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return dist;
}

// #2240 (A5): x/z/r rounded to float32 before sampling heights, so Node samples the ring at the exact points the
// browser's decoded (float32) x/z/r will reconstruct with ringXZ -- not at the pipeline's own float64 ring
function bakeDiscList(list, RB) {
  return list.map(({ x, z, r, modern }) => {
    const fx = Math.fround(x), fz = Math.fround(z), fr = Math.fround(r);
    const yRef = RB.discY(fx, fz, 0.05);
    const y = ringXZ(fx, fz, fr).map(([vx, vz]) => RB.discY(vx, vz, 0.05));
    return { x: fx, z: fz, r: fr, modern, yRef, y };
  });
}

// #2240 (A2, Task 2): the roads stage's own ribbonHeights output for every non-bridge road, in buildRoadSurfaces's
// iteration order. Recomputed directly from each road's own geometry/profile closures (ribbonFrame/ribbonHeights,
// the same calls buildRoadSurfaces itself makes) -- *not* read back out of PREP.DUAL_DRAWN/ROAD_SURF by r.id: an
// OSM way routinely splits into several L.roads entries that all keep the original way's id (confirmed: ~180 ids
// repeat, up to 12 times), so r.id cannot key a per-road lookup. Reading the live build's own keyed state this way
// silently cross-wired unrelated roads that happened to share an id (6 of 3667, caught by Task 3's per-road
// `rec.n !== frame.left.length` guard before it could matter: the wrong-length record just fell back live).
function captureRibbons(L, RB, terrainH) {
  const ribbons = [];
  for (const r of L.roads) if (!r.bridge) {
    const hFn = RB.onProfile(r) ? RB.roadHeightFn(r) : null;
    const hAt = (p, t) => hFn ? hFn(p, t) + 0.04 : terrainH(p[0], p[1]) + 0.04;
    const frame = ribbonFrame(r.pts, r.w / 2, true, RB.roadClipFn(r));
    const { hl, hr } = ribbonHeights(frame, hAt, true);
    ribbons.push({ n: hl.length, hl: Float32Array.from(hl, Math.fround), hr: Float32Array.from(hr, Math.fround) });
  }
  return ribbons;
}

// #2200: the edge heights of every line of one kind (RB.lineHeights: 'rail' with the #290 lift, 'boundary'), on pass 2's
// road surfaces -- the ones the browser lays the track and the Gemeinde boundaries over (the baked, float32 road ribbons)
function captureLines(lines, kind, RB) {
  return lines.map((pts) => { const { hl, hr } = RB.lineHeights(kind, pts); return { n: hl.length, hl: Float32Array.from(hl, Math.fround), hr: Float32Array.from(hr, Math.fround) }; });
}

// #2240 (A2): same per-road fallback convention as game.js's own ribbonHeightsFor -- a road whose captured record's
// sample count no longer matches the live frame it's paired with (OSM drift between this bake and the next, or
// here, between pass 1's capture and pass 2's rebuild) is heightsFor's own job to catch, returning null for that
// one road so buildRoadSurfaces computes it live instead of mis-sizing the strip against the wrong-length record.
export function ribbonHeightsFor(ribbons) {
  return (r, roadIndex, frame) => { const rec = ribbons[roadIndex]; return rec && rec.n === frame.left.length ? rec : null; };
}

export async function bakeRoads(profile) {
  const fitN = profile === 'full' ? 4 : 2;
  const t0 = performance.now();

  // pass 1: the terrain stage only (not `roads: true` -- that would run buildRoadSurfaces/seatDecks just to throw
  // the result away), plus an RB built the same way loadHochrheinNode would, to capture each road's pre-extension
  // edge heights for the bake (ribbons below) without also building the geometry buildRoadSurfaces would
  const live = await loadHochrheinNode({ fitN, baked: true });
  const liveRB = makeRoadBuild({ HW: live.HW, PREP: live.PREP, L: live.HDATA.layout, NO_PROFILE: !live.HDATA.real, REAL: live.HDATA.real, segDist });
  const ribbons = captureRibbons(live.HDATA.layout, liveRB, live.HW.terrain.terrainH);

  // pass 2 (#2240 A2): rebuild with the just-quantised (float32) heights, so the baked markings/discs match what
  // the browser will decode -- not the raw float64 live heights. A road whose live frame sample count no longer
  // matches its ribbon record (OSM drift between this bake and the next) builds live for that one road.
  const heightsFor = ribbonHeightsFor(ribbons);
  const { HDATA, RB, ROAD_SURF } = await loadHochrheinNode({ fitN, baked: true, roads: true, heightsFor });
  const L = HDATA.layout;
  const terrainKey = bakeKey({ worldHash: HDATA.worldHash, terrainHash: HDATA.terrainHash, fitN });   // loadHochrheinNode already threw above on a mismatch against the committed terrain bake
  const { keys, runs } = RB.markingRuns(L.roads, ROAD_SURF);
  const keyIndex = new Map(keys.map(({ key }, i) => [key, i]));
  const specByKey = new Map(keys.map(({ key, spec }) => [key, spec]));
  const marks = runs.map(({ key, modern, data }) => {
    const { left, right, hl, hr } = samplesFrom(data.pos);
    const dist = distFrom(data.surf.pts);
    const spec = specByKey.get(key);
    return { keyIndex: keyIndex.get(key), modern, tileLen: spec.dash + spec.gap, left, right, hl, hr, dist };
  });
  const discs = [...bakeDiscList(RB.endDiscs(L.roads), RB), ...bakeDiscList(RB.junctionDiscs(), RB)];
  const rails = captureLines(L.rail, 'rail', RB), bounds = captureLines(L.boundaries.map((b) => b.pts), 'boundary', RB);
  const encoded = encodeRoadBake({ terrainKey, profile, keys, marks, discs, ribbons, rails, bounds });
  const ms = performance.now() - t0;
  return { terrainKey, encoded, ms, ribbons: ribbons.length, rails: rails.length, bounds: bounds.length, marks: marks.length, discs: discs.length };
}

const within = (a, b, eps) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps);

// compares the just-baked, in-memory encoding against the committed file: same terrain key, same keys/record
// counts, every mark sample and disc height within 0.01 m -- a difference means the committed file is stale
// against the current inputs or road code
export function checkRoads(profile, { terrainKey, encoded }, path = fileFor(profile)) {
  if (!existsSync(path)) { console.error(`${path} is missing -- ${RERUN}`); return false; }
  const committed = decodeRoadBake(new Uint8Array(readFileSync(path)));
  const fresh = decodeRoadBake(encoded);
  if (committed.header.terrainKey !== terrainKey) { console.error(`road bake (${profile}) is stale (committed key ${committed.header.terrainKey}, live ${terrainKey}) -- ${RERUN}`); return false; }
  if (JSON.stringify(committed.header.keys) !== JSON.stringify(fresh.header.keys)) { console.error(`road bake (${profile}) is stale (marking keys differ) -- ${RERUN}`); return false; }
  if (committed.ribbons.length !== fresh.ribbons.length || committed.rails.length !== fresh.rails.length || committed.bounds.length !== fresh.bounds.length || committed.marks.length !== fresh.marks.length || committed.discs.length !== fresh.discs.length) { console.error(`road bake (${profile}) is stale (record counts differ) -- ${RERUN}`); return false; }
  for (let i = 0; i < fresh.ribbons.length; i++) {
    const c = committed.ribbons[i], f = fresh.ribbons[i];
    if (c.n !== f.n || !within(f.hl, c.hl, 0.01) || !within(f.hr, c.hr, 0.01)) { console.error(`road bake (${profile}) is stale (ribbon ${i} differs by more than 0.01 m) -- ${RERUN}`); return false; }
  }
  for (const part of ['rails', 'bounds']) for (let i = 0; i < fresh[part].length; i++) {
    const c = committed[part][i], f = fresh[part][i];
    if (c.n !== f.n || !within(f.hl, c.hl, 0.01) || !within(f.hr, c.hr, 0.01)) { console.error(`road bake (${profile}) is stale (${part} ${i} differs by more than 0.01 m) -- ${RERUN}`); return false; }
  }
  for (let i = 0; i < fresh.marks.length; i++) {
    const c = committed.marks[i], f = fresh.marks[i];
    if (c.keyIndex !== f.keyIndex || c.modern !== f.modern) { console.error(`road bake (${profile}) is stale (mark ${i} key/era differs) -- ${RERUN}`); return false; }
    const ok = within(f.left.flat(), c.left.flat(), 0.01) && within(f.right.flat(), c.right.flat(), 0.01) && within(f.hl, c.hl, 0.01) && within(f.hr, c.hr, 0.01) && within(f.dist, c.dist, 0.01);
    if (!ok) { console.error(`road bake (${profile}) is stale (mark ${i} differs by more than 0.01 m) -- ${RERUN}`); return false; }
  }
  for (let i = 0; i < fresh.discs.length; i++) {
    const c = committed.discs[i], f = fresh.discs[i];
    if (!within(f.y, c.y, 0.01)) { console.error(`road bake (${profile}) is stale (disc ${i} differs by more than 0.01 m) -- ${RERUN}`); return false; }
  }
  console.log(`roads (${profile}): matches the committed bake (key ${terrainKey})`);
  return true;
}

async function main(check) {
  let failed = false;
  for (const profile of ['full', 'light']) {
    const baked = await bakeRoads(profile);
    const mb = baked.encoded.byteLength / 1e6, gz = gzipSync(baked.encoded).byteLength / 1e6;
    console.log(`${profile}: ribbons=${baked.ribbons} rails=${baked.rails} bounds=${baked.bounds} marks=${baked.marks} discs=${baked.discs} bytes=${baked.encoded.byteLength} (${mb.toFixed(2)}MB raw, ${gz.toFixed(2)}MB gzip) node=${baked.ms.toFixed(0)}ms key=${baked.terrainKey}`);
    if (check) { if (!checkRoads(profile, baked)) failed = true; }
    else writeFileSync(fileFor(profile), baked.encoded);
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.includes('--check'));
