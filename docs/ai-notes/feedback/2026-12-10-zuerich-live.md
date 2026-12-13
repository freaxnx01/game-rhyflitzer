# Zürich live feedback 2026-12-10

status: in progress

## #1788: Im Viadukt arches read as a flat viaduct

Tester note: at Im Viadukt, Kreis 5 (LV95 2682041/1249116), the arches drew as gable houses with the rail line running
through the roofs; trees also appeared to stand on top of a building row nearby.

Fixed in `js/zuerich-under-deck.js` (`cutWorld`, `tools/under-deck-tiles.mjs`): a building with 2 or more
`kind: "bridge"` track samples inside its footprint is now drawn flat up to the deck's underside instead of its own
roof. 45 buildings in the frame changed (the 41 Im Viadukt arches, the Markthalle, `368281518`, `1135810782`,
`1143803509`, `107044916`); none dropped.

Checked with a headless shot (`?webgl=1`, SwiftShader; `__poc.setPose({x: -1334, z: -1741, th: 1.9})`,
`__poc.waitTiles()`, then `__poc.lookFrom(...)` toward the row): the arch row now reads as glazed shopfronts under one
flat grey slab, the slab running unbroken over the top of the frame where the rails cross — no gable roof, no rails
cutting through a ridge. No trees are visible on the roofs in the shot.

**Trees probe:** a proximity scan of tiles 5_1, 5_2, 5_3, 6_1, 6_2, 7_1, 7_2, 7_3 found no forests, and no park tree
*inside* a deck building's footprint. Four trees (in tile 5_1) do sit within 14 m of a wall: a tree at
(-1410.6, -1670.6) is 11.5 m from `374528974` and 13.2 m from `374528977`; a tree at (-1416.5, -1669.8) is
13.5 m / 13.4 m from the same two; a tree at (-1397.6, -1678.5) is 12.6 m from `374528987` and 12.5 m from
`374529003`. A second headless shot looking at that stretch of the row (`__poc.setPose({x: -1395, z: -1700, th: 1.9})`,
`lookFrom` toward x -1403 / z -1656) confirms these are ordinary street trees standing on the pavement in front of
the shopfronts, rooted well below the flat roofline — their crowns reach up alongside the facade in the shot, not
on top of it. Nothing in either shot or the proximity scan shows a tree actually on a roof.
