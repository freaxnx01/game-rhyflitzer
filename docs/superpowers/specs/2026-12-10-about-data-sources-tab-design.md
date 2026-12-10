# A Data sources tab in the About dialog (#1723)

## Why

The user wants the data-source list from `docs/13-data-sources-by-country.md` inside the game, formatted, so players see where the world comes from and what each source does.

## Decisions (with the user, 2026-12-10)

- **A new tab** `sources`, labelled *Data sources* / *Datenquellen*, placed right after *Credits*. Tab order: people, game, credits, sources, built, loading.
- **Layout: cards per country.** One heading per group, with a text badge (`CH`, `DE`, `INT`; flag emoji do not render on Windows). Under it, one entry per source:
  - the name, linked to the provider;
  - what it does in the game, in one line;
  - the provider and licence in small type underneath.
  
  Plain block layout, no table, so it works on a phone without horizontal scrolling.
- **Scope:** only sources that are in the game. Region editor sources get a trailing *(region editor)* / *(Region-Editor)*. Planned sources (LoD2, DOP20, current SWISSIMAGE) are not shown. Models, music and fonts appear as one closing line pointing to the Credits tab.
- **The Credits tab's *Data* block stays unchanged.** It carries the required attribution wording.

## Approaches

1. **Static markup in `index.html` with `data-i18n` keys in `strings.js`.** *Chosen.* This is exactly how the Credits panel is built (`index.html:920-940`). Links go through the existing `data-link` → `ABOUT_LINKS` wiring (`game.js:6892`), and language switching works through the existing i18n pass, so no new render code is needed.
2. A data table in `about.js` rendered by JS. Rejected: it adds a renderer and a `gg-langchange` re-render for content that never changes at runtime.
3. A real `<table>` per country. Rejected by the user in favour of cards (phones).

## Content

The copy is fixed in the plan (Task 1), in both languages. Sources:

- **CH:**
  - swissALTI3D
  - swissSURFACE3D
  - swissTLM3D
  - swissBUILDINGS3D
  - Siegfried map and SWISSIMAGE HIST 1946
  - agricultural land use (geodienste.ch)
  - GWR
  - timetable GTFS
  - SRF 3 and Radio Argovia
  - swissBOUNDARIES3D (editor)
  - Pixelkarte (editor)
- **DE:** DGM1
- **INT:**
  - OpenStreetMap
  - Copernicus DEM GLO-30
  - Mapillary
  - Geofabrik (editor)

## Non-goals

- No change to the Credits block or to `docs/13`.
- No new licence wording.
