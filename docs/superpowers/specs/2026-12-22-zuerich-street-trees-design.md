# Zürich street trees from the city tree register (#1900) — design

Zürich PoC (`poc/webgpu-zuerich/`). Place the real trees of the city at their real positions, with their real height, crown
width and a broadleaf or conifer crown, instead of only OSM park trees and forest scatter.

## Data (measured 2026-12-22, WFS `www.ogd.stadt-zuerich.ch`, EPSG:2056, both CC0)

| | Bauminventar (`geo_bauminventar`, layer `bauminventar`) | Baumkataster (`geo_baumkataster`, layer `baumkataster_baumstandorte`) |
|---|---|---|
| Points in the frame (LV95 bbox 2679000,1243500,2687500,1250000) | **83,994** | 46,653 |
| Covers | city + private trees derived from swissTLM3D (37,802 `TLM3D - Einzelbäume`, 2,681 `TLM3D - Gehölzflächen`), 43,511 surveyed | only trees GSZ manages (street, park, orchard, school) |
| Fields used | `hoehe` (all rows, 3..68 m, median 12 m), `baumart_lat` (known for the 43,511 surveyed, `unbekannt` for all TLM), `genauigkeit`, `pflanzjahr` (36k) | `kronendurchmesser` (all rows, 1..40 m, median 7 m), `baumgattunglat`, `baumartlat`, `pflanzjahr` |
| Stand | 2022-12 (`datenstand`) | catalogue modified 2026-12-22 |

- **Source chosen: Bauminventar as the base, Baumkataster joined in.** Bauminventar has height for every tree and covers private
  trees (nearly twice the points). Baumkataster adds the measured crown diameter: 40,759 of its 46,653 points (87%) lie within
  1 m of an inventory point and the genus agrees in 96% of those. The 5.3k Baumkataster points farther than 2 m from any
  inventory point (newer plantings) are added as trees of their own. `baumnummer` formats differ between the datasets, so the join is spatial.
- Crown width where Baumkataster has none: `0.62 * height` (the mean ratio of the 40.8k joined pairs), clamped 1.5..18 m. Height of a Baumkataster-only tree: `1.6 * crown`, clamped 4..30 m.
- Class: genus in Picea, Pinus, Abies, Larix, Cedrus, Taxus, Thuja, Chamaecyparis, Cupressus, Pseudotsuga, Sequoia(dendron), Tsuga, Metasequoia, Juniperus gives **conifer** (5,937 trees, 7%); everything else including `unbekannt` is **broadleaf**.
- Coordinates: LV95 E/N to PoC world with the frame origin of `data/meta.json`: `x = E - 2683375.0097`, `z = -(N - 1247374.9992)`, the same as `crossings_osm.to_world`. No `pyproj` needed, the WFS already answers in EPSG:2056.
- 181 of the 221 tiles hold at least one tree. Outside the city limits (frame edges) the register has nothing; only OSM forests and park trees remain there.

## What is dropped (bake time, pipeline, tile JSONs as input)

| Rule | Trees |
|---|---|
| on a ground road ribbon (layer 0, no bridge or tunnel, `w/2` around the centre line) | 1,471 |
| within 1 m of a building outline (incl. inside) | 787 |
| inside an OSM forest polygon (the forest scatter already fills it) | 2,989 |

About 4.8k of 84k trees (6%); roughly half of the first two groups are TLM-derived, i.e. errors of the automatic detection.

## Overlap with the OSM park trees (`tile.data.parkTrees`, 3,397 in the frame: 2,072 mapped, 1,325 scattered)

Measured: 85-90% of the mapped ones have a register tree within 4-6 m, 25-43% of the scattered ones within 4-6 m. Rule at tile
build time, using the register trees actually drawn in that tile:

- a **mapped** park tree (`osm: true`) with a drawn register tree within **5 m** is dropped (the register wins: real species and size);
- a **scattered** park tree (`osm` false, a guess) with a drawn register tree within **12 m** is dropped (about the scatter spacing of 14 m).

This removes about 2,850 of 3,397; about 550 stay (parks and squares the register does not cover). The tile's own register trees only: a duplicate pair split by a tile edge stays (a few trees).

## Drawing

Reused, nothing new: the 80-triangle lumpy `deciduous` crown and the tiered `spruce` cone from `treegeo.js` (`crownFor`, tier
`fine`), the park-tree trunk, blob and foliage materials (`parkTree/*`, layer `detail`, so tile fade applies). One instanced
mesh each for broadleaf crowns, conifer crowns, trunks, ground blobs: **4 draw calls per tile**. The park-tree way is followed:
no real-time shadow, a soft blob turned to the slope (`setRealShadows` switches both). The PoC has no seasons, so no winter
variant. Per tree: `crownBase = 0.30 * height` (broadleaf) or `0.22 * height` (conifer, the `SPECIES_SHAPE` values),
`crownHeight = height - crownBase`, `crownRadius = crown / 2`, trunk as the park tree's. **No new graphics, no Fable.**

## Bake and loading

- `pipeline/trees_zuerich.py` (sibling of `crossings_osm.py`): `--fetch` downloads both WFS layers (frame bbox) into `build/`, then it joins, classifies, drops, tiles and writes **one sidecar per tile**: `poc/webgpu-zuerich/data/trees/<i>_<j>.json` = `{"format":"TRE1","trees":[[x,z,height,crown,kind],...]}` (x/z 0.1 m, height/crown 0.1 m, kind 0 broadleaf / 1 conifer) plus `data/trees/meta.json` (sources, fetch date, counts). Rows are ordered by priority: surveyed trees first, TLM-derived after, a fixed hash order inside each group, so **taking a prefix is an even, stable thinning**. About 80k rows, about 2.2 MB in total, up to 35 KB per tile.
- A sidecar per tile (not a re-tile, not one global file): tiles stay untouched, a tile's trees load with the tile, and `main.js` (edited by #2419) is not touched at all. `fetchTile` fetches `trees/<id>.json` next to the tile JSON; a missing file (404) means no trees, any other failure is a normal tile failure. `buildTileSteps` puts the rows on `record.data.streetTrees`.
- Run time: at most `TILE_STREET_TREE_BUDGET = 500` rows (the prefix) per tile; dense tiles hold up to 1,260 rows. About 60k trees world-wide, about 14k in the loaded window (1,500 m desktop). Cost per tree is the park-tree cost (`PARK_TREE_WEIGHT` 3 units of `tree` step work), so a full tile is about 40 build steps; to be measured, see AC.

## Performance budget

- Tile build: no step above the step budget (`zuerich-step-work.js` stays the gate); the trees stage of the busiest tile (Altstadt) finishes within 60 steps.
- Frame time at the start spot with the 1,500 m window on the GPU browser (`PW_CDP_ENDPOINT`): median within +10% of `main`. If it fails, switch `STREET_TREE_TIER` from `fine` to `coarse` (20-triangle crowns), then lower the budget. One constant each.
- No change to tile bytes (`data/tiles/*`), no new global download; the sidecars add about 2.2 MB spread over the tiles.

## Attribution

CC0 needs none; it is credited anyway: the `#credit` line in `poc/webgpu-zuerich/index.html` and the sources list in the PoC `README.md` get "Stadt Zürich Open Data, Baumkataster and Bauminventar (CC0)". The TLM-derived part rests on swisstopo data, the existing "©swisstopo" credit covers it.

## Not in scope

Seasons, planting-year growth, species colour tints, hedges and bushes, trees in the forest scatter, trees outside the city, collisions with trees, new tree models.

## Dependencies

#2419 edits `js/main.js`: not touched here. #2412 (tram rails, markings stage) edits `zuerich-tile-mesh.js` stages: not touched here (the `trees` stage exists). Both may touch `tests/poc-zuerich-tile-mesh.test.mjs`; this plan puts its tests in new files.
