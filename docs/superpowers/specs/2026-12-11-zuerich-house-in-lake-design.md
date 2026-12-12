# Zuerich PoC: houses standing in water stand on a deck and piles (#1588)

## Problem (measured 2026-12-11 on current main, GPU browser, fly view over the lake off Utoquai)

Building 611595644 (tile `9_7`, ring centre x 237.5 z 884.9, `h` 3, flat roof, GWR public building) lies fully in
the Zuerichsee polygon (all 4 ring vertices; water level 13.72). Still present: the hut stands in the lake with
its walls running straight down through the water to the carved bed, its door at the waterline, no deck, no piles.
`__poc.waterAt` at the ring: water 13.72, drawn ground 8.2 to 11.6 at the vertices (carved bed, `carveWaterBeds`,
`zuerich-water.js:107`), but 13.72 at the centre (not carved on purpose: `createKeepIndex` keeps house
footprints, `zuerich-water.js:84`). So `buildingPlan` takes `base = ground(centre) = 13.72` (the water surface) and
`foot = plinthBase` = lowest ground under the footprint minus 0.3 (about 7.9), `zuerich-building-plan.js:122-144`:
the walls reach 6 m below the surface and only the 3 m of `h` shows over the water.

## Houses in water in the data (centre in a water ring; found by a one-off probe over all tiles)

20 buildings. Fully in water (all vertices, 14): 611595644, 38067600, 38096054, 8425577, 8425578, 38091305, 38091329,
38067602 (58 vertices), 107959771, 132725945, 102016468, 816381578 (Zuerichsee), 292433711 (Limmat, level 11.235),
101720840 (h 21.7, a pond/reservoir polygon, level 16.97). Partly in water (6): 102016464, 65071744, 132725948,
356996975, 356996976, 131497985 (Schanzengraben).
Several are real shore structures (baths, piers); the same rule serves them all.

## Design

A house whose ring lies entirely inside one water ring, with centre inside it and drawn height <= 8 m, is a pile
building: `base = level + DECK` (DECK 0.35 m, the deck/floor above the surface), the walls start at the deck (no
wall under the water), and dark timber piles run from the bed (the lowest ground under the footprint) up to the
deck: one at every footprint vertex plus one about every 4 m along the edges, at most 24 per house, 0.25 m
square. Everything else (partly in water, taller than 8 m) keeps the current drawing and is listed in the PR.
A patrol check `Haus im Wasser` finds any wall foot below the water level of a body its centre is in.

## Assumptions

- **A1** [med] Deck plus piles (not just a deck) is what the issue asks for ("deck ... or piles"); piles are cheap
  box geometry and make the house read as standing on stilts. Rejected: raising only the base, which leaves a hovering
  box. Evidence: the issue text; foot logic at `zuerich-building-plan.js:144`.
- **A2** [med] The rule applies to all fully-in-water houses of any body (lake, Limmat), not only 611595644, because
  the issue asks for "every such building". Height cap 8 m excludes the 21.7 m pond building (`101720840`), which is
  probably a mapped basin, not a house.
- **A3** [high] The terrain centre value 13.72 is the water level itself (measured), so `level` from
  `waterLevelAt(view.water, x, z)` (`zuerich-water.js:120`, already used by `main.js:893`) is the right source.

## Consequences

- Houses in water get a slightly taller silhouette (+0.35 m) and 8 to 24 extra small boxes each (merged in one mesh
  per tile layer).
- Shore houses with only some vertices in water are unchanged (listed in the PR as follow-up candidates).
