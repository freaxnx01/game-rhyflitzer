# Generated houses use OSM roof shape, colour and material (#1316)

## Problem

A tester's modern detached house (wooden facade, steep roof under solar panels) shows up in a generated world as the
generic plaster house with a red tile roof. Every house looks alike because:

- `pipeline/world_buildings.py` reads only `height`, `building:levels`, `building` (`height()`, line 28) and guesses the
  roof from the footprint (`roof()`, line 41): gable or flat.
- The client (`index.html` `osmBuilding()`, ~line 2476) knows two roof kinds, `gable` and everything else (flat extrude),
  and takes the facade and roof colour from the seeded `PLASTER` / `ROOFS` palettes (`index.html:2382-2383`).
- The house in the report is mapped `building=barn` without roof tags. That is an OSM data fix, not code.

**Not a gap:** generated worlds already get measured heights. `region._world` passes the tile cache to
`osm.build_world` (`pipeline/region.py:132`, `dsm=True` by default; the service calls it without `dsm=`,
`service/rhyflitzer_api/build.py:91`), so `building_heights.apply` sets eaves `h`, ridge `rh` and gable/flat from
swissSURFACE3D minus swissALTI3D for every house, as on Hochrhein (#17, #43).

## Measured tag coverage

OSM API probe, 2026-12-04, around Kehrsatz (1,009 buildings): `roof:shape` 23 (gabled 12, flat 9, half-hipped 1,
skillion 1), `roof:levels` 7, `building:levels` 36, `height` 3, `roof:material` 1, colours 0. A rural bbox near Belp
(409 buildings) had no roof, colour or material tags at all. So tags are a precision gain for a few percent of houses;
the palette stays the main look and must keep its variety.

## Design

### Pipeline (`world_buildings.py`)

- `roof_tag(tags)` maps `roof:shape` to a drawn kind: `gabled`, `half-hipped`, `gambrel`, `saltbox` -> `gable`;
  `hipped`, `pyramidal`, `mansard` -> `hipped`; `flat`, `skillion` -> `flat`; anything else -> `None`.
- In `build()`, the tag's kind replaces `roof()`'s guess, but a pitched tag is honoured only on a near-rectangular
  footprint (`fill > 0.85`, the guard `roof()` already uses); otherwise the heuristic stays. Pitched roofs are drawn on
  the rotated rectangle, an L-shape would get a roof that does not fit.
- `roof_rise(tags)`: `roof:height` (m), else `roof:levels * FLOOR_H`, else `None`. A rise is written as `rh`. With both
  `height` and a rise, the walls are `height - rise` (min 2.5 m) instead of `height * ROOF_SHARE`.
- `colours(tags)` -> `fc` (facade) and `rc` (roof) hex strings, each only when known. `building:colour` /
  `roof:colour` (hex `#rgb` / `#rrggbb` or a small name table) beat `building:material` / `roof:material` (a fixed
  table: wood, brick, stone, concrete, glass, metal; solar_panels, metal, copper, slate, concrete, gravel, grass, wood,
  eternit). `plaster` and `roof_tiles` give no colour: the palette stays.

### DSM (`building_heights.py`)

- A measured pitched roof keeps a tagged `hipped`: after `roof_shape()` returns `gable`, a building whose `roof` was
  `hipped` stays `hipped`. Measured flat still wins over any tag, and a measured ridge still wins over a tagged `flat`
  (the surface was flown, the tag may be stale).
- `PITCHED = {"gable", "hipped"}`: the eaves slope correction (`lo_pitched`) and `cap_ridge` (#630) apply to both.
- A DSM `rh` overwrites a tag `rh`.

### Client

- `world.js`: `PITCHED` set; `hipFaces(w, d, rh, over)` returns the roof triangles of a hipped roof in local
  coordinates (equal pitch: the ridge runs `w - d` long, a pyramid when `w <= d`). `roofTop()` treats `hipped` like `gable`.
- `index.html`: `hipped()` draws `hipFaces` with role `roof`; `osmBuilding()` takes the pitched branch for both kinds,
  draws `hipped()` instead of `gable()` (no gable ends, no attic window), uses `b.rh` whenever it is a number (not only
  when measured), and `b.fc` / `b.rc` when present.
- **The seeded draws stay.** `rr()` for the palette colours is called exactly as today and its result is then replaced,
  so every untagged house keeps the colour it has now (pattern of `index.html:2479-2481`).

## Out of scope

- swissBUILDINGS3D meshes per house; the landmark path (#649, #1308) covers single buildings.
- Hipped detection from the surface model; facade/roof textures per material (wood planks, solar panels); skillion
  and gambrel geometry. Possible follow-ups.
- Editing OSM (the barn tag).

## Acceptance criteria

- `roof:shape=hipped` on a rectangular house gives `roof: "hipped"` in the world file and a hipped roof in the game;
  `gabled` gives a gable, `flat` a flat roof; an unknown value keeps the footprint guess.
- `roof:height` / `roof:levels` give `rh`; with `height` they lower the walls.
- `building:colour`, `roof:colour`, `building:material`, `roof:material` give `fc` / `rc`; colour beats material.
- A DSM-measured pitched roof tagged `hipped` stays `hipped`; measured flat stays flat.
- Untagged houses draw exactly the colours they draw today (seeded sequence unchanged).
- Pipeline pytest and `node --test tests/*.test.mjs` pass.
