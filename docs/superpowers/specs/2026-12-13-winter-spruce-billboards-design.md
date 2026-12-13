# Winter trees: no green round crowns in either world (#1954) — Design

## Problem

A tester saw **green deciduous-looking trees in December** in the Hochrhein world (over Schupfart / Eiken in the
Super Cub, on the Staffelweg at x −1011 z 4714, and behind the houses at the Flössergasse x 1546 z −334). Since
#1302, December to February should show bare deciduous trees and green spruces only.

## Root cause (measured)

Headless probe, `index.html?season=winter`, Hochrhein world, Original style (the default):

| | spruce | deciduous | birch | poplar | fruit |
|---|---|---|---|---|---|
| single trees | 68 | 170 | 38 | 53 | 64 |
| forest trees | **60 114** | 50 258 | 19 445 | 7 488 | 2 605 |

`winterLook()` reports `billMap: 'atlas'`, deciduous crowns 80 tris, spruce 21 tris, so #1302's path works.

The Original style draws every tree as a billboard. The billboard texture is **one** texture, `TEX.tree`
(`game.js:295`): six green blobs on a trunk, which is a **round, leafy deciduous crown**. A spruce is the same
texture, narrowed to 0.72 width and tinted (`trees.js:40-46`, `BILL.spruce`). In winter the atlas has two halves,
leafy and bare (`game.js:327`). `isBare('spruce', 'winter')` is false (`trees.js:37`), so every spruce samples the
**leafy** half. That puts **60 182 green round crowns** (43 % of the forest) next to the bare deciduous trees.
They are exactly the "green deciduous trees" the tester saw. The grey-scale Flössergasse screenshot also shows
"full round crowns", neither bare nor a cone.

The Smooth style is not affected: its spruce is a solid tiered cone (`treegeo.js:113`).

**Zürich world (separate bug, same AC):** the park trees call `crownFor('deciduous', 'fine')` without a season
(`poc/webgpu-zuerich/js/zuerich-trees.js:100`), and their material's `colorNode` is a fixed green mix
(`zuerich-materials.js:377-385`). Zürich has no season at all and no `?season=` parsing.

## Design

### Hochrhein: a conifer slot in the winter atlas

- A third texture, `TEX.treeSpruce` (128 × 256): a dark green **tiered cone** on the same trunk as `TEX.tree`.
  It is drawn only in winter, with a local LCG (seed 1954), never `rr()`, like `TEX.treeBare` (#439). The green
  texels have g > r, so the billboard shader's crown/trunk split (`step(r, g)`) still works.
- `TEX.treeAtlas` grows from 256 to 384 px wide: slot 0 leafy, slot 1 bare, slot 2 spruce.
- The per-tree `bare` attribute (0/1) becomes `treeSlot` (0/1/2). The winter vertex shader maps
  `vMapUv.x = (vMapUv.x + treeSlot) / 3.0`.
- Pure helper in `trees.js`: `billSlot(species, season)` gives `conifer` (2) for the cone species in winter,
  `bare` (1) for the species `isBare`, and `leafy` (0) otherwise.
- Green and autumn are unchanged: no atlas, no slot attribute shader patch, the same round spruce billboard as today.
- Debug hook: `__mm.winterLook().billSlots` = `{ leafy, bare, conifer }` billboard counts over the single-tree
  billboards (planes) and the forest tiles (instances).

### Shared season parsing

`trees.js` gets `SEASONS` and `seasonFromQuery(search, date)`, which returns the `?season=` value if it is valid,
else `seasonFor(date)`. `game.js:251` uses it. The Zürich world uses the same function, so both worlds parse
`?season=` the same way.

### Zürich: bare park trees in winter

- `ZUERICH_SEASON = seasonFromQuery(globalThis.location?.search ?? '', new Date())` in `zuerich-trees.js`.
- `treeTileSteps` / `buildTreesForTile` take a trailing `season` argument (default `ZUERICH_SEASON`), so node tests
  can pin it. `parkTreeSteps` passes it to `crownGeometry(lib, season)` → `crownFor('deciduous', 'fine', season)`.
- In winter the park crowns use their own material, key `parkTree/crownBare`: a `MeshStandardNodeMaterial` in the
  deciduous winter twig colour (`SPECIES_SHAPE.deciduous.winter[0]`), vertex colours, flat shading, `DoubleSide`
  (the bare blades are single-sided quads, as in #1302).
- The Zürich forest trees are conifer cones and stay green.

## Acceptance criteria

- From December to February, deciduous trees are bare in every world (Hochrhein and Zürich), spruces stay green, and
  in the Hochrhein Original style no billboard samples the leafy texture.
- In winter the Hochrhein spruce billboards show a conifer silhouette, not a round crown.
- `?season=winter` / `?season=green` work in the Zürich world too.
- A test pins the season for the Zürich trees.
- Green and autumn look unchanged in both worlds.
- Changelog entry in DE with `- en:` line (root changelog and Zürich PoC changelog).

## Out of scope

- The horizon backdrop's dark forest green (`backdrop.js` `TINT_STOPS`) stays as it is.
- The unused `buildTrees` / `buildParkTrees` in `zuerich-trees.js` (no callers) are not touched.
- A conifer billboard outside winter.
