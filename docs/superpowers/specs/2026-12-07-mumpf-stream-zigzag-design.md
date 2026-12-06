# Mumpf: Fischingerbach under the A3 bridge looks like a zigzag (#1416) — findings, cause NOT pinned

Status: enrichment stopped, **needs a human** (no screenshot in the issue, cause not reproduced). No plan was written.

## What was measured (2026-12-07)

Spot: game x −3385 / z 692. The stream there is **Fischingerbach** (`streams[43]` north of the spot, `streams[9]` south of it, `w` 3.0, in `data/world_hochrhein.json`).

**1. The plan-view data is not a zigzag, and the pipeline does not alter it.** OSM way vertices (read from `pipeline/cache/osm/hochrhein.osm.pbf` with `osmium`, converted to game coordinates) equal the world-file `pts` to 0.1 m. `pipeline/world_water.py streams()` only clips, removes area water, drops `tunnel=yes` ways and cuts at non-bridge roads (`_cut_from_roads`); it does no smoothing or snapping, and `game.js:2376` only draws `ribbonGeo(st.pts, st.w / 2, 0.02, 6, true)`.

| piece | vertices (x, z) | worst turn | longest segment |
|---|---|---|---|
| `streams[43]` (north) | (−3369,983) … (−3359,752), (−3362,744), (−3378,688) | −43° at vertex 2 | 60.9 m (vertex 2 to 3) |
| OSM tunnel (layer −1, culvert) | (−3377.8,688.1) to (−3386.8,675.0) | one 16 m segment | 16 m, not drawn |
| `streams[9]` (south) | (−3386.8,675.0), (−3394.6,661.5), (−3397,655), (−3399,645), (−3398,635), (−3376,616), (−3368,596) | +44° at (−3398,635), −27° next | 29.4 m |

No water polygon, boundary or other line lies within 150 m of the spot, so the drawn stream is only these ribbons. A plan-view probe grid (`__mm.probe`, 2 m) of the wet footprint shows a smooth S-curve with a gap at z 676–688 (the culvert) and the A3 decks (z 696–720 and 732–742) over it.

**2. The vertical profile of the ribbon is the suspicious part.** Draped height (`__mm.probe`, terrain / water) along the line, 2 m apart:

- z 744 to 720 (north of the A3): terrain under the ribbon falls from 19.1 to 9.4 m, and across the 3 m width it differs by up to **5.3 m** (16.4 / 19.1 / 21.7 at z 744; 18.0 / 21.0 / 23.6 at z 742). The stream is draped over the A3 embankment, whose DTM hump (22 m at z 738) lies under the deck. The ribbon climbs to ~22 m and falls to 9 m inside the bridge gap, and `ribbonLift` raises each quad to the worst ground over it.
- z 694 to 690 (the last visible piece before the culvert): the ribbon floats **0.7 to 1.07 m above the terrain** (water 7.72 / 7.35 / 6.82 over terrain 6.79 / 6.28 / 6.10) and ends abruptly at z 688.1.
- south of the culvert the ribbon hugs the ground within 0.1 m (z 673 down).

So the cause is probably the draping over a steep, folded embankment (and the lift against it), not a zigzag in the data. That is a **hypothesis**, not a reproduced cause: no screenshot was available to tell which view the tester saw, and the box was at load average 86, so a rendered top-down or chase view of the spot was not obtained (waterVisible-raycast grids timed out at 590 s).

## Why enrichment stopped

The brief says to pin the cause with numbers and to escalate if that fails. The numbers rule out the data and the pipeline, but do not show a zigzag in any draw path, and a fix (re-route, flatten the ribbon, clip it at the bridge, cut it at the culvert gap) depends on what the tester actually saw.

## Open decisions for a human

1. Get the tester's screenshot (issue says "screenshot", none is attached) or a chase-cam render at x −3385 / z 692 looking north and south.
2. If it shows the steep ribbon under the A3 deck: the fix is in `game.js:2376` (stream ribbons) with the bridge/underpass cut machinery, not in the pipeline.
3. If it shows the floating end at z 688: cut or ground the last quad before a culvert.
