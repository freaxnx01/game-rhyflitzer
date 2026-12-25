# Zürich PoC: the road bed stops tilting level streets (#2658)

**Status: planned (2026-12-25).** Plan: `docs/superpowers/plans/2026-12-25-zuerich-level-street-bed.md`. Measured in node on the
committed frame (`main` at ccef129c).

## Intent

The patrol reports four scattered streets as hanging across (`roadCrossfall`, 0.11 to 0.18 m per m). The issue asks: a real slope,
a threshold that is too strict, or a defect? **A defect.** The threshold stays at 0.1.

## Cause

Crossfall at the finding, on the ground without the road bed and with the committed one:

| Way | without bed | with bed | cause |
|---|---|---|---|
| 136617340 | 0.035 | 0.119 | the fade of 1207403885, 36 to 42 m away, seat 3 m higher |
| 332455394 | 0.036 | 0.179 | the fade of 286482130, 23 to 28 m away, seat 4 m higher |
| 332455384 | 0.107 | 0.177 | the fade of 25098271, 41 to 44 m away, seat 4 m higher |
| 1363595322 | 0.107 | 0.107 | not treated: `ROAD_BED.hot` is 0.12, the patrol reports from 0.1 |

1. **A level street has no say.** `roadBedPoints` gives claims only to stretches that bank by more than `hot`. A street that lies
   level claims nothing, so a banked neighbour's fade (up to `reach` = 45 m) pulls the ground under it and tilts it.
2. **A gap between two thresholds.** Banks between 0.1 and 0.12 are reported by the patrol and never treated by the bed.

## Fix

In `js/zuerich-road-bed.js`, for the whole frame and with no coordinate or id:

- **A level street keeps its ground against a distant neighbour.** On an untreated stretch's strip (half width + `hold`) the bedded
  height goes back towards the raw ground. The share is the product of two ramps: 1 on the strip down to 0 at `levelFade` (8 m)
  past it, and 0 at the edge of the nearest treated road's hold up to 1 at `levelApart` (12 m) past that.
- **`hot` is the patrol's threshold**, 0.1.
- Re-bake `data/road-bed.json`.

Right beside a banked street the slope between the two stays. That is what `levelApart` is for.

## Approaches

| Approach | Result | Verdict |
|---|---|---|
| Level streets give way with distance (above) | four streets quiet, all #1877 tests pass | **chosen** |
| The nearest strip always wins outright | fewest findings (213), but cell 6,-17 of #1877 sinks 1.37 m: a cliff where a street runs beside a 3 m higher terrace | rejected |
| Bake twice, the second pass on the first's ground | four quiet, 16 newly tilted streets in the test area, steeper banks | rejected |
| Only lower `hot` | four quiet, but level streets still tilt: 37 newly tilted in the test area (40 today) | rejected, hides the cause |
| Raise the patrol's threshold | hides streets the bed itself tilts | rejected |

`levelApart` 10 sinks cell 6,-17 by 0.28 m; 16 leaves 332455391 at 0.14. `hot` 0.09 tilts the level way 1061377200 (0.13).

## Expected numbers, whole frame

| | no bed | today | with the fix |
|---|---|---|---|
| `roadCrossfall`, streets without a cutting | 1672 | 622 | 334 |
| `roadCrossfall`, streets with a cutting | 393 | 358 | 354 |
| sinking samples (every 2 m along each street) | 4652 | 1601 | 1335 |
| grid points in the bake | – | 542,296 | 585,423 |

Taken before #2656 landed; its deck rule changes the same bake, so small differences are expected.

## Non-goals

- The Niederdorf lanes (#2657). Five of its seven `roadCrossfall` ways go quiet with this rule; 50290646 and 64442901 do not. Its
  `sinking` and `terrainOverRoad` findings were not measured.
- Decks and their ends (#2656), streets with a cutting, the remaining 334 findings, `checkRoadCrossfall` itself.

## Risks

- **Order:** #2656 (PR#2666) edits the same function and the same baked file. This change goes after it.
- Banks beside level streets get steeper in places, because less ground is pulled. Sinking falls overall; single spots may rise.
