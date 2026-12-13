# Half windows on the old houses: the farm photo tile is cut through its window (#1962)

## Intent

Tester note 2026-12-12 (1952 view, Flössergasse in Sisseln, car at x 1546.0 / z −334.2): houses show **half windows**,
a window row cut by the ground or by the eaves. Every visible window should be whole.

## What was measured (headless, during enrichment)

A Playwright probe (real terrain, `__mm.probe`, `__mm.houseDoor`) measured every gable-path house within 45 m of the
spot, today and the traced 1952 houses (`sisseln-04`, `sisseln-06`):

| house | layer | facade | floor0 − base | floors × sh | bandTop − eave | worst terrain rise above floor0 along a face |
|---|---|---|---|---|---|---|
| 171822645 | today | canvas `wall` | 0.18 | 2 × 2.46 | 0 | 0.06 |
| 171822753 | today | **photo `fac_farm_1`** | 0.01 | 1 × 3.49 | 0 | 0.22 |
| 171822774 | today (modern, gone in 1952) | canvas | 0.06 | 1 × 3.00 | −1.04 | 0.21 |
| 171822891 | today | canvas | 1.81 | 2 × 2.59 | 0 | 0.40 |
| 1385713390 | today | canvas | 0.06 | 1 × 3.34 | 0 | 0.02 |
| sisseln-04 | 1952 | **photo `fac_farm_1`** | 0.12 | 2 × 3.14 | 0 | 0.10 |
| sisseln-06 | 1952 | **photo `fac_farm_1`** | 1.01 | 2 × 2.69 | 0 | 0.12 |

The three hypotheses from the issue:

1. **Terrain over floor0** — rises are 0.02–0.40 m. The canvas tile's window frame starts 0.21 × sh above the row foot
   (`TEX.facade`, `game.js:259`: frame y 44..152 of 192), i.e. 0.51–0.73 m: no canvas window is cut by the ground here.
2. **Roof/eaves over the top row** — `gable()` (`game.js:1096`) puts the eave edge 0.05 m under the wall top and 0.45 m
   out; seen from the road (below the eave) it hides nothing of the wall. The canvas frame ends 0.23 × sh under the
   eave. Not the cause.
3. **The traced 1952 houses take another path** — they do not: `game.js:2922` builds them through the same
   `osmBuilding` → `gableHouseWalls`. **But** `facadeType` (`facadetiles.js:22`) types every pitched, non-modern
   building as `farm`, and `farm` is the one type with a photo tile (`FACADE_TILES`, `facadetiles.js:9`). All 28 traced
   1952 houses are non-modern and pitched, so in the 1952 view every old house wears `textures/facades/farm_1.png`.

**The cause is the farm tile itself.** Its row-contrast profile (`farm_1@2x.png`, 384 rows, one storey):

- rows 0–~30: the sill of the *next* window down, cross-faded across the seam;
- rows ~32–128: plain plaster (row std ≈ 1);
- rows ~136–383: lintel, shutters, glass and sill — the sill runs **into the bottom edge**.

`pipeline/facade_tiles.py` cut the storey module with the window straddling the module's lower edge. So:

- the **bottom row** of every farm-tiled wall starts at the shutters' foot: the window has no sill and any terrain
  above floor0 (0.10–0.22 m here) hides part of it → "cut by the ground";
- the **top row** ends with a strip of the next window's sill directly under the eave → "a window cut by the eaves".

Both symptoms, on exactly the houses the 1952 view shows.

## Goals

- Every farm-tiled storey shows one whole window with a plaster margin above and below it.
- The fix survives a re-run of the tile pipeline (the raw photo lives outside the repo).
- A test fails if a shipped storey tile again has window content at its top or bottom edge.

## Non-goals

- Making `facadeRows` terrain-aware (drop a bottom row the ground covers). Not needed at this spot (see the table);
  steep-slope cases stay with #91.
- New photo tiles, a second farm variant, or a change to which buildings get the farm type.
- The canvas tiles (`TEX.facade`, `TEX.facadeDoor`) — their window sits in the middle already.

## Approaches

1. **Re-phase the tile vertically (chosen).** The tile is periodic (cross-faded top/bottom), so rolling it by a whole
   number of rows keeps it seamless and only moves the seam into the plaster band. Add a `v_phase` (share of the module
   height) to the pipeline, rolled after `seamless`, set it for the farm entry, and roll the committed PNGs by the same
   rows (the raw photo is not in the repo, so the pipeline cannot be re-run here). Lossless, no runtime change.
2. **Shift the UVs at draw time** (a per-tile `v0` offset in `gableHouseWalls`). Works, but puts a property of one
   image into game code and every future tile would need its own number there. Rejected.
3. **Re-cut the module quad** in `facade_tiles.json` (move the quad's top/bottom edges). Cleanest in theory, but needs
   the raw photo and a fresh rectification; not possible from the repo. Rejected.

## Design

- `pipeline/facade_tiles.py`: new `phase(tile, share)` — `np.roll(tile, -round(share * h), axis=0)`; `make_tiles` applies
  it to a storey module after `seamless` when the entry has `v_phase` (default 0 = unchanged). Docstring documents the
  field.
- `pipeline/facade_tiles.json`: the farm entry gets `"v_phase": 0.2083` (80/384 = 40/192 rows: the middle of the plain
  band moves to the tile edge).
- `textures/facades/farm_1.png` rolled up by 40 rows, `farm_1@2x.png` by 80 rows. Expected result: window content
  from about row 56 to 332 of 384, plaster ≈ 48 rows (0.125 × sh ≈ 0.34–0.44 m) above and below.
- `textures/facades/LICENSE.md`: the "Changes" line names the vertical re-phase (CC BY-SA asks for changes to be
  indicated).
- Guard test in `tests/test_facade_tiles.py` (plain Python + Pillow, no browser): for every type in `FACADE_TILES`
  without a `bay` layout, both tile sizes, the outer 10 % of rows at top and bottom are plain — every row's luminance
  standard deviation under 8. Today's tile fails it (row 0: 20.9, row 360: 45.1).
- CHANGELOG entry under `[Unreleased]` → `Fixed`.

## Constraints

- No change to `facadeRows`, `gableHouseWalls`, UV code or the seeded RNG sequence.
- `tests/test_world_fingerprint.py` must stay green untouched (geometry does not change).

## Left to the builder

- The exact threshold if a measured edge row of the rolled tile sits just over 8 (the plain band measures ≈ 1).
