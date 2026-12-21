# Zürich debug metre grid (#2418)

A debug overlay in the Zürich PoC (`poc/webgpu-zuerich/`) that draws a metre grid on the drawn ground, so bumps, kinks and steps in the terrain, road ribbons and bridge decks show as bent or broken lines. Default off; no rebuild when toggled.

## Decisions (maintainer, issue body, 2026-12-21)

- Kind: metre grid on the drawn surface (not a mesh wireframe, not contour lines). Thin line every 1 m, strong line every 10 m.
- Toggle: a key plus a switch in the debug window (F3 / Ctrl+D).
- Debug only: default off, no cost when off.

## Design

**Where.** The grid is a TSL colour added to `emissiveNode` of the two materials that draw the ground, both in `js/zuerich-materials.js`:

- `createRoadSurfaceMaterial()` (line 135): road ribbons, **bridge decks** (the deck is the road ribbon, `zuerich-roads.js:124`, `bridges.surfaceAt`), cutting floors (`zuerich-cutting-mesh.js:63`) and tunnel floors (`createTunnelFloorMaterial` wraps it, line 219), all via the shared `roadSurface` material.
- `createTerrainMaterial()` (line 413): the one ground mesh incl. pavements (`paved` attribute), and the coarse far terrain (`zuerich-tile-mesh.js:191`).

Not gridded: water, paint decals (zebra, markings, bike lanes), bridge slabs/parapets (`createStructureMaterial`), buildings, rails. A decal lies a few mm over the ribbon and simply covers the grid.

**How.** A helper `metreGridEmissive()` in `zuerich-materials.js`, from `positionWorld.xz`, uses the `fwidth` anti-aliasing the file already uses (`fwidth(positionWorld.xz)`, line 154):

- per period `P` (1 m, 10 m): `cell = positionWorld.xz / P`, `g = abs(fract(cell - 0.5) - 0.5) / fwidth(cell)`, `line = 1 - min(min(g.x, g.y), 1)`.
- The thin level fades out when a pixel covers more than 0.5 m (`smoothstep(0.5, 0.25, pixel)`), the strong level when it covers more than 5 m, so far terrain turns calm instead of aliasing to noise. The strong line is about twice as wide as the thin one.
- Colours: thin = cyan `0x00e5ff` at 0.9, strong = amber `0xffb000` at 1.6 (emissive, so it reads at every time preset incl. Mitternacht). The strong line wins where both cross.
- Switch: a new `cityUniforms.uMetreGrid` (`uniform(0)`). The code is `If(uMetreGrid.greaterThan(0.5), ...)` around the lookup, with the `fwidth` calls outside the branch (derivatives need uniform control flow). Off = one uniform compare per fragment on those two materials and no allocation. A toggle only sets `.value`: no material rebuild, no shader recompile.
- World x/z, not tile-local: the grid is continuous across tile seams, so a seam step shows as a kink in the line, and the ribbon on a slope shows the slope as stretched cells.

**Switch and key.**

- Key **K** (`KeyK`). Free: all `KeyX` / `DigitX` codes in `poc/webgpu-zuerich/js/*.js`, `heli.js`, `record.js`, `debug.js` and `index.html` were grepped on origin/main; used: A B D F G H J M N P R S T V W, 1-4, Tab, Space, arrows, `Backquote` (§), F3, Ctrl+D. K is plain (no Ctrl/Alt/Meta, not repeated), works with the window closed, and is ignored while the jump search field has focus (that field already swallows keys; the new branch sits in the same `keydown` handler as `KeyJ` and below its early returns).
- Debug window: a checkbox row "Raster 1 m / 10 m (K)" in `#debug` (`index.html`), wired in `zuerich-debug.js`. The panel copies on click, so the row stops propagation (as `#debuglinks` does).
- One state owner: `setMetreGrid(on)` in `main.js` sets the uniform, the checkbox and a `showSpotLabel` note; K and the checkbox both call it. Test hook `__poc.grid` (get/set).
- Pure helpers (node-testable) in new `js/zuerich-metre-grid.js`: `GRID_KEY`, `isGridKey(event)`, `gridStrings(lang)`, `GRID_PERIODS` (1, 10).
- Strings: `de` and `en` for hint, checkbox label, note, in `gridStrings`, applied on `gg-langchange` like `applyStreetViewStrings` (`main.js:534`). The hint bar gets `<kbd>K</kbd> Raster`.

**Backends.** TSL compiles to WGSL and GLSL alike; `fwidth` is already used by these materials on the WebGL2 path, so the grid needs no fallback. Checked by running the check on `?webgl=1` as well.

## Out of scope

Contour lines, wireframe, grid on water or decals, a persistent setting (the grid starts off at every load), grid size options.

## Assumptions

- **A1** [high] Emissive add, not a recoloured albedo. Rejected: `colorNode` mix, which wet-road and lighting would tint. `zuerich-materials.js:207` already adds the canyon bounce in `emissiveNode`.
- **A2** [high] World-space x/z grid, not tile-local. Rejected: per-tile UV, whose seams would hide exactly the step to find.
- **A3** [med] Paint decals stay un-gridded. Rejected: gridding `createCrossingMaterial` / `createRoadMarkingMaterial`; the bike-lane PR (PR#2414, #2378) is in flight there and the decals lie on the gridded ribbon anyway.
- **A4** [med] Key K works with the debug window closed. Rejected: K only with the window open (an extra state to explain; F3 stays the only way to the checkbox).
- **A5** [med] Colours cyan / amber. Easy to change in one place; judged on the GPU-browser screenshot.
- **A6** [med] `If` branch on a uniform, not `select`, so the lookup is skipped when off. Rejected: a shader variant per state (rebuild).

## Consequences

- Both gridded materials gain one uniform and a small branch; the gradient maths are computed even when off (outside the `If`), a few ALU ops.
- Shader hash changes for those two materials once, at load; no later recompiles.
- The roadSurface material is shared with tunnels and cuttings, so the grid shows there too.
