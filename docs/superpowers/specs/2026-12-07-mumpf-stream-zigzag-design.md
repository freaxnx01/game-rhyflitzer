# Mumpf: Fischingerbach climbs the rail embankment under the bridges (#1416)

Status: cause pinned, fix designed (second enrichment, 2026-12-07). The first run stopped with `needs-human` because no
screenshot was available; the maintainer's screenshot (issue comment, 2026-12-07) now shows the artefact.

## What the tester sees

Car at x −3382 / z 712, heading 147°, under the A3 deck by the Ankengasse: the blue Fischingerbach ribbon climbs steeply
up a grassy embankment slope next to the bridge pier, like water running uphill, and bends where it meets the slope (the
"zigzag"). The plan-view data is smooth (first run: OSM vertices equal `streams[43]`/`streams[9]` to 0.1 m, worst turn
±44°, `pipeline/world_water.py` does no smoothing).

## Cause (measured)

The slope is not the A3's. Two **TLM rail decks** cross the stream 25–30 m south of the A3 deck: `railBridges[2]` and
`railBridges[3]` in `data/world_hochrhein.json` (x −3412 … −3345, z 733–741, rail top 26.3 m). The A3 decks
(`roads[1089]`/`[1090]`, z 696–715, 17.7–18.0 m) get no fill.

1. `#1202` gives every TLM rail deck its embankment back, because the bare-earth DTM drops under a bridge:
   `embankAt` (`world.js:262-274`) puts the ground `EMBANK.lip` (0.3 m) under the deck surface along the whole span,
   falling `EMBANK.fall` (0.67 m/m) sideways. `embankFill` (`game.js:657-675`) applies it inside `deckBox ± 20 m`, and
   `patchGround` (`game.js:789`) blends it into the 1 m fine patches round the rail deck ends (`railEndCentres`,
   `TLM_FINE` inner 16 / outer 28 m). `embankFill` keeps the fill off **roads** (it returns `-Infinity` on a road and
   caps the fill at `ground + off · EMBANK.fall` beside one) but knows nothing about **streams**.
2. The stream ribbon is draped on that ground: `game.js:2376` → `ribbonGeo(st.pts, st.w / 2, 0.02, 6, true)`
   (`game.js:1242-1260`) samples `terrainH` and `ribbonLift` (`game.js:1256`) lifts each quad to the worst ground under it.
   The pipeline drops only `tunnel=yes` ways (the 16 m culvert at z 688–675), so nothing cuts the ribbon at the rail
   decks either.

Numbers along the Fischingerbach centre line (node over `data/world_hochrhein.json` + `data/terrain_hochrhein.mmh`,
`embankAt` and `fineWeight` from `world.js`, DTM as the fine ground):

| z | DTM | modelled ground now (L / C / R, 3 m width) | first run's in-game probe |
|---|---|---|---|
| 752 | 7.4 | 9.4 / 10.8 / 12.5 | |
| 744 | 7.8 | 16.4 / 18.8 / 20.9 | 19.1 centre, 5.3 m across |
| 740 | 8.1 | 18.8 / 21.7 / 24.0 | |
| 738 | 8.1 | ≈ 21.6 | 22 |
| 728 | 6.9 | 11.1 / 14.0 / 17.2 | |
| 720 | 6.7 | 7.1 / 6.8 / 7.3 | 9.4 |

The model reproduces the in-game numbers under the decks (at z 720 the game draws the 16 m mesh, 9.2 m, where the model
uses the DTM), so the hump is the #1202 rail fill: up to **13.9 m** over the DTM over 52 m of
stream, 5 m higher on the east edge than on the west (the Ankengasse's walled arm on the west side lifts the road cap).

## Other streams

Same probe over all 262 streams × all 29 TLM rail decks (rise > 0.5 m under the ribbon):

- **Fischingerbach** (`streams[43]`, Mumpf, `railBridges[2]`/`[3]`): 52 m, up to 13.9 m.
- **Sissle** (`streams[55]`, w 12, Sisseln at x 1688 / z 601, `railBridges[16]`): 28 m, up to 7.7 m (DTM 13.1, ground
  now 20.8).

No other stream in the Hochrhein world, and none in Ehrendingen (no rail bridges).

## Design

Treat a stream like a road in `embankFill`: the rail fill never buries a stream bed.

- New pure helper in `world.js`: `streamBankCap(d, hw, ground)` → `-Infinity` within `hw + EMBANK.bed` of the stream's
  centre line (no fill: the bed keeps the ground it had), else `ground + (d − hw − EMBANK.bed) · EMBANK.fall`.
  `EMBANK` gains `bed: 1`.
- `game.js`: a `STREAM_LINES` grid of the raw `L.streams` segments (padded `hw + STREAM_BANK_REACH`, 32 m), built
  before `fillBridgeHeights()` runs (`game.js:869`); `embankFill` takes the minimum of its fill and every nearby stream
  segment's `streamBankCap`, and returns `-Infinity` in a bed.
- The ribbon code is unchanged: draped on the restored ground it lies in a V-shaped channel through the embankment.

Expected after the fix (same model): Fischingerbach centre on the bare ground from z 760 to 704 (DTM 6.4–8.1 m, the
16 m mesh up to 9.7 m), across-width spread ≤ 0.6 m;
the embankment stays beside it (8 m east of the centre at z 740: 15.1 m). Sissle centre at z 604: 13.1 m.

## Acceptance criteria

- At the Fischingerbach centre line z 744, 740, 736, 732 the drawn terrain (`__mm.probe(x, z).terrain`) is ≤ 10.5 m
  (now 19–22 m), and across the 3 m width (±1.5 m in x) it varies by ≤ 1.5 m (now up to 5.3 m).
- 8 m east of the centre at z 740 the terrain is still ≥ 3 m above the centre (the rail embankment is kept beside the
  channel).
- The Sissle centre at (1688, 602) is ≤ 14.6 m (DTM 13.1; now ≈ 20.8).
- `tests/test_tlm_heights.py` stays green, `test_rail_deck_ends_meet_the_ground` included (no deck end loses its fill).
- Node unit tests cover `streamBankCap` (bed → no fill, beyond the bed → rises at `EMBANK.fall`).

## Assumptions

- **A1** [confirmed] What the tester sees. Maintainer, 2026-12-07: "at x −3382, z 712, heading 147°, the blue stream
  ribbon climbs steeply up the grassy A3 embankment slope next to the bridge pier, draped over the terrain like water
  running uphill. The plan-view data is smooth. So the cause to fix is how the stream ribbon is draped over the
  embankment near the culvert (former A2), not the plan-view geometry."
- **A2** [high] The slope is the #1202 TLM rail fill (`embankFill`, `game.js:657-675`), not an A3 embankment.
  Rejected: a road fit (#1152) or the A3 deck. The model of `embankAt` + `fineWeight` reproduces the first run's
  in-game probe (22 m at z 738, 19.1 m at z 744, 5.3 m across); the A3 decks are not in `EMBANK_DECKS`
  (`game.js:656` takes only `RAIL_DECKS` with TLM heights); the DTM under the stream is 6.4–8.1 m.
- **A3** [med] The "A3 embankment" in the screenshot is the rail fill 25–30 m behind the A3 deck. Rejected: a second,
  unmeasured slope. Heading 147° from (−3382, 712), read as a compass bearing with north at −z (the Rhine lies at
  lower z), looks towards +x/+z, at the fill (x −3364, z 733–744); the camera convention was not checked in a render.
- **A4** [high] Fix in the ground, not in the ribbon: carve the bed out of the fill. Rejected: hiding or cutting the
  ribbon over the fill (the grass hump would still dam the valley under the bridge and the ribbon would end mid-slope);
  rejected: a flat ribbon at bed height (it would run inside the hump). Mirrors how `embankFill` already treats roads.
- **A5** [high] Bed half-width `hw + 1 m` and bank slope `EMBANK.fall` (0.67), the same fall the fill uses beside
  roads. A probe of every TLM rail deck end (0, 3, 6 m past it) against every stream finds no end whose fill the cap
  would lower by more than 0.3 m (the DTM there already holds the real abutment), so deck ends keep meeting the ground.
- **A6** [med] The floating culvert mouth (ribbon 0.7–1.07 m over the terrain at z 694–690, first run) is not part of
  this fix: the screenshot shows the climb, not the end. Rejected: grounding or cutting the last quad before a culvert.
- **A7** [high] Tests: node unit tests in `tests/tlm.test.mjs` (where `embankAt` is tested); browser assertions inside
  the existing single page load of `tests/test_tlm_heights.py`, not a new full-world load.

## Consequences

- The Sissle at Sisseln (`railBridges[16]`) also loses a 7.7 m hump under its rail bridge.
- Under both rail bridges a car can now drive down the channel under the deck (bed 18 m under the Mumpf deck, ~8 m
  under the Sisseln deck); nothing collides with a rail deck from below, as before at a road under a rail deck.
- `embankFill` does one more grid query per fine-patch vertex inside a rail deck box; only cells round TLM rail deck
  ends are affected, so load time changes by a few ms at most.
- The culvert mouth at z 688 still floats up to 1 m (A6).
