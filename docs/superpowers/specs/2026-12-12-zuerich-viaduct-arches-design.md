# Zürich PoC: Im Viadukt arches under the rail deck (#1788)

## Intent

Tester feedback 2026-12-10 on the live Zürich PoC: at Im Viadukt (Kreis 5, LV95 2682041/1249116, world x −1334 z −1741)
the viaduct arches are drawn as houses with gable roofs and the rail line runs through the roofs. The viaduct should read as
a rail bridge: a flat deck on arches, no gable roofs poking through it.

## What the data says (measured during enrichment)

- The arches are 41 OSM footprints `Viaduktstrasse 21–97` (ids 3745289xx/3745290xx, `building=commercial`,
  `description=Im Viadukt, Bogen N`, OSM `roof:shape=flat` or `skillion`, `building:levels=2`), plus the Markthalle
  (`39607099`, `Limmatstrasse 180–231`).
- `pipeline/building_heights.py` measures them from swissSURFACE3D. Under a viaduct the surface model sees the **deck**,
  so the DSM ridge (`rh` 1.5–4 m) promotes them to `roof: "gable"` (`roof_shape`, line 56–63; only a tagged `hipped`
  survives the measurement, a tagged `flat` does not).
- Example, `374528975` (Viaduktstrasse 25) in `data/tiles/6_1.json`: ground 11.9, eaves 11.9 + 12.5 = 24.4, drawn ridge
  24.4 + `ridgeRise(7.78)` ≈ 27.4. The bridge track (`rail.tracks`, `kind: "bridge"`, index 28 in `data/tiles/5_2.json`)
  is seated at y ≈ 26.5 there, so the rails run through the ridge. The rail slab (`TRACK.slab` = 1.2 m) is drawn under it.
- Over the whole frame (all checked-in tiles), **45 buildings** have 2 or more samples of a `kind: "bridge"` track inside
  their footprint: the 41 arches, the Markthalle, Sihlquai 284, Pfingstweidstrasse 97, Hohlstrasse 328, Remisenstrasse 7.
  One more building has 2 raised samples of a `ground` track (5_5, id 111516675) and is not touched.
- The tiles are built on agent-jobs from `build/world.json` (README "Build commands"); that world is not in the repo, so the
  pipeline cannot be re-run in CI. The checked-in `data/tiles/*.json` are what the page serves.

## Trees on roofs

The issue also says trees stand on top of a building row nearby. Probed in the checked-in tiles 5_1…7_3: no park tree
stands inside a footprint, and no park tree crown (`parkTreeShape`) overlaps a roof within 14 m of the viaduct; the tiles
around it have no forests. The symptom is not in the data near the given spot, so this change does not touch trees. The
implementer records a look shot at the spot (`__poc.setPose`) in the worklog; if trees on roofs show there, that is a
follow-up issue with the shot, not part of this PR.

## Approaches

1. **Under-deck rule in the tile cut plus a one-off patch of the checked-in tiles (chosen).** A pure function decides, per
   building, whether a rail-bridge deck runs over it and, if so, draws it flat up to the deck's underside. `cutWorld` applies
   it (so the next regeneration keeps it), and a small node tool applies the same function to `data/tiles/*.json` now.
2. Pipeline fix in `building_heights.py` (a tagged `flat` beats the DSM ridge). Fixes the gable for the arches that are
   tagged, but not the height, not untagged arches, and needs a full regeneration on agent-jobs before anything changes on
   the page. Also flips every tagged-flat roof across all worlds: broader than this bug. Left as a possible follow-up.
3. Runtime fix in `zuerich-buildings.js` from the loaded tile's rail. A building's home tile often does not hold the bridge
   track over it (the arches are homed in 6_1, track 28 in 5_2), so the answer would depend on load order. Rejected.

## Design

- New pure module `poc/webgpu-zuerich/js/zuerich-under-deck.js` (no three.js, no DOM):
  - `deckSamplesIn(ring, tracks)`: the seat heights `ys[i]` of every `kind === "bridge"` track sample inside `ring`.
  - `underDeck(building, tracks, groundAt)`: with fewer than `MIN_DECK_SAMPLES = 2` samples inside, returns the building
    unchanged (same object). Otherwise `clearance = min(ys) − TRACK.slab − groundAt(ringCentre(ring))`. If
    `clearance < MIN_HEIGHT` (2.4, `zuerich-building-facts.js`) it returns `null` (the building is the embankment and is not
    drawn). Otherwise a copy with `roof: "flat"`, `h: round1(clearance)`, `rh: 0`, `deck: true`. The walls then meet the
    slab's underside: arches that the DSM measured lower are raised, higher ones lowered.
  - `underDeckAll(buildings, tracks, groundAt)`: maps and drops nulls; returns `{ buildings, changed, dropped }`.
- `cutWorld` (`js/zuerich-tile-cut.js`): after step 3 (rail prepared) and before step 4 (far boxes and homes), replace
  `buildings` with `underDeckAll(buildings, rail.tracks, groundAt).buildings`.
- New tool `poc/webgpu-zuerich/tools/under-deck-tiles.mjs`: reads every `data/tiles/*.json` and `.zth`, gathers all bridge
  tracks, applies `underDeck` to each tile's buildings with that tile's own ground (`parseZth` + `heightAt`), writes the
  JSON back (same key order, `JSON.stringify` without spaces like `tile-world.mjs`), and prints the changed and dropped ids.
  Idempotent: a building with `deck: true` already at its clearance is unchanged on a second run.
- `far.json` is not patched: the far boxes of these buildings keep their old tops (≤ 4 m higher) until the next regeneration.
- README (Bridges or Railway tracks section) and CHANGELOG `[Unreleased]` get a line.

## Goals / non-goals

- Goal: no gable roof under a rail-bridge deck; the arch row's top meets the deck slab; rails no longer pass through roofs.
- Non-goals: arch openings or arch geometry, a new viaduct model, the pipeline's tag-vs-DSM roof precedence, trees.
- Anti-goal: touching buildings that are not under a rail bridge (road bridges, ground tracks).

## Acceptance

- In the checked-in tiles, every building with ≥ 2 bridge-track samples inside is `roof: "flat"`, `deck: true`, and its top
  (ground + h) lies within 0.1 m under the lowest of those samples minus `TRACK.slab`.
- `374528975` (Viaduktstrasse 25) is flat with h ≈ 13.4.
- Every other building is byte-identical to before.
- `node --test tests/poc-zuerich-*.test.mjs` passes.
