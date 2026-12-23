# Modern apartment buildings in generated worlds — design (#2563)

## Why

A tester built a world for postcode 8064 (Zürich Grünau). A modern apartment building there has a pitched roof it does
not have in reality, and the facade photo of an old Sisseln farmhouse. Both must match a building from the 2000s.

## Measured cause (2026-12-23)

`building_heights.apply` was run on the current OSM data and the swisstopo tiles 2678/2679-1249/1250
(swissSURFACE3D 2024, swissALTI3D 2026).

| | |
|---|---|
| The 2007 Werdwies blocks (OSM ways 97823265-97823271, 1014282111) | `roof:shape=flat`, `building=apartments`, `building:levels=8`, `start_date=2007` |
| Their roof after the measurement | `gable`, eaves 22.9-23.1 m, `rh` 2.0-2.3 m |
| Flat-tagged, measured buildings in the area | 166, of which **47 become a gable** |
| Buildings with `start_date` in the area | 129 of 1199 |

1. **Roof.** OSM is right. `roof_shape()` promotes any rectangular footprint under 1,000 m2 whose ridge measures 1.5 m or
   more to a gable. On these blocks the "ridge" is the structure on the flat roof (lift housing, plant). The code only
   protects a tagged `hipped`, not a tagged `flat`.
2. **Facade.** A generated world has no register ages, so `b.modern` is missing and `facadeType` calls every pitched
   building `farm`: the one type with a photo tile (Hauptstrasse 20, Sisseln).
3. **Hidden third fault.** With the roof fixed the block is flat and over 8 m, so `flatWallRole` returns `hall`: grey
   industrial cladding with one window strip stretched over 23 m. Roof and facade therefore ship together.

## Goals

- A roof tagged `roof:shape=flat` stays flat, whatever stands on it.
- A residential block draws storeys of windows, never hall cladding; one from 1990 or later gets a modern facade.
- In a generated world only a building OSM calls a farm building gets the farmhouse photo.
- The Hochrhein and Ehrendingen regions look exactly as before.

## Non-goals

- GWR construction years in the build service (122 MB per canton; follow-up).
- swissBUILDINGS3D roofs, and flat roofs without a tag that carry roof structures.
- Photo tiles for modern buildings, balconies, new geometry.

## Approaches

- **Roof:** (a) *chosen* trust the explicit OSM tag; (b) detect a flat plateau in the surface model, which would also help
  untagged roofs but changes many more buildings and needs its own calibration; (c) swissBUILDINGS3D, about 25 min and
  4.5 GB per tile (#1661), too heavy for the service.
- **Age:** (a) *chosen* OSM `start_date`, already in the extract; (b) GWR, better coverage, a new download and cache in the
  service.
- **Facade:** (a) *chosen* a canvas texture on the existing per-storey wall grid; (b) a photo tile, which needs a licensed photo.

## Design

### Pipeline

- `building_heights.apply(..., flat_ids=frozenset())`: a building whose id is in `flat_ids` is never promoted to a pitched
  roof. `osm.build_world` fills it with the areas tagged exactly `roof:shape=flat` (`skillion` also maps to flat in
  `roof_tag`, but really is pitched, so it stays with the measurement).
- `world_buildings.build` writes three optional keys:

| Key | Type | When |
|---|---|---|
| `gy` | int | first year in `start_date` (`2007`, `1973..1974` -> 1973, `~1950` -> 1950); nothing for `C19` or `before 1900` |
| `flats` | true | `building` is `apartments`, `residential` or `dormitory` |
| `farm` | true | `building` is `farm`, `farmhouse`, `barn`, `farm_auxiliary`, `cowshed` or `stable` |

  `gy` is the key the GWR years already use (#1970), so a later GWR step only has to overwrite it. `modern` is not
  written: it also hides a building in 1952.
- `region.PIPELINE_VERSION` goes from `"2"` to `"3"`: the id of a world is made of frame and version, so without the bump
  the same frame returns the world already built.

### Game

- `markGenerated(buildings)` sets `b.generated = true` on every building of a generated world, before the houses are drawn.
  `facadeType`: pitched and `b.generated` -> `b.farm ? 'farm' : 'house'`. `house` has no tile, so the wall is the canvas
  one. Worlds built before this change profit without a rebuild.
- `flatWallRole`: `industrial` first as today, then `b.flats` -> `'modernWall'` when `b.gy >= 1990`, else `'wall'`; then the
  old rules.
- `modernWall` is a 256 x 192 px canvas tile (two window columns, one storey) on the grid of `flatFacadeWalls`: pale smooth
  render, floor-to-ceiling windows in dark frames, a glass balustrade line, a thin shadow joint per storey. The seeded
  wall colour tints it. It keeps its windows in Smooth, like the own house's wall. Speckle comes from a local generator,
  never from `rr()`.
- The own house (`b.own`) keeps `ownWall`. House numbers keep off the new windows (`WALL_WINDOWS`, `houseplate.js`).

## Effects

- Old share links keep their old world; a new build of the same frame gets a new id.
- After the merge the service must be redeployed; pinned gallery worlds need the re-queue described in `service/README.md`.
- A later rebuild of the Hochrhein data would also apply the roof rule and write the new keys there.
