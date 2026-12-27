# Data sources by country

Where the game's data comes from, grouped by country. Each entry gives the product and provider, the licence, what the data is, and how it shows up in the game. The attribution texts themselves are in `CREDITS.md`, `data/README.md` and the About tab (`strings.js`, `about.js`). The older strategy text is in [Data sources](02-data-sources.md). Terms are explained in the [graphics glossary](05-glossary.md) and the [project glossary](12-project-glossary.md).

What the status column means:

- **shipped:** the data or code is in the deployed game.
- **tooling:** used by the pipeline or the region editor only, nothing shipped.
- **planned:** not in the code yet.

## Switzerland

| Source | Provider, licence | Data | In the game | Status |
|---|---|---|---|---|
| swissALTI3D | swisstopo, OGD, attribution | 2 m terrain model (STAC API) | Terrain mesh (`terrain_*.mmh`, 8 m grid), road height profiles, water levels | shipped |
| swissSURFACE3D | swisstopo, OGD, attribution | 0.5 m surface model: roofs and trees | Building and landmark heights (surface minus terrain) | shipped |
| swissTLM3D | swisstopo, OGD, attribution | 3D axes of bridges, underpasses, tunnels | Measured heights of road bridges and rail decks, and what runs under them | shipped |
| swissBUILDINGS3D 3.0 | swisstopo, OGD, attribution | 3D building models | Three landmark models (Fridolinskapelle Sisseln, two churches in Stein); the Holzbrücke only as a Blender scale reference | shipped (3 models) |
| swissBOUNDARIES3D | swisstopo, OGD, attribution | Border and Gemeinde polygons | Swiss outline check and Gemeinde names in the region editor | tooling |
| Pixelkarte farbe (WMTS) | swisstopo, OGD | Raster map | Background map of the region editor | tooling |
| Siegfried map, SWISSIMAGE HIST 1946 | swisstopo, OGD, attribution | Historic map and aerial photo | Traced by hand into the "Sisseln 1952" layer; no imagery shipped | tooling |
| SWISSIMAGE (current) | swisstopo, OGD, attribution | Aerial photo | Colour and position reference only; ortho ground and roof colour is specified (#1338) | planned |
| Agricultural land use (MGDM 153.1) | Kanton Aargau via geodienste.ch, attribution | Field parcels with crop code | Farm fields coloured and furrowed by crop | shipped |
| Building and dwelling register (GWR) | BFS, Open Data, attribution | Build year per building | The 1952 layer hides newer buildings and roads | shipped |
| Timetable GTFS | opentransportdata.swiss, attribution | Swiss public transport timetable | PostAuto weekday timetable, bus routes and stops; Zürich tram timetable (Mon-Thu, Fri, Sat, Sun, `poc/webgpu-zuerich/data/tram-timetable.json`, #2723) | shipped |
| Move and Chill | Stadt Zürich (Grün Stadt Zürich), CC0; [dataset](https://data.stadt-zuerich.ch/dataset/geo_move_and_chill), [Medienmitteilung 2023](https://www.stadt-zuerich.ch/de/aktuell/medienmitteilungen/2023/04/230404a2.html) | Sensor chairs on Münsterhof and Vulkanplatz: occupied yes/no (`sit`), temperature, humidity, noise level (dB), position (3–4 m), as 30-minute values, published nightly. WFS `view_moveandchill` returns GeoJSON with `Access-Control-Allow-Origin: *` (about 29,800 points, from 2022-09; whether sensors still report is unchecked) | Zürich PoC idea: place the chairs on both squares and show the latest values (occupied, °C, dB) as a world label, refreshed every 30 minutes from the WFS | idea |
| SRF 3, Radio Argovia | SRG SSR, CH Media | Live radio streams | In-game radio, streamed directly, not re-hosted | shipped |

## Germany (Baden-Württemberg)

| Source | Provider, licence | Data | In the game | Status |
|---|---|---|---|---|
| DGM1 | LGL Baden-Württemberg, dl-de/by-2-0 ("Datenquelle: LGL, www.lgl-bw.de") | 1 m terrain model, 2 km tiles | Terrain of the German bank (resampled to 8 m, aligned to swissALTI3D), road profiles, water levels | shipped |
| 3D-Gebäudemodell LoD2 | LGL, dl-de/by-2-0 | Buildings with roof shapes | Not used yet; German buildings are OSM footprints with generic roofs | planned |
| DOP20 | LGL, dl-de/by-2-0 | 20 cm aerial photo | Not used yet | planned |

## Cross-border and international

| Source | Provider, licence | Data | In the game | Status |
|---|---|---|---|---|
| OpenStreetMap | OSM contributors, ODbL 1.0 | Roads, rail, water, buildings, forests, car parks, stations, addresses, Gemeinde boundaries | The base of every world file; cut from Geofabrik extracts, never the public Overpass API | shipped |
| Geofabrik | extract host for OSM data | Swiss `.osm.pbf` | Weekly OSM input of the region editor service | tooling |
| Copernicus DEM GLO-30 | ESA / DLR / Airbus, free licence with notice | 30 m terrain model | Hazy horizon: Black Forest and Jura | shipped |
| Mapillary | photographers named in `textures/facades/LICENSE.md`, CC BY-SA 4.0 | Street-level photos | One rectified facade tile (`textures/facades/farm_1.png`) | shipped (1 tile) |

## Non-geo assets

| Asset | Source, licence | In the game | Status |
|---|---|---|---|
| Vehicle models (`assets/*.glb`) | Mostly Sketchfab, CC BY 4.0; some 3D Warehouse; `coupe`, `hatchback`, `newbeetle` CC BY-NC-SA 4.0 | Cars, trucks, bus, harvester | shipped |
| Landmark models (`assets/models/`) | Sketchfab CC BY 4.0, 3D Warehouse | The objects in the hideout rooms | shipped |
| Music | Pixabay Content License, own Suno tracks, OpenGameArt CC0 | Background music and radio list | shipped |
| HDRI "The Sky Is On Fire" | Poly Haven, CC0 | Sky lighting (9 coefficients in `hdriprobe.js`, no image) | shipped |
| Fonts Bungee, Barlow Condensed | Google Fonts, SIL OFL | UI text | shipped |
| three.js | jsDelivr CDN, MIT | Renderer | shipped |
| Leaflet, ALTCHA, crashcat (`vendor/`) | BSD-2 / MIT | Editor map, human check, tyre physics | shipped |
| Rally hall flags and videos | Public domain flags; YouTube embeds | Rally hall | shipped |

Licence details per file are in the `*.LICENSE.md` files next to each asset.
