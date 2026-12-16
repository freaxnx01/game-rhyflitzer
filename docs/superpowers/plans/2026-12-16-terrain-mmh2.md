# Terrain file MMH2 (#2166) Implementation Plan

**Goal:** the three shipped `.mmh` files become `MMH2` (centimetre row deltas, int16 low/high planes); the game still gets the same `{ hdr, data: Float32Array }`; MMH1 stays readable.
**Spec:** `docs/superpowers/specs/2026-12-16-terrain-mmh2-design.md` (format, NaN `holes`, assumptions). Buildless game: no new tooling. Tests: `node --test tests/<file>.mjs`, `pipeline/.venv/bin/python -m pytest pipeline/tests/<file>.py` (see `test_geo_mmh.py`, `test_terrain.py`). No dry runs, no full Playwright suite.

### Task 1: Python writer and reader (TDD)

**Files:** `pipeline/mmh.py`, `pipeline/tests/test_mmh2.py`

1. Write `pipeline/tests/test_mmh2.py` first (style of `test_geo_mmh.py::test_mmh_roundtrip_and_sample`, `mmh.write_mmh(tmp_path / "t.mmh", hdr, h)`):
   - `test_mmh2_roundtrip_within_one_centimetre`: a 5 x 7 float32 grid with values like 12.345678, -2.9126587, 450.13068, rows with big jumps; `write_mmh(p, hdr, h, fmt="MMH2")`, `read_mmh` gives dtype float32, shape (h, w), `abs(diff) <= 0.005 + 1e-6`, header `format == "MMH2"`.
   - `test_mmh2_zero_stays_exactly_zero`: a grid with 0.0 cells (no-data) reads back `== 0.0`.
   - `test_mmh2_nan_holes_roundtrip`: NaN runs at the start of a row, mid-row, spanning a row end and in column 0; NaN positions identical after reading, other cells within 1 cm; header carries `holes` as `[[start, count], ...]` (flat row-major); no `holes` key when there is no NaN.
   - `test_mmh2_overflow_fails_fast`: a row step of 400 m (40000 cm) raises `ValueError`.
   - `test_mmh2_layout`: bytes 0..4 are `MMH2`, `(8 + header_len) % 4 == 0`, file size `== 8 + header_len + 2*w*h`, and the low plane of a hand-computed 2 x 3 grid equals the expected delta bytes (pins the plane order against the JS decoder).
   - `test_mmh1_default_unchanged`: `write_mmh` without `fmt` still writes `MMH1` and reads back bit-identical; `read_mmh` rejects an unknown magic.
   - `test_convert_is_idempotent`: `mmh.convert(src_mmh1, dst)` then `mmh.convert(dst, dst2)`: `dst` and `dst2` are byte-identical.
2. Run it: red.
3. Implement in `pipeline/mmh.py`: `write_mmh(path, header, heights, fmt="MMH1")` (MMH1 branch unchanged; MMH2 branch: header copy with `format: "MMH2"` and `holes`, NaN fill per spec, int64 `rint(h*100)`, deltas, `ValueError` outside int16, planes `lo = (d & 0xFF)`, `hi = (d >> 8) & 0xFF` as uint8, header padded so `(8 + len) % 4 == 0`); `read_mmh` accepts both magics (MMH2: unpack planes to int16, `cm = cumsum` as in the spec, `(cm / 100.0).astype(np.float32)`, NaN at `holes`); `convert(src, dst)`; a `__main__` with `python mmh.py convert SRC DST`. Update the module docstring. The `print` in `write_mmh` stays.
4. Run `test_mmh2.py` and `test_geo_mmh.py`: green.

### Task 2: Shared JS decoder wired into both parsers (TDD)

**Files:** `mmh2.js`, `game.js`, `worlds.js`, `strings.js`, `tests/mmh2.test.mjs`, `tests/fixtures/mmh2-small.mmh`, `tests/test-map.json`

1. Create the fixture with the Task 1 writer (one-off, do not commit the script): a 4 x 3 grid including one NaN run and a negative height, `fmt="MMH2"`, to `tests/fixtures/mmh2-small.mmh`. Put the expected centimetre values as a literal in the test.
2. Write `tests/mmh2.test.mjs` first (`node:test`, like `tests/backdrop.test.mjs`): `decodeMmh2` of the fixture gives the literal values (NaN where expected, `data instanceof Float32Array`, `hdr.w/h/step`); `worlds.js` `parseMmh` returns the same values plus a `buf`; `parseMmh` of an MMH1 buffer built in the test still works; MMH2 with a wrong length throws `WorldError('bad-terrain')`; a truncated MMH2 throws.
3. Run: red. Then create `mmh2.js` (pure, no DOM, header comment in the style of `backdrop.js`): `export function isMmh2(u8)`, `export function decodeMmh2(ab, hdr, n)` or `decodeMmh2(buf)` returning `{ hdr, data }`: two `Uint8Array` planes, `int16 = (hi << 8 | lo) << 16 >> 16`, first column against the cell above, others against the left neighbour, `data[k] = cm / 100` into a `Float32Array`, NaN at `hdr.holes`, `hdr.sources` defaulted to `[]`. Throw `Error` on a size mismatch (callers map it).
4. `worlds.js:25` `parseMmh`: accept magic `MMH2` too (same header checks, size check `8 + n + w*h*2`), delegate to `decodeMmh2`, keep `{ hdr: { ...hdr, sources }, data, buf: ab }`.
5. `game.js:547` `parseMMH`: accept `MMH1` or `MMH2`; MMH2 goes through `decodeMmh2` (import next to the `worlds.js` import at line 29); the MMH1 path is untouched; wrong magic keeps throwing `tr('errNotMmh')`.
6. `strings.js:58` and `:1210`: `errNotMmh` mentions `MMH1/MMH2` in English and German.
7. `tests/test-map.json`: `"mmh2.js": ["test_world_fingerprint.py", "test_world.py", "test_smoke.py"]`.
8. Run `node --test tests/mmh2.test.mjs tests/worlds.test.mjs tests/hochrhein-load.test.mjs`: green.

### Task 3: Pipeline writers, convert the shipped files, docs

**Files:** `pipeline/terrain.py`, `pipeline/backdrop.py`, `pipeline/tests/test_mmh2.py`, `data/terrain_hochrhein.mmh`, `data/terrain_ehrendingen.mmh`, `data/backdrop_hochrhein.mmh`, `docs/08-pipeline-terrain.md`, `data/README.md`

1. `terrain.py:359` `write_mmh(a.out, header, heights, fmt="MMH2")`; header `"format": "MMH2"` at `:282`; docstring at `:12`. `backdrop.py:161` the same, docstring at `:5`. `region.py` stays MMH1.
2. Convert with the Task 1 CLI, under a cap (`systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 ...`): `python pipeline/mmh.py convert data/X.mmh data/X.mmh` for the three files. Print the max |old - new| per file from a throwaway comparison against `git show HEAD:data/X.mmh` (expect <= 0.005 m) and keep the three numbers for the PR.
3. Add to `test_mmh2.py`: `test_shipped_files_are_mmh2`: the three files start with `MMH2`, read with the expected `w/h` (1186 x 1010, 844 x 1095, 184 x 178), terrain `min/max` within 0.01 of the header's, the backdrop NaN count is 1080; and `terrain_hochrhein.mmh` gzipped is below 1.4 MB.
4. Docs: `docs/08-pipeline-terrain.md` "The .mmh format" gets the MMH2 layout (two lines) and notes MMH1 for generated worlds; `data/README.md` lines 9, 11, 12 say `MMH2`.
5. Run `test_mmh2.py`, `test_terrain.py`, `test_backdrop.py`, `test_terrain_shipped.py`, `test_relevel_water.py`, `test_road_profiles.py`, `test_world_tlm.py`, then `test_golden.py` and `test_golden_ehrendingen.py`. A golden that fails only by a sub-centimetre amount is re-recorded the way the file says (state the max difference); anything larger is a bug in Task 1.

### Task 4: Game checks and fingerprint

**Files:** `tests/world_fingerprint/hochrhein.json`, `tests/world_fingerprint/hochrhein-era.json`, `tests/world_fingerprint/hochrhein-future.json`, `tests/world_fingerprint/ehrendingen.json`

1. `node --test tests/backdrop.test.mjs tests/hochrhein-terrain.test.mjs tests/mmh2.test.mjs`: green (backdrop.test.mjs reads the shipped file through `worlds.js`).
2. Run `tests/test_world_fingerprint.py` once as it is (foreground, timeout 20 min, SwiftShader as hard-coded in the file). The page must load with the MMH2 terrain and `layout == "osm"`.
3. Heights moved by up to 5 mm, so expect red on the four measured variants. Then re-record per the file's docstring on this branch: `RECORD_WORLD_FINGERPRINT=1`, then `=2`, foreground. `hand.json` must come out unchanged; `git diff --stat` shows only the four files above. Run the test once more without the variable: green.
4. If it is green on the first run, record nothing and say so.

### Task 5: Changelog

**Files:** `CHANGELOG.md`

1. `TZ=Europe/Zurich date '+%F %H:%M'`. Under `## [Unreleased]` `### Changed`, newest first, one entry in German with an indented `- en:` line, keywords bold:
   - `<ts>` Das **Gelände** lädt schneller: die Höhendaten sind rund **2,8 MB kleiner** (neues Format, Höhen auf den Zentimeter genau).
   - `  - en: The **terrain** loads faster: the height data is about **2.8 MB smaller** (new format, heights exact to the centimetre).`
2. PR title `perf(load): compress the terrain file -- centimetre row deltas (#2166)`. The PR body states: the max height difference per file from Task 3 step 2, whether the fingerprint was re-recorded, and the gzip sizes of the three files (before: 4,044,042 B for Hochrhein).
