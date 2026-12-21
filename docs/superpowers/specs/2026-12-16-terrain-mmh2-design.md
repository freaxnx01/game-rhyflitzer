# Terrain file MMH2 -- centimetre row deltas (#2166)

## Problem
`data/terrain_hochrhein.mmh` is 4.79 MB raw / 4.04 MB gzip: a float32 grid (1186 x 1010, 8 m step) that barely compresses. It is the biggest download of the start (#2163). A probe on the real file (2026-12-16, in the issue) gave 1.27 MB gzip for int centimetres, row deltas, low/high bytes in two planes.

## Design
New format `MMH2`, next to MMH1 (which stays readable everywhere):

```
"MMH2" | uint32 LE header length | header JSON (UTF-8, space padded so 8 + length is a multiple of 4)
       | low plane  (w*h bytes) | high plane (w*h bytes)
```

- Header: as MMH1 (`format: "MMH2"`, `w h step x0 z0 origin base min max bbox sources ...`) plus optional `holes`.
- Value of cell (j, i) in centimetres: `cm = round(height_m * 100)`. Stored as int16 delta `d(j,i)`: for i > 0 the difference to the left neighbour `cm(j,i-1)`; for i = 0 the difference to `cm(j-1,0)` (row 0: to 0). Row-major, plane 1 = low bytes of all deltas, plane 2 = high bytes (two's complement, little endian).
- Decode: `cm(j,0) = cm(j-1,0) + d`, `cm(j,i) = cm(j,i-1) + d`; height = `cm / 100` stored into a `Float32Array` (JS) / `float32` (numpy), the same expression on both sides.
- NaN cells (only the backdrop has them, 1080 cells of its play-area hole): the encoder gives a NaN cell the value of the nearest valid cell to its left in the row (else the cell above in column 0, else 0), so its delta is 0. `holes` lists the NaN cells as flat row-major runs `[[start, count], ...]`; the decoder writes NaN there.
- The encoder fails fast (ValueError) when a delta leaves int16 or a height leaves int32 centimetres. Measured max |delta|: terrain_hochrhein 2516, terrain_ehrendingen 9015, backdrop 31747 (before the NaN fill, so the real figure is lower or equal).
- Heights are rounded to 1 cm: the max difference to MMH1 is 0.005 m (measured on all three files). A cell that is exactly 0.0 (no-data) stays exactly 0.0.

### Where it lives
- `pipeline/mmh.py`: `write_mmh(path, header, heights, fmt="MMH1")` (MMH1 stays the default, so generated worlds from `region.py` and their server validation are untouched), `read_mmh` reads both and returns the same `(hdr, float32 array)`; `python mmh.py convert SRC DST` converts a file in place or to a new path.
- `pipeline/terrain.py` and `pipeline/backdrop.py` write MMH2 (they produce the three shipped files).
- `mmh2.js` (new, pure, no DOM): `decodeMmh2(buf)` returns `{ hdr, data }`. Used by `game.js` `parseMMH` (line 547) and `worlds.js` `parseMmh`, so nothing downstream changes: both still return `{ hdr, data: Float32Array }` (worlds.js also `buf`).
- `strings.js` `errNotMmh` names both magics.
- Docs: `docs/08-pipeline-terrain.md`, `data/README.md`.

## Assumptions
- **A1** [confirmed] Encoding: "heights in centimetres, row-wise int16 deltas, low/high bytes in two planes; JSON header as in MMH1 (new magic, e.g. MMH2)."
- **A2** [confirmed] Compatibility: "`parseMMH` keeps reading MMH1 (uploads, IndexedDB, generated worlds); it returns the same `{ hdr, data: Float32Array }` for both, so nothing downstream changes."
- **A3** [confirmed] Scope: "convert the three shipped .mmh files; the game decodes; precision 1 cm; the world may differ only below 1 cm (re-record `tests/test_world_fingerprint.py` only if needed, with the max difference stated)."
- **A4** [confirmed] "The maintainer wants it implemented through the pipeline with Sonnet after enrichment."
- **A5** [med] `write_mmh` keeps MMH1 as its default; only `terrain.py` and `backdrop.py` opt in. Rejected: MMH2 everywhere. `region.py:120` writes generated worlds that are uploaded and checked elsewhere (`worlds.js:25`, the server), and the issue scopes the change to the three shipped files.
- **A6** [med] The decoder is one new module `mmh2.js` imported by both `game.js:547` and `worlds.js:25`. Rejected: duplicating the loop in both parsers (they already differ: worlds.js validates sizes and keeps `buf`).
- **A7** [med] First column deltas run against the cell above, other columns against the left neighbour. Rejected: pure flat row-major deltas (a row's first cell would jump by the whole east-west height difference).
- **A8** [med] NaN cells are carried by a `holes` run list in the header, the data planes hold a delta-0 filler. Rejected: a sentinel value (the backdrop's deltas reach 31747 of 32767, no int16 value is free) and a third mask plane (the 1080 NaN cells are a handful of runs).
- **A9** [med] The fingerprint (`tests/world_fingerprint/*.json`, rounded to 6 decimals) will move: heights shift up to 5 mm, so the baselines of hochrhein, hochrhein-era, hochrhein-future and ehrendingen must be re-recorded (two passes) after the conversion, with the max difference (0.005 m) stated in the PR. `hand.json` (terrain 404) stays unchanged. Rejected: widening the comparison tolerance (it is an exact-identity gate).
- **A10** [high] The shipped files are converted from the committed MMH1 files, not rebuilt from swisstopo/LGL/Copernicus sources (A3: "convert the three shipped .mmh files"); the conversion is idempotent (re-encoding a decoded MMH2 gives identical bytes). Rejected: a rebuild (downloads, DGM1 tiles, cache, and it could move more than 1 cm).
- **A11** [med] Caches holding the old `.mmh` need no handling: the URL stays and the game reads both formats. Evidence: no `serviceWorker` registration in any game-root `.js`/`.html` (grep 2026-12-16), only `manifest.webmanifest`. Rejected: a `?v=` cache-busting suffix on `regions.js:9-10,18`.

## Consequences
- Download: terrain_hochrhein 4.0 -> ~1.3 MB gzip; ehrendingen and backdrop shrink too.
- Raw files shrink to 2 bytes per cell (2.4 MB for Hochrhein); a host without gzip still halves the download.
- The pipeline's `read_mmh` consumers (`osm.py`, `road_profiles.py`, `relevel_water.py`, `facades.py`, `world_tlm.py`, `backdrop.py`, `terrain.py --overlay`) now see heights rounded to 1 cm; world builds can differ by millimetres (pipeline golden tests are re-checked in the plan).
- Decoding costs a loop over ~1.2 M cells at start (a few ms in V8).

## Out of scope
Rebuilding terrain from sources, the Zuerich PoC `.zth` format, generated-world uploads writing MMH2, Brotli precompression on the host.
