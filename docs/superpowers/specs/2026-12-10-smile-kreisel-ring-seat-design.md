# Smile-Kreisel: seat the roundabout on its ring road (#1222)

## Problem

`tests/test_smoke.py::test_smile_kreisel_fits_the_mapped_roundabout` fails in the nightly full run with the same numbers
every time (checked: 2026-11-25, 2026-11-26, 2026-11-30, 2026-12-07): `apron = [1.8642455075500597, 12.852511662288336]`. The cobble apron sits about 11 m
**under** the ring road around it.

## Cause (reproduced)

`smileKreiselAt` (`game.js:1449-1452`) seats the whole roundabout on `b = terrainH(centre)`. The ring road around it is
a road ribbon, and when a heightmap is loaded its height comes from the world file's **baked road profiles** (#1152,
`NO_PROFILE = !REAL`, `game.js:735`), not from the heightmap. If the loaded heightmap does not match those profiles,
the two disagree, and the apron ends up buried under the ring.

Measured locally (`/tmp` probe, headless Chromium):

| Heightmap | Kreisel `b` | ground on the apron | ground on the ring (east) | test |
|---|---|---|---|---|
| none (404, the test's own setup) | -0.07 | 0.30 | 0.06 | passes |
| bundled `terrain_hochrhein.mmh` | 13.09 | 13.46 | 12.85 | passes |
| flat 1.49 m (does not match the profiles) | 2.86 | 3.24 | **12.852511662288336** | **fails** |

The flat-heightmap ring value matches CI's to the last digit. CI's page therefore ran with *some* heightmap that is
neither "none" nor the bundled one (its `b` was 1.49 m). Which one, and how it got past the test's 404 route on the
self-hosted GPU runner, was not determined. It cannot be reproduced on the agent box.

## Goal

The roundabout always sits on its ring road, whatever heightmap is loaded: the apron top stays above the ring
everywhere, so the car drives round the ring and up onto the apron. That covers a player's own `.mmh` (the start
screen's terrain upload) as well as the CI case.

Non-goals: finding out how the CI runner got a foreign heightmap; changing how road profiles or the terrain fit work.

## Approaches

1. **Seat `b` on the ring (chosen).** `b = max(terrainH(centre), highest drawn road surface on a circle inside the
   ring)`. With the bundled terrain nothing changes (13.09 > 12.85). With a mismatched heightmap, the Kreisel rises
   to the ring, and the skirt (already `b - lowestTerrain + 0.3`) reaches down to the terrain.
2. Seat on the ring's mean height. Rejected: on the flat-heightmap repro the ring tilts by 0.7 m (12.81 to 13.55),
   so a mean seat leaves the apron under the ring's high side.
3. Make the test hermetic (block every heightmap source) and leave the game alone. Rejected: the mismatch is real for
   a player's uploaded `.mmh`, and the cause on the runner can't be verified from here.

## Design

- New helper `kreiselBase(x, z, inner)` next to `lowestTerrain` (`game.js:1445`). It returns the larger of
  `terrainH(x, z)` and `roadSurfH` sampled at 16 angles on radius `inner + 2.5`. That radius lies on the ring road
  for both callers:
  - OSM ring: road from `inner` to `inner + 7`.
  - Hand layout ring: radius 15, `inner` 10.5.
- `smileKreiselAt` computes `b` with it **after** the hand layout registers its own ring surface. The road ribbons
  of the OSM world are registered at `game.js:2519`, before the Kreisel is built at `game.js:2858`.
- Everything else that hangs off `b` (island, discs, posts, lamp, the `KREISEL` entry `groundH` reads) follows
  unchanged.
- New regression test: the same roundabout, with the test serving a flat 1.49 m heightmap for
  `data/terrain_hochrhein.mmh`. The apron must be at least 0.2 m above the highest of 16 ring samples, and the ring
  must still be drivable all round.
- The existing test stays unchanged.

## Left to the builder

The exact placement of the helper and the wording of the comments.
