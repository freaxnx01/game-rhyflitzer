# Ente: clean rear fender tail (#2362)

## Intent

In a side close-up (camera about 2.6 m away, low) the Ente's rear fender must end cleanly at the tail: no spike, no hole. The car's look from normal distance, its size and its wheels stay as they are.

## Cause (measured 2026-12-23)

The simplifier in `tools/prepare-duck.mjs` deletes parts of the painted panels. The original `assets/src/citroen_2cv.glb` is closed there; `assets/duck.glb` is not.

- `simplifyTo` runs every part with `error: 0.01, lockBorder: false`. The painted panels are single faces with open edges, so an error of 1 % of the car lets whole corners go.
- Both sides: a triangle behind the rear fender is gone (x -1.84..-1.71, y 0.48..0.67 m), the black underside shows through. Right side: the tail apron is cut diagonally to a point, which is the reported spike.
- #2130's double-sided materials cannot help: the faces are not in the file.

Method: the unchanged script rebuilt the shipped triangle count (30,747); an unsimplified build served as the reference; both were drawn with a small CPU rasteriser from the issue's camera. It was not looked at in the game.

"Lost paint" is the area, seen from the side, where the original shows paint and the candidate does not:

| Build | Triangles | Paint triangles | Lost paint left / right | File |
|---|---|---|---|---|
| shipped | 30,747 | 6,780 | 463 / 613 cm² | 838 kB |
| paint share x2.2 only | 31,125 | 6,784 | 483 / 529 cm² | 843 kB |
| paint error 0.001, share x2.2 | 30,802 | 7,956 | 85 / 48 cm² | 826 kB |
| **paint error 0.001, borders locked, aim 35,500** | **36,062** | **11,192** | **14 / 13 cm²** | **936 kB** |

## Approaches

1. **Tighter error and locked borders for paint, larger total budget (chosen).** Closes the tail, leaves no cracks along the fender seam, and no other material gets fewer triangles than today. Costs 5,315 triangles and 98 kB.
2. Tighter error only, same budget. Closes the tail but leaves hairline cracks along the fender seam.
3. Locked borders in the old budget. Clean paint, but coarser wheels and a damaged tail lamp housing.
4. Patch triangles into `duck.glb` by hand. Lost on the next rebuild.

## Decision

- `tools/prepare-duck.mjs`: `TARGET_TRIS = { min: 34000, max: 37000, aim: 35500 }`; paint (`extras.paint`) is simplified with error 0.001 and `lockBorder: true`, everything else as before.
- Rebuild `assets/duck.glb` with it, from a scratch folder, as the script's header describes.
- A node test on the triangle counts in the file. It cannot see a hole; it catches a rebuild that loses the paint panels again (6,780 before, 11,192 after).
- `assets/duck.LICENSE.md` gets the new count, `CHANGELOG.md` an entry.

## Limits that still hold

40,000 triangles (`tests/test_duck_model.py`), 1 MiB (`tests/test_credits.py`), 3.83 x 1.60 x 1.48 m, wheel centres and radius unchanged.

## Out of scope

- Re-taking `assets/attract/ente-1952.webp`: the defect is barely visible at that distance.
- The double chevron still readable on the grille, before and after this change.
- The other `prepare-*.mjs` scripts.
