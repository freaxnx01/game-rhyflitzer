# Zürich patrol: uneven roads (#2746)

Two patrol kinds measure the drawn road ribbons the way the ground grid measures a road edge (#2735), so the two #2726 spots
(Central and the Wasserwerkstrasse junction, a ribbon drawn on the coarse grid past its tile edge) are found by the nightly
patrol and by `X`, and a future spot of that sort is too.

- **`roadEdge`, Strassenrand passt nicht zum Boden**: the drawn ribbon's edge stands more than `THRESHOLDS.roadEdge` over the
  ground beside it.
- **`roadBump`, Buckel in der Fahrbahn**: the drawn centre line bumps more than `THRESHOLDS.roadBump` against the chord 6 m
  before and after it, or a ribbon is drawn more than `THRESHOLDS.roadOverlap` over another ribbon at the same point.

## What is measured

The roads stage keeps the heights it wrote (`tile.ribbon`: positions, indices, a vertex range per road). The check builds a
field of the drawn triangles of the tile and its loaded neighbours (within 16 m of the tile box) and reads that, not the ideal
heights: the wedge exists only in tiles built before their neighbour loaded. The grid itself (debug window) is not used.

- Edge: `edgeGaps` of `groundgap.js` on the ribbon, 0.5 m step like the grid. The value is the smaller of the gap and the lift
  off the ground under the edge point. A ribbon that follows its ground along a bank has a gap but no lift. Only a ribbon over
  its ground counts (a ribbon under the ground beside it is a trench or an underpass, see below).
- Bump: centre line every 2 m against the chord; overlap: all corners and the centroid of every triangle against the other roads'
  ribbons.
- Left out: bridges and areas, ways that are not drivable, and every point under a deck, in a cutting or on a tunnel floor
  (`edgeViewOf(view).excused`).
- One finding per place: samples within 8 m merge (the worst stays); a spot within 10 m of a finding of `road`,
  `terrainOverRoad`, `roadCrossfall`, `bridgeStep`, `tunnelRoad`, `cuttingEnd`, `wallEndJump`, `wallMissing` or of its own kind
  is not reported again.

## Measurement (frame: 345 tiles, 14171 road parts, all tiles loaded, ribbons as of PR#2745)

Places (merged samples) over a limit. "All" counts everything, "free" leaves out places under a deck, in a cutting or on a
tunnel floor.

| Limit (m) | Edge gap as the grid reads it (all, both signs) | Edge, ribbon over its ground only (all / free) | Bump line (all / free) | Ribbon over ribbon (all) |
|---|---|---|---|---|
| 0.3 | 965 | | 1121 | 21 |
| 0.5 | 509 | 141 / 33 | 421 / 334 | 12 |
| 0.75 | 321 | 90 / 17 | 186 / 131 | |
| 1.0 | 250 | 57 / 8 | 118 / 81 | 6 |
| 1.5 | 179 | 37 / 2 | 52 / 33 | |
| 2.0 | 73 | 28 / 1 | 30 / 21 | |

The grid's red limit (0.3 m) gives 965 places: a city of banks, walls, cuttings and slopes. Not one of 36 pictures of them was
a mesh defect.

## Pictures (GPU browser, contact sheets, the car 9 m before the spot, facing it)

| Set | Pictures | Real defect | False alarm | What the false alarms are |
|---|---|---|---|---|
| Edge gap 0.3-0.5 / 0.5-1 / over 1 m (grid reading) | 36 | 0 | 36 | normal streets beside banks, retaining walls, cuttings, bridge ramps, tunnel mouths |
| Edge, smaller of gap and lift, 0.5 m and up | 24 | about 1 (Alfred-Escher-Strasse, 1.98 m) | about 23 | trenches, underpasses and streets between walls; the unsigned measure found them as often as banks, so only a ribbon over its ground is kept |
| Bump 0.2-0.3 / 0.3-0.5 / over 0.5 m | 36 | 0 | 36 | street profile changes on real slopes; the 0.5 m crest at Central is the only known defect in that range |
| Bump over 1 m (no deck) | 24 | about 3 (Bullingerstrasse 1.9 m, two mounds at the Chapfstrasse 1.0 m) | about 21 | underpass and ramp profiles, stairs, interchange cuttings |
| Ribbon over ribbon over 0.2 m | 24 | 0 sure | 24 | stacked carriageways of the north interchange, in cuttings and tunnels, frame-edge motorway |

So the false-alarm rate in the pictures is 85 to 100 percent at every limit that the known spots do not force. The limits are
therefore set as high as the two known spots allow:

- `roadEdge` 1.0 m: Central 1.68 m and the Wasserwerkstrasse 2.34 m are found (fixtures); frame-wide 57 places, 8 outside
  decks, cuttings and tunnel floors, 4 kept after the duplicate rule.
- `roadOverlap` 1.0 m: Central 1.70 m, the Wasserwerkstrasse 2.36 m; frame-wide 6 places, one outside cuttings, floors and decks.
- `roadBump` 2.0 m on the centre line: 21 places frame-wide, about 17 kept. The known Weinbergstrasse crest (0.51 m) lies far
  below that, but the two ribbons of the same spot are found by the overlap measure, so the spot is reported once.

The trade-off: defects under 1 m (edge, overlap) or 2 m (bump) are missed. At 0.5 m the nightly list would hold 33 edge and
334 bump places for about three real ones.

## Known spots as unit fixtures

`tests/fixtures/poc-zuerich/uneven/{central,wasser}-{before,after}.json` hold the drawn ribbons (within 45 m of the spot), the
centre lines, a 1 m ground grid and an on-road mask, cut from the code of f8fef033 (before PR#2738) and of 699c00da (after).
Before, both kinds find both spots; after, nothing is found.

## Cost

Edge about 27 ms per road on average (worst 236 ms), bump and overlap about 0.1 ms per road, the field of a tile 50 to 185 ms,
once per tile. A patrol of radius 460 m (nine tiles, 5112 road entries) costs 15.6 s more in total, in steps of one road: well
inside the 25 min per game of the nightly run.

## Planned kinds of the README

- `ribbonAtTileEdge` is covered by `roadEdge` and the overlap measure of `roadBump` (they find the wedge from the drawn
  heights, which the planned kind would have compared with the neighbour's grid) and is removed.
- `floorPastCutting` stays proposed: it names a cause in the data (the graded ground against the bed-less ground); the new
  kinds see its effect on a ribbon only above their limits.
- `groundThroughRibbon` stays proposed: it is the ground over the ribbon inside its triangles, which none of the new measures sees.
