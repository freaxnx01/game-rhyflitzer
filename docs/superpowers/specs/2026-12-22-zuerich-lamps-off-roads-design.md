# Zürich: street lamps must not land on a road ribbon (#2057) - Design

## Problem

The patrol's `lamp` check (#1870, `checkLamp`, `zuerich-patrol-checks.js:408`) measures it: on the fixture slice 748 of 3455 procedural lamp spots (`lampSpots`, `zuerich-geom.js:135`) stand more than `THRESHOLDS.lamp` (0.3 m) inside the drawn ribbon of a drivable road. Almost all are a lamp beside road A landing on road B (junctions, parallel streets); the own-road offset is fine.

## Decision

The maintainer decided (2026-12-22): fix now, **independent of #1903** (real lamp positions come later and replace `lampSpots`; this is a cheap interim fix, it may be thrown away).

## Design

- **Drop, don't nudge.** A spot whose foot is deeper than 0.3 m inside the ribbon of any drivable ground road is not emitted. Nudging was rejected: a nudged lamp lands on another street's verge unpredictably and breaks determinism of the 30 m rhythm for no visible gain; a missing lamp at a junction is invisible.
- **Same geometry as the check.** The depth rule moves from `checkLamp` into pure `zuerich-geom.js` as `lampDepth(spot, roads)` (worst `max(w || 4, 2.5) / 2 - distance to centre line`, skipping `road.bridge` and `UNDRIVABLE` classes; `UNDRIVABLE` moves to geom, exported, patrol imports it). `checkLamp` calls it, so placement and patrol cannot drift apart.
- **`lampSpots(roads, spacing, nearRoads)`**: optional third argument `nearRoads(x, z)` returning the roads to test against (default: `roads` itself, so every existing caller is unchanged). A spot is kept when `lampDepth(spot, nearRoads(spot.x, spot.z)) <= LAMP_ON_ROAD` (0.3, the same number as `THRESHOLDS.lamp`; the patrol imports the constant from geom so there is one source).
- **Spatial lookup:** callers pass `view.roadsNear(x, z, 12)` (indexed, `zuerich-worldview.js:118`): a tile's own `data.roads` are cut at the tile box, so the neighbour's road at a tile edge is only reachable through the view.
  - `roadTileSteps(roads, groundAt, bridges, materials, cell, lib, nearRoads)` gets the new last parameter and passes it on; `STAGES.roads` in `zuerich-tile-mesh.js` hands `(x, z) => view.roadsNear(x, z, 12)`. `main.js` is not touched.
  - The patrol scan (`scanEntriesSteps`, lamps pass) passes the same function, so the scan lists exactly the lamps that are placed (and reports 0).
- **Cap order:** `slice(0, LAMP_CAP)` runs after the filter.
- **Bridges / tunnels:** a lamp whose source road is a bridge deck (`lampRoads`'s pseudo road, `bridge: true`) is never dropped: it stands on the deck, and a ground road under it is no blocker (A3). Ground roads with `bridge` are no blockers either (as in the check). The fixture has no bridges, so a synthetic node test covers it. Lamps inside tunnels: the implementer greps whether tunnel roads reach `data.roads` as ground roads; if the `lamp` check flags none on the fixture, nothing more is needed, otherwise skip them in the same filter and say so in the PR.
- **Cost:** per tile ~100 spots times a few near roads times their segments: well under 1 ms. Verify with a node timing on the busiest fixture tile (< 5 ms for the filter); no build step may exceed 25 ms (existing step-work tests).

## Assumptions

- **A1** [high] Drop, not nudge (above).
- **A2** [high] Threshold equals the check's 0.3 m, shared constant.
- **A3** [med] Deck lamps: `checkLamp` already skips `road.bridge` roads as blockers, but the scan tests a deck lamp against ground roads below it. Keep the scan as is; do not filter lamps whose source road is a bridge (they stand on the deck). If the real world shows deck lamps flagged, that is a separate issue.
- **A4** [med] Lamp light count: `pickLampLights` takes the 16 nearest, so fewer spots do not change the count; the node test asserts `pickLampLights(spots, x, z).length === 16` on the fixture and total spots stay > 2500 (about 3455 - 748 + stragglers).
- **A5** [med] Residue: expected 0. A residue only from a road that appears in the check's `roadsNear` radius but not in the placement's (same function, so none). If a residue remains, the PR states it with its reason.

## Out of scope

Real lamp positions (#1903), lamp models, any change in `main.js` or the F3 debug window (#2472, #2419 are running there).
