# Grid lookup for the bus-stop segment search (#2190)

## Intent

`roadEdgeDist` (`busstop.js:48`) scans **every segment of every road** for each query, and `stopLayout` (`busstop.js:65`)
calls it up to 5 times per candidate (pole + 4 shelter corners, twice for the score and the `ok` test). #2163 measured
`segDist` (`busstop.js:42`) as 37 % of the `paint` stage. This change answers each query from a spatial grid, so only the
segments near the point are looked at, with **bit-identical results**: `tests/test_world_fingerprint.py` and its
baselines stay unchanged. Separate from the pre-built geometry work (#2163 part B) and from #2186.

## Cause probe (main `9958131c`, node, `data/world_hochrhein.json`, temporary instrumentation, not committed)

`stopLayout` over the 50 stop points of the world file with `L.roads` (the same array as `ROADS`, `game.js:592`):

| measure | value |
|---|---:|
| roads / segments | 3,674 / 13,628 |
| `stopLayout` calls (one per stop point) | 50 |
| `roadEdgeDist` calls | **2,349** (about 47 per stop) |
| `segDist` calls | **32.0 M** (13,628 per `roadEdgeDist`: always the full scan) |
| time of the 50 `stopLayout` calls in node | 2.4-2.7 s |
| largest road width `w` | 20 m |
| results of the 2,349 calls | min -2.90, median -0.22, p95 3.1, **max 5.18 m** |

`segDist` has one caller, `roadEdgeDist`; `roadEdgeDist` is called only from `stopLayout` (`busstop.js:75, 77, 78`), and
`game.js:3122` and `game.js:10918` (`buildBusStops`) call `stopLayout`. All 2,349 answers lie within 5.2 m of a road, so a
reach of 32 m always finds the true minimum on real data; the fallback below never runs there.

## Design

1. **Index per roads array** (`busstop.js`): `roadIndex(roads)` builds a grid with `makeGrid(32)` / `gridAdd`
   (`world.js:4-11`) holding one item `{ a, b, hw }` per segment, added by its bounding box (pad 0), plus `maxHalf` (the
   largest `w / 2`). Cached in a `WeakMap` keyed on the `roads` array together with its length; a different length
   rebuilds it. `[]` and the test arrays work unchanged.
2. **Query**: `gridQuery(grid, x, z, REACH + 1)` with `REACH = 32` returns every segment whose bounding box meets the box
   around the point; every segment closer than `REACH + 1` is among them. Take the minimum of `segDist(...) - hw` over
   those, with the unchanged `segDist` arithmetic, so each candidate value is the same bit pattern as before.
3. **Exactness rule**: every segment left out has `segDist > REACH + 1`, hence a value `> REACH + 1 - maxHalf`. When the
   found minimum `m <= REACH - maxHalf`, no left-out segment can beat it and `m` is exact. Otherwise (nothing found, or
   `m` larger) fall back to the old full scan, so far points and empty candidate sets return exactly what they returned.
   The minimum of a set of doubles does not depend on visiting order, so the result is bit-identical to the linear scan.
4. **Tests**: `tests/busstop.test.mjs` keeps the old linear function as an oracle inside the test and compares it with
   `roadEdgeDist` by `Object.is` on random roads and points (near, on, far, empty), and on the real world file for every
   stop's pole and shelter corners.
5. **Measure**: the node probe (2,349 calls) before and after in the PR; the GPU-browser `paint`-stage timing is added
   afterwards in an interactive session (the pipeline runner cannot reach the GPU browser).

## Not in scope

- `game.js`'s own `segDist` copy (`game.js:541`) and the `ROAD_GRID` queries: other call sites, other costs.
- Reducing the 47 calls per stop (caching the pole value for the score and the `ok` test): would also change no result
  but is a separate micro-change.
- Pre-built geometry (#2163 part B), `nearestOnPolyline` and `terrainH` (#2186).
- Changing `STOP`, the candidate order or any stop position.

## Assumptions

Accept-low policy does not apply: no `[low]` item.

- **A1** [confirmed] Scope: "Ja, als kleines Issue jetzt": a spatial grid lookup for the bus-stop segment search,
  separate from the pre-built geometry work.
- **A2** [confirmed] Identity: "Results must be bit-identical; the world fingerprint stays unchanged."
- **A3** [confirmed] Implementation through the pipeline with Sonnet; "the GPU-browser before/after timing is added
  afterwards in an interactive session."
- **A4** [high] The grid reuses `makeGrid` / `gridAdd` / `gridQuery` from `world.js:4-19` (the pattern the issue names),
  with bbox insertion. Rejected: a new grid structure in `busstop.js`; `world.js` already has what is needed and
  `postauto.js:4` imports the same helpers.
- **A5** [high] The query reach of 32 m is enough for real data: the largest of the 2,349 answers is 5.18 m (probe), so the
  fallback is a safety net, not a code path that runs.
- **A6** [med] Expected saving: about **1.5-2 s of the 44.6 s** full load and **6-8 s of the throttled** load (the figures
  of #2163 comment 7781989510), minus the index build (13,628 grid insertions, a few ms) and 2,349 queries of a handful
  of segments each. In node the 2.4-2.7 s of the probe should drop to a few tens of ms. An estimate until the GPU-browser
  run.
- **A7** [med] The cache keyed on the `roads` array plus its length is safe: `ROADS` is `L.roads` and is not reassigned
  after `game.js:592`, and nothing mutates a road's `pts` after load; the implementer greps for in-place writes to `.pts`
  or `.w` of roads before `buildBusStops` (`game.js:10812`) and notes the result in the PR. Rejected: building the index
  inside every `stopLayout` call (50 builds of 13.6 k segments, about as costly as a few scans).
- **A8** [med] The world file (`data/world_hochrhein.json`, 9.4 MB, in the repo) is available to the node test; the test is
  `skip`ped when it is missing, like the existing world test at `tests/busstop.test.mjs:112`.
- **A9** [med] `tests/test_world_fingerprint.py` runs in CI on the pipeline's PR and must pass unchanged; a red run is a
  bug in this change, never a baseline to re-record.

## Consequences

- `roadEdgeDist` keeps its signature and result; the `WeakMap` holds one index per roads array and does not keep the
  array alive.
- The index adds a few hundred KB (about 13.6 k segment items in 32 m cells) to memory, built on first use.
- The fresh road arrays of the tests in `tests/busstop.test.mjs` each build a small index: negligible.
