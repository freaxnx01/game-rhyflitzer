# Gable ridge direction from the surface model (#1389)

Status: **blocked on B1** (sequencing against the #1802 identity gate). The design below is complete; the plan is written once B1 is decided.

## Intent

On near-square houses the game turns the roof ridge by 90 degrees against the real one. Hauptstrasse 11 in Sisseln (OSM 171822842, rect 14.98 x 14.66 m) shows a gable end to the street; the real ridge runs parallel to the street. Wrong roof silhouettes are visible from the street, and #1368 cannot put a gable-end photo texture on the right walls, so `pipeline/facades.py` only reports `gameGableEnd` today.

Why it happens: `gable()` (`game.js:1210-1215`) always runs the ridge along the rect's local x axis, which `world_buildings.roof()` (`pipeline/world_buildings.py:81-90`) sets to the long side of the minimum rotated rectangle. On a near-square footprint the long side is close to arbitrary.

## Goals

- The ridge of a near-square pitched house runs where swissSURFACE3D measures it.
- No change in the client (`game.js`, `world.js`): the fix is in the world data.
- A world rebuild (`osm.py build --dsm-heights`) keeps the fix; the shipped world files get it by a retrofit, like `cap_ridges.py` (#630).

## Non-goals

- Multi-part roofs (Hauptstrasse 29: a low street-side annex on a 16.10 x 9.99 m rect). One rect has one ridge; that needs building parts, not a turn.
- Elongated houses (rect ratio >= 1.25): their ridge follows the long side in nearly every case.
- Regenerating `pipeline/facades_sisseln.json` or the #1368 facade tiles.
- swissBUILDINGS3D roof geometry.

## Anti-goals

- A turn on weak evidence. A pyramid-like hipped roof, a flat-ish roof or tree canopy must keep today's rect.
- Any change to the seeded colour sequence (`rr()`/`rnd()` in `osmBuildingDraw`).

## Approaches

1. **Turn the rect in the data (chosen).** Where the surface model says the ridge runs along local z, write `rect = [cx, cz, d, w, angle + pi/2]`. `gable()`, `hipped()`, `gableHouseWalls()` (eave faces `f === 0 || f === 2`, `game.js:1561`) and `facades.game_gable_end()` (`pipeline/facades.py:303-312`) all follow from `rect[2..4]`, so nothing else changes.
2. A new per-building `ridge` field the client reads. Touches `game.js` in three places during the #1802 refactor, which the R2 design asks to schedule around (`docs/superpowers/specs/2026-12-10-rhyflitzer-2-design.md:104-105`), and `facades.py` too. Rejected.
3. Ridge lines from swissBUILDINGS3D roof meshes. Exact, but a new heavy data source per building; swissSURFACE3D is already fetched and cached by `osm.py --dsm-heights`. Rejected.

## Design

New module `pipeline/ridge_dirs.py`:

- `near_square(rect)`: `max(w, d) / min(w, d) < NEAR_SQUARE` with `NEAR_SQUARE = 1.25`.
- `local_uv(x, z, rect)`: game coords to rect-local `(u, v)`; the inverse of `gableHouseWalls`' `world()` (`game.js:1539-1540`): `u = dx*cos + dz*sin`, `v = -dx*sin + dz*cos`.
- `ridge_turn(u, v, h) -> bool`: least-squares fits of `h = a + b*|v|` (ridge along u, today) and `h = a + b*|u|` (ridge along v). True only when the turned model's residual sum is under `TURN_MARGIN = 0.6` times today's, its slope `b` is negative (the roof falls away from the ridge), and there are at least 8 samples.
- `turn_rect(rect)`: `[cx, cz, d, w, angle + pi/2]`, angle folded to `(-pi, pi]`, rounded like `roof()` (2 decimals, angle 4).
- `samples(b, frame, ds)`: the DSM samples inside the footprint shrunk by `building_heights.SHRINK`, as game `(x, z, h)`; same window/mask code as `building_heights.apply` (`pipeline/building_heights.py:99-115`).
- `orient(buildings, frame, dsm_paths, keep_ids=())`: for every building with `hsrc == "dsm"`, `roof in building_heights.PITCHED` and `near_square(rect)`, turn the rect when `ridge_turn` says so. Returns the changed ids.
- `main(argv)`: `--world <json>` retrofit: frame from the file's `origin`, tiles via `terrain.swiss_tiles(world["bbox"], cache/"swisssurface3d", 0.5, "ch.swisstopo.swisssurface3d-raster")`, writes the file back like `cap_ridges.py` (compact JSON, everything else byte-identical). Idempotent: a turned rect fits better along its new x axis, so a second run turns nothing.

`osm.py` calls `ridge_dirs.orient` right after `building_heights.apply` (`pipeline/osm.py:141-147`) with the same DSM tiles, so a rebuild keeps the turn.

Then the retrofit runs on `data/world_hochrhein.json` and `data/world_ehrendingen.json`.

## Assumptions

Accept-low policy: on — the [low] items below were not reviewed by a human before dispatch.

- **A1** [high] The ridge direction comes from swissSURFACE3D samples, the data `building_heights.py` already reads. Rejected: swissBUILDINGS3D (approach 3). The issue names both; the DSM is cached and its read code exists (`pipeline/building_heights.py:94-115`).
- **A2** [med] Fix as data by turning the rect (approach 1). Rejected: a client-side `ridge` field. `gable()` draws the ridge along local x (`game.js:1213`), `gableHouseWalls` puts the eaves on faces 0/2 (`game.js:1561`), `game_gable_end` reads `rect[4]` (`pipeline/facades.py:309-311`). All follow a turned rect with no code change. Cost: a world rect no longer guarantees `w >= d`; only `roof()`'s own output is tested for it (`pipeline/tests/test_buildings.py:32`), and `house()` already handles `w < d` (`game.js:1485`).
- **A3** [med] Only near-square pitched houses with a DSM measurement (`w/d < 1.25`) are checked. Rejected: every pitched house. The issue's list uses ratio < 1.2; 1.25 leaves a margin. Hauptstrasse 29 (1.61) is a multi-part roof that a single-rect fit would turn wrongly.
- **A4** [med] Hipped roofs are checked too: `hipped()` also runs its ridge along local x (`hipFaces`, `game.js:1220-1227`). A near-square hipped pyramid fits both models alike and keeps its rect.
- **A5** [med] `TURN_MARGIN = 0.6` and the 8-sample minimum (as `building_heights.apply`'s `min_samples`). The margin is a guess; the AC on Hauptstrasse 11 and 14 is its check.
- **A6** [low] The retrofit downloads the swissSURFACE3D tiles for both world bboxes into `pipeline/cache/` (gitignored, `pipeline/.gitignore:1`) on whatever machine runs it. The CI runner can reach `data.geo.admin.ch`; if not, the run reports it rather than shipping code without data.
- ⛔ **B1** Blocked: the #1802 identity gate. This fix changes the built world on purpose (roofs, eave walls, possibly door faces) of up to ~1,100 houses. The world fingerprint (`tests/test_world_fingerprint.py:1-10`, `geo/*` digests) and the R1 look baselines (`tests/test_r1_look.py:1-11`, e.g. `village-street.png`) are "never re-recorded inside phase 1" / "phases 1 and 2" of #1802, and phase 1 is open (#1804-#1812). Neither test runs in CI, so a pipeline PR would land green and the next refactor PR would read the diff as its own bug. Options:
  1. **Ship now with a deliberate baseline bump** in the same PR: data-only (no world code), so the re-record is "on main's world code" and refactor PRs still compare against main. Needs the maintainer's OK to break the written rule once; the R1 look re-record needs the local GPU browser.
  2. **Ship the code now, the data later:** `ridge_dirs.py`, its tests and the `osm.py` hook land now; the retrofit of the two world files waits for the end of #1802 phase 2. The bug stays visible until then.
  3. **Park the issue** until #1802 phase 2 is done.

## Consequences

- Up to 1,101 near-square DSM-measured pitched houses in `world_hochrhein.json` (of 1,592 near-square pitched) and 48 in `world_ehrendingen.json` are candidates; how many turn is measured by the retrofit.
- A turned house's door may move to another face: `facingFace` picks the face toward the nearest road from the rect (`world.js:1083-1087`).
- `gameGableEnd` in a regenerated facades report becomes right for turned houses; `facades_sisseln.json` keeps stale values until it is regenerated (#1368).
- The retrofit downloads swissSURFACE3D tiles (~850 MB per 15 km2, `pipeline/osm.py:268`) on the machine that runs it.
- The seeded colour sequence is unchanged: the rect is not drawn from `rr()`/`rnd()`.
- A world rect's `w` is no longer always the long side.

## Acceptance criteria (for the plan)

- `ridge_turn` on synthetic samples: ridge along u keeps, ridge along v turns, a pyramid and a flat roof with noise keep.
- `turn_rect` swaps w and d, adds pi/2 folded to (-pi, pi], keeps the centre; turning twice gives the same footprint.
- `orient` touches only near-square pitched DSM buildings; the retrofit is idempotent and leaves every other byte of the world file unchanged.
- After the retrofit, Hauptstrasse 11 (171822842) has its ridge axis (`rect[4]`) within 20 degrees of the nearest Hauptstrasse road segment; Hauptstrasse 14 keeps its rect.
- `osm.py build --dsm-heights` runs `orient` after the heights.
- `python -m pytest` in `pipeline/` passes.
- B1 resolved as decided (baselines bumped, data deferred, or parked).
- CHANGELOG entry under `[Unreleased]`.

## Left to the builder

The exact residual measure (sum of squares vs. median absolute), the log line format, and whether `samples` is factored out of `building_heights.apply` or duplicated.
