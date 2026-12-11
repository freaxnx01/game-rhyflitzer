# The road fit keeps off the stream beds (#1483)

## Problem

The road fit of #1152 (`fitRoads` / `buildFit` in `game.js`, `fitRoad` / `fitDelta` / `roadFitAt` in `world.js`) takes the ground beside every profiled road to the road's profile and banks it back at 1:2, up to `outer` (as much as ~15-20 m from the axis). It knows nothing about streams. The pipeline cuts a stream only where its ribbon would touch a road (`pipeline/world_water.py` `_cut_from_roads`), so a stream 4-15 m beside a road lies inside the fit. The stream ribbon is draped on the fitted ground (`ribbonGeo(..., onTerrain)` + `ribbonLift`), so it climbs the road's fill (14 stretches over +2 m, up to +5.2 m at the Sissle by Eiken) or drops into its cutting (26 stretches under -1.5 m, down to -5.6 m at the Fischingerbach by the Kapfstrasse). The issue body lists all of them, measured in node.

## Intent

A stream lies in its own bed on the measured terrain (the DTM), whatever a road beside it does to the ground. The road keeps its embankment or cutting. The bank between the two takes the difference.

## Decision

Cap the fit's change near a stream: inside the stream's bed plus `STREAM_BANK.bank` (2 m) the fit changes nothing. Beyond that, the change may grow by at most 1 m per `FIT.bank` (2) m of distance, the same 1:2 bank the fit already uses (`fitDelta`). Where several streams are near, the tightest cap wins. The road's own carriageway (non-bridge road, within `r.w / 2 + STREAM_BANK.keep` = 0.5 m of its edge) is never capped, so the terrain never covers a road in a cut.

- `world.js`: `STREAM_BANK = { bank: 2, keep: 0.5, reach: 2 * FIT.maxBank }` and the pure `streamBankCap(cands, x, z, d)`. `cands` are `{ s, i }` segment entries (`s.pts`, `s.w`). The function returns `d` capped as above. It returns `d` unchanged when `d` is 0 or no stream is in reach.
- `game.js`:
  - `STREAM_BED_GRID`, a 32 m grid built from `L.streams` before `fitRoads()`/`buildFit()` run. `STREAM_GRID` is filled only when the ribbons are drawn, which is later. Each segment is padded by `s.w / 2 + STREAM_BANK.bank + STREAM_BANK.reach`.
  - A helper `streamCapped(x, z, d)`: guard clauses (`!d`, no stream candidates, on a carriageway), then `streamBankCap`.
  - It is applied to every `roadFitAt` result, not to the clamps around it, so a lifted deck (`underLiftedDeck`) and a lower road beside the point (`besideLowerRoads`) keep their limits:
    - In `buildFit`, to the `roadFitAt` share of `d`.
    - In `fitCutRoads`, to both of its `roadFitAt` calls. `fitCutRoads` feeds `buildFit`'s `(1 - w)` share, the 1 m patches (`fillCell`), `fitReaches`, and `terrainH`'s fallback past the patches.
  - The debug hook `__mm.streamClimbs()`: every stream resampled every 4 m. It returns the 50 m windows where the drawn ground (`terrainH`) rises or falls more than 30 % while the bare mesh (`meshH`) does not.
- Tests:
  - Node unit tests for `streamBankCap` in `tests/world.test.mjs`.
  - Browser probes inside the existing single world load of `tests/test_road_scan.py` (module fixture `page`):
    - each listed stretch's centre within 1.0 m of the bare DTM;
    - the road beside it still fitted;
    - `__mm.streamClimbs()` empty.

## Approaches

1. **Cap the fit's change by stream distance, in the game (chosen).** This is the fix direction the issue gives (#1416 A4: carve the stream bed out of the fit). It is one pure function plus two call sites, with no pipeline or world-data change.
2. Widen the pipeline's `_cut_from_roads` to delete stream ribbons within the fit's reach. Rejected: the streams beside the roads would vanish from the map instead of lying right.
3. Drape the stream ribbon on `meshH` instead of `terrainH`. Rejected: the ribbon would float over a fill or vanish under a cut. The ground under it would still be wrong.

## Goals

- At the centre line of every stretch listed in #1483, `__mm.probe(x, z).terrain` is within 1.0 m of the bare DTM (`meshH`).
- Beside the stream, the road keeps its embankment or cutting. Only the band of the stream bed plus bank yields.
- No stream stretch in the world changes height more than 30 % over 50 m unless the bare terrain does.

## Non-goals

- The TLM rail embankment (`embankFill`, Mumpf and Sisseln). That is #1416.
- Grade cuts (`gradedH`), bridge ramps (`underLiftedDeck`), cut floors, and the road step at the Kapfstrasse underpass (#147).
- No change to the road profiles, `fitDelta`, the pipeline, or the world data.

## Anti-goals

- The terrain must never rise over a carriageway, which is why carriageways are exempt.
- No crack or step between the capped fit and the mesh. The cap is continuous: 0 in the bed, linear beyond it.

## Left to the builder

- The exact sample points for the probes. Use the x/z in the issue tables. If the 4 m lattice puts the stretch centre on a triangle edge, sample the centre line ±1 m and take the worst.
- Any `__mm.streamClimbs()` window that remains and traces to the TLM rail fill (#1416) rather than a road fit: exempt it in the test with a comment naming #1416, and list it in the PR.
