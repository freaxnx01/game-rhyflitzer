# Credits and data-source docs catch-up Implementation Plan (#1716)

**Goal:** close the credit and doc gaps listed in #1716.
**Architecture:** text edits only, plus one `strings.js` value per language.
**Spec:** `docs/superpowers/specs/2026-12-10-credits-and-source-docs-design.md`

## Global Constraints
- Docs in English, as the existing files. `strings.js` `de` uses real umlauts.
- Verify every claim with `grep` before writing it (line numbers in the spec may have drifted).
- No homelab hostnames or IPs anywhere.
- One CHANGELOG entry under `[Unreleased]`, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, for the player: the About credits now name the landmark churches.

## Review Focus
- `docs/02-data-sources.md` must not claim a product is used that no pipeline file reads (`grep -rl <product> pipeline/`).
- Every new CREDITS line carries an https link.

### Task 1: docs/02-data-sources.md
**Files:** Modify `docs/02-data-sources.md`
- [ ] Strategy line: OSM for structure, swisstopo/LGL terrain and heights; buildings from OSM footprints with DSM heights; SWISSIMAGE planned (#1338).
- [ ] OSM "Source:": Geofabrik regional extracts (`pipeline/osm.py`), cut locally; licence unchanged.
- [ ] swisstopo table: swissALTI3D (terrain), swissSURFACE3D (building heights), swissTLM3D (bridges, underpasses), swissBOUNDARIES3D (border, Gemeinde names, region editor), swissBUILDINGS3D (three landmark GLBs only), SWISSIMAGE (reference; ortho ground per #1338, planned).
- [ ] LGL table: DGM1 used; LoD2 and DOP20 "not used yet".
- [ ] Remove the conflicting SWISSIMAGE "colour reference only" sentence in the farm-parcel section or point it at #1338.
- [ ] GWR "Terms": BFS terms per spec goal 2, link https://www.bfs.admin.ch/de/nutzungsbedingungen.
- [ ] "To verify before building": drop the GWR item if listed; add a pointer "Other sources (GTFS, Copernicus DEM, Mapillary, Pixelkarte): see [Data sources by country](13-data-sources-by-country.md)."
- [ ] Verify: `grep -n "Overpass\|check before release" docs/02-data-sources.md` prints nothing.

### Task 2: credits and licence files
**Files:** Modify `CREDITS.md`; Create `assets/models/vasa.LICENSE.md`, `textures/asphalt_sisseln.LICENSE.md`
- [ ] CREDITS: swissBUILDINGS3D line gains "landmark models in `assets/landmarks/` (Fridolinskapelle Sisseln, Kath. Kirche Hl. Bruder Klaus Stein, Reformierte Kirche Stein)".
- [ ] CREDITS: new line "swissBOUNDARIES3D © swisstopo (https://www.swisstopo.admin.ch), Open Government Data, Quellenangabe Pflicht: Swiss border and Gemeinde names in the region editor".
- [ ] CREDITS: new line "Vasa (`assets/models/vasa.glb`) and asphalt texture (`textures/asphalt_sisseln.jpg`): own work, MIT like the game; see their LICENSE.md files".
- [ ] `vasa.LICENSE.md` in the style of `assets/models/manneken_pis.LICENSE.md`: title, "own work", built by `scripts/vasa/build.mjs` from `scripts/vasa/vasa-spec.mjs` (#421), licence MIT (see repo `LICENSE`).
- [ ] `asphalt_sisseln.LICENSE.md`: own photo of the Sisseln Hauptstrasse, rectified, lighting flattened, made seamless; MIT.

### Task 3: glossary and About string
**Files:** Modify `docs/12-project-glossary.md`, `strings.js`, `CHANGELOG.md`
- [ ] Glossary *CH landmark*: replace "the game itself does not load these files" with: the game loads the three church GLBs listed in `assets/landmarks/index.json` (`chLandmarksFor` in `game.js`); the Holzbrücke stays a Blender scale cage.
- [ ] `strings.js` `aboutSwisstopo` en: "…, landmark churches swissBUILDINGS3D © swisstopo"; de: "…, Wahrzeichen-Kirchen swissBUILDINGS3D © swisstopo" (replacing the Holzbrücke part).
- [ ] Run `node --test tests/*.mjs` — all pass.
- [ ] CHANGELOG entry; commit `docs(credits): catch up data-source docs and credit lines (#1716)`; push.
