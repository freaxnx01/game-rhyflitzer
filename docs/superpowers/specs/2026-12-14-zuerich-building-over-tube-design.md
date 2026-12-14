# Zürich: no building wall reaches into a tunnel tube (#2072)

## Problem

In Milchbuck tube 61, about 70 m after the portal, a dark-blue wall hangs slanted into the tube. It belongs to the tile 8_2
building layer: building `108323690` (flat roof, h 26.5 m, 5-point ring), whose footprint lies over the tube (tunnel 61, `s` = 69 m,
floor 34.7 m).

**Cause (measured, `idx.at()` on `data/tiles/8_2.json` against `data/tunnels.json`):** four buildings of tile 8_2 have a footprint
point inside tube 61's corridor: `108323690`, `108323707`, `1538765`, `108323738`. Over a shallow road tube the terrain mesh is
cut away (`zuerich-tunnels.js` `tubeShapes`: a triangle is dropped where `y < floor + keep`, `keep` = 4.5 m), but
`view.heightAt` is the raw height field. A building plan (`zuerich-building-plan.js` `buildingPlan`) seats its walls on that raw
ground (`plinthBase`: lowest ground under the footprint minus 0.3 m). The tube's roof is drawn at `floor + ceilingAt(...)`
(5.5 m where the ground is cut away), above the raw ground, so the wall foot lies inside the tube.

## Design

Pure module `poc/webgpu-zuerich/js/zuerich-over-tube.js`:

- `wallIntoTube(building, ground, tunnels)` returns the first footprint sample (`footprintSamples(ring)`) that lies inside a road
  tube's corridor, where the terrain is cut away (`ground(x, z) < floor + tube.keep`) and the wall foot
  (`plinthBase`-equivalent: lowest ground under the footprint minus `PLINTH_MARGIN`) is below the tube's drawn top
  (`floor + ceilingAt(tube, floor, ground(x, z))`); else `null`. Corridor and floor come from `tunnels.at(x, z)` (`gap` < 0 means
  inside, `tunnel.kind === 'road'`).
- `dropOverTube(buildings, ground, tunnels)` returns `{ buildings (kept, in order), dropped: ids }`.
- `buildTileBuildings` (`zuerich-buildings.js`) filters `drawnBuildings(...).buildings` through `dropOverTube(…, view.heightAt,
  view.tunnels)` before `layerSteps`; the dropped ids are added to `group.userData.overTube`.
- Patrol: `checkHouseInTube(house, ground, tunnels)` (`zuerich-patrol-checks.js`), kind `houseInTube`, label
  "Haus ragt in Tunnelröhre", runs on the drawn houses. `houses[]` entries (`zuerich-buildings.js`) gain `foot` and `ring`. The check
  uses the same predicate, so on the committed frame it reports nothing; a regression (a house that is kept but reaches the tube)
  becomes a finding.

## Assumptions

Accept-low policy: on — the [low] items below were not reviewed by a human before dispatch.

- **A1** [low] A building whose wall would reach into a cut-away tube is **dropped**, not clipped. Rejected: clipping the walls at
  ground level over the tube, or letting the tube roof hide the wall. The wall ring is a closed shell on one plinth height
  (`wallGeometry`, `setBaseY`), so a clip needs a per-vertex foot and a gap filler beside the tube; a drop is a pure filter like
  `underDeckAll` (`zuerich-under-deck.js:35`). The issue offers "cut off or covered"; a drop is a third variant.
- **A2** [med] The rule is applied at runtime in `buildTileBuildings`, not in `zuerich-tile-cut.js`. Rejected: re-baking the
  committed tiles. The cut would need the tunnel index, which the tile cut does not import (`zuerich-tile-cut.js:7-33`), and the
  runtime filter needs no data re-bake.
- **A3** [med] Only tubes whose terrain is cut away (`ground < floor + keep`) count. A tube deep in the hill leaves the terrain
  intact; walls crossing it are not visible from the street and are out of scope.
- **A4** [low] Dropping the 4 buildings of tile 8_2 is acceptable (the tall glazed office block disappears from the skyline). If
  the measurement over all tiles (Task 3) drops more than 25 buildings in total, stop and report: the rule is too wide.
- **A5** [high] Only road tubes (`kind: 'road'`) count: a rail tube is not drawn (`zuerich-tunnels.js:19`), so no wall can reach into
  one.

## Consequences

- Skyline: the glazed block `108323690` (26.5 m) no longer stands near the Milchbuck ramp.
- Each tile's building build gains one `tunnels.at` call per footprint sample of every building (cheap: grid lookup).
- The patrol gains a kind; `KIND_LABELS` and the report test list it.

## Acceptance criteria

See the issue body.
