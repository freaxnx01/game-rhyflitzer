# Hot geometry queries Implementation Plan (#2186)

**Goal:** make `nearestOnPolyline` and `terrainH` and their hottest callers cheaper, results bit-identical.
Spec: `docs/superpowers/specs/2026-12-16-hot-geometry-queries-design.md` (cause probe with call counts, assumptions).

**Global constraints:** buildless, vanilla JS. Pure logic tested with `node --test tests/<file>.mjs`; finish with
`node --test tests/*.test.mjs`. `tests/test_world_fingerprint.py` and `tests/world_fingerprint/` stay unchanged (never
re-record). Compare floats with `Object.is`. Never change a test to make it green. Do not touch `.github/workflows/`.
Do not run Playwright or the GPU browser in the pipeline run; the measurement happens afterwards in an interactive session.

### Task 1: nearestOnPolyline, scalar loop, equality test first
**Files:** `world.js`, `tests/world-nearest.test.mjs`

- [ ] Write `tests/world-nearest.test.mjs`: paste the current `nearestOnPolyline` body as `reference(pts, x, z)`. With a seeded
  LCG (no `Math.random`), build 3000 polylines (1 to 300 vertices, random walks; include repeated vertices, one-vertex and
  empty-segment cases, collinear, huge and tiny coordinates) and 40 query points each (on vertices, on segments, far away).
  Assert `Object.is` on `d`, `t` and `i` between `nearestOnPolyline` and `reference`. Run it: it passes against the old code.
- [ ] Replace the loop in `world.js` (`nearestOnPolyline`), keeping the result shape `{ d, t, i }`:

```js
export function nearestOnPolyline(pts, x, z) {
  let bd = Infinity, bt = 0, bi = 0, acc = 0, lim = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], ax = a[0], az = a[1], dx = b[0] - ax, dz = b[1] - az, L2 = dx * dx + dz * dz, L = Math.sqrt(L2);
    const u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
    const ex = x - ax - dx * u, ez = z - az - dz * u;
    if (ex * ex + ez * ez <= lim) { const d = Math.hypot(ex, ez); if (d < bd) { bd = d; bt = acc + u * L; bi = i; lim = bd * bd * (1 + 1e-9); } }
    acc += L;
  }
  return { d: bd, t: bt, i: bi };
}
```
  (`<= lim` is false for NaN, as `d < best.d` is; keep `lim` Infinity until the first candidate.) Run the test and
  `node --test tests/world.test.mjs`.
- [ ] Commit `perf(world): nearestOnPolyline without per-segment allocation and hypot (#2186)`.

### Task 2: box reject for the deck and guard queries
**Files:** `world.js`, `game.js`, `presents.js`, `tests/world-nearest.test.mjs`

- [ ] Test first (append to `tests/world-nearest.test.mjs`): for random polylines, a random `reach`, random points:
  whenever `outsideBox(polylineBox(pts, reach), x, z)` is true, `nearestOnPolyline(pts, x, z).d > reach`. Also a point on
  a vertex and one exactly `reach` away are never outside. Run: fails (helpers missing).
- [ ] `world.js`: `export function polylineBox(pts, reach)` returns `[minX - reach - 1e-6, minZ - reach - 1e-6, maxX + reach + 1e-6, maxZ + reach + 1e-6]`
  and `export function outsideBox(b, x, z)` returns `x < b[0] || x > b[2] || z < b[1] || z > b[3]`.
- [ ] `game.js` `underLiftedDeck` (`game.js:785`): keep a cache `LIFTED_BOXES` rebuilt when `LIFTED_DECKS.length` changes
  (`polylineBox(b.r.pts, b.hw + 2)`); `if (outsideBox(box, x, z)) continue;` before the search. Same for `onBank`
  (`g.pts`, `g.hw + 0.5`) and `inGuardBleed` (`g.ext`, `g.hw + PATCH_BLEED`, `game.js:934-935`): a `WeakMap` from the `pts`/`ext`
  array to `{ box, len }`, rebuilt when `len` differs. `presents.js` `underDeck` (`presents.js:40`): same with
  `d.hw + DECK_CLEARANCE`. Before this, `grep` that nothing writes into a deck's or guard's vertices in place after the
  first query (`g.ext` is assigned once at `game.js:1005`); if something does, rebuild the box there instead of caching.
- [ ] Run `node --test tests/*.test.mjs`. Commit `perf(world): reject far decks and guards by box before the nearest-point search (#2186)`.

### Task 3: numeric cell index in terrainH
**Files:** `hochrhein-terrain.js`, `tests/hochrhein-terrain.test.mjs`

- [ ] Test first (append to `tests/hochrhein-terrain.test.mjs`, using its `measured()` helper): keep `terrainH`'s current body as a
  reference function over the same `cutCells` / `fitCells` / `cutFlips`; fill both maps with random patches through
  `set`, replace some, `delete` some, `clear` the fit map, then assert `Object.is(t.terrainH(x, z), reference(x, z))` on 2000
  random points including cell borders and points outside the grid. Run it: passes (same code), keep it for step 2.
- [ ] In `createTerrain` replace `CUT_CELLS` / `FIT_CELLS` by a `class IndexedCells extends Map` whose `set`, `delete`,
  `clear` also update `this.at`, an array of length `(nx + 1) * (nz + 1)` (cell number `j * (nx + 1) + i` to the patch or
  `undefined`); parse the cell from the key once in `set` / `delete` (`key.split(',')`). `terrainH`: after computing
  `i`, `j` read `CUT_CELLS.at[n]` then `FIT_CELLS.at[n]`; only the cut case reads `CUT_FLIPS.get(i + ',' + j)`; no string
  otherwise. Keep the order cut, fit, `meshH` and the guard `fx >= 0 && ... <= G.nx` exactly. Do the same for the
  `CUT_BASE ?? CUT_CELLS` read in `unfittedH` only if it stays identical; otherwise leave `unfittedH` alone.
- [ ] Run the terrain test and `node --test tests/*.test.mjs`. Commit `perf(terrain): terrainH finds a patch by cell number, not a string key (#2186)`.

### Task 4: no point array per lattice sample
**Files:** `world.js`, `tests/world.test.mjs`

- [ ] Test first: in `tests/world.test.mjs` build a seeded field (a 60 m square triangulated with `subdivideTris`, `hAt` a smooth
  function of x, z) and snapshot on the current code: `meshLift(...)` as `Array.from(up).join()` and
  `JSON.stringify(refineDraped(...))`; paste both strings (or their sha1 via `node:crypto`) into the test as constants
  recorded **before** the change, and assert them after.
- [ ] `world.js` `meshLift` (`world.js:1650`) and `drapeDev` (`world.js:1693`): declare `const p = [0, 0];` once per call and
  replace `hAt([x, z])` by `(p[0] = x, p[1] = z, hAt(p))`. Check the three callers (`game.js:1223`, `1224`, `2452`) and
  `tests/world.test.mjs:1732-1749` only read the point; if one keeps it, give that one a copy.
- [ ] Commit `perf(world): meshLift and drapeDev reuse one point array (#2186)`.

### Task 5: changelog
**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` / `### Changed` add an entry stamped with `TZ=Europe/Zurich date '+%F %H:%M'`, German, with an indented
  `- en:` line, **bold** keywords, e.g. ``- `<stamp>` Die Welt **lädt schneller**: die häufigsten Abstandsabfragen für **Brücken**, **Geländehöhe** und **Felder** sind billiger, die Welt bleibt dieselbe.`` and `  - en: The world **loads faster**: ...`.
- [ ] Commit `docs: changelog for the cheaper geometry queries (#2186)`.

### Task 6: full test run and PR with the measurement placeholder
**Files:** none (verification only)

- [ ] `node --test tests/*.test.mjs` green. Open the PR (`Closes #2186`), with a section "Measurement" saying: the before/after
  tables (per-stage time and CPU profile, `gfx=full`, normal and 4x CPU + 10 Mbit/s, GPU browser) are added by an interactive
  session after this run; baseline numbers are in #2163 comment 7778586555. Do not claim a saving. CI runs
  `tests/test_world_fingerprint.py` unchanged; a failure means a bug here.
