# Landmarks in generated worlds (#1308)

## Intent

Region-editor worlds draw Schloss Spiez, the Dorfkirche and the Bruder-Klaus-Kirche as plain boxes, and `generatedRegion()` sets `landmarks: []` (`regions.js:47`). A player should be able to tell a castle or a church from a house, see its name, and jump to it.

## Goals

- Detect landmark buildings from OSM tags in the pipeline and keep them wherever they stand (also far from a street, like #761's `PUBLIC` set, `pipeline/world_buildings.py:15`).
- Show them: a distinct wall/roof colour per kind (unless OSM gives a colour tag) and a J-list entry per named landmark.

## Non-goals

- swissBUILDINGS3D shapes in generated worlds (stays #652 / `ch-landmarks`; a follow-up issue once the build-worker memory and time budget are measured).
- A new in-world name sign geometry; the J list (name + jump) is the "name" surface in v1.
- Re-running the pipeline for existing worlds (they get landmarks on their next rebuild).

## Approaches

1. **Pipeline tags buildings, client colours them, J list carries the names** (chosen). Reuses `world_buildings.build`, `places.jlist` and the existing `b.fc`/`b.rc` colour path (`game.js:1603`). No new rendering path.
2. Client-only detection: impossible, the world JSON has no OSM tags.
3. swissBUILDINGS3D per landmark in the build worker: best look, but needs a network fetch plus mesh conversion inside a 3 GB worker; deferred.

## Design

- New pure module `pipeline/landmarks_osm.py`: `kind_of(tags) -> "castle"|"church"|"tower"|"monument"|None`:
  `historic=castle` or `building=castle` -> castle; `building` church/chapel/cathedral/(`amenity=place_of_worship` with a building tag) -> church; `man_made=tower`/`tower:type` on a building -> tower; `historic=monument` or `building` with `name` + `wikidata` -> monument.
- `world_buildings.build`: a building whose `kind_of` is set is kept like a `PUBLIC` one (stat `kept_landmark_osm`), capped at `LANDMARK_KEEP_MAX = 60` by footprint area for the far-from-street case; its record gets `"lm": {"k": kind}` plus `"n": name` when named. A `historic=castle` area without a `building` tag counts only when its footprint is <= 15000 m^2 (a castle site polygon is not a house).
- `places.jlist`: named landmark buildings are added (own cap `LANDMARK_J_MAX = 10`, after the stations; same-name-within-`SAME_PLACE` dedupe as today), so `region.jlist` -- already mapped by `generatedRegion` -- shows them in the J list. No client change for the list.
- New pure `lmarks.js`: `landmarkLook(kind) -> {fc, rc}` (castle: sandstone walls `#c9b892`, dark red roof `#7a3b2a`; church: plaster `#ece6d8`, slate `#4a4f55`; tower: stone `#bdb5a6`, slate; monument: stone). `game.js:1603` uses it only when the building has `lm` and no `fc`/`rc` of its own (an OSM colour tag still wins). No extra `rnd()` draw, so the seeded sequence for later buildings is unchanged.

## Assumptions

Accept-low policy: on — the [low] items below were not reviewed by a human before dispatch.

- **A1** [high] Detection happens in the pipeline from OSM tags; the issue's own proposal. Rejected: client-side detection, `buildings` carry no tags (`pipeline/world_buildings.py:106`).
- **A2** [high] Churches and chapels are already in `PUBLIC` (`pipeline/world_buildings.py:15`) so they are kept; the new part is castles, towers, monuments and the `lm` marker.
- **A3** [med] Show = distinct colour + J list entry, not a new 3D name sign. Rejected: a billboard sign, no reusable sign mesh for generated worlds yet; `LABELS` plates are house-number-only (`world.js:1009`).
- **A4** [med] Caps: 60 kept far-from-street landmark buildings, 10 J entries. The issue lists the cap as open; these are generous enough for a village and small enough for the J list (`J_MAX = 15`, `pipeline/places.py:16`).
- **A5** [med] `historic=castle` without `building` is accepted up to 15000 m^2.
- **A6** [low] swissBUILDINGS3D in the build worker is out of scope for v1. Reason: memory (3 GB cap) and time are unmeasured; a follow-up issue decides.
- **A7** [low] No `PIPELINE_VERSION` bump: it changes every world id (`pipeline/region.py:158`), which would orphan saved worlds and best times; existing worlds show landmarks after a rebuild.

## Consequences

- Worlds already built keep plain boxes until rebuilt.
- Spiez-like worlds gain a few buildings far from roads (castles, chapels), a small size/load increase, bounded by the cap of 60.
- Landmarks leave the J-list cap for others: the new entries are added after the existing 15, so at most 25 entries.
