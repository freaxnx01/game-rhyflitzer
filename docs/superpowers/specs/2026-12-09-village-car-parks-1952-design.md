# Village car parks gone in 1952 - design (#1148)

## Problem

In the 1952 layer (Ctrl+Y) only the 3 car parks inside the Sisslerfeld industrial site are hidden (`pipeline/era_fields.py` `flag_site`). The other 227 Swiss car parks (villages such as Sisseln) stay as paved areas next to 1952 houses and read as modern.

## Finding

The game side needs no change. `parkingMeshes` (`game.js:2200-2216`) already puts every lot with `modern: true` into the time layer (`ERA_COLLECT`, `ERA.lots++`, sign into `ERA.group`, bay lines into `ERA.group` via `parkingLines`). So this is a pure data retrofit: set `modern: true` on more `parking` lots in `data/world_hochrhein.json`.

Data probe (2026-12-09): 468 lots, 230 with the centroid inside `pipeline/ch_outline.geojson` (Swiss side), 3 already `modern` (site). Of the other 227, 2 overlap an old (non-`modern`) Swiss building footprint by more than 1 m2 (ids 165986618, 1059985256); 225 do not.

## Rule

A Swiss car park (ring centroid inside the CH outline) is `modern` unless its ring overlaps an old building footprint by more than 1 m2 (a yard or forecourt that belongs to a house that stands in 1952). German side: unchanged, as in the #530 spec. Site lots stay `modern` by the existing rule (precedence: site first, then the village rule on the remaining lots).

Rejected: keeping lots near a kept road. Probe: 59 non-`modern` lots sit within 6 m of a kept road, almost all street-side or service-road bays; a road existing in 1952 does not mean its bays did. Rejected: keeping lots within 5 m or 15 m of an old house: that is exactly the case the tester complained about (paved area next to 1952 houses).

## Where

New function `flag_village_parking(world, swiss, min_overlap=1.0)` in `pipeline/era_fields.py`, called by `apply` right after `flag_site` (flag_site clears stale flags on lots outside the site, so the village rule must run after it). `apply` gets an optional `outline_lv95=None` argument; `main` passes `ch_outline.geojson` (new `--outline` option, same default as `era_1952.py`). With `outline_lv95=None` the village step is skipped, so existing callers keep working. Idempotent like the rest of the step.

Reuse `_outline_to_game` and `_load_outline` from `era_1952.py`; "old building" = building without `modern` whose centroid is inside the outline.

## Consequences

- `window.__mm.era().parkingHidden` goes from 3 to 228.
- Trees still stay off the hidden lots (`parkingIndex`, `game.js:2855` reads all lots), so a 1952 empty patch stays tree-free. Accepted.
- A hidden lot shows terrain or the surrounding ground colour in 1952, no new grass/field mesh is added.
- Bay lines, lot signs (`parkingSign`) and the lot mesh vanish together.
