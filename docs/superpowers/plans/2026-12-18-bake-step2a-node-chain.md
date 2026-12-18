# Bake step 2a: the terrain-patch input chain, importable in Node (#2211) Implementation Plan

**Goal:** Move the code that prepares the terrain patches' inputs (`game.js` 596-1003: decks, twins, profile ramps, fine centres, cut helpers) and the patch run (1004-1014) into one pure module, so plain Node can run the whole `terrain` stage. Behaviour-neutral: the world fingerprint stays identical **without re-recording**. Adds a Node script that counts the patch cells per profile (C7).

**Design:** `docs/superpowers/specs/2026-12-18-pipeline-bake-design.md` (C1, C2, C7, "Step 2 builder decisions"). Step 1 (PR#2214) moved `buildCuts`/`buildFit`/... into `terrainpatch.js`; their inputs are still `game.js` closures.

**Rules (C2):** move code **verbatim, same order**: no renames, no clean-up, comments move with their code. Allowed edits only: the factory header, `export`, the `return`, the call sites in `game.js`, and the three named replacements in Task 1. Line numbers are `main` at 1c555d9d: check with `sed -n` first. **No CHANGELOG entry** (not player-visible).

## Global constraints

- `hochrhein-patchprep.js` imports no `three`, reads no `window`/`document`/`location`/`localStorage`.
- Do **not** touch `tests/world_fingerprint/`. Never run the full browser suite. Run only `node --test tests/*.test.mjs` and `python -m pytest tests/test_world_fingerprint.py -q` (foreground, timeout >= 1500 s, never `run_in_background`).
- Commit and push the branch before the fingerprint test.
- Heavy Node runs: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node ...` where `systemd-run` exists; plain `node` on CI runners.

### Task 1: `hochrhein-patchprep.js`

**Files:** `hochrhein-patchprep.js`, `game.js`

1. Create `hochrhein-patchprep.js` with two exports:

```js
// #2211: the terrain patches' inputs and run, moved verbatim from game.js (C2) so Node can bake them; every input is an argument (C1)
import { terrainPatches } from './terrainpatch.js';
// + the world.js / stairhall.js / bodenacker6.js / hideout.js imports the moved code uses (same names game.js imports)

export function makeHide({ L, REAL, REGION, meshH, found }) { /* game.js:931, see step 3 */ }

export function prepareTerrainInputs({ HW, L, REAL, ROADS, NO_PROFILE, HIDE, clamp, segDist }) {
  const HT = HW.terrain, HB = HW.bridges, HR = HW.roads;
  const TGRID = HT.grid, CUT_N = HT.CUT_N, CUT_CELLS = HT.cutCells, CUT_BASE = HT.cutBase, CUT_FLIPS = HT.cutFlips, FIT_N = HT.FIT_N, FIT_CELLS = HT.fitCells;
  const terrainH = HT.terrainH, meshH = HT.meshH, baseH = HT.baseH, unfittedH = HT.unfittedH;
  const OSM_BRIDGES = HB.osm, RAIL_DECKS = HB.railDecks, BRIDGE_GRID = HB.grid, ROAD_GRID = HR.roadGrid;
  // (only the aliases the moved code reads; same right-hand sides as game.js:584-591)
  // <moved code>
  return { /* every top-level name the moved code declares */ };
}

export function runTerrainPatches(P) { /* game.js:1004-1014, see step 4 */ }
```

2. Cut from `game.js` into `prepareTerrainInputs`, in order: `596` (`HR.addRoads(ROADS);`), `597-752`, `757`, `759-930`, `932-1003`, then `1011-1012` (`let YIELD_IDX…`, `function profileWeight`: lazy, reads `YIELD_CELLS` only when called).
   **Stay in `game.js`:** `594-595` (`WOODS`, `ROADS = L.roads`), `753-756` (`window.__mm` lines: put them right after the new call site, they read only `L`, `REGION`, `GEN`, `WORLD_ID`, `WORLD_GONE`).
3. The three replacements (the only non-verbatim edits):
   - `758` `NO_PROFILE` (reads `location`): moves up in `game.js` above the call, unchanged, and comes in as an input.
   - `931` `HIDE` (reads `localStorage`): becomes `makeHide`, the line's body verbatim except the `localStorage` IIFE is replaced by the `found` argument. `game.js` builds it **before** `prepareTerrainInputs` (it reads only `L`, `REAL`, `REGION`, `meshH`; `meshH` is the pure 16 m mesh, `hochrhein-terrain.js:31`):

```js
const HIDE = makeHide({ L, REAL, REGION, meshH, found: (() => { try { return localStorage.getItem(HIDEOUT.key) === '1'; } catch (e) { return false; } })() });
```

     The HW hook `hideout: () => HIDE` stays; the chain never queries the HW hooks (checked: no `groundH`/`roadTopH`/`onBridge` call in 597-1014).
   - `clamp` (`game.js:269`) and `segDist` (`game.js:544`) stay in `game.js` (used elsewhere) and come in as inputs.
4. `runTerrainPatches(P)`: `game.js:1004-1014` moved verbatim (the `terrainPatches({...})` call reads its names from `P`; destructure them at the top). It returns `PATCHES`.
5. In `game.js`, where the block was:

```js
import { makeHide, prepareTerrainInputs, runTerrainPatches } from './hochrhein-patchprep.js';   // #2211 (next to the other imports)

const NO_PROFILE = /* line 758, unchanged */;
const HIDE = makeHide({ ... });   // step 3
const PREP = prepareTerrainInputs({ HW, L, REAL, ROADS, NO_PROFILE, HIDE, clamp, segDist });
const { /* every PREP name game.js still reads after this point */ } = PREP;
// window.__mm lines 753-756 here
const PATCHES = runTerrainPatches(PREP);
```

   `STONE_AXIS` is a `let` set by `buildStoneChain` inside `fillBridgeHeights()` (line 886, runs inside the factory, never again), so it is final when the factory returns: destructure it as a `const`.
6. Free-identifier check: every identifier the moved code reads must be declared in the moved code, an alias in the header, an input, a module import, or a JS global. Find the names `game.js` still needs with `grep -nw <name> game.js` for each declared name. Remove a `game.js` import only if `grep -nw` shows no use left. The `import { terrainPatches }` line in `game.js` goes (now in the module).

### Task 2: Node loader + cell counter (C7)

**Files:** `pipeline/hochrhein-node.mjs`, `pipeline/patch_stats.mjs`

1. `pipeline/hochrhein-node.mjs` exports `async function loadHochrheinNode({ fitN })`: the same chain as `game.js:562-596` and the new call site, in Node:
   - `loadHochrheinData` (`hochrhein-load.js`) with `search: ''`, `href: 'http://localhost/'`, `regions: REGIONS` (`regions.js`), `idbGet: async () => null`, `parseMmh: (b) => decodeMmh2(new Uint8Array(b))` (`mmh2.js`), and a `fetch` that reads `./data/...` from the repo root with `readFileSync` and answers `{ ok, json(), arrayBuffer() }`.
   - `createHochrheinWorld(HDATA, hooks, { fitN })` with the stub hooks of `tests/hochrhein-world.test.mjs:11-16` except `hideout: () => HIDE`.
   - `NO_PROFILE = !REAL`, `HIDE = makeHide({ ..., found: false })` (`found` is not read by the patch code: `terrainpatch.js` reads only `HIDE.cuts`), `ROADS = L.roads`, `clamp`/`segDist` as one-line copies of `game.js:269/544` (pure helpers, comment `// same as game.js`).
   - returns `{ HDATA, HW, HIDE, PREP, PATCHES: runTerrainPatches(PREP) }`.
2. `pipeline/patch_stats.mjs`: for `fitN` 4 (full) and 2 (light): time the load, print `CUT_CELLS.size`, `CUT_BASE.size`, `CUT_FLIPS.size`, `FIT_CELLS.size`, `CUT_N`, `FIT_N`, and the projected raw size `cut*(CUT_N+1)^2*2 + base*(CUT_N+1)^2*2 + flips*CUT_N^2 + fit*(FIT_N+1)^2*2 + 16 per record` in MB, against the 5 MB budget (G4). Reference: the browser reported 922 cut cells and 57,278 fit cells (full); expect ~3.5 MB raw full, ~1.6 MB light.
3. Run `node pipeline/patch_stats.mjs` (under the memory cap). Paste its output into the PR body. A crash here (ReferenceError) is a missed free identifier: fix Task 1.

### Task 3: Node test

**Files:** `tests/patchprep.test.mjs`

```js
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
```

If the hand test needs another input value, fix the **fixture**, never the moved code. Run `node --test tests/patchprep.test.mjs`.

### Task 4: Verify

**Files:** none (verification only)

1. `node --test tests/*.test.mjs`: all green.
2. Commit and push the branch.
3. `python -m pytest tests/test_world_fingerprint.py -q` in the foreground (timeout >= 1500 s). Must pass **unchanged** (hochrhein, era, future, hand, ehrendingen): no `RECORD_WORLD_FINGERPRINT`, nothing under `tests/world_fingerprint/`. A diff means the move changed behaviour: find the reordered line, never re-record.

### Task 5: PR

**Files:** none (PR description only)

PR body: the inputs of `prepareTerrainInputs` and `makeHide` (C1), the `patch_stats.mjs` output per profile with the projected size vs 5 MB, the Node load time per profile, and "fingerprint unchanged, not re-recorded". Bake inputs for step 2b: `world_hochrhein.json`, `terrain_hochrhein.mmh`, `fitN`; `HIDE.found` (localStorage) is **not** one; `hallTerrainPads` reads `L.buildings` (world file) and `bodenacker6.js` code.
