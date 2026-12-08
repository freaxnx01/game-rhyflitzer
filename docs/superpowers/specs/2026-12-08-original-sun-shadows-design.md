# Real sun shadows in the Original look (#1435)

## Why

Original should look richer. Houses, trees and the car should throw visible sun shadows on roads and meadows, the way Smooth already does (#1369). This follows #1366 (baked AO) and #1374 (HDRI ambient).

## Measured cause (2026-12-08, GPU browser, Radeon Vega 11, Hauptstrasse house 20)

- **The pipeline works.** With `STYLES.original.shadows = true`:
  - `renderer.shadowMap.enabled` and `sun.castShadow` turn on;
  - the shadow map exists;
  - 21 programs recompile;
  - every role mesh (grass, meadow, roads, walls, ...) has `receiveShadow`.
- **The shadow is too weak to see.** The cause is the light mix (`hemi 0.95`, `sunI 0.75`), where a shadow only removes the sun's share. In the patch beside the house, the grass goes from 51 to 34 grey levels (−22 % to −33 %) on already dark textures. With a stronger sun (2.0 / 0.4) the same patch drops by 60 % and the shadow is plain to see.
- **Frame time:** the median is 16.7 ms (60 fps, vsync) with and without the shadow map, and p95 is unchanged. Smooth already ships the same shadow pass.

## Decisions (by the user, 2026-12-08)

- **Strength "Mild":**
  - `sunI 1.0`, `hemi 0.76`;
  - the shadow edge softened with `sun.shadow.radius = 3`.
  - Brightness on flat ground stays the same: `0.95 + 0.75·0.743 = 1.507` today, `0.76 + 1.0·0.743 = 1.503` after (sun elevation from the offset (−300, 400, −200), cos = 0.743). The shadow removes about 49 % of the flat-ground light (37 % today), which shows as about 33 % darker on screen.
- **AO contact strip at 60 %:** the `contactShade` material in Original gets `opacity 0.6`. The wall foot keeps its contact line without doubling up with the real shadow.

## Calls made in enrichment

- The car's shadow decal in Original drops from 0.55 to 0.3, Smooth's value. With a real shadow map the decal is only contact darkening (the same reasoning as the `carShadow` comment in `game.js`); 0.55 on top of the real shadow would double it.
- Smooth's look stays byte-identical. Its `shadowRadius` is 1, the three.js default.
- The numbers live in a small module `sunlight.js`, so a node test can pin the brightness invariant.

## Non-goals

- No change to the sun direction, the shadow camera (±180 m, 2048²) or the shadow map type.
- No change to the HDRI probe coefficients or `PROBE_SHARE`.
