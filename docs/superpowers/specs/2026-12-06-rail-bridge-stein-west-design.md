# Rail bridge west of Stein-Säckingen station: track spike and broken road underpass (#1420) — design

## Intent

Playtest 2026-12-06: west of the station the tracks rise into a pointed ridge ("tent roof") instead of running flat onto
the twin rail bridges over the Hauptstrasse, and from the road side the underpass looks broken (embankment and pieces
of track at the road). The track must run flat onto both decks, and the ground around them must have no cliff.

## Reproduction (2026-12-06, headless Chromium/swiftshader, Hochrhein world + measured terrain, `__mm.rayHits` / `terrainAt` / `tlmDecks`)

Twin TLM rail decks (`railBridges` 10 and 11, layer 1): south deck (-198.0, 1090.1) → (-230.1, 1086.6), surface
h0 34.05 / h1 33.71; north deck (-195.4, 1094.2) → (-227.0, 1090.7), h0 33.98 / h1 33.58. Approach rails: east
`rail[109]` (south) and `rail[110]` (north), west `rail[16]` (south) and `rail[20]` (north). Hauptstrasse (w653943243)
passes under at 27.91 / 27.92 m (TLM 27.91 / 27.92), clearance 4.73 / 4.69 m: **the road and decks themselves are right.**

**1. The spike is the approach rail ribbon, lifted up to 4.5 m above the deck.** Drawn rail height (`rayHits().rail`)
on the track centre lines vs the deck surface:

| spot | deck / terrain | drawn rail | over the deck |
|---|---|---|---|
| south track, x -194.7 (3.3 m east of the deck end) | 34.05 | **36.74** | +2.7 m |
| between the tracks, x -194.8 | 34.05 | **38.07** | +4.0 m |
| rail[109] ribbon vertex (-194.5, 1090.7), right edge | 34.05 | **38.59** | +4.5 m |
| south track, x -232.1 (2 m west of the deck end) | 33.71 | **37.08** | +3.4 m |
| between the tracks, x -232.5 | 33.70 | **37.06** | +3.4 m |

Cause: the approach rails are drawn with `ribbonGeo(pts, 2.5, 0.03, 4, true, max(terrainH, roadSurfH))`
(`game.js:2653`): a **5 m wide** strip whose two edges each sample the ground, then `ribbonLift` (`world.js:1454`, #290)
raises both ends of a 4 m quad by the most the ground rises over it. At the deck ends the ground under the strip has a
cliff (east) or the embankment's side slope into the road corridor (west), so one edge sits 4–5 m lower than the other
(rail[109] first vertex: left 32.54 / right 37.54; rail[16] last vertex: 32.83 / 37.08) and the lift pushes the whole
quad up into a ridge.

**2. East of the decks the ground has a 3.4–5 m cliff.** Between the tracks, z ≈ 1093:

| x | -178 | -184 | -188 | -191 | -192 | **-193** | -196 |
|---|---|---|---|---|---|---|---|
| `terrainH` | 33.88 | 31.90 | 30.07 | **29.07** | 30.65 | **34.05** | 34.05 |
| `patchGround` (fine ground + TLM embankment) | 33.91 | 33.54 | 33.13 | 33.98 | 33.98 | 34.05 | 34.05 |
| `fitCutRoads` (Hauptstrasse road fit) | 0 | -1.63 | -3.04 | -4.91 | **-5.37** | **0** | 0 |

Every point is a 1 m patch (`CUT_CELLS`, fine cell of the rail end, #1202). In the cells re-drawn by `buildCuts`'
`fillCell` (`game.js:1011-1012`), `fitCutRoads` (#1265, the Hauptstrasse is a cut-fit road) lowers the patch ground
toward the road profile by up to 5.37 m **through the TLM rail embankment** (`patchGround` 33.98 → 29.07). The fit
ends abruptly between x -192 and -193, where the embankment stands at full height: a cliff of 3.4 m in 1 m, right
under the track, 3–6 m east of the deck ends. The ground east of the station side (x > -180) is fine.

**3. The road-side view** (game -277 / 1028, ~60 m SW): the same two defects seen from the road — the lifted west
rail ribbons over the embankment's side slope down to the Hauptstrasse corridor (ground at the south edge of rail[16]
≈ 29.3 m against 33.7 m on the track), and the east cliff with the lifted east ribbons behind the deck. The road
surface, trough walls and decks measure correct (table above).

Ruled out: TLM heights (decks within 0.1 m of the samples, road on 27.91/27.92), the deck boxes and deck rail ribbons
(flat at the deck surface, `game.js:2544-2551`), the train (`railY` follows ground, not the ribbon).

## Design

1. **The road fit never lowers the TLM rail embankment.** In `fillCell` (`game.js:1011-1012`), where `fitCutRoads`
   moves a point, the fitted height is floored at the embankment level of that point: a new pure split of
   `patchGround` returns the embankment's raise; where it is > 0 the fitted value is `max(fitted, g)` (still capped by
   the cut floor, pad and `underLiftedDeck`). Where the embankment does not reach (it is `-Infinity` inside a road's
   corridor, `embankFill`, `game.js:660-672`) nothing changes, so the Hauptstrasse trough and its walls stay as they are.
2. **The approach rail is tied into the deck.** The approach rails' height function becomes
   `max(terrainH, roadSurfH, railTieIn(x, z))`, where `railTieIn` (pure, `world.js`) projects the point onto the
   nearest TLM rail deck end's axis (both ribbon edges get the centre-line value, so the strip cannot tilt): the deck
   end surface for `EMBANK.run` (6 m) past the end, then falling at `EMBANK.fall`, `-Infinity` beyond 2 × the ribbon
   half width laterally or past the fall reaching the ground. Because `hAt` contains it, `ribbonLift` sees no rise
   across the strip and the drawn rail meets the deck rail at the joint.
3. No change to ribbon width, deck heights, TLM data, the road cut or the train.

## Acceptance

- Along both tracks of the twin decks (±40 m past each end) the drawn rail is never more than 0.3 m above
  `max(deck surface, terrainH)` under it, and within 0.15 m of the deck surface at each deck end.
- Between x -178 and -200 (z on the track pair) `terrainH` changes by at most 1.0 m per metre.
- `railTieIn` and the embankment floor are pure and unit-tested (node).
- Hauptstrasse under the decks still 27.91 / 27.92 m, clearance ≥ 4.5 m; `test_tlm_heights.py`, `test_underpass.py`,
  `test_road_underpass.py` stay green.

## Assumptions

- **A1** [med] The road fit (`fitCutRoads`) yields to the rail embankment, not the other way round. Rejected: dropping
  the embankment near profiled roads. #1202 built the embankment to carry TLM rail ends; the road corridor is already
  excluded inside `embankFill` (`game.js:667-669`), so the fit lowering it 10–12 m from the road centre line is an
  unintended interaction of #1265 with #1202.
- **A2** [med] The approach rail gets a centre-line tie-in to the deck (`railTieIn`) rather than a narrower ribbon or
  no `ribbonLift`. Rejected: narrowing the 5 m strip (changes the look of every track) and dropping the lift (#290
  tracks would dip under folded terrain everywhere).
- **A3** [high] The road-side report is the same defect seen from the road (numbers above); no separate road fix.
- **A4** [high] The fix is generic (all TLM rail decks), not a special case for these coordinates.

## Consequences

- Other TLM rail deck ends near profiled roads may change shape slightly (embankment kept where the road fit used to
  lower it). A survey of all TLM rail deck ends was attempted but timed out (`rayHits` over every role is ~1 s per
  sample); only the twin decks here were measured.
- Approach tracks within ~10 m of a deck end sit on the tie-in where the ground is lower: a short, visible ballast
  ramp instead of a ribbon draped down a slope.
