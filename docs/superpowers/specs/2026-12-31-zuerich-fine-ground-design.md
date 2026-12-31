# Zürich: finer ground round the road tunnel mouths (#2858, first point)

**Status:** evaluated, not built. The shards the issue shows are gone without it (see "What the shards were"). This is what is left for a finer grid.

## What the shards were

Milchbucktunnel, north mouth (portal 72, (356, -3089)), each part tinted by mesh in the GPU browser and its grid points read:

| Shard | What it is | Cause | Would a finer grid cure it? |
|---|---|---|---|
| Teeth over the opening, sky under them | terrain, its cut edge along the head wall | The road bed lifts the terrace over the tube from 82.7 to 87-88.6 m, the wall's top (81.7-83.0 m) was baked before it. The raw 4 m grid is right there (survey 82.7 m) | No |
| Ridge across the road, pyramid beside it | terrain in front of the cutting | The portal's batter fills grid points inside the cutting (73.9 to 82.1 m); their cells reach past its front edge | Narrower (1-2 m instead of 4 m), as high |
| Red-brown pyramid at the right wing | the road's ribbon | reads the same grid points, in the 1.2 m between the wing and the street cutting's wall | Narrower |
| Dark wedge and white chip behind it | the bank, the coping of the street cutting's wall | that wall faded to the ground at its end although the wing stands there | No |
| Dark pillar in the opening | a sidewalk slab | the street's sidewalk on the hill took the floor inside the cutting | No |
| Pier ending in the air | bridge | its foot stood on ground that is cut away | No |

## What a finer grid would give

swissALTI3D 0.5 m (2026) against the ground interpolated from every 4, 2 and 1 m of it, within 60 m of this mouth:

| Step | over 0.5 m off | over 2 m off | largest | RMS | plan area steeper than 1:1 |
|---|---|---|---|---|---|
| 4 m (today) | 9.0 % | 2.3 % | 6.4 m | 0.57 m | 926 m² |
| 2 m | 4.4 % | 0.4 % | 4.3 m | 0.29 m | 703 m² |
| 1 m | 1.4 % | 0.0 % | 2.2 m | 0.12 m | 570 m² |
| survey itself | | | | | 481 m² |

So 1 m removes about 80 % of the smear. The rest are real retaining walls, which no height grid holds: they stay the business of walls.

**Size:** 33 road mouths that are not buried, 60 m round each, overlaps counted once: 74,260 points at 2 m (0.15 MB raw), 297,020 at 1 m (0.59 MB raw).

## Why it is not one PR

A patch only helps if everything reads it. The 4 m step is built into:

- the bakes: `batterOf` and `gradedHeightAt` (one lattice), the rail bed, the road bed (its claims, fades and creases are counted in grid steps;
  26 minutes a run), the cuttings' floors and lifts, the underpasses' batter. Beds on the 4 m grid alone would lay 4 m steps into the patch again,
  and the bed, not the survey, is what decides the ground at these mouths;
- the page: `createTerrainField`, `gradeTile`, `terrainSurfaceSteps` (one regular grid per tile, its skirts and `surfaceHeightAt`'s cells);
- the rules with a cell's size in them: `SMEAR` (8 m), `APPROACH`, `CUTTING.endClear`, `BATTER.core`, `RIM`.

## Proposed steps

1. **Format and page.** `data/tiles/<i>_<j>.zpf`, per tile the cells of 4 m that are refined, each with its 5 x 5 heights at 1 m. A cell on the patch's border
   keeps the 4 m line on its outer edges (heights interpolated), so there is no crack and no stitching strip. `heightAt` looks a cell up in a map and falls
   back to the 4 m cell. `terrainSurfaceSteps` emits 32 triangles for a refined cell instead of 2.
   With the border keeping its line, drawing and queries can land first with patches that hold the 4 m ground: no picture may change.
2. **Beds.** The beds stay on the 4 m lattice and are applied to a patch as a *difference* (bedded minus raw, interpolated) added to the fine survey
   heights. Then no bake changes and the road bed is not run again. Inside a carriageway the 4 m bed counts as it is, or the survey's kerbs come through.
3. **Mouth rules.** With 1 m cells `SMEAR` falls to about 2 m for patched mouths: the forecourt shrinks and the open mouths (Schöneich, Buchegg, Hirschwiesen),
   whose banks this PR leaves alone, get their real edges. Worth doing first there: that is where the smear itself shows.

**Checks:** the frame-wide patrol table must not rise; `poc-zuerich-schoeneich-mouth` and `poc-zuerich-portal-rim` stay green; vertices per patch about 11,000
(33 patches, at most 4 in sight), a tile's terrain step under 8 ms.

**Cheaper first:** the open mouths' closing walls could take the rules of this PR (a wall's top on the bedded ground, the ground's edge on the wall). That needs
no data and should be tried before the patches.
