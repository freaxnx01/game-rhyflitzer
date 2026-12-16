# Make the hot geometry queries cheaper (#2186, part A of #2163)

## Intent

The Hochrhein load is CPU-bound (#2163 comment 7778586555): `nearestOnPolyline` (`world.js:93`) is 13 % and `terrainH`
(`hochrhein-terrain.js:44`) 7.5 % of the self time of one full load. This change makes both cheaper **without changing a
single result bit**: `tests/test_world_fingerprint.py` and its baselines stay unchanged. No new data format (pre-built
geometry is a later step, #2163 part B).

## Cause probe (main `3fe0b456`, one full load, `gfx=full`, GPU browser, temporary instrumentation, not committed)

Counts per call, stacks sampled 1 in 16 (counts scaled), stage = the `loadStage` label active when the call ran
(the `terrain` stage includes `buildCuts`/`buildFit`, the `ground` stage includes the field meshes).

**`nearestOnPolyline`: 25.98 M calls, 66.6 M segments scanned, 4.2 M (16 %) repeat an earlier (polyline, x, z).**
Polyline size per call: 1 segment 12.3 M calls, 2-4 segments 11.9 M, 5-19: 1.4 M, 20-99: 0.32 M (9.9 M segments),
100-499: 28 k (5.3 M segments), 500+: 555. So 93 % of the calls scan at most 4 segments: **the cost is the call count
and per-call overhead, not long linear scans.**

| stage | calls | segments |
|---|---:|---:|
| terrain | 23.98 M | 53.8 M |
| cars | 1.62 M | 2.2 M |
| markings | 0.23 M | 10.0 M |
| bridges | 0.11 M | 0.28 M |
| other | 0.04 M | 0.4 M |

Top callers (calls):

| calls | caller |
|---:|---|
| **15.07 M** | `underLiftedDeck` `game.js:785` from `buildFit` `game.js:1078` |
| **2.51 M** | `underLiftedDeck` from `fillCell` `game.js:1032` (`fill`, `game.js:1036`) |
| 1.62 M | `underDeck` `presents.js:40` (cars stage) |
| 1.30 M | `onBank` `game.js:934` (from `cutFloorMin`) |
| 1.28 M | `inGuardBleed` `game.js:935` (from `cutFloorMin`) |
| 0.60 M | `cutFloorMin` `game.js:956` |
| 0.52 M | `cellFlips` `game.js:987` |
| 0.43 M | `embankAt` `world.js:278`; 0.43 M `armNodes` `world.js:400`; 0.37 M `gradeCutAt` `world.js:852` |

`underLiftedDeck` alone is **18.1 M of 26.0 M calls (70 %)**: 2.25 M queries (1.49 M distinct points) times
`LIFTED_DECKS.length` = **8** decks of 2-3 vertices each. The test `n.d <= b.hw + 2` rejects nearly every query, yet each
one runs a full nearest-point search. The same shape: `onBank` / `inGuardBleed` over 31 guards of 2 vertices, `underDeck`
over every deck for every car-lot point.

**`terrainH`: 33.66 M calls, 98 % of them in the field meshes** (`fieldMeshes`, 4,289 fields, 367 k triangles before and
835 k after `refineDraped`):

| calls | caller |
|---:|---|
| **15.35 M** | `game.js:1224` via `meshLift` `world.js:1676` (the `hAt([x, z])` lambda) |
| **12.27 M** | `game.js:1223` via `drapeDev` `world.js:1700` (inside `refineDraped`) |
| 1.69 M | `groundVertex` `game.js:2677` (`patchGeo`) |
| 0.56 M | `game.js:1224` `pts.map` |
| 0.46 M | `hAt` `game.js:1247` (road lift) |
| 0.43 M + 0.19 M | `disc` `game.js:1310` |
| 0.37 M | `parkingMeshes` `game.js:2327` |

Inside the field meshes: `refineDraped` makes 12.8 M calls on 7.4 M distinct points, `meshLift` 15.4 M on 10.0 M, 1.5 M
points occur in both. Distinct points per field are 58-65 % of the calls, so memoising per field would save at most
~40 % of the calls, but a hash lookup costs about what a `terrainH` costs. Each `terrainH` builds the string key
`i + ',' + j` and does up to two `Map.get` (`hochrhein-terrain.js:46-48`) while `CUT_CELLS`/`FIT_CELLS` are non-empty
(922 cut cells, 57,278 fit cells: always during the field build), then reads `meshH`. Each `hAt([x, z])` also allocates a
2-element array per call (28 M short-lived arrays: the GC is 5.2 % of the load).

## Design

Five changes, each bit-identical:

1. **`nearestOnPolyline` inner loop** (`world.js`): scalar best (`bd`, `bt`, `bi`) and one result object at the end instead
   of a new `{ d, t, i }` per improving segment; skip the `Math.hypot` when the squared distance is clearly worse than the
   best (`d2 > bd * bd * (1 + 1e-9)`; a skipped candidate would have failed `d < best.d`). Same operations, same order
   for every candidate that can win: `acc` is still summed segment by segment.
2. **Box reject** (new `world.js` helpers `polylineBox(pts, reach)` and `outsideBox(box, x, z)`): used where the caller
   only acts when `d <= reach`: `underLiftedDeck` (`hw + 2`), `onBank` (`hw + 0.5`), `inGuardBleed` (`hw + PATCH_BLEED`),
   `underDeck` in `presents.js` (`hw + DECK_CLEARANCE`). A point outside the box inflated by `reach + 1e-6` has
   `d > reach`, so the skipped result would have been "no". Boxes cached per polyline.
3. **Numeric cell index in `terrainH`** (`hochrhein-terrain.js`): `CUT_CELLS` and `FIT_CELLS` become a `Map` subclass that
   keeps an `Int32Array`-style index (cell number to kind and patch) in step on `set` / `delete` / `clear`. `terrainH`
   reads the index, builds no string, and calls `meshH` directly when the cell has no patch. The string-keyed maps stay
   the public interface (`game.js` keeps using `key.split`, `sealFitEdges`, `CUT_BASE`, `CUT_FLIPS`).
4. **No per-call point arrays in `meshLift` and `drapeDev`** (`world.js`): one scratch `[x, z]` per call of the function,
   reused for every lattice point. Valid because the three `hAt` callers only destructure the point.
5. **Measure**: per-stage time and CPU profile, normal and 4x CPU throttled, before and after, tables in the PR.

## Not in scope

- Memoising `terrainH` per field (see above: the lookup costs what it saves).
- A spatial index for `nearestOnPolyline`: 93 % of the calls scan at most 4 segments; the 28 k calls over 100+ segments
  are 8 % of the segments.
- Caching the cumulative arc length per polyline: polylines are plain arrays that callers may rebuild, and a stale cache
  would change `t`.
- Pre-built geometry (#2163 part B), Web Worker (#2163 part C), `refineDraped` algorithm changes.

## Assumptions

Accept-low policy does not apply: no `[low]` item.

- **A1** [confirmed] Approach: "Zuerst A: heisse Funktionen beschleunigen": speed up the hot queries first, without a
  new data format; pre-built geometry is a later step.
- **A2** [confirmed] Identity: "results must be bit-identical; the world fingerprint stays unchanged in all variants."
- **A3** [confirmed] Measure before/after (per-stage time and the CPU profile, normal and throttled 4x CPU) and put the
  tables in the PR; the GPU-browser measurement may be done after the pipeline run in an interactive session (the runner
  cannot reach the GPU browser).
- **A4** [confirmed] Implementation through the pipeline with Sonnet after enrichment.
- **A5** [high] The cost is call count and per-call overhead, not scan length (probe above), so the plan hoists and
  rejects before it indexes. Rejected: a spatial index (93 % of the calls scan at most 4 segments).
- **A6** [med] Expected saving **8-14 s of 71 s** normal and **30-50 s of 248 s** throttled (the issue guessed 10-20 s /
  40-80 s). Basis: `nearestOnPolyline` 10.5 s self, 70 % of its calls vanish with the box reject and the rest get cheaper;
  `terrainH` 6.0 s, about 40 % cheaper without the string key; GC part of 4.2 s. An estimate: the profile run is 13 %
  slower than a plain run.
- **A7** [med] The `1e-9` relative margin of the hypot skip is safe: `Math.hypot` and `sqrt(d2)` differ by at most a few
  ulp (about 1e-16 relative); a candidate with `d2 > bd * bd * (1 + 1e-9)` cannot satisfy `d < bd`. Proven by the
  randomised equality test, not by argument alone.
- **A8** [med] Box caches key on the `pts` array and are rebuilt when its length changes; nothing mutates a deck's or
  guard's vertices in place after `buildCuts` (`game.js` only pushes `g.ext` before the first query, `game.js:1005`).
  The plan makes the implementer grep for in-place writes and test it.
- **A9** [med] The `terrainH` index replaces the `CUT_CELLS` / `FIT_CELLS` classes only inside `createTerrain`; all outside
  code uses `get` / `set` / `delete` / `keys` / `size` / iteration, which the subclass inherits. Rejected: changing the
  key format to numbers (`game.js:818`, `1080`, `sealFitEdges` split the string keys).
- **A10** [med] The scratch-array reuse is valid because the three call sites (`game.js:1223`, `1224`, `2452`) and the
  tests in `tests/world.test.mjs:1732-1749` only read `p[0]`, `p[1]`.
- **A11** [med] `tests/test_world_fingerprint.py` runs in CI on the pipeline's PR (SwiftShader, up to 20 min); a red run is
  a bug in this change, never a baseline to re-record.

## Consequences

- The `terrain` stage shortens by roughly the `underLiftedDeck` share; the `ground` stage by the field meshes' `terrainH`
  and allocation share. `markings` (10 M segments in 0.23 M calls) is barely touched.
- `CUT_CELLS` / `FIT_CELLS` are no longer plain `Map`s (`cutCells` / `fitCells` of `createTerrain`): still `instanceof Map`.
- The runtime `terrainH` (car, props, knock) gets the same speed-up.
