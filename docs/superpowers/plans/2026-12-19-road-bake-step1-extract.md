# Road bake step 1: the road stage maths in a pure module, built in Node (#2239) Implementation Plan

**Goal:** Move the road stage maths out of `game.js` into a pure module so Node builds `ROAD_SURF` / `SURF_GRID`, seats the decks, and produces marking runs and disc heights. World fingerprint identical **without re-recording**.

**Design:** `docs/superpowers/specs/2026-12-19-road-bake-design.md` (Step 1). Pattern: `hochrhein-patchprep.js`.

**Rules (part 1 C2):** move **verbatim, same order**, comments with their code. Allowed edits: factory header, `export`, `return`s, `game.js` call sites, and the edits named below. Line numbers are `main` at ab247aef **before PR#2236 (#2234)**; #2236 changes `markGeo`'s `h()` and may add a helper (e.g. `MARK_EMPTY`): all of that moves with `markGeo`. Re-check every line with `sed -n` first. **No CHANGELOG entry** (refactor).

## Global constraints

- `hochrhein-roadbuild.js` imports no `three`, reads no `window`/`document`/`location`/`localStorage`, never sets `ERA_COLLECT`.
- Do **not** touch `tests/world_fingerprint/`. Never run the full browser suite. Run only `node --test tests/*.test.mjs` and `python -m pytest tests/test_world_fingerprint.py -q` (foreground, timeout >= 1500 s).

### Task 1: `hochrhein-roadbuild.js`

**Files:** `hochrhein-roadbuild.js`, `game.js`

1. Module shape:

```js
// #2239: the road stage maths, moved verbatim from game.js so Node can build and bake it
import { dropRepeats, ribbonLift, surfFolds, surfTriAt, gridQuery, /* ...what the moved code reads */ } from './world.js';

export function resample(pts, step) { /* game.js:714 verbatim */ }

export function makeRoadBuild({ HW, PREP, L, NO_PROFILE, segDist }) {
  const { terrainH } = HW.terrain, { surfGrid: SURF_GRID, registerSurface, roadSurfH, roadTopH } = HW.surfaces;
  const { onBridge } = HW.bridges, { roadGrid: ROAD_GRID } = HW.roads;
  const { DUAL_PAIRS, DUAL_ENDS, DECK_BESIDE, TAPER_ENDS, drawnHw, ROAD_DECKS, DUAL_DRAWN, seatGenericEnds, seatApproachEnds, fillTlmDecks, profileWeight, rampWeight, yieldBaseH } = PREP;
  // <moved code, see 2-4>
  return { ribbonData, markData, discY, roadHeightFn, dualClipFn, roadClipFn, onProfile, buildRoadSurfaces, seatDecks, markingRuns, endDiscs, junctionDiscs };
}
```

2. Moved helpers:
   - `ribbonData` = `ribbonGeo` (772-790) verbatim up to and including the `pos`/`uv`/`nrm` loop; its last line becomes `return { pos, nrm, uv, surf: { pts, hw, hl: shl, hr: shr, ...(lim ? { lim: { l: lim.l, r: lim.r } } : {}) }, drawn: lim ? { l: left, r: right, hl, hr } : null };`.
   - `markData` = `markGeo` (791-801, plus #2234's lines) verbatim; its two `ribbonGeo(` calls become `ribbonData(`.
   - `roadHeightFn`, `dualClipFn`, `roadClipFn`, `onProfile` = 2303-2313 verbatim.
   - `overCut` (2330-2333), `junctionR` (2335-2341), `oldRoadNear` (2342-2343) verbatim.
   - `const discY = (vx, vz, y) => Math.max(terrainH(vx, vz) + y, roadSurfH(vx, vz) + 0.01);` (the height expression of `disc`, 838).
3. The loop bodies as functions (only edit: `ERA_COLLECT`/`push`/`disc`/three.js stay in game.js; order unchanged):

```js
// 2302 + 2314: emit(r, d) draws the ribbon (game.js) before the surface is registered, as ribbon() did
function buildRoadSurfaces(ROADS, emit) { const ROAD_SURF = new Map();
  for (const r of ROADS) if (!(L && r.bridge)) { const d = ribbonData(r.pts, r.w / 2, 0.04, r.tex === 'motorway' ? 12 : 8, true, onProfile(r) ? roadHeightFn(r) : null, roadClipFn(r)); emit(r, d);
    if (d.drawn) DUAL_DRAWN.set(r.id, d.drawn); const sf = d.surf; sf.modern = !!r.modern; ROAD_SURF.set(r, registerSurface(sf)); }
  return ROAD_SURF; }
function seatDecks() { if (L) { seatGenericEnds(roadTopH); seatApproachEnds(roadTopH); fillTlmDecks(ROAD_DECKS, roadTopH); } }   // 2315, comment moves
// 2318-2325: keys in first-seen order, also all-buried ones (same material/mesh order as today)
function markingRuns(ROADS, ROAD_SURF) { const keys = [], seen = new Set(), runs = [];
  const buried = ...;   // 2319 verbatim
  for (const r of ROADS) if (!r.bridge) for (const { pts, spec } of markLines(r, roadClipFn(r))) {
    const key = spec.color + spec.dash + spec.gap; if (!seen.has(key)) { seen.add(key); keys.push({ key, spec }); }
    const sf = ROAD_SURF.get(r);
    for (const run of keptRuns(resample(dropRepeats(pts), 4), (p) => !buried(p))) runs.push({ key, modern: !!r.modern, data: markData(run, spec, sf) }); }
  return { keys, runs }; }
// 2334 / 2344: { x, z, r, modern } in build order
function endDiscs(ROADS) { const out = []; if (L) for (const r of ROADS) if (!r.bridge) { const len = polylineLength(r.pts); for (const [p, t] of [[r.pts[0], 0], [r.pts[r.pts.length - 1], len]]) if (!overCut(p)) out.push({ x: p[0], z: p[1], r: drawnHw(r, t) + 0.3, modern: !!r.modern }); } return out; }
function junctionDiscs() { const out = []; if (L) for (const [x, z, r0] of L.junctions) if (!overCut([x, z])) { const r = junctionR(x, z, r0); out.push({ x, z, r, modern: !oldRoadNear(x, z, r) }); } return out; }
```

4. `game.js`:
   - Import `resample`, `makeRoadBuild`; delete line 714. After the `PREP` destructure (607): `const RB = makeRoadBuild({ HW, PREP, L, NO_PROFILE, segDist });` and destructure the names used.
   - New `geoOf(d)`: `ribbonGeo`'s old last line (BufferGeometry, `position`/`normal`/`uv` Float32BufferAttributes from `d.pos`/`d.nrm`/`d.uv`, `userData.surf = d.surf`, `userData.drawn = d.drawn` if set). `ribbonGeo(...)` (all 10 callers unchanged) = `geoOf(ribbonData(...))` with the same signature; `markGeo` = `(run, spec, sf) => geoOf(markData(run, spec, sf))`.
   - `disc` (838): `p.setY(i, discY(vx, vz, y))`; nothing else changes (RingGeometry, `DISC_GRID`, uv, push stay).
   - Road stage 2302-2344: `const ROAD_SURF = buildRoadSurfaces(ROADS, (r, d) => { ERA_COLLECT = !!r.modern; const g = geoOf(d); colorize(g, col('#ffffff')); push(<role expr of 2314>, g); ERA_COLLECT = false; });` then `seatDecks();`, the markings block from `markingRuns(ROADS, ROAD_SURF)` (materials per `keys` in order, then each run into `geos`/`geosModern` by `modern`, merge loops 2326-2327 unchanged), `for (const d of endDiscs(ROADS)) { ERA_COLLECT = d.modern; disc(d.x, d.z, d.r, 0.05, 'roadPlain', col('#ffffff')); ERA_COLLECT = false; }`, same for `junctionDiscs()`. The `!L` lines (2329, 2345) stay.
5. TDZ: no top-level statement above the `RB` line may call `ribbon`/`ribbonGeo`/`disc`/`markGeo` (a TDZ hangs loading). Every free name in the moved code must be declared, destructured, an argument or imported. Drop a `game.js` import only if `grep -nw` finds no use.

### Task 2: Node loader

**Files:** `pipeline/hochrhein-node.mjs`

1. `loadHochrheinNode({ fitN, baked = false, roads = false })`; defaults keep `bake_terrain.mjs` / `bake_fields.mjs` unchanged.
   - `baked`: decode `data/bake_hochrhein_<full|light>_terrain.bin` (`fitN` 4|2) with `decodeTerrainBake`, throw on a key mismatch (as `game.js:615-622`), pass it to `runTerrainPatches(PREP, baked)`.
   - `roads`: `RB = makeRoadBuild({ HW, PREP, L, NO_PROFILE, segDist })`, `ROAD_SURF = RB.buildRoadSurfaces(L.roads, () => {})`, `RB.seatDecks()`. Also return `RB`, `ROAD_SURF`.
2. Export `ringXZ(x, z, r, seg = 14)`, three's `RingGeometry(0, r, seg, 3)` layout after `disc`'s rotate/translate: for `j` 0..3, `rho = j * r / 3`; for `i` 0..seg, `a = i / seg * 2 * PI`: `[x + rho * cos(a), z - rho * sin(a)]` (60 points), for Node height sampling only.

### Task 3: Node test

**Files:** `tests/roadbuild.test.mjs`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadHochrheinNode, ringXZ } from '../pipeline/hochrhein-node.mjs';
import { probeValue } from '../worldprobe.js';

test('roadbuild (#2239): the module imports no three.js and touches no DOM', () => {
  const src = readFileSync(new URL('../hochrhein-roadbuild.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from 'three|\bwindow\.|\bdocument\.|\blocation\.|localStorage|ERA_COLLECT/);
});

test('roadbuild: Node road surfaces give the fingerprint\'s roadTopH at every probe point (full, baked terrain)', async () => {
  const { HW } = await loadHochrheinNode({ fitN: 4, baked: true, roads: true });
  const fp = JSON.parse(readFileSync(new URL('./world_fingerprint/hochrhein.json', import.meta.url), 'utf8')).values;
  let onRoad = 0;
  for (let i = 0; fp[`point/${i}`]; i++) {
    const [x, z] = fp[`point/${i}`], row = fp[`row/${i}/0`];
    assert.equal(probeValue(HW.terrain.terrainH(x, z)), row.terrainH, `terrainH at point/${i}`);
    assert.equal(probeValue(HW.surfaces.roadTopH(x, z)), row.roadTopH, `roadTopH at point/${i}`);
    if (row.roadTopH !== row.terrainH) onRoad++;
  }
  assert.equal(onRoad, 93);   // road probe points in hochrhein.json
});
```

   Tests 3 (`fitN` 4) and 4 (`fitN` 2), both `baked: true`: assert `ROAD_SURF.size`, `keys.length`, runs per `modern`, summed `data.pos.length`, `endDiscs().length`, `junctionDiscs().length` against constants from the first run (paste them in the PR); every `ringXZ` point of every disc has a finite `discY(x, z, 0.05)` >= `terrainH + 0.05 - 1e-9`. Test 2 must pass as written: on a mismatch find the missed input, **never** loosen it. (Node + full bake already matches the fingerprint's `terrainH` at all 1024 grid points, probed.)

### Task 4: Verify

**Files:** none (verification only)

1. `node --test tests/*.test.mjs`: all green.
2. Commit and push the branch.
3. `python -m pytest tests/test_world_fingerprint.py -q`, foreground, timeout >= 1500 s. Must pass **unchanged**; a diff means a reordered line: never re-record. Stop after 3 failed attempts and report.

### Task 5: PR

**Files:** none (PR description only)

PR body: module inputs, Task 3 counts and Node time per profile, "fingerprint unchanged, not re-recorded", and "the 14-file regression gate (spec *No regressions* 3) runs in the maintainer's session before merge".
