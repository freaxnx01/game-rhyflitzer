# Zürich frame reaches west to the city boundary at Schlieren (#1775)

## Intent

The Zürich PoC frame (`poc/webgpu-zuerich/`, tiles since #1551) ends in the west at LV95 E 2'679'000 (world x −4376), so
Quartier Altstetten is only partly in: Farbhof, Grünau and Werdhölzli, up to the city boundary with Schlieren, are missing.
The maintainer wants the whole Quartier inside, with the new edge derived from the official district polygon and rounded
out to the 500 m tile grid, the origin and grid alignment kept, and the data re-cut with the same tiler (#1551 Task 12) on
`agent-jobs`.

## Measured edge (data probe, 2026-12-12)

OSM relation **1701557** (`boundary=administrative`, `admin_level=10`, `name=Altstetten`, the same OSM source and levels
`pipeline/districts_osm.py` reads for the jump index), outer rings converted to LV95 with the swisstopo approximation:

| | min | max |
|---|---|---|
| E | **2'676'224.8** | 2'680'585.3 |
| N | 1'247'479.6 | **1'250'860.4** |

- The westmost point of Altstetten is also the westmost point of the city (relation 1682248 `Zürich`, admin_level 8: both
  have min lon 8.4480182). So "the city boundary at Schlieren" and "all of Altstetten" give the same west edge.
- Altstetten **also crosses the north edge** (N 1'250'000) between E 2'677'494 and 2'680'324: 113 of 746 boundary points,
  the Limmat bank at Werdhölzli. `Werdhölzli` (OSM way centre ≈ E 2'678'767 / N 1'250'196) and the Werdhölzlisteg lie
  north of today's frame.

Rounded out to the 500 m grid that today's frame is aligned to (edges at E 2'679'000 − k·500, N 1'250'000 + k·500):

- West edge **E 2'676'000** (6 new columns, 3000 m).
- North edge **N 1'251'000** (2 new rows, 1000 m).
- East (E 2'687'500) and south (N 1'243'500) unchanged.

The build must re-confirm the two numbers on `agent-jobs` from the boundaries extract it already cuts
(`build/boundaries.osm.pbf`, relation 1701557) before the world build; if they differ (OSM edits), the rounded-out edges
win, never a guessed coordinate.

## Goals

- New frame LV95 **E 2'676'000 … 2'687'500, N 1'243'500 … 1'251'000** (11.5 km × 7.5 km = 86.25 km²).
- Origin (world 0,0 = `47.371939, 8.542539`, E 2'683'375.0097 / N 1'247'374.9992) and base height 392 unchanged.
- World frame (4 m-snapped as today): x **−7376 … 4124**, z **−3628 … 3872**.
- `TILE` in `js/zuerich-tile-grid.js` becomes `{ x0: -7376, z0: -3628, size: 500, cols: 23, rows: 15 }` (345 cells).
- The whole data set is re-cut by `tools/tile-world.mjs` from a world built for the new frame: tiles, `coarse.zth`,
  `far.json`, `map.json`, `global.json`, `jump.json` (districts clipped to the new frame + 100 m), `index.json`, `meta.json`.
  Bridges, rail, parks, stations, GWR, forest-tree keep-outs (#1786) come out of the same cut for the new area, as for the
  rest.
- `J` finds Farbhofstrasse, Werdhölzlistrasse and Werdhölzli (streets in the new west and north strips).
- Tests and README numbers that pin the frame are updated to the new frame; no test is loosened.

## Non-goals

- No new curated landmark models (`landmarks.yaml`, `assets/landmarks/`): the swissBUILDINGS3D models stay the ones
  listed today; Altstetten's buildings come in as OSM buildings like every other non-landmark.
- No change to tile size, origin, coarse step, streaming distances, fade or build budget.
- No change to the test fixture slice (`tests/fixtures/poc-zuerich/`, `FIXTURE_GRID`).
- Not Schlieren itself: nothing west of E 2'676'000 or north of N 1'251'000.

## Anti-goals

- A guessed edge coordinate.
- A moved origin (every spot, landmark offset and pose in the tests would shift).
- A test made weaker to absorb the change (e.g. dropping an id assertion instead of shifting it).
- Running the world build or tiler on agent-dev (the 12 GB box): the world build peaks at ~1.9 GB, swissSURFACE3D is
  ~850 MB per 15 km² — it runs on `agent-jobs` under `systemd-run … MemoryMax`.

## Approaches

1. **Re-number the grid (chosen).** Move `TILE.x0/z0` west/north, grow `cols/rows`. Every existing tile id shifts by
   **+6 / +2** (`8_5` → `14_7`); the handful of test literals that address real-frame tiles are shifted. All code is
   already grid-driven (`planLoads`, fade texture `grid.cols × grid.rows`, the page test's `range(grid["cols"])`), so no
   logic changes.
2. **Negative indices to keep ids.** Add an index offset to the grid so new columns are `-6_*` … `-1_*` and new rows
   `*_-2`, `*_-1`. Keeps every existing id but touches every loop and the texture cell maths (`tileCell`, `cellToIJ`,
   `tileOf`'s `< 0` check), and leaves a permanent oddity in the file names. The issue says ids stay valid "where possible";
   the cost is not worth it for ~10 test literals.
3. **West only, keep N 1'250'000.** Smallest change (6 columns, no id shift in j), but leaves the Werdhölzli strip and the
   north tip of Altstetten outside — fails "the whole Quartier" and the `J` → Werdhölzli check.

## Id shift table (old → new)

| Use | Old | New |
|---|---|---|
| start tile / Limmatquai | `8_5` | `14_7` |
| Limmatquai edge crossing | `8_4` | `14_6` |
| track field west of HB | `7_3` | `13_5` |
| house in the forest (Weiherholzstrasse 201) | `15_5` | `21_7` |
| `tileCell(8, 5)` = 93 | → `tileCell(14, 7)` | **175** |
| `tileOf(4123.9, 3871.9)` = `16_12` | → | `22_14` |

Node tests that use `FIXTURE_GRID` ids (`1_1`, `2_1`, `2_0`, …) or synthetic tiles (`7_7`) are not real-frame ids and
stay as they are.

## Tests that pin the real frame (update) vs. pure-function inputs (keep)

Update: `tests/poc-zuerich-tile-grid.test.mjs` (TILE corners, ids, cell, distances), `tests/test_poc_webgpu_zuerich.py`
(`8_5`, `7_3`, the 8500 × 6500 comment), `tests/test_poc_webgpu_zuerich_shots.py` (`8_5`, `8_4`),
`tests/poc-zuerich-tile-mesh.test.mjs` (`realTree('15_5')`).

Keep: `tests/poc-zuerich-map-math.test.mjs`, `tests/poc-zuerich-map-green.test.mjs`,
`tests/poc-zuerich-debug-place.test.mjs` — they pass a literal frame into a pure function; their result does not depend
on the shipped frame. `pipeline/tests/test_frame.py` / `test_world_cli.py` test `snap` and the CLI with example numbers.

New: a node test that reads the shipped `data/index.json` and asserts its `frame` and `tile` equal `TILE` and its box;
a node test that `data/jump.json` lists Farbhofstrasse, Werdhölzlistrasse and Werdhölzli; a page test that `J` →
Farbhofstrasse streams the tile it lands on.

## Build commands (agent-jobs)

As in the README's build block, with:

```bash
python pipeline/osm.py world --lv95 2676000 1243500 2687500 1251000 --origin 47.371939 8.542539 --max-side 12000 \
  --extract cache/osm/switzerland-latest.osm.pbf --out build/ --all-buildings
```

and the sidecar cut box (`osmium extract -b`, `gwr_ch.py fetch --bbox`) taken from osm.py's own frame + 1 km for the new
frame (it prints/derives it the same way as today's `8.470532,47.327428,8.611103,47.405198`). Every step under
`systemd-run --user --scope -q -p MemoryMax=… -p MemorySwapMax=0`.

## Left to the builder

- Whether the tiler's peak (0.6 GB today, ~1 GB expected) needs a higher `MemoryMax` than 2G (shrink nothing; it is a
  one-off on agent-jobs).
- Exact new totals (buildings, roads, tiles holding data, sizes) — read from the tiler output and written into the README.
