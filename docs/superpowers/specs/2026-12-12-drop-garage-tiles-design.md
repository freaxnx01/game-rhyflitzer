# Drop the blank garage tiles (#1971)

## Why
`#csgarage` draws one blank 44 px square per vehicle; the name is only a `title` tooltip, useless on touch. The gallery (`#csgallery`, photo + name + class, type chips) and the ‹ › arrows already do the job. Owner decision 2026-12-12: remove the squares, keep the gallery.

## What changes
- `index.html`: remove `<div id="csgarage" class="cs-tiles"></div>` and the CSS rules `.cs-tiles`, `.cs-tiles button`, `.cs-tiles button[aria-pressed=true]` and the `.cs-tiles button:focus-visible` selector in the shared focus rule. Keep `.cs-garage`, `#csgaragelabel` ("Garage · N vehicles") and `#csgallerybtn`.
- `game.js`: the render line that fills `#csgarage` keeps setting `#csgaragelabel`; drop the tile markup and the `$('csgarage').onclick` handler.
- Tests: every test that clicks or reads `#csgarage button` switches to the gallery via one shared helper.

## Non-goals
No change to the gallery, the arrows, the multiplayer class filter (`pickableIds`) or `strings.js`.

## Approaches
- **Remove + test helper (chosen):** one place in tests knows how to pick a car.
- Keep hidden tiles for tests: dead UI kept alive for tests only; rejected.
