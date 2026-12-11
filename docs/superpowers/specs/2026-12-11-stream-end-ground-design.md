# Stream ends sit on the ground (#1484)

## Problem

The pipeline cuts a stream where it would touch a road (`pipeline/world_water.py` `_cut_from_roads`), so 445 stream ends are "free": not on the map border and not on another stream. Most of them are a few metres in front of a road, culvert or tunnel mouth. There the ground is moved by the road fit (#1152). `ribbonGeo` (`game.js:1284`) drapes the stream on `terrainH` and `ribbonLift` (`world.js:1470`) lifts both ends of every quad to the highest ground anywhere under the quad. Where the road's fill or carriageway reaches under the last quad, the mouth hangs 0.3-2 m above the ground at its centre line. The issue measured 69 such ends, 8 of them over 1 m (Bruggbach 1.97 m, Sissle 1.68 m, Mumpf culvert 0.96 m).

#1483 (spec `2026-12-11-stream-bank-cap-design.md`) caps the road fit under stream beds, which fixes the ground under most of these ends. It does **not** cap the fit on a road's carriageway (`r.w / 2 + 0.5` m), and a 12 m Sissle ending 8 m from the Gartenstrasse axis reaches onto it. So the end itself needs its own rule.

## Intent

A stream's free end lies on the ground at its centre line: it runs into the bank or the culvert mouth instead of hanging in the air. Where a fill rises over the edge of the last metres, the fill may cover that edge, which reads as the bank swallowing the stream.

## Decision

In the last `STREAM_END.reach` (8 m, two 4 m resample quads) before a free end, every edge height of the stream ribbon, after `ribbonLift`, is clamped to within `STREAM_END.band` (0.25 m) of the centre-line height at that vertex (`hAt(pts[i], dist[i])` = `terrainH + 0.02`). The clamp fades out linearly over the next `STREAM_END.fade` (4 m) so there is no step in the ribbon.

- `world.js`:
  - `STREAM_END = { reach: 8, fade: 4, band: 0.25, join: 1 }`.
  - Pure `freeStreamEnds(streams, join = STREAM_END.join)` → one `{ start, end }` pair of booleans per stream. An end is not free when another stream's polyline passes within `join` m of it. Uses `makeGrid` / `gridAddSegment` / `gridQuery`.
  - Pure `clampStreamEnds(hl, hr, hc, dist, ends, end = STREAM_END)` → `{ hl, hr }`, new arrays, the inputs unchanged. Weight 1 within `reach` of a free end, linear to 0 over `fade`, 0 beyond. A clamped edge height is `hc + clamp(h - hc, -band, band)`, blended with `h` by the weight.
- `game.js`:
  - `ribbonGeo` gets a last optional parameter `ends = null` (`{ start, end }`). When set, after the lift it computes `hc` per vertex and applies `clampStreamEnds` before building `pos` and `userData.surf`.
  - The stream loop (`game.js:2639`) computes `freeStreamEnds(L.streams)` once and passes each stream its pair. No other ribbon passes `ends`.
- Tests: node unit tests in `tests/world.test.mjs`; browser probes in the existing module fixture `page` of `tests/test_road_scan.py`, through a debug hook `__mm.streamEnds()` that lists every free end with its centre-line ribbon height (`surfTriAt` on the stream's `userData.surf`) and `terrainH` there.

## Approaches

1. **Clamp the ribbon around its free ends (chosen).** Works on whatever the ground is, with or without #1483, and keeps the end where the pipeline cut it. Cost: in the last 8 m the ground may poke through a ribbon edge where a fill rises across it. That is the look of a culvert mouth in a bank.
2. Rely on #1483 alone. Rejected: the carriageway is exempt from its cap, and the 12 m Sissle and the streams 3-4 m from a road (Rothausgraben, Niedermatt) end over it.
3. Cut the last quad off, or shorten the stream until its end is on bare ground. Rejected: the end moves away from the road, so a gap opens in front of the culvert. #1416 A6 already turned down cutting for the rail case.
4. Exempt the last quad from `ribbonLift` only. Rejected: the second quad still lifts the second-to-last vertex, and on a 12 m stream the edges stay on the fill, so the centre still floats.

## Goals

- At every free stream end the ribbon's centre line is within 0.3 m of `__mm.probe(x, z).terrain`, the 30 listed ends and the Mumpf culvert (x -3378 / z 688) included.
- The end stays where the pipeline cut it. No stream crosses a road.
- No visible step where the clamp ends: the weight fades over 4 m.

## Non-goals

- The ground itself (the road fit under the stream): #1483.
- The stream's course away from its ends, junctions, and the map border.
- The pipeline, `data/`, other ribbons (roads, markings, rail).

## Anti-goals

- The stream must not sink under the bare ground at its end: the clamp works both ways (`-band`).
- No joined end may be clamped: a confluence keeps its ribbon flush with the stream it joins.

## Left to the builder

- The exact `join` tolerance if 1 m misses joins in the data (log how many ends `freeStreamEnds` marks free; the issue counts 445 of 524 with the border ends; border ends may stay free, the clamp is harmless there).
- Which probe point counts as "the end": the last resampled vertex's centre. If the probe lands on a triangle fold, take the worst of the end vertex and 0.5 m inward.
