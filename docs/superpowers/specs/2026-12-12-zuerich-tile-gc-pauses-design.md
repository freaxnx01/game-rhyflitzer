# Zürich tiles without GC pauses after a teleport (#1748)

## Why

Follow-up from #1551 Task 25. After a teleport (Zoo → Altstetten) single tile build steps still exceed the 25 ms limit, and every
traced over-limit step sits inside a V8 GC window (scavenges of 10–26 ms, one major GC of 24–42 ms per leg) with 1–2 ms of real
work. The cause is the allocation rate on the main thread, not retention (live heap flat at ~90 MB since #1551).

**Done when:** `tests/test_poc_webgpu_zuerich_shots.py::test_teleport_zoo_then_altstetten` passes 3 of 3 runs on the GPU browser
with the CI runner idle, limits unchanged (`MAX_BUILD_MS = 25`).

## What the allocation actually is (measured 2026-12-12)

The issue names two options aimed at the JSON tile data (typed-array tile format, Web Worker parse). Before choosing, one leg was
measured on the GPU browser (192.168.1.120:9223, `?webgl=1`): CDP `HeapProfiler.startSampling` (interval 16 KB, objects collected
by minor and major GC included) around the Zoo → Altstetten teleport, after the page had settled at the Zoo. Total sampled
allocation: **947 MB**. By the nearest `zuerich-*.js` / `main.js` frame on the stack:

| Owner | MB | What allocates |
|---|---|---|
| `zuerich-rail.js` | 237 | bed surface (`bedSurfaceSteps`, `edgeVertex`, `corner`), `sleeperSpots`, `offsetRow`, `segmentIndexSteps` |
| `main.js` | 179 | `stepTeleport`'s tick loop calls `streamer.stats()` twice per tick; `tilesSettled` / `anyFailed` build Sets from `stats()` every frame |
| `zuerich-pavement.js` | 121 | `isPaved` (65 MB self, `Math.hypot` results), `addPavementLine` (25 MB) |
| `zuerich-streamer.js` | 104 | `stats()` (41 MB self), `advanceFades`, `measure`, `planLoads`, `removeFaded`: spread/filter/sort arrays every tick |
| `zuerich-buildings.js` | 62 | `wallGeometry` |
| everything else | < 40 each | bridge mesh, surface, worldview, roof, tile grid … |

`JSON.parse` / `response.json()` does not appear in the top 30 functions. The tile JSON of a leg is ~3–7 MB; the allocation is in
the **builders and the streamer's own bookkeeping**, not in the data format.

## Goals

- Cut the main-thread allocation of a teleport leg roughly in half (target: ≤ 500 MB sampled for Zoo → Altstetten, from 947 MB),
  by removing the allocations that do no work: the streamer's per-tick arrays, `main.js`'s per-frame `stats()` calls, the
  rail bed's heap-number keys and `isPaved`'s `Math.hypot`.
- A GPU-browser test that measures that number, so the next regression shows as a number and not as a flaky step limit.
- `test_teleport_zoo_then_altstetten` loses its `xfail` once it passes 3 of 3.

## Non-goals

- No change to the tile data format (`tiles/*.json`, `*.zth`) and no change to the pipeline or `tools/tile-world.mjs`.
- No Web Worker in this issue.
- No change to the step budgets (`STEP_WORK`), the build budget, `MAX_BUILD_MS` or any other limit.
- No change to what is drawn: every geometry stays byte-identical (the existing node tests guard that).
- Nothing outside `poc/webgpu-zuerich/` and `tests/`; the game and `CHANGELOG.md` stay untouched (PoC).

## Approaches

1. **Allocation diet, profile-guided (chosen).** Remove the measured hot spots that allocate without doing work. Small, local,
   each change guarded by the existing node tests; ~45 % of the measured allocation is in places that only need loops instead of
   spreads, a cheap accessor instead of `stats()`, or small-integer keys.
2. **Typed-array tile format** (issue option 1). Rejected for now: the measurement shows JSON parsing is not where the allocation
   is, so a binary format would cost a pipeline change, a new parser and a migration of 221 tiles for little of the 947 MB.
3. **Web Worker build** (issue option 2). The structural fix — a worker's heap has its own GC — but the builders hand three.js
   objects back (`lib.THREE` inside terrain, roads, rail, bridges, trees, buildings), so it means splitting every builder into an
   array-producing part and a wrapping part. Kept as the follow-up if approach 1 does not reach 3 of 3 (see Consequences).

## Design

### Streamer (`zuerich-streamer.js`)

- `measure()` uses tile boxes computed once at creation, and skips the walk when the focus did not move since the last call.
- `advanceFades`, `removeFaded`, `nextJob`, `pumpFetches` and `isIdle` walk the two layer maps directly instead of building
  `[...detail.values(), ...buildings.values()]` / `filter` / `sort` arrays every tick. `removeFaded` creates its array only when a
  layer is actually faded out. `nextJob` keeps the exact order (priority, distance, detail before buildings, first seen wins a tie).
- Two new cheap accessors: `busy()` = `stats().queued + (stats().building ? 1 : 0)` without arrays, and `tileState(id)` = the
  detail layer's state (`'wait' … 'shown' | 'hiding' | 'failed'`) or `null`.
- `stats()` keeps its shape and stays for tests, the debug panel and the fingerprint.

### Page (`main.js`)

- `stepTeleport`'s tick loop asks `streamer.busy() > 0`.
- `tilesSettled(ids)` and `anyFailed(ids)` read `streamer.tileState(id)` per id (visible = `shown` or `hiding`).

### Rail bed (`zuerich-rail.js`)

- `bedKey(i, j)` stays a small integer: `CELL_ROW = 4096`, `CELL_OFFSET = 2048`. Today's `(i + 32768) * 65536` passes 2³⁰ and
  every key (and every `edgeKey = key * 9 + …`) is a heap number in `Map`s that hold tens of thousands of them per tile. The bed's
  origin is the tile's terrain header, so `i`, `j` stay within ±400 cells; ±2048 cells (±4 km at 2 m) leaves a wide margin, and
  `edgeKey` stays below 2²⁸.

### Pavement (`zuerich-pavement.js`)

- `isPaved` compares the **squared** distance to `PAVE_RADIUS²` (no `Math.hypot`, no root). `distanceToPavementSource` keeps the
  real distance.

### Measuring

- `test_teleport_allocation` (GPU browser): settle at the Zoo, then sample the Zoo → Altstetten leg as above, print the table by
  owner, assert ≤ `ALLOC_LEG_MAX_MB = 500`.

## Left to the builder

- Local names of helpers; whether `measure` compares the focus with `===` on x/z (it may).
- If a hot spot not listed here turns out to be trivial to fix (a spread in a per-frame path), it may be fixed in the same task
  as long as its node tests stay green — but no new builder rewrites.
