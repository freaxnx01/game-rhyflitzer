# Zürich Brunnen-Sammler (#2686): design

Scope: `poc/webgpu-zuerich/`. The Hochrhein game is untouched.
UI: [`wireframe.md`](../../design/zuerich-brunnen-sammler/wireframe.md), [`flow.md`](../../design/zuerich-brunnen-sammler/flow.md).
**Implementation starts only after the owner approved both.**

## Intent

A reason to drive through all of Zürich: the city's real fountains are there to be discovered. It is the first fountain
mode; Brunnen-Jagd, Durst-Rallye and Foto-Rätsel may follow.

## Decided by the owner (issue text)

- Explore mode, built after the trams (#2685). Free driving, no timer.
- Undiscovered fountains are grey dots on the minimap, found ones are coloured by kind.
- A fountain counts as found when the car is within about 5 m. A small toast names kind, material and water on/off.
- Counter "143 / 975", also per Kreis. Figure fountains are special finds.
- Progress in `localStorage`. Strings in de and en.

## Measured (committed data, 2026-12-26)

- The tiles draw **975** fountains: 668 troughs, 160 columns, **147 figures** (the issue says 74). 935 have water.
- `data/fountains.json` has 1019 rows; 44 stand inside a building and are never drawn. Tile rows carry no number.
- Placing the 1019 rows one at a time with `placeFountains` gives exactly the 975 tile rows.
- Per Kreis (figures in brackets): 1: 127 (35), 2: 105 (32), 3: 117 (14), 4: 65 (2), 5: 34 (3), 6: 94 (13), 7: 136 (19),
  8: 57 (4), 9: 115 (14), 10: 78 (7), 11: 4 (2), 12: 37 (2). Six lie in no Kreis.
- 200 fountains are more than 40 m from the nearest drivable centreline. Whether a car can reach each one is not checked,
  so the game never promises that 975 / 975 is possible.

## Data: `data/fountain-index.json`

`{ "format": "FTI1", "fountains": [[number, x, z, kind, mat, water, kreis], ...] }`, about 30 KB, in the order of `fountains.json`.

- `number` is the city's fountain number (a string, unique). `x`, `z` are the placed, drawn position. `kreis` is 1-12, or 0
  for none. The other codes are those of the tile rows.
- Written by `tools/fountains.mjs index`, offline, from `fountains.json`, the tiles and the Kreis outlines in `jump.json`.
  Tile files do not change. It must run after every `apply`.

## Behaviour

- **Switch:** <kbd>C</kbd> or the chip. Off by default. The state is remembered (`zh-fountains-on`). The index is fetched when
  the mode first goes on, for a remembered mode after the first frame. A failed fetch shows a toast, leaves the mode off, and
  the next press tries again.
- **Find:** the car's centre is at most 5 m (in plan) from the fountain's centre. Speed does not matter.
- **No finds** while flying, during a patrol, or during a `__poc.drive` run. Beaming next to a fountain does count.
- **Progress:** `zh-fountains` holds a JSON array of numbers. Numbers survive a new bake. A number the index no longer has is
  kept but not counted. A broken value or blocked storage starts empty and never throws.
- Neither key is written at page load. `__poc.reset()` clears progress and switches the mode off.
- With the mode off nothing is drawn or counted, but progress stays.

## Approaches

- **Baked index, chosen:** all 975 with number and Kreis in one small file.
- Tile rows only: the total and the Kreise would be unknown until every tile was loaded, and there is no stable id.
- `fountains.json` in the browser: raw positions, up to several metres off the drawn stone, and 44 fountains that do not exist.

## Non-goals

The later modes and any hook for them, dots on the big map, sound, a reward for completion, a progress reset button,
marks on the 3D fountains, sharing progress between devices.
