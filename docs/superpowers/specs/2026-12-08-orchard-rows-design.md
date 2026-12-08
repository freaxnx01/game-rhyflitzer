# Orchard rows: Hochstamm fruit trees in the orchard fields (#738)

Split from #734 (maintainer decision 2026-11-08). The world file knows the `orchard` farm fields (#506); today they are a
flat green parcel with no tree on them. Now that #734 has the Hochstamm fruit tree (`fruit` species, `trees.js`,
`treegeo.js`), plant it in rows on those fields, the way Fricktal orchards look from the road and from the helicopter.

Written unattended (`/enrich --quick --headless --accept-low`): every call below that the issue did not settle is listed
as an assumption in the issue body.

## Today

- **Fields**: `L.fields` (`world.js:148`) is `[{ kind, ring, holes?, dir, src }]`; `kind` `orchard` comes from LWB codes
  702-705 and OSM `landuse=orchard` (`pipeline/world_fields.py:33-37`). `dir` is the parcel's long side in radians; the
  furrow frame is `u = (cos dir, sin dir)` (`world.js:1548-1551`, `fieldUV`). Every parcel already keeps `w/2 + 1 m` off
  roads, 3 m off rail and car parks and is inset 0.75 m (`docs/11-pipeline-osm.md:154`). Drawn by `fieldMeshes`
  (`game.js:1220`), colour `orchard: '#5a8a46'` (`world.js:1528`).
- **Probe 2026-12-08** (`data/world_hochrhein.json`): **74 orchard fields** (59 LWB, 15 OSM, 1 with a hole), together
  **27.3 ha**, the largest 1.9 ha, the median 0.32 ha. `world_ehrendingen.json` has no fields. At 10 m x 12 m that is about
  **2270 trees** before the in-game filters.
- **Trees**: `trees.js` picks the species by `treeSpecies(x, z, kind)` from `SPECIES_WEIGHTS[kind]` (`trees.js:6-10`);
  `fruit` has `heightFactor 0.62`. Scattered trees (`game.js:2845-2849`, `treeCollider`) and forest trees
  (`game.js:2851-2860`, `forestCollider`, `window.__FOREST`) are placed in the world stage; the forest trees are drawn in
  512 m tiles with a billboard (Original style) and a coarse/fine LOD solid set (Smooth style) (`game.js:3285-3318`),
  switched by `stepTreeLod`, `treesVisible` and `applyStyle`. Wind, seasons, snow and bare winter crowns all live in
  `speciesMeshes`/`TREE_MAT`, so any tree drawn through it gets them.

## Goal

Every orchard field carries Hochstamm fruit trees in straight, evenly spaced rows along the field's long side, solid at the
trunk like every other tree, drawn with the same LOD and styles as the forest, and cheap enough for phones.

Non-goals: new tree species or geometry, orchards outside the `orchard` field kind, vineyard rows (`vine`), fruit on the
trees, changing the scattered or forest trees, the Ehrendingen region (it has no fields; it gets the feature for free if it
ever does).

Anti-goals: trees on a road, the rail or a car park; a phone frame-rate drop; a reshuffle of the forest or scattered trees
(their RNG streams stay untouched).

## Approaches

1. **Orchard trees as their own tiles in the forest tile system** (chosen). A pure `orchardRows` in `world.js` places
   the rows; `game.js` filters them like forest trees and builds their tiles with the same tile builder, flagged
   `orchard: true`. They get billboards, LOD, wind and seasons for free, and their own seeded RNG keeps every existing
   stream unchanged.
2. Append them to the scattered `TREES` list. Rejected: those are one always-fine, shadow-casting set (`TREE_SOLID`,
   92 triangles a tree) - 2270 more would add about 0.2 M triangles and shadow casters everywhere, the phone cost the
   issue asks to cap.
3. Mix them into the forest tiles' own lists. Rejected: the per-tile `frnd` jitter stream would shift for every later
   tile (forest colours reshuffle), and `counts.forest`/`treeLod` (asserted by `tests/test_trees.py`) would change
   meaning.

## Design

### Placement (`world.js`, pure)

```js
export const ORCHARD = { along: 10, across: 12, inset: 4, jitter: 0.6, h: [7, 10], cap: 4000 };
export function orchardRows(fields, rnd, spec = ORCHARD)   // -> { trees: [[x, z, h]], fields, thinned }
```

- Only `kind === 'orchard'` fields. For each: rotate the ring into the field frame `a = dx cos dir + dz sin dir` (along the
  long side), `b = -dx sin dir + dz cos dir`, around the ring's vertex mean.
- A grid of `na x nb` points, `na = max(0, floor((spanA - 2 inset) / along) + 1)`, same for `nb` with `across`, centred
  in the frame's bounding box: rows run **along the long side**, 10 m between trees in a row, 12 m between rows (a
  Hochstamm orchard's spacing; the fruit tree's crown is about 2.5-3.7 m in radius, so crowns nearly touch along a row
  and leave a mowing lane between rows).
- Each point gets a jitter of `+-jitter` m in both axes from `rnd` (planted by hand, not by a machine) and a height
  `h` in `[7, 10]` m (drawn 4.3-6.2 m through `heightFactor`).
- A point is kept only if it is inside the outer ring, outside every hole, and at least `inset` m from every ring edge
  (after the jitter), so no crown hangs over the grass seam or the road.
- **Density cap**: if the total exceeds `cap`, thin evenly across the list the way `forestTrees` does
  (`world.js:1204-1206`). The real data gives about 2270, so the cap only guards a future, larger world.
- Deterministic: game.js passes its own `rng(738)`, so no other stream moves.

### Species (`trees.js`)

- `SPECIES_WEIGHTS.orchard = { spruce: 0, deciduous: 0, birch: 0, poplar: 0, fruit: 1 }`, so
  `treeSpecies(x, z, 'orchard')` is always `fruit`. `KINDS` stays the three forest/scatter kinds (its tests are about
  those mixes); a comment says `orchard` is a kind of its own with a single species.

### World stage (`game.js`, after the forest block)

- `placed = orchardRows(L.fields, rng(738))` when the world has fields; each tree goes through the forest filters
  (`free(x, z, 2)`, `railDist > 7`, no stream, not in the hideout, `PARKING.clear(x, z, TREE_CROWN * h)`) into
  `ORCHARD_TREES` as `[x, z, h, 0, 'orchard']`.
- **Colliders**: after the loop, every kept tree gets `treeCollider(x, z, h, terrainH(x, z))` - the same trunk circle as
  the scattered trees (#131), registered after the placement loop so `free()` never sees an orchard trunk. Not
  `forestCollider`: its `forest` flag only exempts the pontoon corridor in the woods.
- `window.__ORCHARD = ORCHARD_TREES`; `window.__mm.counts.orchard = { fields, placed, thinned, trees, solid }`.

### Drawing (`game.js`)

- The forest tile builder's loop body becomes `treeTile(list, frnd)` (returns the `FOREST_MESHES` entry); the forest
  loop calls it as before with `rng(31)` in the same order, so the forest is drawn bit-identical.
- Orchard trees get `t[3] = terrainH(x, z)` (they stand on the draped field, not the forest floor), are grouped by
  `tileKey(..., FOREST_BUDGET.tile)` and built by `treeTile(list, rng(739))` into `FOREST_MESHES` entries with
  `orchard: true`. `stepTreeLod`, `treesVisible` and `applyStyle` already iterate `FOREST_MESHES`, so the orchard tiles
  switch tiers and styles with the forest. No shadows (like the forest).
- `window.__mm.treeLod()` keeps its forest-only meaning: orchard entries are counted into new keys `orchardTiles`,
  `orchardTrees`, `orchardFine` instead of `fineTiles`/`coarseTiles`/`fineTrees`/`coarseTrees`; `visibleSolid` keeps
  counting forest tiles only. `window.__mm.treeSpecies()` gains `orchard: { fruit: n }`.
- `window.__mm.treesOnRoad()` and `treesOnRail()` include `window.__ORCHARD`.

### Cost

About 2270 trees, at most a few hundred within 700-800 m of the camera (fine, 92 triangles each), the rest coarse (28
triangles) - under 0.1 M triangles worst case, about 1 % more than the forest's coarse set.

## Acceptance

- `node --test tests/`: `orchardRows` on a 100 m x 60 m rectangle (dir 0) gives 50 trees in 5 rows parallel to x; the
  same field rotated by `dir = pi/4` gives 50 trees in rows parallel to the rotated long side; every tree is at least
  `inset` m from the ring and outside holes; non-orchard kinds give nothing; a field narrower than `2 inset` gives
  nothing; the cap thins to exactly `cap`; same seed, same output. `treeSpecies(x, z, 'orchard')` is always `fruit`.
- Playwright (`tests/test_trees.py`): on the Hochrhein world `counts.orchard.trees` is between 1000 and 4000 and equals
  `counts.orchard.solid`; `treeSpecies().orchard` has only `fruit`; `treesOnRoad()` and `treesOnRail()` stay 0; the
  existing forest LOD/fruit tests stay green unchanged.
- Smooth style near Sisseln: the orchard tiles show one tier each (`orchardTiles > 0`).
