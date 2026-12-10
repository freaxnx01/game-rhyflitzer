# Schupfart runway: a mown grass strip, not a green paint stripe (#1677)

## Problem

The grass runway at Flugplatz Schupfart is drawn by `buildRunwayMarks` (`planemesh.js:121-132`) as one flat
`MeshStandardMaterial({ color: 0x8fb35a, roughness: 1 })` ribbon, 30 m wide, lifted 6 cm over `terrainH`. It has no
texture, no vertex colours and ignores the render style and the season, so it reads as a bright yellow-green paint
stripe on the meadow. Playtest after #1629: „Das Grün der Graspiste wirkt etwas unnatürlich."

## What is under the strip (measured)

- No field parcel covers the runway. The nearest parcels in `data/world_hochrhein.json` (`fields`) are a meadow north
  of it (z ≥ 4707), a meadow west of x = -1275 below z = 4603, and a cereal field / dry meadow south-east of it. The
  strip lies on the plain terrain, role `grass`.
- The terrain grass is drawn per style (`game.js:3835-3842`):
  - **original**: `MeshLambertMaterial({ map: TEX.grass, vertexColors: true })`. `TEX.grass` is the beige noise tile
    (`game.js:263`), tiled every 20 m in world axes (`uv = ((x - TGRID.x0) / 20, (TGRID.z0 + GD - z) / 20)`,
    `game.js:2433`). The vertex colour is the height ramp `groundCol(h, x, z)` (`game.js:2428`), `lo → mid → hi` over
    `sm(h / 90)`.
  - **smooth**: `MeshStandardMaterial({ color: snowy(SEASON === 'winter' ? WINTER_GRASS : '#7aa356'), flatShading: true,
    roughness: 0.95 })`, no map, no vertex colours.
- The runway's terrain height is 258-262 m along its whole length (`terrain_hochrhein.mmh`, probed at 5 points), so
  `sm(h / 90)` is clamped to 1 and `groundCol` is the constant `hi` colour (`#3f5a35`, winter `#6b6648`) on the strip.
  Forest blending does not apply (`free()` keeps the woods off the strip, `game.js:1363`).
- `TEX.meadow` (`game.js:265`, #506) already shows how mown bands are done here: 2 m bands at a quarter of the furrow
  contrast.

## Goal

The strip is the same grass as the meadow around it, mown short: a little lighter, with lengthwise mowing stripes.
It stays readable from the air and from the stand, without glowing, in both styles and in every season.

Non-goals: the edge boards and threshold bars, the strip's shape, width or lift, the airfield's data.

## Approaches

1. **Reuse the style's grass material, stripes as vertex shades (chosen).** The strip gets the current style's
   `grass` material (map + colour as the terrain), its base colour set to the terrain's colour on the strip, and a
   per-vertex grey shade that lightens the whole strip and alternates per 2.5 m lane. Both styles and all seasons
   follow for free, nothing new is drawn.
2. A dedicated canvas texture (grass noise + stripes). Rejected: a new `noise()` texture calls `rr()` and shifts the
   seeded layout behind it (#439, note at `game.js:255`); drawing it from `TEX.grass.image` avoids that, but the smooth
   style has no ground textures at all, so the strip would be the only textured ground there.
3. Only change the hex colour. Rejected: the flat untextured ribbon stays and the smooth/original mismatch stays.

## Design

### Pure numbers (`plane.js`, node-tested)

```js
export const STRIP = { lane: 2.5, lighten: 1.1, stripe: 0.04 };   // 12 lanes over the 30 m; shade = lighten * (1 ± stripe)
export function laneShades(width = RUNWAY.width, cfg = STRIP) → number[]   // one shade per lane, even lanes brighter
```

`laneShades(30)` → 12 values alternating `1.1 * 1.04` and `1.1 * 0.96`. Width not a multiple of `lane` → `ceil`
lanes, the last one narrower (geometry clamps to `width / 2`).

### Geometry (`planemesh.js`)

`buildRunwayMarks(terrainH, groundUV, material)`:

- The ribbon is built lane by lane: for each of the `laneShades` lanes a strip of quads between `cross = -half +
  k * lane` and `min(half, -half + (k + 1) * lane)`, sampled every 10 m along as today, vertices **not shared between
  lanes** (crisp stripe edges). Attributes: `position` (terrain + 0.06 m), `uv` from `groundUV(x, z)` so the grass
  noise continues seamlessly from the terrain, `color` = the lane's shade as grey `(s, s, s)`, `computeVertexNormals`.
- The strip uses the `material` passed in; `g.userData.strip = strip` so the game can swap the material.
- Boards and threshold bars unchanged.

### Material (`game.js`)

- `groundCol` and its `GC` colours move from the terrain block (`game.js:2428`) to module scope just above it (a
  scope move, no change in behaviour), so `buildPlane` can read the terrain's colour.
- New `runwayMaterial()`: `STYLES[styleKey].mat('grass')`, then `m.vertexColors = true`, `m.polygonOffset = true`,
  `m.polygonOffsetFactor = m.polygonOffsetUnits = -2`, and in the original style `m.color = groundCol(terrainH(mx, mz),
  mx, mz)` for the runway midpoint (the vertex colour the terrain would have there; constant on the strip, see above).
  The smooth style's material already carries the flat grass colour.
- `buildPlane` calls `buildRunwayMarks(terrainH, (x, z) => [(x - TGRID.x0) / 20, (TGRID.z0 + TGRID.GD - z) / 20],
  runwayMaterial())` — the terrain patches' own UV formula (`game.js:2471`; `TGRID.GD` is the grid depth,
  `world.js:39-41`).
- `applyStyle` disposes and replaces `PLANE.marks.userData.strip.material` with `runwayMaterial()` when the marks exist.
- Debug hook `window.__mm.runway()` → `{ lanes, shades: [min, max], sharesGrassMap, colour }` where `sharesGrassMap =
  strip.material.map === MESH.grass.material.map` and `colour = strip.material.color.getHexString()`.

### Tests

- `tests/plane.test.mjs`: `laneShades(30)` has 12 lanes, alternates, every shade in `[1.0, 1.2]`, mean ≈ `lighten`.
- `tests/test_plane.py`: one new Playwright test. In `original` the strip shares `MESH.grass`'s map; after
  `__mm.setStyle('smooth')` the strip has no map and its colour equals `MESH.grass.material.color`. Shades within
  `[1.0, 1.2]`. (The plane tests block the heightmap, so the look itself is checked by a screenshot in the PR.)

### Changelog

`[Unreleased]` → `### Fixed`, for the player, German: die **Graspiste** in Schupfart ist jetzt gemähtes **Gras** mit
Mähstreifen statt einer grünen Fläche.

## Assumptions

- **A1** [confirmed] How should the grass runway look? → „Gemähte Streifen": the same grass texture as the surrounding
  meadows, but mown short: a bit lighter, with lengthwise mowing stripes. The strip stays readable without glowing.
- **A2** [high] Stripes as per-lane vertex shades on the style's own grass material, not a new texture. Rejected: a
  `noise()` texture shifts the seeded layout (`game.js:255-257`, #439); the smooth style has no ground map
  (`game.js:3840-3842`).
- **A3** [med] The numbers: 2.5 m lanes (12 across the 30 m), the strip 10 % lighter, stripes ±4 % around that. The
  only repo signal is `TEX.meadow`'s "quarter of the furrow contrast" (`game.js:265`); the values are chosen to read
  from the plane's camera without glowing and are three constants in `STRIP` to tune.
- **A4** [high] The strip follows the style switch and the season/snow through the grass material it is derived from.
  Rejected: today's style-independent `MeshStandardMaterial` (`planemesh.js:132`), which is the cause.
- **A5** [high] One base colour for the whole strip in the original style (the terrain colour at the midpoint), not
  per-vertex. The ramp `sm(h / 90)` (`game.js:2428`) is clamped at 1 for the strip's 258-262 m, so it is exact there.
- **A6** [high] Edge boards and threshold bars stay as they are (`planemesh.js:134-139`).

## Consequences

- The strip's vertex count grows from 3 to 24 per 10 m row (about 1,300 vertices); still one draw call.
- Toggling the style (`toggleStyle`) now rebuilds one more material.
- In winter and under snow the strip turns dull with the ground instead of staying summer green (today's behaviour).
- `groundCol` becomes module-level; nothing else reads it.
