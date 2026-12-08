# Relief layer on the map: hillshade and contour lines (#802)

## Why

The maintainer asked (2026-11-09): "Haben wir die Möglichkeit, ein Höhenprofil auf der Karte einzublenden?" The game has a
measured terrain model (swissALTI3D, bare ground, see `docs/08-pipeline-terrain.md`), but the minimap and the full map
(hold Tab) show roads, water, buildings and places only. Apart from a faint green tint above 4 m, the map shows no hills.
A player cannot tell from the map that the road to Obermumpf climbs over the Chriesiberg, or where the Sonnenberg is.

Success: switch the relief on, and the hills around Stein, Obermumpf and Sisseln show on the map as shaded slopes with
contour lines. Roads and names stay on top and readable. Driving costs nothing extra per frame.

## Goals

- **Hillshade**: soft shading, light from the north-west, so slopes facing away from the sun are darker.
- **Contour lines** every **20 m**, with a bolder line every **100 m**, in metres above sea level.
- One **toggle**: a ⛰ button in the map bar, plus a row in the command search (F1 / Ctrl+P). Off by default. The choice
  is kept in `localStorage`.
- It shows on the **minimap and the full map** alike.
- It is **cached**: built once on first use, then painted only when the map's base-layer cache is rebuilt.

## Non-goals

- **Route height profile** (the issue's optional point): an elevation graph along the Navi or autopilot route, with total
  climb and descent. That is a separate feature with its own UI. It is left for a follow-up issue.
- Height labels on the contour lines.
- A relief in the pipeline (a baked PNG per region).
- A new letter key. The keyboard is full (`game.js:4600`: G, Y, Ctrl+Y and nearly every letter are taken).

## Anti-goals

- A map where roads or place names become hard to read. The relief is painted **under** water, buildings, roads and labels.
- Any per-frame cost. A relief that is recomputed in `drawMap()` every frame fails the issue even if it looks right.

## How the map works today

- `drawMap()` (`game.js:8851`) blits a cached base layer `MAPBASE.cv`. It repaints that cache via `paintScene()` only when
  `needsRebuild(...)` sees a changed view, zoom, backing scale, **flags** string or `MAPBASE.ver` (`game.js:8852`).
  `flags` is `HUD.bounds` and `HUD.borders` as `'0'/'1'` today.
- `paintScene()` (`game.js:8710`) draws first the raster `mapShade` (an 800×400 canvas of 4 px cells, the green height
  tint, `game.js:8702`), then water, streams, buildings, roads, bridges, rail and labels.
- The base map space is 800×400 logical px; `MX(x)` / `MZ(z)` map world metres to it (`game.js:8690`); `mapCp(cv)` maps
  base px to cache px for the current zoom (`game.js:8708`). North is up: −z is north.
- `meshH(x, z)` (`game.js:714`) is the terrain mesh height in game y. `REAL.hdr.base` (`altitude.js:7`) turns game y into
  metres above sea level. Without a measured terrain (`REAL` null), there is no base.

## Approaches

1. **Built in the browser from `meshH`, cached, painted inside `paintScene` (chosen).** Sample `meshH` every 10 m over
   the map bounds once, on the first time the relief is switched on. From that grid, make a hillshade image (one canvas
   pixel per sample) and contour segments (marching squares) in world metres. `paintScene` draws both into the base-layer
   cache when the relief is on. Works for every region and for generated worlds. The pure math lives in a new
   `relief.js` that `node --test` can test.
2. **Baked in the pipeline as a PNG per region.** No sampling cost at runtime, but a pipeline change per region, a new
   asset per region to keep in sync, nothing for generated or uploaded worlds, and raster contours that blur at 8× zoom.
3. **Drawn every frame in `drawMap()`.** Simplest wiring, but fails the "no frame-time regression" criterion.

## Design

### `relief.js` (new, pure, no DOM)

- `RELIEF` constants: `cell: 10` (m), `minor: 20`, `major: 100` (m), `sunAz: 315`, `sunAlt: 45` (degrees),
  `maxAlpha: 0.45`.
- `RELIEF_STORE = 'mm.mapRelief'`, `reliefOnFrom(stored)`: on only for `'1'`.
- `sampleGrid(heightAt, x0, z0, x1, z1, cell)` → `{ x0, z0, cell, nx, nz, h: Float32Array }`.
- `hillshade(grid, sunAz, sunAlt)` → `Float32Array` in [−1, 1]. 0 is flat ground, below 0 is in shadow, above 0 faces the
  sun. Lambert shading with central differences. Azimuth is clockwise from north (−z).
- `reliefPixels(shade, maxAlpha)` → RGBA `Uint8ClampedArray`. Shadow is black with alpha `−v·maxAlpha`, light is white
  with alpha `v·maxAlpha/2`, and flat ground is fully transparent.
- `contourLevels(min, max, step)` → the multiples of `step` within [min, max].
- `contourSegments(grid, levels, base, major)` → `[{ level, major, segs: Float32Array }]`. Marching squares over
  `h + base`. Each segment is 4 floats (x1, z1, x2, z2) in world metres. A saddle cell uses the centre average to choose
  its pairing.

### Wiring in `game.js`

- `MAPRELIEF = { on, built, ms }`, with `on` read from `localStorage` (inside a try).
- `buildRelief()` runs lazily the first time `paintRelief` needs it. It samples `meshH` over `MB`, puts the hillshade
  pixels on a small canvas and keeps the contour segments. `base` is `REAL.hdr.base`, or 0 without measured terrain.
- `paintRelief(g, cv)` is called in `paintScene` straight after the `mapShade` blit. It draws the hillshade canvas over
  the world rectangle, then the minor and the major contours as one path each (warm brown, minor ~0.8 px at 45 % alpha,
  major ~1.6 px at 70 % alpha).
- `flags` in `drawMap()` gets a third character for `MAPRELIEF.on`, so a toggle rebuilds the cache once.
- `toggleRelief()` flips the state, persists it, updates the button's `aria-pressed` and shows a toast.
- UI: the button `#reliefbtn` in `#br .bar` after `#mapzoom`, a help row `data-cmd="action:relief"`, and
  `HELP_ACTIONS.relief`.
- Strings (en and de): `reliefOn`, `reliefOff`, `reliefTitle`, `keyRelief`.
- Debug hook: `window.__mm.relief()` returns `{ on, built, levels, segments, ms }`.

## Constraints

- Buildless, no new dependency. `relief.js` is an ES module next to the others.
- Tests: `node --test tests/relief.test.mjs` pins the math on synthetic grids: flat, a ramp and a cone.
- `CHANGELOG.md` gets an entry under `[Unreleased]`.

## Left to the builder

- Exact colours and line widths, if they read poorly in a real-browser look.
- Where exactly the button sits in the bar on the narrow phone layout (`index.html:180`).
