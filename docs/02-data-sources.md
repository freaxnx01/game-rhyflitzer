# Data sources

Strategy: **OSM for structure** (roads, water, land use), **swisstopo and LGL for terrain and heights**, buildings from OSM footprints, with heights measured from swissSURFACE3D on the Swiss side only (`pipeline/building_heights.py`; German buildings keep OSM or default heights); **SWISSIMAGE** as colour reference and ortho ground, planned per #1338. Everything is converted once by a preprocessing script into an own tile format. The by-country table, with licence per source, is in [Data sources by country](13-data-sources-by-country.md); this page is the older strategy text.

## OpenStreetMap

What we get:
- Roads: type, lanes, one-way, surface, bridge/tunnel (layer), sometimes width and speed limit
- Building footprints: sometimes levels, height, roof shape, color (patchy)
- Rhine, streams, forest, fields, railways, individual trees, POIs

What we don't get: facades, textures, reliable heights.

Source: Geofabrik regional `.osm.pbf` extracts, cut locally per region by `pipeline/osm.py` (`osm.py cut` runs an osmium smart extract from a country `.osm.pbf`; no public OSM query API is used). Licence: ODbL (attribution required).

## Switzerland: swisstopo (free since 2021)

| Data | Product |
|---|---|
| Terrain | swissALTI3D (2 m, STAC API) |
| Building and landmark heights | swissSURFACE3D (0.5 m surface model: roofs and trees) |
| Bridge, underpass and tunnel heights | swissTLM3D (3D axes) |
| Swiss border, Gemeinde names (region editor) | swissBOUNDARIES3D (border and Gemeinde polygons) |
| Three landmark models (Fridolinskapelle Sisseln, Kath. Kirche Hl. Bruder Klaus Stein, Reformierte Kirche Stein) | swissBUILDINGS3D 3.0 (the only shipped swissBUILDINGS3D data; the Holzbrücke stays a Blender scale cage) |
| Aerial imagery | SWISSIMAGE (colour reference; ortho ground and roof colour per #1338, planned) |

Free with attribution ("Quellenangabe Pflicht"), Open Government Data.

## Germany: LGL Baden-Württemberg Open Geo Data

| Data | Product |
|---|---|
| Terrain of the German bank | DGM1 (1 m, 2 km tiles; resampled to 8 m, aligned to swissALTI3D) |
| Buildings with standardized roof shapes (gabled, hipped, mansard, shed, pyramid); no dormers, no facade textures | 3D-Gebäudemodell LoD2 (CityGML, 2 × 2 km tiles) — **not used yet**; German buildings are OSM footprints with generic roofs |
| Aerial imagery | DOP20 (20 cm ground resolution) — **not used yet** |

Licence: Datenlizenz Deutschland – Namensnennung 2.0 (attribution: "Datengrundlage: LGL, www.lgl-bw.de"). Portal: https://opengeodata.lgl-bw.de/

## Switzerland: cantonal farm parcels (geodienste.ch)

The "Landwirtschaftliche Nutzungsflächen" (MGDM 153.1 v2.0) give one parcel per field **with its crop** (`lnf_code`: Winterweizen, Silomais, Winterraps, Kunstwiese, Obstanlage …), the basis of the farm fields (#506). Kanton Aargau serves them over the geodienste.ch WFS — **anonymous access, no registration**:

- Service page: https://geodienste.ch/services/lwb_nutzungsflaechen ("Informationen pro Kanton")
- Capabilities: `https://geodienste.ch/db/lwb_nutzungsflaechen_v2_0/deu?SERVICE=WFS&REQUEST=GetCapabilities`
- GetFeature (GeoJSON in EPSG:2056): `SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:nutzungsflaechen&SRSNAME=EPSG:2056&BBOX=<minE,minN,maxE,maxN>,EPSG:2056&OUTPUTFORMAT=geojson`, paged with `COUNT`/`STARTINDEX`

Terms for **AG** (service page): *Verfügbarkeit: Frei erhältlich · Open Data: Ja · Nutzungsbedingungen: "Freie Nutzung. Quellenangabe ist Pflicht. Es gelten die kantonalen Nutzungsbedingungen."* BL has the same terms. Farm identifiers (`identifikator_be`, `nutzungsidentifikator`) are never exported to the game. The fetch is a separate pipeline step (never inside `build_world`):

```bash
cd pipeline && python fields_ch.py fetch --out cache/lwb/hochrhein.geojson
```

Attribution in the game: "Landwirtschaftliche Nutzungsflächen © Kanton Aargau, geodienste.ch" (About tab, CREDITS.md, the world file's `sources` line). SWISSIMAGE is the swisstopo colour reference; never as a raw texture here. Exception (#1338): in editor-generated worlds SWISSIMAGE *is* the ground texture near buildings (zoom-27 WMTS tiles, streamed by the browser at play time, nothing shipped in the world zip) and the source of their roof colours (2 m GeoTIFF, sampled once per build by `pipeline/roof_ortho.py`).

## Switzerland: building ages (GWR, BFS)

The Federal "Gebäude- und Wohnungsregister" (GWR) gives a build year (`GBAUJ`) or period (`GBAUP`) per building point, the basis of the "Sisseln 1952" layer (#530). The public extract `https://public.madd.bfs.admin.ch/ag.zip` (member `gebaeude_batiment_edificio.csv`, tab-separated, LV95) is fetched once by `pipeline/gwr_ch.py fetch` into the gitignored `cache/gwr/`; `era_1952.py` then flags the Swiss buildings newer than 1952 (`modern: true`) and never touches the network.

Terms: Bundesamt für Statistik (BFS) general terms, https://www.bfs.admin.ch/de/nutzungsbedingungen — free use (OPEN BY), commercial use allowed, attribution mandatory (author, title, link). The opendata.swiss dataset page could not be read (HTTP 403 at fetch time); the BFS terms page above is taken as applicable.

Attribution in the game: "Building ages: GWR © BFS" (CREDITS.md, the world file's `sources` line).

## Textures

No open facade data exists on either side.

- **Roofs and ground**: aerial imagery (sampled colors or direct texture)
- **Facades**: procedural, based on CC0 materials (Poly Haven, ambientCG): plaster, sandstone, half-timbering, shutters
- **Hero assets**: hand-built in Blender, own photos / photogrammetry as reference

## Other sources

Sources not listed above — GTFS timetables, Copernicus DEM, Mapillary, the Pixelkarte and the rest — are in [Data sources by country](13-data-sources-by-country.md), with licence and status per entry.
