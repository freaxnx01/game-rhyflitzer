import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadHochrheinNode, ringXZ } from '../pipeline/hochrhein-node.mjs';
import { stripData, resample, ribbonFrame, ribbonHeights, ribbonFinish } from '../hochrhein-roadbuild.js';
import { dropRepeats, ribbonLift } from '../world.js';
import { probeValue } from '../worldprobe.js';
import { decodeRoadBake } from '../roadbake.js';
import { ribbonHeightsFor } from '../pipeline/bake_roads.mjs';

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
  // the browser draws the baked ribbon heights, which #2539 computes on the exact terrain, not on the cm-quantised terrain
  // bake: where a ribbon is lifted over the ground (ribbonLift) the two differ by under a mm, so Node reads the same record
  const ribbons = decodeRoadBake(new Uint8Array(readFileSync(new URL('../data/bake_hochrhein_full_roads.bin', import.meta.url)))).ribbons;
  const { HW } = await loadHochrheinNode({ fitN: 4, baked: true, roads: true, heightsFor: ribbonHeightsFor(ribbons) });
  const fp = JSON.parse(readFileSync(new URL('./world_fingerprint/hochrhein.json', import.meta.url), 'utf8')).values;
  let onRoad = 0;
  for (let i = 0; fp[`point/${i}`]; i++) {
    const [x, z] = fp[`point/${i}`], row = fp[`row/${i}/0`];
    closeTo(HW.terrain.terrainH(x, z), row.terrainH, `terrainH at point/${i}`);
    closeTo(HW.surfaces.roadTopH(x, z), row.roadTopH, `roadTopH at point/${i}`);
    if (row.roadTopH !== row.terrainH) onRoad++;
  }
  assert.equal(onRoad, 99); // 93 + 6 probe points where the #1421 German-bank track crosses a road
});

// #2239: the road topology (ROAD_SURF, marking keys/runs, end and junction discs) comes from L.roads/L.junctions alone,
// not the terrain fit lattice -- fitN 4 (full) and fitN 2 (light) give the same counts, measured against the first run
const ROAD_COUNTS = { roadSurfSize: 3667, keysLength: 3, runsModern: 29, runsPlain: 1044, sumPos: 1119924, endsLength: 7192, junctionsLength: 3116 };

// #2240 (Task 1): stripData is ribbonData's own last loop (quad expansion from left/right/hl/hr/dist), pulled out so
// the pipeline bake can share it. Round-trip: read left/right/hl/hr back out of a real marking run's own pos (A =
// quad i's corner 0, B = corner 1, and for the last quad also D/C = corner i+1's left/right), and the v0 column back
// out of its own uv, then feed those straight back into stripData with tileLen = 1 (dist is already /tileLen in the
// original uv, so dividing by 1 again reproduces it exactly) -- bit-identical pos/nrm/uv is the only possible result.
test('stripData: quad expansion from left/right/hl/hr/dist matches ribbonData\'s own pos/nrm/uv', async () => {
  const { HDATA, RB, ROAD_SURF } = await loadHochrheinNode({ fitN: 2, baked: true, roads: true });
  const { runs } = RB.markingRuns(HDATA.layout.roads, ROAD_SURF);
  const run = runs.find((r) => r.data.pos.length >= 36);   // at least 2 quads, so the last-quad D/C branch is exercised
  const { pos, uv } = run.data;
  const nQuads = pos.length / 18;
  const left = [], right = [], hl = [], hr = [], dist = [];
  for (let i = 0; i < nQuads; i++) {
    const b = i * 18, ub = i * 12;
    left.push([pos[b], pos[b + 2]]); hl.push(pos[b + 1]);
    right.push([pos[b + 3], pos[b + 5]]); hr.push(pos[b + 4]);
    dist.push(uv[ub + 1]);
    if (i === nQuads - 1) {
      left.push([pos[b + 15], pos[b + 17]]); hl.push(pos[b + 16]);
      right.push([pos[b + 6], pos[b + 8]]); hr.push(pos[b + 7]);
      dist.push(uv[ub + 5]);
    }
  }
  const got = stripData(left, right, hl, hr, dist, 1);
  assert.deepEqual(got.pos, run.data.pos);
  assert.deepEqual(got.nrm, run.data.nrm);
  assert.deepEqual(got.uv, run.data.uv);
});

// #2240 (A2, Task 1): literal copy of ribbonData's pre-split body (main@632b977) -- proves the split into
// ribbonFrame/ribbonHeights/ribbonFinish below is behaviour-neutral. Not exported, not reused by production code.
function legacyRibbonData(src, hw, y, tileLen, onTerrain, hFn, clip, terrainH) {
  const clean = dropRepeats(src), pts = onTerrain || hFn ? resample(clean, 4) : clean; const hAt = (p, t) => hFn ? hFn(p, t) + y : onTerrain ? terrainH(p[0], p[1]) + y : y;
  const L = pts.length, left = [], right = [], dist = [0], ns = [], scs = []; for (let i = 1; i < L; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  for (let i = 0; i < L; i++) { const p = pts[i]; const d0 = i > 0 ? [p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]] : null, d1 = i < L - 1 ? [pts[i + 1][0] - p[0], pts[i + 1][1] - p[1]] : null; const nz = (d) => { const l = Math.hypot(d[0], d[1]); return [-d[1] / l, d[0] / l]; }; let n; let sc = hw; if (d0 && d1) { const a = nz(d0), b = nz(d1); n = [a[0] + b[0], a[1] + b[1]]; const l = Math.hypot(n[0], n[1]) || 1; n = [n[0] / l, n[1] / l]; sc = hw / Math.max(0.35, n[0] * a[0] + n[1] * a[1]); } else n = nz(d0 || d1); ns.push(n); scs.push(sc); left.push([p[0] - n[0] * sc, p[1] - n[1] * sc]); right.push([p[0] + n[0] * sc, p[1] + n[1] * sc]); }
  const lim = clip ? { l: [], r: [], ext: [] } : null;
  if (clip) for (let i = 0; i < L; i++) { const p = pts[i], [nx, nz] = ns[i], sc = scs[i], c = clip(p, nx, nz, dist[i]), l = Math.min(sc, c.l * sc / hw), r = Math.min(sc, c.r * sc / hw); left[i] = [p[0] - nx * l, p[1] - nz * l]; right[i] = [p[0] + nx * r, p[1] + nz * r]; lim.l.push(Math.min(hw, c.l)); lim.r.push(Math.min(hw, c.r)); lim.ext.push([l, r, sc]); }
  const hl = left.map((p, i) => hAt(p, dist[i])), hr = right.map((p, i) => hAt(p, dist[i]));
  if (onTerrain) { const up = ribbonLift(left, right, hl, hr, hAt, 0.5, 1, dist); for (let i = 0; i < L; i++) { hl[i] += up[i]; hr[i] += up[i]; } }
  let shl = hl, shr = hr; if (lim) { shl = []; shr = []; for (let i = 0; i < L; i++) { const [l, r, sc] = lim.ext[i], slope = (hr[i] - hl[i]) / (l + r || 1); shl.push(hl[i] - slope * (sc - l)); shr.push(hr[i] + slope * (sc - r)); } }
  const { pos, nrm, uv } = stripData(left, right, hl, hr, dist, tileLen);
  return { pos, nrm, uv, surf: { pts, hw, hl: shl, hr: shr, ...(lim ? { lim: { l: lim.l, r: lim.r } } : {}) }, drawn: lim ? { l: left, r: right, hl, hr } : null };
}

function splitRibbonData(src, hw, y, tileLen, onTerrain, hFn, clip, terrainH) {
  const hAt = (p, t) => hFn ? hFn(p, t) + y : onTerrain ? terrainH(p[0], p[1]) + y : y;
  const frame = ribbonFrame(src, hw, !!(onTerrain || hFn), clip);
  const { hl, hr } = ribbonHeights(frame, hAt, onTerrain);
  return ribbonFinish(frame, hl, hr, hw, tileLen);
}

test('ribbonFrame/ribbonHeights/ribbonFinish (#2240 A2, Task 1): reproduce legacyRibbonData on a synthetic clipped/profiled fixture', () => {
  const terrainH = (x, z) => 10 + 0.01 * x - 0.02 * z;
  const src = [[0, 0], [10, 0], [20, 5], [30, 5], [40, 0]];
  const clip = (p, nx, nz, t) => ({ l: 1.5 + 0.01 * t, r: 1.2 });
  const hFn = (p, t) => 12 + 0.1 * t;
  for (const [onTerrain, useHFn, useClip] of [[true, false, false], [true, false, true], [false, true, false], [false, true, true]]) {
    const h = useHFn ? hFn : null, c = useClip ? clip : null;
    const want = legacyRibbonData(src, 3, 0.04, 8, onTerrain, h, c, terrainH);
    const got = splitRibbonData(src, 3, 0.04, 8, onTerrain, h, c, terrainH);
    assert.deepEqual(got, want, `onTerrain=${onTerrain} hFn=${useHFn} clip=${useClip}`);
  }
});

test('ribbonFrame/ribbonHeights/ribbonFinish (#2240 A2, Task 1): RB.ribbonData reproduces legacyRibbonData for every light road', async () => {
  const { HDATA, HW, RB } = await loadHochrheinNode({ fitN: 2, baked: true, roads: true });
  const terrainH = HW.terrain.terrainH;
  let n = 0;
  for (const r of HDATA.layout.roads) {
    const hFn = RB.onProfile(r) ? RB.roadHeightFn(r) : null, clip = RB.roadClipFn(r), tileLen = r.tex === 'motorway' ? 12 : 8;
    const want = legacyRibbonData(r.pts, r.w / 2, 0.04, tileLen, true, hFn, clip, terrainH);
    const got = RB.ribbonData(r.pts, r.w / 2, 0.04, tileLen, true, hFn, clip);
    assert.deepEqual(got, want, `road ${r.id}`);
    n++;
  }
  assert.ok(n > 1000, `expected >1000 light roads, got ${n}`);
});

for (const fitN of [4, 2]) {
  test(`roadbuild: Node road-stage counts match the recorded constants (fitN ${fitN}, baked terrain)`, async () => {
    const { HDATA, HW, RB, ROAD_SURF } = await loadHochrheinNode({ fitN, baked: true, roads: true });
    const L = HDATA.layout;
    const { keys, runs } = RB.markingRuns(L.roads, ROAD_SURF);
    const ends = RB.endDiscs(L.roads), junctions = RB.junctionDiscs();
    assert.equal(ROAD_SURF.size, ROAD_COUNTS.roadSurfSize);
    assert.equal(keys.length, ROAD_COUNTS.keysLength);
    assert.equal(runs.filter((r) => r.modern).length, ROAD_COUNTS.runsModern);
    assert.equal(runs.filter((r) => !r.modern).length, ROAD_COUNTS.runsPlain);
    assert.equal(runs.reduce((s, r) => s + r.data.pos.length, 0), ROAD_COUNTS.sumPos);
    assert.equal(ends.length, ROAD_COUNTS.endsLength);
    assert.equal(junctions.length, ROAD_COUNTS.junctionsLength);
    // every ringXZ point of every disc has a finite discY(x, z, 0.05) >= terrainH + 0.05 - 1e-9
    for (const d of [...ends, ...junctions]) for (const [x, z] of ringXZ(d.x, d.z, d.r)) {
      const y = RB.discY(x, z, 0.05);
      assert.ok(Number.isFinite(y), `discY at (${x}, ${z})`);
      assert.ok(y >= HW.terrain.terrainH(x, z) + 0.05 - 1e-9, `discY at (${x}, ${z}) below terrainH + 0.05`);
    }
  });
}

// Fridolinsbruecke: a junction node where only bridge ways meet (the stone chain's piece joints) has no land road to
// size or seat a disc -- it fell back to r 4.8 and stood as a grey disc on the water under the 7-15 m deck
test('junctionDiscs: no disc at a node touched by bridge ways only (Fridolinsbruecke piece joints)', async () => {
  const { HDATA, RB } = await loadHochrheinNode({ fitN: 2, baked: true, roads: true });
  const roads = HDATA.layout.roads, discs = RB.junctionDiscs();
  const near = (d, r) => r.pts.some((p, i) => i < r.pts.length - 1 && segDistXZ(d.x, d.z, ...p, ...r.pts[i + 1]) <= 0.5);
  for (const [x, z] of [[-1337.2, 502.4], [-1272.3, 524.1]]) {
    assert.equal(discs.some((d) => Math.hypot(d.x - x, d.z - z) < 0.5), false, `bridge-only joint (${x}, ${z}) has a disc`);
  }
  const bridgeOnly = discs.filter((d) => !roads.some((r) => !r.bridge && near(d, r)));
  assert.deepEqual(bridgeOnly.map((d) => [d.x, d.z]), [], 'every junction disc touches at least one land road');
});
function segDistXZ(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0; return Math.hypot(px - ax - dx * t, pz - az - dz * t); }

// Fridolinsbruecke: the street-name decal of a bridge way was laid at terrainH + 0.09 -- on the riverbed under the deck,
// seen from above as a mirrored name on the water beside the pier. On an OSM deck it lies on the deck surface.
test('nameDecalY: the street name of a bridge way lies on the deck, not on the riverbed (Fridolinsbruecke)', async () => {
  const { HDATA, HW, RB } = await loadHochrheinNode({ fitN: 2, baked: true, roads: true });
  const ways = HDATA.layout.roads.filter((r) => r.bridge && r.n === 'Fridolinsbrücke');
  assert.ok(ways.length >= 3, `Fridolinsbruecke ways: ${ways.length}`);
  let checked = 0;
  for (const r of ways) for (let i = 0; i < r.pts.length - 1; i++) {
    const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1];
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2, ob = HW.bridges.onBridge(x, z, 1e4);
    if (!ob || !ob.osm) continue;
    assert.ok(RB.nameDecalY(r, x, z) >= HW.terrain.terrainH(x, z) + 5, `decal at (${x.toFixed(1)}, ${z.toFixed(1)}) is on the riverbed`);
    checked++;
  }
  assert.ok(checked >= 3, `checked ${checked} segments`);
  const land = HDATA.layout.roads.find((r) => !r.bridge && r.pts.length > 1), [lx, lz] = land.pts[0];
  assert.equal(RB.nameDecalY(land, lx, lz), HW.terrain.terrainH(lx, lz) + 0.09, 'a land road keeps terrainH + 0.09');
});
