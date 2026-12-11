# Paved areas from OSM for the Zürich PoC ground (#1488)

## Why

In a generated city world the ground between buildings and streets is the most visible flaw (#1488). Since the
issue was filed, two stop-gaps landed in the Zürich PoC:

- **The 25 m rule** (`poc/webgpu-zuerich/js/zuerich-pavement.js:1-6`): a ground vertex within 25 m of a building
  footprint or a road centreline is paved. It covers sidewalks and the band between kerb and facade.
- **Parks and squares** (`pipeline/parks_osm.py:38-51`, `poc/webgpu-zuerich/js/zuerich-parks.js`): `leisure=park`,
  public `leisure=garden` and `place=square` become rings with a `ground` of `grass`, `gravel` or `paved`. They
  win over the 25 m rule (`poc/webgpu-zuerich/js/zuerich-ground.js:113-115`).

What is still missing are the sealed areas that OSM maps with other tags than `place=square`: pedestrian zones
(`highway=pedestrian` + `area=yes`), the `area:highway=*` surfaces (footway and road outlines), and
`amenity=marketplace`. Today they are grass wherever they lie more than 25 m from a building or road, and a
`surface=*` tag on them is never read.

## Goal

`parks_osm.py` also emits those areas as rings with their ground, so the PoC's existing park ground painter colours
them, without any change in the JS.

## Non-goals

- **No MMW1 change** and no paved ground in the main game (`world.js` `groundColours` has no pavement at all,
  `world.js:1549-1551`). That needs a new ground renderer in `game.js`, which is a separate feature.
- No replacement of the 25 m rule: it stays the fallback for sidewalks, which OSM maps as lines
  (`footway=sidewalk`) or not at all.
- No `landuse=retail/commercial/residential` as paved ground: those areas include courtyards, gardens and lawns.
- No regeneration of the data in this PR (see Rollout).

## Anti-goals

- A lawn in a park turns grey because a paved area overlaps it. The existing rule "the smaller ring wins"
  (`zuerich-parks.js` `parkGroundAt`) keeps a footway area inside a park paved and the lawn around it green. That is
  the behaviour we want.
- A closed `highway=pedestrian` **way without `area=yes`** (a pedestrian loop street) is painted as a filled area.

## Approaches

1. **Extend `parks_osm.classify` (chosen).** It already reads the cut, clips, handles holes and the `surface` tag,
   and the PoC reads its rings at tile cut (`zuerich-tile-cut.js:200-230`) and in the ground colouring. New area
   kinds are `pedestrian`, `area_highway` and `marketplace`. Paved kinds get no scattered trees, which is already
   true for `ground == "paved"` (`parks_osm.py:113-114`). Cost: a few lines plus tests.
2. **New `paved` key in MMW1 (`osm.py world`).** This is the right home once the main game paints pavement, but
   today nothing in the game would read it, and the PoC would need a second ring source next to parks. Rejected
   for now.
3. **Pave everything in the building/road band.** That is what the 25 m rule already does.

## Design

`classify(tags)` returns `(kind, ground)`. Its order is:

1. `building` in tags → `None` (unchanged).
2. Parks and gardens (unchanged).
3. `place=square` (unchanged).
4. `highway=pedestrian` and `area=yes` → `("pedestrian", ground)`.
5. Any `area:highway=*` → `("area_highway", ground)`.
6. `amenity=marketplace` → `("marketplace", ground)`.
7. Anything else → `None`.

For kinds 3 to 6 the ground is the same function of `surface`: a `GRAVEL` value gives `gravel`, a `GRASS` value
gives `grass`, anything else (or no tag) gives `paved`. The existing square branch is refactored into a shared
helper `_hard_ground(surface)`.

`read()` must see these areas: its `KeyFilter("leisure", "place")` becomes
`KeyFilter("leisure", "place", "highway", "area:highway", "amenity")`. `classify` still decides which assembled areas
are kept, so the closed highway ways the wider filter lets through are dropped there unless they carry `area=yes`.
`MIN_AREA` (150 m²) applies unchanged: smaller patches are almost always within 25 m of a road and already paved.

The JS needs no change: `parsePark` keeps any `kind` and only validates `ground`
(`zuerich-parks.js:13-17`), and nothing in the PoC reads `kind`.

## Rollout

The pipeline runner has no OSM extract, so the PR changes code, tests and docs only. Afterwards someone with the
cut (on `agent-jobs`) re-runs `parks_osm.py` for `tests/fixtures/poc-zuerich/parks.json` and the page's tiles
(`poc/webgpu-zuerich/README.md:292-299`). That is a manual follow-up, written into the README's parks section.

## Left to the builder

- The README wording.
- The test names, in the existing `test_parks_osm.py` style.
