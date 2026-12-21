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

**Maintainer decision (2026-12-15): clip, do not drop.** The four buildings of tile 8_2 stay in the city, the 26.5 m glazed block
included. Their walls end at the tube's drawn top instead of reaching down into the tube.

Pure module `poc/webgpu-zuerich/js/zuerich-over-tube.js`:

- `tubeTopUnder(ring, ground, tunnels)` returns the highest drawn tube top (`floor + ceilingAt(tube, floor, ground(x, z))`, the roof
  slab included) over the footprint samples (`footprintSamples(ring)`) that lie inside a road tube's corridor where the terrain is cut
  away (`ground(x, z) < floor + tube.keep`); `null` if there is none. Corridor and floor come from `tunnels.at(x, z)` (`gap` < 0
  means inside, `tunnel.kind === 'road'`).
- `clipFoot(foot, top)` returns `Math.max(foot, top)` (`foot` unchanged for `top === null`).
- `buildingPlan` (`zuerich-building-plan.js`, the `foot` line) takes an optional `tubeTop` (number or null) and sets
  `plan.foot = clipFoot(plinthBase(...), tubeTop)`. `buildTileBuildings` (`zuerich-buildings.js:353`) computes `tubeTop` with
  `tubeTopUnder(building.ring, view.heightAt, view.tunnels)`. The walls then start at the tube's top over the whole footprint; no
  building is removed. Land beside the tube may show a gap under the wall of at most the tube's height over the raw ground (about 3.5
  m at the 70 m mark of tube 61): Task 5 checks it on screen.
- Patrol: `checkHouseInTube(house, ground, tunnels)` (`zuerich-patrol-checks.js`), kind `houseInTube`, label "Haus ragt in
  Tunnelröhre", runs on the drawn houses (`houses[]` entries gain `foot` and `ring`). It reports a house whose drawn `foot` is below
  `tubeTopUnder(...)`. On the committed frame it reports none, so a regression (a house kept with the raw foot) becomes a finding.

## Assumptions

- **A1** [high, maintainer-decided] A building whose wall would reach into a cut-away tube is **clipped**: its wall foot is lifted to
  the tube's drawn top. It is not dropped. Rejected: dropping the building (the first design; the maintainer wants the skyline kept)
  and a per-vertex clip with a gap filler (more code than the lifted foot; the walls are one closed shell on one plinth height,
  `wallGeometry`/`setBaseY`).
- **A2** [med] Applied at runtime in `buildTileBuildings`, not in `zuerich-tile-cut.js`. Rejected: re-baking the committed tiles. The
  cut would need the tunnel index, which the tile cut does not import (`zuerich-tile-cut.js:7-33`).
- **A3** [med] Only tubes whose terrain is cut away (`ground < floor + keep`) count. A tube deep in the hill leaves the terrain intact
  and the walls unchanged.
- **A4** [med] The foot is lifted to the highest tube top under the footprint, over the whole building. A building straddling a tube
  edge may float over the raw ground on its far side; accepted, checked on screen in Task 5.
- **A5** [high] Only road tubes (`kind: 'road'`) count: a rail tube is not drawn (`zuerich-tunnels.js:19`).

## Consequences

- Each tile's building build gains one `tunnels.at` call per footprint sample of every building (cheap: grid lookup).
- The walls of the four 8_2 buildings lose their lowest metres (the part that was inside the tube).
- The patrol gains a kind; `KIND_LABELS` and the report test list it.

## Acceptance criteria

See the issue body.
