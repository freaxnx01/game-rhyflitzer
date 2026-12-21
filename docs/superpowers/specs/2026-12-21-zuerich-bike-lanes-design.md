# Zürich bike lanes (#2378) — design

Date: 2026-12-21. Scope: **bike lanes only** (Velostreifen along the road edge). Tram rails set into the pavement were split off into their own issue
(see #2378). Builds on the zebra crossings (#1902, PR#2385 + PR#2407).

## Swiss norm (checked, not guessed)

Source: SSV (SR 741.21) consolidated text incl. the 2026 amendments, https://www.admin.ch/opc/de/classified-compilation/19790235/201506010000/741.21.pdf.

- **Radstreifen are in Art. 74a, not Art. 74.** Abs. 1: "Radstreifen sowie Fahrstreifen auf Radwegen werden durch eine unterbrochene oder
  ununterbrochene **gelbe** Linie abgegrenzt (6.09)." White lines are Art. 73 (6.01/6.03), so the lane line is yellow, not white. The issue's
  "white is correct for lane lines" holds for the centre line only; `createRoadMarkingMaterial` (white) is not used for bike lanes.
- Solid or broken is the planner's choice. Bern's city standard sheet 2.10.10 (6.09, 15 cm, yellow): broken 3 m / 3 m is the normal case, 1/1
  across junctions and side roads. Source: bern.ch (c-normalien 2-10-10).
- Bicycle symbol: Abs. 6, "können ... in gelber Farbe aufgemalt werden" (optional, yellow).
- Zebra bars: Art. 77 Abs. 1, "gelber, bei Pflästerung allenfalls weisser, Balken" (the earlier comment citing SSV Art. 47 was the sign, not the paint).
- NOT verified: lane width (the SSV gives none; VSS norms not opened) and symbol size. The game uses 1.5 m and says so.

## What exists

- Tile roads carry `mark` = `cycle-left | cycle-right | cycle` (from OSM `cycleway(:left|:right|:both)=lane`, `pipeline/world_roads.py:50-62`), `w` (road
  width), `pts` (x east, z south, `pipeline/geo.py:4`), `bridge`. Measured in `poc/webgpu-zuerich/data/tiles`: 1233 roads, 79 km, widths 5.5-9 m
  (15.5 m a few). The loader hands `tile.data.roads` through untouched, so **no re-tile and no Weltbau** are needed.
- `markings` stage after `roads` (`js/zuerich-tile-mesh.js`, `STAGES.markings`) gets `context.ribbon`, the plain road surface. `js/zuerich-crossing-mesh.js`
  lays each zebra bar on that ribbon: cut to the triangles a street reaches (`addBarOnRibbon`), 0.04 m over the plane, never past the road edge,
  bridge decks via `bridgeAccepts`.
- Paint material: `createPaintMaterial` in `js/zuerich-materials.js`, yellow `MARKING_COLOURS.crossing`.

## Design

1. Pure `js/zuerich-bike-lane-marks.js`: `bikeLaneDashes(road)` returns quads (four corners [x, z], wound up) of the yellow line, per side.
   Side: ribbon normal `n = (-dz, dx)`; with z south, `n` is the OSM **right** of travel. `cycle-right` = +n, `cycle-left` = -n, `cycle` = both.
   Line centre at `w/2 - 1.5` m from the axis (a 1.5 m lane at the edge), 0.15 m wide, 3 m dash / 3 m gap along the offset polyline, none within 6 m
   of either way end (the junction), none for `w < 5.5` (no room for a car beside the lane), none for `bridge` roads in this slice.
2. `js/zuerich-bike-lane-mesh.js` `bikeLaneTileSteps(roads, crossings, groundAt, materials, cell, lib, ribbon)`: dashes via the shared
   `addBarOnRibbon`, dashes whose midpoint lies within 3 m of a zebra crossing centre are left out (a crossing replaces the line), one
   `bike-lane-lines` mesh on the **shared `crossing` material key**, so whatever the yellow tuning (`fix/1902-zebra-yellow`) lands applies to both.
   Added inside the existing `markings` stage, after the crossings; `DETAIL_STAGES` does not change.
3. `zuerich-crossing-mesh.js` exports `ribbonCellSteps` (taking the wanted cell set), `addBarOnRibbon`, `CELL`, `ROAD_LIFT`; the zebra code passes
   `crossingCells(crossings)` itself. Behaviour unchanged.

## Out of scope

Bicycle pictograms (optional by Abs. 6, size unverified; needs a decal mesh) and red infill; Mehrzweck-/Schutzstreifen differences (OSM
`cycleway:*:lane=advisory`, 332 of 1072 lane ways in the cut, drawn like lanes); bike lanes on bridges; 1/1 dashes across junctions;
Stadt Zürich Velonetz data; tram rails (own issue); parking markings (#1718); junction layout (#1578).

## Risks

`mark` side is relative to the OSM way, but `world_roads.build` reverses `pts` for `oneway=-1`. In the regional cut (8.6 MB) 1 way has `oneway=-1`, none
with a lane tag, so the effect is nil today; a re-tile with the flag kept would fix it. Roads without `pts` direction ambiguity: none. Draw cost: 79 km
at 6 m pitch is roughly 13k dashes city-wide, spread over 442 tiles, one extra mesh per tile with lanes.
