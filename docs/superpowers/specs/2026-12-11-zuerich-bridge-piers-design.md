# Zürich: no tilted slabs under the Hardbrücke, piers as closed columns (#1791)

Issue #1791: under the Hardbrücke (LV95 2681382/1248849, tile `4_2`) and further west (2680995/1248992, tile `3_2`) "piers are wide
tilted wall slabs and V-shaped panels instead of columns; stairs hang off the deck".

## Measured cause (reproduced on the GPU browser and in node on the committed tiles)

Two separate things look like "piers":

1. **The tilted slabs and V panels are not piers.** They are the concrete slabs of short footway pieces (OSM `highway=footway`,
   `bridge=yes`, 4 to 8 m long) at the Hardbrücke, e.g. `292828485` (5.7 m long, deck 22.92 to 13.31 m: a drop of 9.6 m, slope 1.69),
   `715720639` (4.4 m, 9.9 m drop, slope 2.25), `292828678`, `715720640`, `715720643`, `1245020610..23`. `finishPiece` gives such a
   piece the height of the deck it lies beside at one end (`deckBeside`) and of its bank at the other, so a 3 m wide, 0.3 m thick
   `addSlab` plane (`zuerich-bridge-mesh.js`) rises at 60 to 70 degrees: a huge tilted slab hanging off the deck, two of them side by
   side read as a V. Over all 221 tiles: 599 footbridge pieces, 33 steeper than 0.7 over some 3 m (29 `footway`, 3 `steps`, 1
   `cycleway`), 20 steeper than 1.0; 18 sit in tiles `4_2` (14, the Hardbrücke) and `4_1` (4, next to it; the second spot of the issue has no footbridge stub near it). The 68 real `steps` pieces are flat
   (median slope 0.01). Node check: the concrete buffer of these pieces has 8 triangles with a 20 to 70 degree edge each.
2. **The real piers are hollow wall slabs.** `addPiers` extrudes a box with `extrude()`, which builds four faces (top, bottom, two
   lateral sides) and no end caps, across the whole deck: 7.8 m wide by 1.6 m thick by 7 to 11.4 m high under a `hw` 4.5 m
   carriageway (measured, `4_2`: 9 piers of 9.2 to 11.4 m under piece `365613462`). Seen end-on they are planks open at both
   ends, a wall wherever the tester looks along the deck. The second spot of the issue (about 166 m from it, tile `3_1`) is the
   Duttweilerbrücke (`5880366`, `hw` 3.5, 450 m, 27 piers of 5.7 x 1.6 m): only this cause applies there.

## Design

- **Steep footway pieces get no slab.** A pure `isStairLike(piece)` in `zuerich-bridges.js`: `piece.foot` and the steepest slope of
  `piece.prof` over any 3 m window is above `STAIR_MAX_SLOPE = 0.7` (35 degrees, above the steepest real stair, below every
  measured tilted case 1.0 to 2.25 except 13 between 0.7 and 1.0 that are the same stubs). `addPiece` skips slab and railing for
  such a piece; the walkable ribbon (`zuerich-roads.js`, from `piece.prof`) stays as the stair's surface. No re-tile: the check
  runs on the baked `prof` at draw time.
- **Piers are rows of closed columns.** A pure `pierColumns(piece, t)` in `zuerich-bridges.js` gives, at station `t`, the columns
  across the deck: `count = max(2, round(width / 4.5))` with `width = 2 * (hw - PIER.inset)`, centres evenly across `width`,
  each a `COLUMN = 1.4` m square, upright, oriented to the deck direction. The mesh (`addPiers`) builds each as a closed box
  (six faces) from the slab underside down to `bed`. Stations (`pierStations`), the `minDepth` rule and `bedSink` stay as they are.

## Assumptions

- **A1** [high] The tilted slabs are the steep footway slabs. Evidence: GPU renders at (-1988, -1430) and (-1934, -1421) show
  the leaning panels next to upright pillars; the node buffer of `292828485` has the 60 degree faces; no road-deck piece has a face
  between 20 and 70 degrees (`zuerich-bridge-mesh.js:76-90` is the only place a footway gets a slab).
- **A2** [med] Drop the slab, keep the ribbon, for pieces steeper than 0.7. Rejected: clamping the profile (floats the low end over
  the ground, `zuerich-bridges.js` `finishPiece`), and drawing real stair steps (a new feature). The stair ribbon stays steep; it
  is thin.
- **A3** [med] Piers as 1.4 m columns, one per about 4.5 m of deck width. Rejected: a single round column (the Hardbrücke carries
  8 to 9 m decks) and keeping wall slabs (the tester's complaint).
- **A4** [high] Rendering only: `bridgeBufferSteps`/`addPiece` read `piece.prof`, `piece.hw`, `piece.runs` which are baked already.

## Consequences

- Concrete triangles per pier go up (3 to 4 columns of 12 triangles instead of 8); the 63 pier stations of tile `4_2` add about 2500
  triangles, inside the bridge step budget (`zuerich-step-work.js`).
- Stairs on the Hardbrücke show only their ribbon; a handrail is not drawn (footbridges' railings are skipped for them too).
