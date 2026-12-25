# Zürich road bed leaves the ground under bridge decks alone (#2656)

## Problem

Issue #2656 lists 25 patrol findings around (-150…-40, -275…-120). The cluster at (-120…-90, -260…-230) is not a Limmat
bridge. It is the **Urania garage helix**: the two one-way `service` ramps 24978196 (down) and 1098508347 (up), OSM
`bridge=yes layer=1`, between Oetenbachgasse and Schipfe. They have no swissTLM3D profile, so each deck runs linearly
between its two end heights. The tiler baked those heights from the ground as it was then.

## Root cause (reproduced on main 4a6c348f, node, the page's own tiled world)

`roadBedPoints` (`js/zuerich-road-bed.js`, baked into `data/road-bed.json` by PR#2641/#1877) moves grid points under
and at the ends of **baked bridge decks**. The bed skips a bridge *road's* own seat, but the strips and fades of the
neighbouring ground roads still claim the grid points under a deck's footprint and at its ends. The deck heights and
the piers were baked against the ungraded ground, so:

| Measured (helix) | without road bed | with committed road bed |
|---|---|---|
| ground at deck end 1098508347:0 (-114.2, -253.1), deck 17.27 | 17.02 (step -0.25) | 18.00 (**bridgeStep -0.73**) |
| ground at deck end 24978196:1 (-117.3, -256.8), deck 17.13 | 17.13 (step 0.00) | 18.03 (**bridgeStep -0.90**) |
| pier columns under 24978196 (t 13.6 / 27.1) | 2.98 m tall | 1.27 m: shorter than their 1.4 m side, so the check flags **pierTilt 1.40** |
| ground under 1098508347 at t 24 (-100.1, -241.6) | 17.06 | 20.12 (+3.1 m, 1.2 m under the deck) |
| ground under 1098508347 at t 36 (-109.5, -235.1), deck 23.31 | 22.47 | 24.07: **0.8 m over the deck surface** |

Across the whole frame, the same rule:

- `bridgeStep` findings (all road-deck ends, `bridgeEnds` + `checkBridgeEnd`): **19 without the bed, 82 with it**.
- Under the road decks (every 2 m along 12,093 samples), the bed raises the ground by more than 0.3 m at 1,088
  samples on 90 decks, by up to 6.8 m (29995774, 38093976, 24978194 …). At 148 samples it lifts the ground into the
  1.6 m under the deck surface where the raw ground was clear.

GPU browser shots (WebGL path, noon) show the effect: stub piers under the helix slabs, and the ramp foot running into
the raised ground.

### Findings this explains

- `bridgeStep` 1098508347:0 and 24978196:1.
- `pierTilt` pier:-95,-248 and pier:-96,-248.
- Very likely the car findings on the helix, where the ground pokes through or up to the deck and the car drops onto
  it: `fall` -4,-10 (1.71 m at -99.7, -246.8) and `sinking` -4,-10 / -5,-10 / -5,-11. The plan's verification
  re-runs the patrol to confirm.

### Findings with other causes (follow-ups, not this issue)

- `wallEndJump` -97.6,-229.2: Oetenbachgasse cutting 25614745:1:0 ends dead at the helix top. It jumps 2.8 m per m
  with or without the bed.
- `terrainOverRoad` 4.81 at (-84.5, -241.8): already fixed on main by PR#2654 (now 0.54).
- Oetenbachgasse `terrainOverRoad` (-79.9, -255.9) 1.55 m and `roadCrossfall` 25614745: the known residual of PR#2654.
  Cutting roads get no road bed along their whole length.
- Lindenhof/Altstadt pedestrian lanes: `roadCrossfall` 24978193, 288152481, 544684289, 58658657, 332455395 and
  `terrainOverRoad` 0.56 to 0.69 m at (-145.3, -193.4), (-53.6, -164.4), (-67.4, -131.9). These are steep lanes
  the bed only partly levels.
- `roadCrossfall` 1098508350 / 1098508352 (the ground service roads at the helix): check them again after this fix.
  They may go away when the end zone stays put.
- `sinking` -4,-11 / -4,-12 (Uraniastrasse, -84…-74, -276…-282): no deck nearby, a separate cause.
- Generic, small: `PIER.minDepth` (1.2 m, `zuerich-bridge-mesh.js`) is below `PIER_COLUMN.side` (1.4 m). A column
  1.2 to 1.4 m tall is drawn, and `checkPier` reads it as a slab. There are 4 such piers frame-wide without the bed.

## Design: the rule, not the spot

Change only the road-bed rule. Decks, tiles and piers stay as baked. No per-coordinate case.

1. **Deck shadow.** `roadBedPoints` gets a `decks` option: the baked pieces of the tiles (`tile.bridges.pieces`),
   footbridges included. For every grid point within `piece.hw + ROAD_BED.hold` of a piece's centre line,
   `eachPointNear` is run with `ys` = the arc lengths, so it hands back the point's `t`:
   - **End zone** (`t < runs[0] + ROAD_BED.hold` or `t > runs[1] - ROAD_BED.hold`, and the run-on stretches before
     and after the deck proper), plus every grid point within one cell diagonal (`lattice.step * Math.SQRT2`) of a
     piece's end point, so that all four corners of the cell `heightAt` reads there are covered: no road claims the
     point. The ground stays what the deck end was baked to.
   - **Under the deck proper:** a claimed height is capped:
     `y = min(y, max(ground, profileAlong(piece, t) - ROAD_BED.deckClear))`. The bed may lower the ground there, or
     raise it while it stays `deckClear` under the deck. It never lifts the ground into the deck, and it leaves ground
     that was already closer than that where it was.
   - Where two pieces overlap, the lowest cap wins, and any end zone wins.
   The same caps apply to the cutting-floor claims (#2654).
   No seat anchor at the joint is needed: the deck end was baked from the ungraded ground, so an end zone the bed
   does not touch already meets it. A ground road's strip starts past the zone with its own smoothed seat, as today.
2. `ROAD_BED.deckClear = 2.0` m. A column under a capped point is then `2.0 - SLAB.road (1.0) + PIER.bedSink (0.6) - 0.02`
   = 1.58 m. That is over `PIER.minDepth` (1.2) and over `PIER_COLUMN.side` (1.4), so `checkPier` stays quiet.
3. `tools/road-bed.mjs` passes `decks: tiles.flatMap((tile) => tile.bridges?.pieces ?? [])`. `data/road-bed.json`
   is re-baked. Nothing else is re-baked.

## Acceptance

- Unit (hand-made deck over a hand-made slope): a neighbour's strip or fade never moves a point in a deck's end zone.
  Under the deck proper it never raises a point above `deck - deckClear` unless the point already stood there.
  Without decks the output is unchanged.
- Frame (committed data): at every road-deck end the graded ground equals the ungraded ground (within 0.01 m). Under no
  deck proper is a grid point raised into `deckClear` of the deck surface where the ungraded ground was clear of it. The
  frame-wide `bridgeStep` count with the bed is ≤ the count without it (19 on main).
- Helix: `bridgeStep` 1098508347:0 and 24978196:1 within 0.4 m. Every helix pier passes `checkPier`.
- The existing road-bed tests stay green: the ten #1877 cells within `sinking`, no point in or beside the water, and the
  crossfall residue.

## Fingerprints

Zürich has no world-fingerprint baseline: `tests/test_world_fingerprint.py` records the Hochrhein variants only. The
gate for the Zürich ground is `roadBedJson_isTheRebuildFromTheCommittedTiles` (`tests/poc-zuerich-road-bed-data.test.mjs`),
which compares the committed bake with a fresh one. So the PR must ship the re-baked `data/road-bed.json` in the same
commit as the rule change.

## Patrol check proposal

The root cause has no check: `bridgeStep` sees only the ends. Proposed kind **Gelände unter Deck** (`groundUnderDeck`):
along every road deck proper, every 2 m, the drawn ground within 1.6 m under the deck surface, the run-on stretches left
out. Threshold: a run of 3 samples. It goes into the README's *Planned kinds* table with this issue.
