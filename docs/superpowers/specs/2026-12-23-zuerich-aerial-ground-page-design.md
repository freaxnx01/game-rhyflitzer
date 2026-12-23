# Zürich PoC: the page shows the aerial ground colour (#2445, part 4/5 of #2439)

Refines section F of `2026-12-22-zuerich-aerial-ground-roofs-design.md`. Where the two differ, this file wins.

**Status: blocked, no plan yet.** The maps this part draws do not exist. PR#2474 (#2444) is an unmerged draft and carries no
baked data; the real bake is a post-merge step. The colour constants need the real maps to look at. Everything that does not
depend on the look of the maps is settled below, so the plan can be written as soon as the maps are on `main`.

Evidence: PoC code at ddb69443, the bake code on `feat/2444-zuerich-ground-maps`, and the three 0.187.0 source. Nothing here was
run in a browser.

## Intent

Up to now the ground is a grey or green guess per 4 m vertex. It should take the real colour of the place, on the tiles near
the camera and on the coarse ground behind them, without the photo's own light, cars or markings.

Non-goals: PBR detail and the material map (#2446), roofs (#1630), any change to the bake.

## Approaches

| | | |
|---|---|---|
| **Per-object texture on the shared materials** (chosen) | one `terrain` and one `roadSurface` material, the texture swapped per mesh | keeps "tiles never create materials"; relies on three's per-object binding update |
| One ground material per tile | from the material cache, as the photo facades | the fallback: safe, but two more materials per loaded tile, and the cache has no removal today |
| One texture array over all loaded tiles | a layer per tile | one binding, but fixed memory for the largest view distance and a layer allocator; not worth it for 45 tiles |

## Design

### 1. Loading

- `fetchTile` gets the tile's index entry. With `gnd` set it also fetches `tiles/<id>.gc.webp` and decodes it with
  `createImageBitmap` (`premultiplyAlpha: 'none'`, `colorSpaceConversion: 'none'`), off the main thread.
- The map's request and decode have their **own catch**: a failure logs a warning and gives `ground: null`. Inside today's
  `Promise.all` (`js/zuerich-tile-fetch.js:16`) it would fail the whole tile.
- The bitmap travels with the files. `detailJob` clears `layer.files` after `addTileSteps` (`js/zuerich-streamer.js`), so
  the tile record takes it over before the build starts.
- `.gm.png` is **not** loaded here: nothing in this part samples it. It moves to #2446.

### 2. Texture per object

- `texture(placeholder, uv).onObjectUpdate(({ object }) => object.userData.groundColour ?? placeholder)`.
  `TextureNode` inherits this hook from `UniformNode`, whose callback sets the node's value. The spec's earlier
  `userData(name, 'texture')` builds an inner `texture(null)` that takes no UV, and hands a mesh without the property
  `undefined`.
- Source evidence that the swap reaches the GPU: `NodeBuilderState.createBindings` clones non-shared bindings per render
  object, `NodeSampledTexture.update` compares the bound texture with the node's value, and the shared `Bindings._update` then
  updates the group. That code is common to the WebGPU and WebGL backends.
- This is reading, not a measurement. **The first task of the plan is a two-tile check on WebGPU and `?webgl=1`**; if it
  fails, use one material per tile.
- The placeholder is a 1 x 1 texture with **alpha 0**, and the shader mixes by the sampled alpha. A tile without a map then
  looks exactly as today, with no second shader. The placeholder has the same colour space, type, filters and `flipY = false`
  as the real maps, because some of these can end up in the compiled shader.
- One place at the end of `buildTile` sets `userData.groundColour` on every mesh with the `terrain` or `roadSurface`
  material. That includes `tunnel-apron` (`js/zuerich-tunnel-mesh.js:576`) and `cutting-floor` (`js/zuerich-cutting-mesh.js:63`).
- `createTunnelFloorMaterial` shares the road factory but gets no aerial colour: the photo there shows the ground above the tube.

### 3. Texture coordinates

`uv = fract((xz - grid origin) / 500)` from the parent spec is wrong and is replaced. A road belongs to one tile but may run past
its box: 131 of 39,525 road points lie outside their own tile, by up to 202 m. `fract` would show them the opposite side of
the tile, and it breaks the mip choice at every edge.

- Tile origin `o` from the `tileCell` attribute every tile geometry already carries (`cellToIJ`, `js/zuerich-tile-fade.js`).
- `t = clamp((xz - o) / 500, 0, 1)`, `uv = (0.5 + 511 t) / 512`: the bake's texel centres sit on the box edges. Row 0 is north,
  the smallest z, so v grows with z.
- Outside the box the weight fades to 0 over 4 m, back to today's procedural colour.
- Mip levels do not share edge texels, so the seam check needs a distant view as well as a close one.

### 4. Colour

- Terrain: the damped aerial colour replaces the vertex colour by the map's alpha. The `patch` noise goes with it, the finer
  `furrow` noise and the wet darkening stay.
- Road: the damped aerial colour takes the place of the asphalt pair's mean; the grit stays as a factor around 1. Wet
  darkening, puddles, roughness, normals and the canyon bounce are unchanged.
- `emissiveNode` is not touched, so the metre grid keeps working. Zebras, bike lanes and tram rails are their own meshes on top.
- `AERIAL_GAIN` acts on **linear** colour, because an sRGB texture reaches the shader decoded. The roof rule's
  `PHOTO_GAIN = 0.5` acts on sRGB channels; its rough linear equivalent is 0.22, the start value here.
- Open until the maps exist: the final gain, the share of grit that stays, and whether the road needs its own gain.

### 5. Coarse ground

Included in this part, else a near tile switches colour when it fades in. `coarse` is already its own cached material, so it
takes `ground-coarse.webp` as one ordinary texture.

- The map is cell-averaged (64 px per 500 m tile), so its UV is plain: `(xz - frame origin) / frame size`, without the half
  texel correction of the tile maps.
- The bake leaves a tile without imagery **black** in this map (`coarse_map` starts from zeros). Each coarse mesh therefore
  carries a weight from `index.tiles[id].gnd`; at 0 it keeps today's colours.
- A failed request leaves the coarse ground as today.

### 6. Lifecycle

- One texture per tile, shared by its meshes, disposed once with the tile; its bitmap is closed then too.
- The bitmap is also closed when the tile leaves the plan during its fetch, and when its build throws.
- The upload and mip generation happen at the first draw, not in a build step. The 25 ms build-step limit cannot see them, so
  the frame time while streaming is measured too.

### 7. Budget and credits

RGBA8 512 x 512 with mips is 1.4 MB per tile: 63 MB at 45 tiles. The parent's 1.66 MB includes the material map of #2446.
`CREDITS.md` and the PoC's `CHANGELOG.md` name SWISSIMAGE © swisstopo.

## Testing

- Node: the UV and weight arithmetic as pure functions (box edges, a neighbour's shared edge, 202 m outside); `fetchTile` with
  no `gnd`, with a map, with a failed map; one dispose per tile; bitmap closed on the two early exits; coarse weight.
- GPU browser, WebGPU and `?webgl=1`: two neighbouring tiles show their own colour; seams close and far; load, unload, reload
  returns to the same `renderer.info.memory`; frame time at the Limmatquai against main.

## To unblock

1. Merge PR#2474.
2. Run the bake, review it and commit the maps (`index.json` with `gnd`, `tiles/*.gc.webp`, `ground-coarse.webp`).
3. Remove `needs-human` from #2445 and run `/enrich 2445` again: it picks the constants on the real maps and writes the plan.
