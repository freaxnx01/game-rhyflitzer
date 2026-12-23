# Streams drawn as curves (#2415)

Enriched unattended (`/enrich --quick --headless`): the choices below are the agent's, not the maintainer's.

## Problem

The stream beside the Lampet hairpin (stream 27 of `data/world_hochrhein.json`, 3 m wide) looks like a polygon with hard
corners. Maintainer: "der Bach sieht etwas unnatürlich eckig aus" (`docs/ai-notes/2026-12-21-coupe-drift-scout.webp`, row 3).

## Cause (measured)

`streams()` in `pipeline/world_water.py` writes OSM's points as they are, and `streamGeo` in `game.js` draws a mitred ribbon
straight through them. `ribbonFrame`'s 4 m resample only adds points on the straight pieces. Nothing rounds a corner.
All streams are affected, not just this one:

| World | Streams | Corners > 10° | > 20° | > 45° |
|---|---|---|---|---|
| Hochrhein | 262 | 1238 | 665 | 99 |
| Ehrendingen | 63 | 520 | 318 | 85 |

The hairpin stream's sharpest corner is 38°.

## Goal

Every stream reads as a smooth curve in the world and on the map, still along its real course.

Non-goals: road edges (also angular in the same shot), the Zürich PoC's own stream mesh, stream heights (#1483, #1484, #1416),
joining separate OSM ways at their shared ends.

## Approaches

1. **Round the line in `layoutFromWorld` (chosen).** One pure function in `world.js`. The ribbon, the water queries, the map and
   the ground bake all read `L.streams`, so they stay in step, and generated worlds get it too. Only the ground bake goes stale.
2. Round in the pipeline. Changes the world file's hash, so every bake goes stale, and hosted worlds stay angular until rebuilt.
3. Round only in `streamGeo`. The map would show the old line, and the bake needs the same code a second time.

## Design

`roundedLine(pts, hw)` replaces each corner with a quadratic curve:

- The curve starts and ends the same distance `t` either side of the corner: at most half of each neighbouring segment, and at
  most what moves the line `STREAM_ROUND` = 1 m off the corner.
- It is sampled about every 7.5° of turn, rounded to 1 mm; points closer than 0.25 m are dropped.
- Both ends of the line stay exact. Corners under 3.75° are left alone.
- A corner whose curve would be tighter than the stream's half width stays a corner: the inner edge would fold over itself.

**Why 1 m:** the pipeline cuts fields 1.0 m (`STREAM_GAP`) beyond the ribbon. Within that the curve never reaches a field.
At 1.5 m overlaps begin (up to 3.74 m² in one stream).

Measured with this function on both worlds:

- Hairpin: sharpest corner 38° → 5.7°.
- Corners > 20°: Hochrhein 665 → 5 (streams 131 three times, 227, 237); Ehrendingen 318 → 3 (0, 50, 59).
- Largest shift 1.11 m. Folded ribbon edges unchanged (3 and 0).
- Hochrhein: road overlap unchanged (0.09 m² at most), field overlap 0.01 m² at most.

The light ground bake holds each stream's edge heights, so it is baked again. `GROUND_BAKE_VERSION` goes to 2: the bake's key
covers the world and terrain files only, so a cached old file would otherwise still be accepted, and a stream whose point count
happens to match would get wrong heights.

## Testing

Node tests cover the function, both committed worlds and the bake drift. The world fingerprint changes on purpose and must be
recorded again on a GPU browser, which the pipeline does not have. The test selection would not run the fingerprint tests for
this change, so the PR also updates their docstrings: that selects them, and the PR stays red until the baselines are recorded.
Without that it would merge green and turn the nightly run red.
