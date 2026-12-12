# Zürich PoC: a falling river keeps its level where it falls — design (#1865)

## Reproduction (2026-12-11, GPU browser, live data built 2026-12-09)

- Patrol finding: terrain 0.5 m over the water at x 30 z 216 (LV95 2683405/1247159), in the Limmat next to the Münsterbrücke's west end.
- `__poc.waterAt` on a 4 m grid around it: water level **11.235**, drawn ground above it at 7 points along the west bank (0.55..2.45 m), e.g. (30, 216) +0.55 m, (38, 208) +2.45 m.
- `data/global.json`: **all 22 Limmat pieces** (x -3090..120, from the lake to Werdhölzli) share 11.235 (403.2 m a.s.l.); the **Zürichsee** is 13.72 (405.7 m). The Limmat in the Altstadt is therefore drawn ~2.5 m under the lake it flows out of. All 18 Sihl pieces share 21.065 (413 m) from Brunau to Platzspitz.
- Cause: `zuerich-water.js` `levelWaterBodies` (#1511) gives every chain of *touching* pieces of one named water the median of all their levels. It was built on the 2.25 km fixture, where the Limmat's pieces span 6.64..7.15 m. In the 8.5 km frame the Limmat falls several metres (Letten weir, on to Werdhölzli), so the one median lies metres off at both ends.
- At (30, 216) the 4 m grid vertex (32, 216) is kept at bank height (a ground road within its half width + 0.5 m, `createKeepIndex`), the next vertex inward is carved under the too-low level; the mesh between them rises over the water 3.2 m inside the outline. With the true level (~13.7) the same ground lies ~2 m under the surface.
- The fixture does not reproduce it (its Limmat is flat): there the sample point lies 0.7 m under the water.

## Design

Touching pieces of one named water are levelled together **only while they lie within `LEVEL_STEP` = 0.75 m of the piece that started the group** (seeds in input order). A flat reach (the Limmat from the lake to the HB, fixture spread 0.51 m) still gets one level and no seams; where the river falls more, a new group starts, so the surface steps once there instead of being metres off everywhere. This matches the game, which draws every 500 m water chunk at its own level (`game.js:1127`).

Nothing else changes: carve, keep, patrol thresholds and the water mesh stay as they are.

## Out of scope

- A sloped water surface (per-vertex level): bigger change, only if the steps read badly.
- The kept bank vertex itself (`createKeepIndex`): correct once the level is right.
- #1589 (Sihl culvert under the HB): its own plan; this one is dispatched after it (both add tests to `tests/poc-zuerich-water.test.mjs`).

## Live data

Levels are applied by the tiler (`zuerich-tile-cut.js:382`) and the carve is baked into `data/tiles/*.zth`, so the live page changes after a maintainer re-tile on `agent-jobs` (no OSM rebuild needed for this change; the raw piece levels are in `build/world.json`).
