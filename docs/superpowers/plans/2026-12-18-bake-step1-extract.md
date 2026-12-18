# Bake step 1: extract terrain patches and field draping (#2210) Implementation Plan

**Goal:** Move the terrain-patch code (`fitRoads`, `buildCuts`, `fitReaches`, `yieldNear`, `buildFit`, `sealFitEdges`) and the field-draping core of `fieldMeshes` out of `game.js` into two new modules that import in plain Node. Behaviour-neutral: the world fingerprint stays identical **without re-recording**.

**Design:** `docs/superpowers/specs/2026-12-18-pipeline-bake-design.md` (Step 1, C1, C2). Read only those sections if anything is unclear.

**Rules (C2):** move code **verbatim** and **in the same order**. No renames, no clean-up, no reformatting of moved lines, comments move with their code. The only allowed edits: the factory header that destructures the inputs, `export`, and the call sites in `game.js`. Line numbers below are for `origin/main` at 37f06117; check them with `sed -n` before cutting.

**No CHANGELOG entry** (refactor, not player-visible).

## Global constraints

- No `three` import, no `window`/`document`/`localStorage` in either new module. `world.js` and `stairhall.js` are pure and may be imported.
- three.js is **not** vendored (importmap to jsDelivr, `index.html:1278`), so Node cannot import it: triangulation is passed in as a function.
- Do **not** touch `tests/world_fingerprint/`. Do **not** run the full browser suite. Run only: `node --test tests/*.test.mjs` and `python -m pytest tests/test_world_fingerprint.py -q` (foreground, up to 20 min, generous timeout; never `run_in_background`).
- Commit and push the branch before starting the fingerprint test.

### Task 1: `terrainpatch.js` factory

**Files:** `terrainpatch.js`, `game.js`

1. Create `terrainpatch.js`:

```js
// #2210 (bake step 1, #2200): the terrain cut / fit patches, moved verbatim from game.js. Every input is an argument (C1);
// the registries are filled in place, in the same order as before (C2).
import { ROAD_UNDERPASS, UNDERPASS, FIT, GRADE_CUT, cutBounds, deckGuards, gradeCells, gradeCut, nearbyWaterLevel, nearestOnPolyline, patchCells, railRoadCrossings, roadBridgeCrossings, roadProfileH, terrainHasData, dualProfileH, fitRoad, gridAddSegment, gridQuery, roadFitAt, patchH } from './world.js';
import { padBounds, padFloorAt } from './stairhall.js';

export function terrainPatches(inputs) {
  const { L, REAL, NO_PROFILE, HIDE, TGRID, CUT_N, FIT_N, CUT_CELLS, CUT_BASE, CUT_FLIPS, FIT_CELLS, FINE_KEYS, YIELD_CELLS,
    FIT_ROADS, FIT_GRID, FIT_MARGIN, FIT_STATS, DUAL_PAIRS, DUAL_ENDS, CUT_FIT_ROADS, GRADE_CUTS, CUTS, ARMS, ROAD_CUTS,
    ROAD_GUARDS, ROAD_DECKS, EMBANK_DECKS, PATCH_BLEED, meshH, patchGround, cutFloorMin, carriageFloor, railEmbankH,
    underLiftedDeck, fitCutRoads, profileWeight, cellFlips, patchCuts, makeCut, gradeCaps, hallTerrainPads } = inputs;
  // <moved code here>
  return { fitRoads, buildCuts, buildFit, sealFitEdges };
}
```

2. Cut from `game.js` and paste inside the factory, in this order, unchanged:
   - `1001-1060` (`function buildCuts` … `function fitReaches`)
   - `1061-1062` (comment + `function fitRoads`)
   - `1068-1089` (comments + `function yieldNear` + `function buildFit`)
   - `1091-1100` (comment + `function sealFitEdges`)

   **Stay in `game.js`:** `1000` (`ROAD_BOUNDS`), `1065-1067` (`YIELD_IDX`, `profileWeight`: also used at `game.js:2772`, `6604`).
3. In `game.js`, add the import next to the other module imports:

```js
import { terrainPatches } from './terrainpatch.js';   // #2210: bake step 1
```

   and replace the old `fitRoads` lines with the factory, then call through it (same conditions, same order):

```js
const PATCHES = terrainPatches({ L, REAL, NO_PROFILE, HIDE, TGRID, CUT_N, FIT_N, CUT_CELLS, CUT_BASE, CUT_FLIPS, FIT_CELLS, FINE_KEYS,
  YIELD_CELLS, FIT_ROADS, FIT_GRID, FIT_MARGIN, FIT_STATS, DUAL_PAIRS, DUAL_ENDS, CUT_FIT_ROADS, GRADE_CUTS, CUTS, ARMS, ROAD_CUTS,
  ROAD_GUARDS, ROAD_DECKS, EMBANK_DECKS, PATCH_BLEED, meshH, patchGround, cutFloorMin, carriageFloor, railEmbankH, underLiftedDeck,
  fitCutRoads, profileWeight, cellFlips, patchCuts, makeCut, gradeCaps, hallTerrainPads });
if (L && !NO_PROFILE) PATCHES.fitRoads();
if (L) PATCHES.buildCuts();
```

   `let YIELD_IDX…` and `profileWeight` stay between `buildCuts()` and the `buildFit` call; then `if (L && !NO_PROFILE) PATCHES.buildFit();` and `if (L && !NO_PROFILE) PATCHES.sealFitEdges();` where the old calls were (`1090`, `1101`).
4. Free-identifier check: every identifier the moved code reads must be a destructured input, a `world.js`/`stairhall.js` import, a local, or a JS global (`Math`, `performance`, `console`, `Set`, `Float32Array`). If you find one that is none of these, add it to `inputs` (both sides) and list it in the PR. Remove an import from `game.js` only if `grep -nw` shows no other use left.
5. `node -e "import('./terrainpatch.js').then(m => console.log(Object.keys(m)))"` prints `[ 'terrainPatches' ]`.

### Task 2: `fielddrape.js`

**Files:** `fielddrape.js`, `game.js`

1. Create `fielddrape.js`. Move `game.js:1196-1205` (the field comment block and `const FIELD_LIFT … FIELD_STEP`) to its top, `export`ed. Then add `drapeField`, whose body is `game.js:1225-1239` moved verbatim except: the `THREE.Vector2` conversion and `triangulateShape` become one `triangulate` call, the depot cut uses the passed rect, `GFX.fieldRefine` becomes `refine`, and the colour line (`1233`, `jit`/`base`) stays in `game.js`:

```js
import { subdivideTris, cutRect, refineDraped, meshLift } from './world.js';
// <moved comment + export const FIELD_LIFT = 0.02, FIELD_EDGE = 48, FIELD_TOL = 0.3, FIELD_MIN_EDGE = 8, FIELD_STEP = 4;>

// #2210: one parcel's draped triangles ([[x, y, z] x 3] with .ids), or null if nothing is left. triangulate(ring, holes) takes
// [x, z] rings and returns index triples (THREE.ShapeUtils.triangulateShape in the browser); depotRect: null or the rect to cut away
export function drapeField(f, { triangulate, terrainH, depotRect, refine }) {
  const coarse = triangulate(f.ring, f.holes || []); if (!coarse.length) return null;
  let { pts, tris } = subdivideTris([f.ring, ...(f.holes || [])].flat(), coarse, FIELD_EDGE);
  if (depotRect) ({ pts, tris } = cutRect(pts, tris, depotRect));   // #1409: keep off the depot's slab
  if (!tris.length) return null;
  if (refine) ({ pts, tris } = refineDraped(pts, tris, ([x, z]) => terrainH(x, z), FIELD_TOL, FIELD_MIN_EDGE, FIELD_STEP));   // #1943 / #2146
  const h = pts.map(([x, z]) => terrainH(x, z) + FIELD_LIFT), up = meshLift(pts, tris, h, ([x, z]) => terrainH(x, z));
  let cx = 0, cz = 0; for (const [x, z] of f.ring) { cx += x; cz += z; } cx /= f.ring.length; cz /= f.ring.length;
  const draped = /* game.js:1234-1239 verbatim */;
  return { draped, cx, cz };
}
```

2. In `game.js` `fieldMeshes`, import `drapeField` (and nothing else from `fielddrape.js` unless a FIELD_* constant is still read), compute the depot rect once before `list.forEach` (`DEPOT` is an imported constant, `depotSlabRect`/`growRect` are pure, `game.js:1339-1343`), and replace `1225-1239`:

```js
  const v2 = (r) => r.map(([x, z]) => new THREE.Vector2(x, z));
  const opts = { triangulate: (ring, holes) => THREE.ShapeUtils.triangulateShape(v2(ring), holes.map(v2)), terrainH,
    depotRect: DEPOT_ON ? growRect(depotSlabRect(), DEPOT_FIELD_GAP) : null, refine: GFX.fieldRefine };
  // in the loop, after the FIELD_KINDS check:
    const d = drapeField(f, opts); if (!d) return;
    const { draped, cx, cz } = d;
    const jit = 0.94 + 0.12 * rng(idx * 7919 + 17)(), base = col(snowy(fieldColour(f.kind, SEASON))).multiplyScalar(jit);   // (line 1233, unchanged)
```

   `rng(idx…)` builds a fresh seeded generator, so calling it after the draping draws the same numbers. Lines `1240-1247` stay unchanged.

### Task 3: Node test

**Files:** `tests/bakeextract.test.mjs`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { terrainPatches } from '../terrainpatch.js';
import { drapeField, FIELD_LIFT } from '../fielddrape.js';

test('bake step 1 (#2210): the extracted modules import no three.js and touch no DOM', () => {
  for (const f of ['terrainpatch.js', 'fielddrape.js']) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /from 'three|\bwindow\.|\bdocument\.|localStorage/, f);
  }
});

test('terrainPatches: sealFitEdges copies the fit edge onto a neighbouring cut cell', () => {
  const CUT_N = 2, FIT_N = 1, CUT_CELLS = new Map([['0,0', new Float32Array(9)]]), FIT_CELLS = new Map([['1,0', new Float32Array([5, 5, 7, 7])]]);
  terrainPatches({ CUT_N, FIT_N, CUT_CELLS, FIT_CELLS }).sealFitEdges();
  const p = CUT_CELLS.get('0,0');
  assert.deepEqual([p[2], p[5], p[8]], [5, 6, 7]);   // the cell's east column = the fit cell's west edge
  assert.equal(p[0], 0);
});

test('drapeField: a flat square lies FIELD_LIFT over the ground, face up; a depot rect over it leaves nothing', () => {
  const f = { ring: [[0, 0], [10, 0], [10, 10], [0, 10]] }, triangulate = () => [[0, 1, 2], [0, 2, 3]];
  const d = drapeField(f, { triangulate, terrainH: () => 3, depotRect: null, refine: false });
  assert.ok(d.draped.length >= 2);
  for (const t of d.draped) { for (const [, y] of t) assert.equal(y, 3 + FIELD_LIFT); assert.equal(t.ids.length, 3); }
  assert.deepEqual([d.cx, d.cz], [5, 5]);
  assert.equal(drapeField(f, { triangulate, terrainH: () => 3, depotRect: { x0: -5, x1: 15, z0: -5, z1: 15 }, refine: false }), null);
});
```

Before relying on the expected values, check `patchH(q, n, u, v)` in `world.js` (bilinear over the `(n+1)^2` grid, row `b` = z) and `cutRect`'s semantics; if a value differs because the test's assumption is wrong, fix the **test fixture** to match the moved code, never the moved code. Run `node --test tests/bakeextract.test.mjs`.

### Task 4: Verify

**Files:** none (verification only)

1. `node --test tests/*.test.mjs` — all green.
2. Commit and push the branch.
3. `python -m pytest tests/test_world_fingerprint.py -q` in the foreground (timeout ≥ 1500 s). It must pass **unchanged**: no `RECORD_WORLD_FINGERPRINT`, no edit under `tests/world_fingerprint/`. A diff means the move changed behaviour: find the reordered or altered line, do not re-record.

### Task 5: PR

**Files:** none (PR description only)

PR body lists the inputs (C1): the `terrainPatches` inputs above (registries `CUT_CELLS`, `CUT_BASE`, `CUT_FLIPS`, `FIT_CELLS`, `FINE_KEYS`, `YIELD_CELLS`, `FIT_ROADS`, `FIT_GRID`, `CUT_FIT_ROADS`, `GRADE_CUTS`, `CUTS`, `ARMS`, `ROAD_CUTS`, `ROAD_GUARDS`, `ROAD_DECKS`, `EMBANK_DECKS`, `DUAL_PAIRS`, `DUAL_ENDS`, `HIDE`; flags `REAL`, `NO_PROFILE`; the game.js closures still passed in: `meshH`, `patchGround`, `cutFloorMin`, `carriageFloor`, `railEmbankH`, `underLiftedDeck`, `fitCutRoads`, `profileWeight`, `cellFlips`, `patchCuts`, `makeCut`, `gradeCaps`, `hallTerrainPads`), plus `drapeField`'s `terrainH`, `triangulate`, `depotRect`, `refine`, and any input Task 1 step 4 added. Note that `HIDE` reads `localStorage` (`game.js:928`) and `hallTerrainPads` reads the building layout: runtime state for step 2's bake key. State "fingerprint unchanged, not re-recorded".
