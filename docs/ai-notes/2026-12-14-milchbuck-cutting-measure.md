# Milchbuck ramp cutting: what is actually drawn there (#2073)

Task 1 of the plan for #2073: reproduce the view the issue shows, measure the ground around the two
Milchbuck ramp mouths, and say which of the spec's three hypotheses (H1 slivers at the ring edge,
H2 the closing wall of portal 44, H3 a light in the air) the pictures and the numbers confirm.
Measured on 2026-12-15 against `main` at 0f1e387, over the committed `poc/webgpu-zuerich/data`.

Spec: [`docs/superpowers/specs/2026-12-14-zuerich-milchbuck-cutting-design.md`](../superpowers/specs/2026-12-14-zuerich-milchbuck-cutting-design.md).

The two mouths are **portal 37** (`hill`, Milchbucktunnel, tunnel 60 end 1, origin (-470.1, -1483.8),
floor 30.83, crown 36.33, face 15.5 m in, front -5.5) and **portal 44** (`open`, Wasserwerkstrasse,
tunnel 68 end 0, origin (-453.5, -1470.4), floor 31.53, crown 37.03, closing wall top 37.53).

## Pictures

`docs/ai-notes/screenshots/2026-12-14-milchbuck/`, 1920x1080, software WebGL (`PW_ALLOW_SOFTWARE_GL=1`),
camera held with `window.__poc.lookFrom`:

| Shot | View |
|---|---|
| `portal-37-street.png` | portal 37 from the street, eye 26 m in front of the mouth, 3 m over the apron |
| `portal-37-above.png` | portal 37 from 15 m over the apron, 16 m in front of the mouth |
| `portal-44-street.png` | portal 44 from the street, same geometry |
| `portal-44-above.png` | portal 44 from 15 m up |

## Numbers

### Ground across the two mouths (4 m tile heights, `tileHeightAt`)

`d` is metres into the hill from the mouth line, `lat` across it (`toWorld`).

Portal 37, ground in metres:

| `d` | -14 | -10.5 | -7 | -3.5 | 0 | 3.5 | 7 | 10.5 | 14 |
|---|---|---|---|---|---|---|---|---|---|
| 15.5 (face) | 38.48 | 38.36 | 38.13 | 38.10 | 37.89 | 37.89 | 37.68 | 37.49 | 37.30 |
| 12 | 36.02 | 35.56 | 36.47 | 35.03 | 36.88 | 37.05 | 37.09 | 37.08 | 37.19 |
| 8 | 32.15 | 32.12 | 31.60 | 32.04 | 32.33 | 32.51 | 34.17 | 33.52 | 34.24 |
| 4 | 31.33 | 31.19 | 31.04 | 30.88 | 30.74 | 30.76 | 30.35 | 31.00 | 30.27 |
| 0 | 31.39 | 31.25 | 31.11 | 30.94 | 30.79 | 30.61 | 30.41 | 30.18 | 29.95 |
| -5.5 (front) | 28.71 | 29.81 | 29.32 | 30.15 | 30.87 | 30.56 | 30.48 | 30.16 | 30.02 |

Portal 44, ground in metres:

| `d` | -14 | -10.5 | -7 | -3.5 | 0 | 3.5 | 7 | 10.5 | 14 |
|---|---|---|---|---|---|---|---|---|---|
| 12 | 26.12 | 28.64 | 31.47 | 34.98 | 38.71 | 38.72 | 38.73 | 38.73 | 38.77 |
| 8 | 25.88 | 28.31 | 31.37 | 33.74 | 36.13 | 38.09 | 38.73 | 38.74 | 38.80 |
| 4 | 24.78 | 26.86 | 29.70 | 32.00 | 34.00 | 36.64 | 37.98 | 38.69 | 38.78 |
| 0 (mouth) | 23.98 | 25.85 | 29.26 | 31.56 | **31.95** | 32.81 | 35.85 | 38.65 | 38.72 |
| -4 | 23.91 | 24.63 | 28.90 | 31.31 | 31.48 | 31.69 | 33.00 | 35.48 | 38.43 |

### Steps beside the wing walls (1 m samples, 1 m outside the ring, face to front)

| Portal | Name | Worst step between two 1 m samples |
|---|---|---|
| 32 | (footpath tube 55/0) | 1.54 m |
| 33 | (footpath tube 55/1) | 1.35 m |
| 37 | Milchbucktunnel | **1.30 m** (d 10.9, lat -8.0) |
| 38 | Uetlibergtunnel | 1.50 m |
| 39 | Uetlibergtunnel | 0.95 m |
| 40 | Ulmbergtunnel | 1.60 m |
| 41 | Ulmbergtunnel | 1.29 m |

Beside portal 37's left wing the ground falls from 38.11 m at the face to 31.18 m at d 5.5, i.e.
**6.9 m over 10 m**, and beside the right wing from 37.78 m to 30.9 m. No step between two 1 m
samples is above 1.6 m anywhere; the slope beside a hill portal's wings is steep but it is not a
cliff, and it is the real Milchbuck hill, not something the cut made.

### The drawn surface around portal 37

The terrain the page builds (`terrainSurface` over tile 7_2 with the committed `portals.json`):

- The cutting ring is cut **cleanly**: no triangle is left anywhere inside it, over the whole grid
  `d` 19.5 .. -9.5 by `lat` -21 .. 21 at 1 m / 1.5 m.
- 426 triangles lie within 30 m of the origin. The steepest edge of any of them is 1.55 m/m, and
  those steepest ones are whole 8 m² triangles 15 m outside the ring: the hillside itself.
- The cut does leave fragments at the edges: **34 of the 316 triangles within 26 m are under
  0.1 m²**, and the thin ones carry the full height span of the 4 m cell they came from -- the
  worst sits 0.35 m outside the right wing at d 8.9, lat 8.3 with an area of 0.19 m² and a height
  span of 4.21 m, a near-vertical shard.
- Beside the cutting, at `lat` -17 .. -21 and `d` 2.5 .. 12.5, a **second, narrow slot** of ground
  is missing: about 4 m wide and 10 m long. It is not part of the portal at all -- it is the
  footprint of tunnel 59's join end at (-452, -1472), where the ground stands 0.65 m over the tube's
  floor, under `KEEP.road` (4.5 m), so `tubeShapes` drops it.

### What stands in the missing ground

| Tube | At | Floor | Ground | Cover | Drawn ceiling top |
|---|---|---|---|---|---|
| 59 Milchbucktunnel | s 0 (the join at -452, -1472) | 31.49 | 32.14 | 0.65 m | 36.99 |
| 60 Milchbucktunnel | s 102 (inside portal 37's cutting) | 31.04 | 33.74 | 2.70 m | 36.54 |
| 68 Wasserwerkstrasse | s 0 (portal 44's mouth) | 31.53 | 31.95 | 0.42 m | 37.03 |

Nine metres further in, every one of them has 6.5 to 7.2 m of cover again. So each of these tubes
loses its cover for the first handful of metres only, and over that stretch its lining box -- walls
and ceiling, in the dark lining concrete -- stands up to 5 m proud of the ground beside it.

### Street lamps

Every lamp spot of the five tiles around the junction stands on drawn ground, and the three that
lie inside portal 37's ring stand on the apron the portal draws (`cuttingFloorAt` = 30.83):

| Lamp | Tile terrain | Base (`roadFloorAt`) | Over the terrain |
|---|---|---|---|
| (-469.4, -1491.8) | 30.91 | 30.83 | -0.08 m |
| (-470.6, -1487.0) | 30.63 | 30.83 | +0.20 m |
| (-463.0, -1490.9) | 34.71 | 30.83 | -3.88 m |

No street lamp base is more than 0.3 m over the ground anywhere near the two portals.

## Verdict per hypothesis

