# Pre-built field lift, part 2 (#2201, lands after #2191) Implementation Plan

**Goal:** `meshLift` replays a recorded pick per triangle from the `MMG1` file's new `lift` section, for both profiles (`ground_hochrhein_full.mmg` gains it, `ground_hochrhein_light.mmg` is new). World identical.
**Needs on main:** #2191 (`prebuilt.js`, `MMG1`, the refine tape, the loader, `pipeline/prebuild_ground.mjs`, `tests/test_prebuilt_ground.py`). Read them first.
**Spec:** `docs/superpowers/specs/2026-12-16-prebuilt-ground-design.md` (sections Design / meshLift, File, A13). Measured: 835 k picks, 44 % none, max ordinal 139, 0.40 MB gzip; `meshLift` 2.4 -> 0.8 s (full). Buildless; node tests plus one browser test file in the foreground.

### Task 1: Lift tape in world.js (TDD)

**Files:** `world.js`, `tests/world.test.mjs`

1. Tests first, next to the `meshLift` tests (~`tests/world.test.mjs:1729`): on a bumpy `hAt` and a subdivided mesh, `meshLift(pts, tris, h, hAt, 3, { record: [] })` equals the untaped result element for element and records one integer >= -1 per triangle; replaying that record (`{ replay: reader }`, `next()` returns the pick) gives an identical `Float64Array` and calls `hAt` at most once per triangle; a short or long tape throws `TapeMismatch`.
2. Red. Implement in `meshLift(pts, tris, h, hAt, step = 3, tape = null)` (`world.js:1661`): count lattice points per triangle (`n`, from 0, in today's loop order); record mode keeps `best` = `n` of the last `v > e` (`v = hAt - drawn`, `-Infinity` drawn skipped; same `e` as `Math.max`), pushes `best` (or -1); replay reads `pick` and evaluates `trisHeightAt`/`hAt` only at `n === pick` (`e` = that `v` when `> 0`, else 0). After the loop, a replay with values left throws.
3. Green.

### Task 2: lift section in prebuilt.js (TDD)

**Files:** `prebuilt.js`, `tests/prebuilt.test.mjs`

1. Tests first: `encodeMmg1` with records `{ key, bits, picks }` writes `sections: ['refine', 'lift']`, records `[key, nBits, nPicks]`, and the picks as uint16 LE `pick + 1` after the bit section (aligned to 2 bytes); `parcel(list, i).lift` is a reader returning the picks; a pick >= 65534 makes the encoder throw; a light-profile file has `bits: []` for every parcel; a part-1 file (no `lift`) still decodes with `lift === null`.
2. Red, implement, green. The code key list gains `meshLift` and `trisHeightAt` (game.js call site in Task 3).

### Task 3: game.js and both profiles

**Files:** `game.js`, `regions.js`, `tests/test_prebuilt_ground.py`

1. `GROUND_FILE` loads for both profiles now (drop the `GFX.fieldRefine` condition).
2. `fieldMeshes`: the parcel key is computed whenever a file or record mode is active (also in light); the lift tape records / replays for the `meshLift` call at `game.js:1231`; a `TapeMismatch` in either tape recomputes the whole parcel without tapes. Add `meshLift`, `trisHeightAt` to `codeKey`.
3. `tests/test_prebuilt_ground.py`: parametrise the record/replay/compare test over `gfx=full` and `gfx=light` (file name by profile); light asserts `replayed == n` too.
4. Run `node --test tests/world.test.mjs tests/prebuilt.test.mjs`, then the browser test in the foreground: green.

### Task 4: Builder for both profiles, data files, docs

**Files:** `pipeline/prebuild_ground.mjs`, `data/ground_hochrhein_full.mmg`, `data/ground_hochrhein_light.mmg`, `data/README.md`

1. The builder's default builds both profiles (`--profile full,light`), one page each.
2. Run it under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`; commit both files (expect ~0.5 MB full, ~0.2 MB light). No Chromium: say so in the PR, the files come in the measurement session.
3. `data/README.md`: the row names both files.
4. Run `tests/test_world_fingerprint.py` once as it is (foreground, 20 min): green, no re-record.

### Task 5: Changelog

**Files:** `CHANGELOG.md`

1. `TZ=Europe/Zurich date '+%F %H:%M'`; `### Changed`, newest first:
   - `<ts>` **Felder** laden noch schneller, jetzt auch mit **leichter Grafik**: ihre Anhebung über das Gelände ist vorberechnet.
   - `  - en: **Fields** load faster still, now with **light graphics** too: their lift over the terrain is pre-built.`
