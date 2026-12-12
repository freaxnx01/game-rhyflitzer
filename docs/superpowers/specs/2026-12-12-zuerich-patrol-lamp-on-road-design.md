# Zürich patrol: street lamps standing on the road (#1870) - Design

## Problem

The maintainer sees lamps in the middle of streets. The patrol (`poc/webgpu-zuerich/js/zuerich-patrol-checks.js`) has no check for it.

## Measured (fixture `tests/fixtures/poc-zuerich/world.json`, no bridges, `lampSpots` at 30 m)

- 3379 lamps; **747 (22 %)** stand more than 0.3 m inside the drawn ribbon of some drivable road (643 of them more than 1 m). Footways, steps, paths and cycleways excluded. Hits by the crossing road's class: residential 331, tertiary 177, secondary 58, service 56, pedestrian 54, primary 46.
- Almost none are on their own road (1 of 772 counting all classes): `lampSpots` offsets by `(w || 5) / 2 + 1.2` (`zuerich-geom.js:126`), the ribbon is drawn `max(w || 4, 2.5)` wide (`zuerich-roads.js:63`). So the cause is mostly **lamps beside road A landing on road B** at junctions and parallel streets, not a wrong offset. Small width mismatch only for roads without `w` (4 vs 5) or `w` < 2.5.

## Design

A new kind `lamp` in the patrol checks, pure and self-contained (own function, own `KIND_LABELS` / `THRESHOLDS` line):

- `checkLamp(spot, roads)`: finding `{ kind: 'lamp', id, x, z, value, text }` when the lamp foot lies inside the drawn ribbon of any drivable ground road by more than `THRESHOLDS.lamp` (0.3 m; the post foot radius is 0.13 m, `zuerich-roads.js:101`). `value` = depth inside the worst ribbon: `w/2 - distance(foot, road polyline)`, with `w = max(road.w || 4, 2.5)` as drawn. All roads near the lamp count, not only the one it was placed for. Not counted: `UNDRIVABLE` classes (`zuerich-patrol-checks.js:48`), `road.bridge` roads.
- Text `Laterne ${m} m auf der Fahrbahn (${road.n})` (name omitted when none). Label `lamp: 'Laterne auf der Strasse'`, inserted after `tunnelRoad` in `KIND_LABELS` (the panel order is the counter order; the road kinds stay together).
- id `lamp:<x>,<z>` rounded to 0.1 m: deterministic, each lamp once.
- Lamps come from the same function the page uses: `lampRoads` + `lampSpots(…, LAMP_SPACING)`. `lampRoads` and `LAMP_SPACING` move from `zuerich-roads.js` into pure `zuerich-geom.js` (no behaviour change) so the scan reuses them without importing three.js.
- Scan: in `scanEntriesSteps`, a `lamps` pass after the roads stage computes the tile's spots (`data.roads` through `lampRoads(…, view.bridges)`), and adds one entry per spot at its position with `check: () => [checkLamp(spot, view.roadsNear(spot.x, spot.z, 12))]`. Lamps of bridge pieces and squares are not tested (their roads are filtered by `lampRoads`'s deck pseudo road; ground roads under a deck would false-flag).
- The check does not fix the placement. The fix (skip or move a lamp that lands on a ribbon) is a follow-up issue, filed from the measured count; it should be done together with #1903 (real lamp positions), which replaces the procedural placement anyway.

## Assumptions

- **A1** [high] Check only, no placement fix in this issue. Rejected: fixing `lampSpots` now. The issue allows either; #1903 will replace placement (`zuerich-geom.js:119`), so a fix here may be thrown away.
- **A2** [med] Threshold 0.3 m inside the ribbon. Rejected: 0 m (every lamp touching the edge flags) and 1 m (hides 104 of 747 measured hits that still show a post on the asphalt). Post radius 0.13 m, `zuerich-roads.js:101`.
- **A3** [med] Footways, steps, paths, cycleways do not count as road. Rejected: all ribbons; a lamp on a pedestrian path is wanted. `pedestrian` streets do count (54 hits): the car can drive there (`UNDRIVABLE`, `zuerich-patrol-checks.js:48`, does not list it).
- **A4** [med] Expect hundreds of findings on the real slice (747 measured on the fixture). The panel lists each once; that is the point (it measures the problem for the follow-up). Rejected: a per-tile cap that would hide the count.
- **A5** [high] Lamps on bridge decks and squares are out of scope; their roads are not ribbons on the ground.
- **A6** [med] Kind lives in its own functions in `zuerich-patrol-checks.js`, reusing `roadRibbon`'s width rule instead of building the ribbon (distance to the centre line is the same test and cheap).

## Consequences

- The patrol panel gets one more counter and, with the current placement, a long list; the "findings" total in existing patrol tests that count all kinds may change if they run over the fixture (check `tests/poc-zuerich-patrol-checks.test.mjs`).
- Scan cost per tile grows by one `lampSpots` run and one `roadsNear` per lamp (about 3400 over the fixture slice).
- Collision: #1941 also edits `zuerich-patrol-checks.js`, its tests, `zuerich-patrol.js` and `main.js`. Do not dispatch both at once.
