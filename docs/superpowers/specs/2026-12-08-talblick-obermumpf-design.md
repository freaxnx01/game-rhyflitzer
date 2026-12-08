# Viewpoint "Talblick Obermumpf" above Stein (design, #804)

Status: design, 2026-12-08. Enriched headless (`/enrich --quick --headless --accept-low`): no questions were asked, so
every decision below is the enricher's call, listed with its confidence in the issue's `## Assumptions`.

## Why

The maintainer drove up the slope south of Stein and found a view they liked (screenshot, 2026-11-09): from the
hillside above Stein, below Obermumpf, at car `x -1869.0 z 3258.7 y 230.6`, heading 353°, LV95 2637912 / 1263528. The
spot is between tree trunks, though. They want it to be a real **viewpoint** in the viewpoint hunt (#508), placed where
the view is open, reachable, and listed on the J list.

## What the terrain says (measured 2026-12-08)

Data probes against `data/terrain_hochrhein.mmh` (8 m grid) and the OSM forest rings in `data/world_hochrhein.json`.
World metres: `x = E − 2639781.3`, `z = 1266787.1 − N`.

- The screenshot spot `(-1869.3, 3259.1)` lies **inside** an OSM forest ring, ground 230.9.
- About 1.0–1.4 km north of it a **ridge** (ground ~215–225) stands between the slope and Stein. Terrain-only line of
  sight from any open spot within 700 m of the screenshot spot reaches **no** point of the Stein / Münchwilen /
  Sisslerfeld floor (targets: Bahnhof Stein, Ref. Kirche Stein, the Rhine at Stein, the Plattform, Münchwilen,
  Sisslerfeld). The first spots that see Münchwilen and the Sisslerfeld are on that ridge, ~1.4 km away, around
  `(-1625, 1875)`; none in the search sees Stein itself.
- What the slope **does** see, looking north as in the screenshot (heading 353°), is the Obermumpf valley below and, to
  the north-west (bearing ≈ −30°), Mumpf and the Rhine 3–5 km away. That matches "Mumpf on the left, Obermumpf" in the
  issue text.
- The best open spot near the screenshot spot is a **meadow clearing at `(-2080, 3140)`**, ground 238.7 (8 m above the
  screenshot spot), 242 m from it, **46 m from the nearest forest ring**, and open for ≥ 100 m in every direction from
  bearing −45° to +15°. LV95 ≈ 2637701 / 1263647.
- The meadow connects south to the open fields along the unclassified road OSM w36804065 (z ≈ 3600–3700) at a gentle
  grade (ground 239 → ~250). The residential forest road w374737886 is 152 m east, but 58 m lower (a ~39 % climb).

So the issue's first acceptance criterion ("free view over Stein, Münchwilen, the Sisslerfeld and the Rhine, ± a few
hundred m") cannot be met as written within a few hundred metres. This design keeps the **place and heading** the
maintainer actually liked and frames the view as what that slope sees: the Obermumpf valley towards Mumpf and the
Rhine. Moving to the ridge is the rejected alternative (see Approaches).

## Goals

- A fifth Hochrhein viewpoint, **Talblick Obermumpf**, at `(-2080, 3140)`, r 25 m, on the ground (no `aboveGround`).
- Its subject is **Obermumpf** (the village centre fixed point `(-2160.9, 2378.8)`, bearing −6°, 765 m) — the
  maintainer's heading 353° within 1°. Mumpf and the Rhine sit at the left edge of the frame (−29°).
- **No trees within 35 m** of the spot: neither the scatter trees nor the OSM forest trees.
- On the **J list** as "Talblick Obermumpf", Gemeinde Obermumpf, landing on the spot facing Obermumpf.
- Reachable by car across the open meadow from the south, and on foot.

## Non-goals

- No bench, sign or other prop at the spot.
- No change to the viewpoint scoring (`VIEW`), the album, or the notices.
- No terrain change, no wedge cut through the forest below the meadow.
- Not a second "Stein" viewpoint on the ridge (a follow-up if the maintainer wants the Sisslerfeld view).

## Approaches

1. **Meadow clearing near the screenshot (chosen).** `(-2080, 3140)`, 242 m from the screenshot spot, the view the
   maintainer saw, open in its own right. Costs: Stein and the Sisslerfeld are not in view (terrain).
2. **Ridge top above Stein, `(-1625, 1875)`.** Sees Münchwilen and the Sisslerfeld (not Stein's centre), ~1.4 km from
   the screenshot spot. Rejected: far outside "± a few hundred m", and it is not the view in the screenshot.
3. **Exactly at the screenshot spot, clearing the forest around it.** Rejected: it would need a large cut through an
   OSM forest ring to free the view, which the issue's "small radius" does not cover; the meadow 240 m away is open
   already.

## Design

### `viewpoints.js`

- `VIEWPOINT_DEFS.hochrhein` gets a fifth entry, appended last so the existing ids keep their indices:

  ```js
  { id: 'talblick', n: 'Talblick Obermumpf', at: { x: -2080, z: 3140 }, r: 25, subject: { x: -2160.9, z: 2378.8 }, subjectN: 'Obermumpf', clear: 35 },
  ```

- A def may carry `clear` (metres): a tree-free circle around its fixed `at`. Two pure helpers:
  - `viewClearings(defs)` → `[{ x, z, r }]` for every def with a numeric `clear` and a fixed `{x, z}` `at`
    (a landmark-key `at` is skipped: the world's anchors are not known that early).
  - `inViewClearing(clearings, x, z, rad)` → `true` when a circle of radius `rad` at `(x, z)` overlaps any clearing.

### `game.js`

- Next to `ADVENT_ON`, before `free()`: `const VIEW_CLEAR = L ? viewClearings(viewpointsFor(REGION)) : [];`
- `free(x, z, rad)` returns `false` when `inViewClearing(VIEW_CLEAR, x, z, rad)`. `free()` already filters both the
  scatter trees and the OSM forest trees (and props/houses), so one guard clears all of them.

### `landmarks.js`

- After "Dorfzentrum Obermumpf":
  `{ name: 'Talblick Obermumpf', gemeinde: 'Obermumpf', at: [-2080, 3140], look: [-2160.9, 2378.8] }` — J lands on
  the spot facing Obermumpf.

### Tests

- `tests/viewpoints.test.mjs`: five ids; the new entry's `at`, `subject`, `clear`; `viewpointsFor` → 5;
  `viewClearings` / `inViewClearing` cases.
- `tests/landmarks.test.mjs`: count 48 → 49 and the ordered name lists that include the Obermumpf group.
- `tests/test_viewpoints.py` (Playwright): totals 4 → 5, the result line's max 600 → 750, the 1952 "offered" count
  4 → 5 (Talblick is not modern).
- A Playwright check that no tree in `window.__TREES` / `window.__FOREST` stands within 35 m of the spot.

### Changelog

One player-facing line under `[Unreleased]` / `Added`.

## Left to the builder

- The exact 1952 offered count in `test_viewpoints.py` follows from the existing test's own arithmetic; read it there.
- Whether the meadow drive from the south road needs a `jump`/`look` tweak if J lands the car on a slope it slides on.
