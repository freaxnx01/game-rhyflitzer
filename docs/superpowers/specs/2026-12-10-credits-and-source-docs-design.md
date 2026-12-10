# Credits and data-source docs catch-up (#1716)

## Why
`docs/13-data-sources-by-country.md` (PR#1714) showed that the older source doc, `CREDITS.md`, the glossary and two asset files are out of step with what the game ships. Credits are a licence duty (swisstopo OGD, BFS: "Quellenangabe Pflicht"); a missing line is a real gap, not cosmetics.

## Goals
1. `docs/02-data-sources.md` describes what the pipeline really uses, not the early strategy: OSM via Geofabrik extracts (`pipeline/osm.py`), not the Overpass API; the swisstopo products actually in the pipeline (swissALTI3D, swissSURFACE3D, swissTLM3D, swissBOUNDARIES3D, swissBUILDINGS3D for the three landmark GLBs); DGM1 on the German side; SWISSIMAGE as reference/planned per #1338 (`docs/superpowers/specs/2026-12-08-ortho-ground-roofs-design.md`). Products that are not used (LGL LoD2, DOP20) are marked "not used yet". For sources not covered there (GTFS, Copernicus, Mapillary, Pixelkarte) it points to `docs/13-data-sources-by-country.md` instead of duplicating it.
2. GWR terms: replace "Not verified … check before release" with the BFS general terms (https://www.bfs.admin.ch/de/nutzungsbedingungen): "Freie Nutzung. Quellenangabe ist Pflicht." (OPEN BY), commercial use allowed, attribution = author, title, link. The dataset page on opendata.swiss could not be read (HTTP 403); say so in one line.
3. `CREDITS.md` gets: a swissBOUNDARIES3D line; the three shipped swissBUILDINGS3D landmark GLBs in `assets/landmarks/` (Fridolinskapelle Sisseln, Kath. Kirche Hl. Bruder Klaus Stein, Reformierte Kirche Stein) named on the existing swissBUILDINGS3D line; a line for the Vasa model and the asphalt texture as own work.
4. `assets/models/vasa.LICENSE.md` exists like the other models' files: own work, built procedurally by `scripts/vasa/build.mjs` from `scripts/vasa/vasa-spec.mjs` (#421, PR#425), no third-party mesh, MIT like the repo.
5. `textures/asphalt_sisseln.LICENSE.md` (or a `textures/README.md` entry if one exists): own photo of the Sisseln Hauptstrasse, rectified and made seamless (commit 4cd50423), MIT like the repo.
6. `docs/12-project-glossary.md` *CH landmark*: the game does load these files now: the three church GLBs via `assets/landmarks/index.json` (`game.js`, `chLandmarksFor`).
7. The About line `aboutSwisstopo` (en and de in `strings.js`) names "Holzbrücke reference swissBUILDINGS3D"; change it to name the landmark churches ("landmark churches swissBUILDINGS3D" / "Wahrzeichen-Kirchen swissBUILDINGS3D").

## Non-goals
No new data sources, no About tab layout changes, no licence-text changes for third-party assets.

## Approaches
- **One docs PR fixing every gap (chosen):** all small, all text.
- Split per file: more CI runs for no review gain.

## Calls made
- Vasa and asphalt are the project author's own work (git history: procedural build #425; commit 4cd50423 "own photo"), so MIT like the repo.
- GWR: the BFS general terms are taken as applicable; the dataset-level page stayed unreadable.
