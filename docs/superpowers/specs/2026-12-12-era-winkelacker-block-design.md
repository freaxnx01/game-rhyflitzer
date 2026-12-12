# Sisseln 1952: the Winkelackerstrasse block and the floating debug labels (#1961)

## Intent

In the 1952 view (<kbd>Ctrl</kbd>+<kbd>Y</kbd>, #530) a large flat-roofed block still stands at the east end of Sisseln,
among neighbours that are all gone. The debug height labels of the hidden neighbours keep floating in the air. Both
break the illusion of the 1952 village. The tester expects the block gone and the labels of hidden buildings hidden.

## What the reproduction found

Headless run (Playwright, swiftshader, era on, car placed at x 1872.7 / z −289.6), scanning every visible mesh vertex in
x 1850…1960 / z −400…−270:

- At 1877 / −310 (the buildings **199700570** and **1386043161** named in the issue) every wall, roof and contact-strip
  vertex sits in `ERA.group` and is hidden in 1952. Those buildings are **not** the block. Only their debug label
  sprites stay visible.
- The one building still drawn in 1952 is the `hall` + `roofFlat` geometry at x 1889…1910 / z −340…−390, in the
  always-on merged meshes. That is OSM building **171822637**: Winkelackerstrasse 2–8, flat roof, 11.9 m (DSM),
  54.7 × 19.5 m. It has **no** `modern` flag in `data/world_hochrhein.json`. It is ~80 m north-north-east of the car.
  Being beyond the 60 m label radius, it shows no label of its own, so the tester matched it to the nearest floating
  label, `2.5 m +0.1 dsm`.
- Why it is not `modern`: `pipeline/era_1952.py` keeps a building as old if any GWR register point inside its
  footprint (+2 m) is old (`_matched_verdict`, `pipeline/era_1952.py:43-48`). All four register entrances inside this
  footprint, EGID 586232–586235 (gklas 1122, multi-family house), carry **period 8011 (before 1919)** and no year. So
  the classifier did what it was told. A 55 m long, 12 m high flat-roofed four-entrance block built before 1919 in
  Sisseln is very unlikely. The register entry is the thing that is wrong.
- The debug labels come from `heightLabels(L.buildings)` (`game.js:9916`), gridded once and picked per tick
  (`game.js:9921`) with no regard to the time layer.

## Goals

1. In 1952 the Winkelackerstrasse block (171822637) is gone, with its colliders, like every other `modern` building.
2. In 1952 the debug height labels of `modern` buildings are not shown. Back in today's view they all return.
3. The pipeline keeps the correction: a re-run of `era_1952.py` does not bring the block back.

## Non-goals

- A general rule to second-guess GWR periods (e.g. "tall flat roof + period 8011 → modern"). It would flip
  buildings nobody looked at.
- Re-running the rest of the era chain (`era_traced.py`, `era_roads.py`, `era_fields.py`) or the whole OSM build.
- Labels for the traced 1952 houses (`era.houses`) or the future layer.

## Approaches

- **A — per-building override in `era_1952.py` + the flag in the world file (chosen).** A small
  `MODERN_OVERRIDES` map (id → reason) that `classify` applies to Swiss buildings after the register verdict, with a
  pipeline test, and the same `"modern": true` written into `data/world_hochrhein.json` by a JSON round-trip (the
  file round-trips byte-identically with `ensure_ascii=False, separators=(",", ":")`). Fixes the data where the era
  decision lives, and survives a re-run.
- **B — force-hide the id in `game.js`.** Rejected: the `modern` flag is read by the pipeline (roads, lots), the
  colliders and the jump list. A client-side exception would make the game and the data disagree.
- **C — change the classification rule.** Rejected: see non-goals. One known bad register entry does not justify
  changing the verdict for every building with a period but no year.

For the labels, a pure filter in `debug.js` (`eraLabels(items, modernIds, eraOn)`) used by the label tick in
`game.js`. `heightLabels` keeps its shape, so its existing test is untouched.

## Design

- `pipeline/era_1952.py`: `MODERN_OVERRIDES = {171822637: "#1961: Winkelackerstrasse 2-8, GWR period 8011 for all four
  entrances, but a 12 m flat-roofed block is post-war"}`. In `classify`, after the register and neighbour verdicts,
  every Swiss building whose id is in the map becomes `"modern"`. A `"de"` building is never touched.
- `data/world_hochrhein.json`: building 171822637 gets `"modern":true` as its last key, the way `apply` writes it.
  Nothing else in the file changes.
- `debug.js`: `export function eraLabels(items, modernIds, eraOn)` returns `items` unchanged when `eraOn` is false,
  otherwise only the items whose `id` is not in `modernIds`.
- `game.js` label layer: build `DEBUG_H.modern = new Set(L.buildings.filter(b => b.modern).map(b => b.id))` next to
  the grid, and in `tick` pass `eraLabels(gridQuery(...), DEBUG_H.modern, ERA.on)` to `pickLabels`. So the 40 label
  slots go to visible buildings in 1952.

## Constraints

- Buildless game: no new dependencies. Node tests via `node --test`, pipeline tests via pytest with shapely/numpy.
- The world file is one compact line of ~9.4 MB. Edit it only by the round-trip described, never by hand.
- `osmBuilding`'s seeded RNG sequence is unaffected: the building is still built, only into the time layer.

## Left to the builder

- The exact ray endpoints for the end-to-end wall check (confirm a `hall` hit today first, then assert none in 1952).
