# Varied ground cover from the Habitat Map of Switzerland (#2065) — design

## Why

Between and beside the cantonal parcels the Swiss side of the Hochrhein is one uniform grass. The cantonal
Nutzungsflächen (#506, `pipeline/world_fields.py:1-3`) already colour every farmed parcel by crop; what they do not
have is everything that is not farmed: dry grassland, scrub and hedges, reed and wet ground, scree and rock, ruderal
ground. The Habitat Map (Lebensraumkarte der Schweiz, WSL/BAFU, TypoCH classes) classifies exactly that.

## Findings (measured 2026-12-14)

- **Licence:** the STAC collection `ch.bafu.lebensraumkarte-schweiz` points to the opendata.swiss terms
  `#terms_open` (OGD "Freie Nutzung", no attribution duty). We still credit it: "Lebensraumkarte der Schweiz © WSL/BAFU".
- **Delivery:** (a) FileGDB per canton, AG = 393 MB zipped, needs GDAL's OpenFileGDB (not in `pipeline/requirements.txt`);
  (b) the swisstopo WMS `ch.bafu.lebensraumkarte-schweiz` (EPSG:2056, anonymous), which draws flat polygon colours,
  and answers `GetFeatureInfo` with the TypoCH name (`'8.2 Feldkulturen (Äcker)'`) at any point. Switzerland only:
  the German bank is blank.
- **Resolution:** the polygon edges are sharp at 2.5 m/px (parcels, roads and the shoreline are drawn as crisp
  boundaries, 800x600 px of the Sisslerfeld) because the coarse classes come from the swissTLM3D land cover.
  The third TypoCH level is model-derived (`prob` attribute says how sure it is), so type accuracy is lower than edge accuracy.
- **Relation to what we use:** cantonal parcels (`world_fields.py`) stay the authority wherever they exist; forests come
  from OSM (`world_forests.py`); water and buildings are drawn elsewhere. The Habitat Map only fills the gaps.

## Decisions

- **Source: the WMS, not the GDB.** No new dependency (the pipeline already has `rasterio`, `shapely`, `requests`),
  no 393 MB download, and the 2 m/px tiles are fine enough for field-scale cover. The GDB route would need GDAL
  vector support added to the requirements (a guardrail question).
- **Gap filler only.** A habitat polygon is clipped by every cantonal/OSM parcel (`OSM_GAP` apart), roads, rail,
  car parks, streams, water and buildings, with the same keep-off rules `world_fields.build` has, so it cannot
  re-introduce a field over a road (#290).
- **Rendered as fields.** The new kinds go into the existing `fields` array with `src: 'hab'`, so `fieldMeshes`
  (`game.js:1173`) drapes them with no new renderer; only `FIELD_KINDS` (`world.js:1552`) and `WINTER_FIELD`
  (`world.js:1564`) get entries.
- **Kinds by TypoCH level 1:** 2 wet ground -> `reed`; 3 rock, scree -> `scree`; 4 grassland: dry (4.2) ->
  existing `meadowDry`, rest -> `meadow`; 5 tall herbs and scrub -> `scrub`; 7 ruderal/pioneer -> `ruderal`.
  Skipped: 1 water, 6 forest (OSM), 8 cultivated (cantonal parcels), 9 built-up.
- No change for the German bank, the 1952 era layer, the editor-generated worlds and the PoC pages.

## Pipeline

`pipeline/habitat_ch.py fetch --out cache/habitat/hochrhein.json` (never inside `build_world`, like `fields_ch.py`):
requests the WMS in <= 2048 px tiles at 2 m/px over the Swiss part of the world bbox (padded 100 m), maps each pixel's
colour through `pipeline/habitat_classes.json` (colour -> TypoCH code, committed), polygonizes per kind with
`rasterio.features.shapes`, simplifies 1 m, drops < 300 m², writes LV95 GeoJSON-like rings. `osm.py build --habitat <file>`
passes it to `world_fields.build`, which appends the clipped kinds after the parcels.

`habitat_classes.json` is produced once by a probe: collect the distinct colours in the world bbox, `GetFeatureInfo`
one pixel of each, record code and German name. Colours the probe cannot name stay unmapped and are dropped.

## Consequences

- World file grows by the habitat rings; the field triangle budget (`test` limit 1 M, `game.js` comment at `FIELD_TOL`)
  must be re-measured: `window.__mm.counts.fields`.
- The Swiss side stops being one grass colour; the German bank looks plainer next to it.
- The world is rebuilt once with `--habitat`; anyone rebuilding without the file gets today's world.
