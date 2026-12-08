# OSM draft world for any typed place: design (blocked)

Issue: #733. Status: **blocked on a human decision.** Written headless by `/enrich`, so nobody approved it. The data source
is a one-way door (see "Blocked decision"), so there is no plan yet.

## Intent

Ride Tales lets you type a place ("Sisseln") and drive a rough world of it a few seconds later. The issue asks for the
same fast start in our editor: a **draft world for any place**, built from OSM. The editor then corrects and refines it.
The precise pipeline stays as it is (swissALTI3D terrain, swissBUILDINGS3D landmarks, filters, anchors).

Success: type a name, pick a hit, and drive within seconds, not minutes, with roads, building blocks and trees in roughly
the right places.

Non-goals: replacing the precise pipeline. Gold-tier detail (DSM heights, landmarks, auto races) in the draft.

Anti-goal: shipping a feature that breaks a public service's usage policy. Every player's browser would query it, so the
project would be breaking that policy in the players' name.

## What exists today

- **Region editor** (`editor/`, #168/#169): Switzerland only. Place search on the swisstopo SearchServer
  (`editor/search.js:1`). You drag a frame of 1 to 4 km and the server builds it on ionos1, in about 70 s for 15 km²
  (`docs/superpowers/specs/2026-10-09-region-editor-design.md`, "Measured basis"). OSM comes from a weekly Geofabrik
  Switzerland extract cut with osmium.
- **Generated worlds** load as `?world=<id>` through `generatedRegion` (`regions.js:41-51`). A draft could use the same path.
- **Project rule:** "Don't hammer public OSM services". The public Overpass API and the OSM tile servers have usage
  policies, and a public editor would break them quickly (`docs/04-region-editor.md:42-47`). The editor design repeats
  it: "Never the public OSM tile servers or the public Overpass API" (region-editor design, section 1). `pipeline/osm.py:11`
  says the same for the pipeline.
- **ODbL credits** are already in `CREDITS.md:37-39` for the WebGPU PoCs.

So **for Switzerland** the editor already does most of "type a place, get a world". Two things are new here: **any
place outside Switzerland** (e.g. #664 New York) and **seconds instead of a minute**.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| A | **Browser → public Nominatim + Overpass** (the Ride Tales way): the client geocodes, queries Overpass with failover and caches in the Cache API, then builds the world in the browser. | Fastest to build, works anywhere, no server cost. Reverses the project rule above. It depends on volunteer-run services whose policies limit heavy or automated use: Nominatim allows about 1 req/s and no autocomplete. Every player's traffic counts against them, and a burst of players can get the game's origin blocked. |
| B | **Own Overpass instance, or a caching proxy on ionos1.** | Follows the rule and works anywhere. It costs real resources: a planet Overpass database needs far more disk than ionos1's ~58 GB free, plus RAM and upkeep. A proxy that still forwards to public Overpass only softens A. |
| C | **Switzerland-only quick draft from the existing service's extract.** A new OSM-only "draft" build mode skips swisstopo DSM, landmarks and the race, so it returns in seconds. | Reversible, needs no new external dependency, follows the rule. But it gives up "any place", the most novel part of the idea, and overlaps a lot with the editor that exists today. |

Recommendation if a human approves going outside Switzerland: **A with hard limits**. That means a "draft" button rather
than live autocomplete, one geocode per explicit search, a small bbox cap (≤ 2 × 2 km), a Cache API cache with a long
TTL, an identifying `Referer`, and visible ODbL attribution. If the human does not want the game to depend on public OSM
servers: **C**.

## Blocked decision

- ⛔ **Data source for the draft (A, B or C).** A breaks a written project rule and puts load on third-party services
  under their rate limits. B spends money and disk on ionos1. Both are one-way doors in the `/enrich` sense ("anything
  that spends money (rate limits, API calls with costs)"). C is safe but drops the "any place" scope. A human has to
  pick one.

## Calls already made (apply once the source is decided)

- Terrain for the draft: **flat** (y = 0). In Switzerland the editor's precise build stays the way to real terrain. A
  public DEM (Copernicus GLO-30, AWS Terrain Tiles) is a later step. It is a second external dependency and would raise
  the same policy question.
- A draft is a **generated world** with an id derived from the geocoded bbox. It loads through the `generatedRegion`
  path (`regions.js:41`) with `region.draft = true`, so its best times and terrain cache never mix with a precise world
  of the same area. The region model (Hochrhein, Ehrendingen, #664) is unchanged.
- Credits: "© OpenStreetMap contributors, ODbL" shown on the draft world's loading and start screens, plus a
  `CREDITS.md` line. For approach A, add "Geocoding: Nominatim / OSM".
- No code from Ride Tales: it is "all rights reserved". Only the idea is used.

## Open for the builder

The OSM → world.json conversion in JS: road widths by `highway` class, building heights from `building:levels` or a
default, trees from `natural=tree` / `landuse=forest`. Wherever the existing world.json format allows it, mirror
`pipeline/osm.py`.
