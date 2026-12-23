# Zürich PoC: PBR ground detail up close (#2446, part 5/5 of #2439)

Refines section G of `2026-12-22-zuerich-aerial-ground-roofs-design.md` and builds on
`2026-12-23-zuerich-aerial-ground-page-design.md` (#2445, part 4). Where section G differs, this file wins.

**Status: blocked, no plan yet.** Part 4 is a spec without a plan or code, and the maps it draws do not exist: PR#2474 (#2444) is
an unmerged draft and the bake has not run. Part 5 edits the shader part 4 writes, takes its tone from part 4's colour, and has
to be tuned on part 4's result. What does not depend on that is settled below.

Evidence: PoC code at b032500a, `pipeline/ground_photo.py` on `feat/2444-zuerich-ground-maps`, the three 0.187.0 source, and the
colour maps of the candidate textures, looked at one by one. Nothing here was run in a browser.

## Intent

At car height asphalt, sett and paving should be told apart, while from the air the ground still reads as the aerial colour.

Non-goals: kerbs (new geometry), a new material class, KTX2, a new package, any change to the bake or to the roofs.

## Approaches

| | | |
|---|---|---|
| **Two array textures, one layer per material** (chosen) | one lookup by id, 2 sampler bindings | all layers share one size and format |
| Twelve single textures | simple loading | 12 sampler bindings and a chain of branches |
| More procedural noise | no files, no memory | sett and slab joints need a pattern per material; this is what the ground looks like today |

## Design

### 1. Texture set

Layer index = material id of `pipeline/surface_osm.py` (`MATERIALS`). The set is a **look decision for the maintainer**; this is the
recommendation. Sizes are the ones the source sites state.

| id | material | texture | tile size | seen |
|---|---|---|---|---|
| 0 | asphalt | ambientCG `Asphalt004` | none stated, start at 2 m | even, fine grain, no landmark that would repeat |
| 1 | sett | ambientCG `PavingStones070` | 1.15 m | rows of about 10 cm stones, **green moss in the joints** |
| 2 | paving | Poly Haven `concrete_pavement` | 1.8 m | 60 x 30 cm slabs with clear joints |
| 3 | gravel | ambientCG `Gravel023` | 1.5 m | rounded pebbles, coarse for `fine_gravel` and `compacted` |
| 4 | grass | ambientCG `Grass004` | 1.4 m | short lawn |
| 5 | soil | ambientCG `Ground054` | 3.5 m | even, compacted earth |

Looked at and dropped: `Concrete034` (a bare cast wall without joints, 2:1), `Ground037` (mostly moss), `Ground048` (dark mulch
with pale scraps that would show the tiling).

Files: `poc/webgpu-zuerich/assets/ground/<material>.albedo.*` and `<material>.nr.png`, 512 x 512, made once from the 1K downloads,
with a `LICENSE.md` naming asset, source URL and CC0 for each. A line in `CREDITS.md`.

### 2. Arrays

- Two `DataArrayTexture`s, 512 x 512 x 6, RGBA8, repeat wrapping, trilinear, `generateMipmaps`: 6 x 512 x 512 x 4 x 4/3 x 2 =
  **16.8 MB**.
- Albedo: `SRGBColorSpace`. Second array: `NoColorSpace`, R and G = normal x and y, B = roughness; z is rebuilt in the
  shader. Nothing goes in alpha: reading pixels back through a canvas premultiplies it.
- Images are decoded with `createImageBitmap` (`premultiplyAlpha: 'none'`, `colorSpaceConversion: 'none'`), read back through one
  512 px canvas, one layer per step, so no step breaks the 25 ms limit.
- Mipmaps: the 0.187 source generates them per layer on WebGPU (`WebGPUTexturePassUtils._mipmapCreateBundles` loops over the array
  layers) and with `gl.generateMipmap` on WebGL2. Read, not run.
- Until both arrays are complete, and for good when a file fails (one logged warning), a uniform detail weight is 0 and the ground
  looks exactly as after part 4. The arrays are created once for the page, not per tile.

### 3. Which material

- **Road material**: a per-vertex `sf` float, rounded in the shader. `addRoad` (`js/zuerich-roads.js`) appends it for ribbons and for
  the `areaFor` caps, as many values as vertices; `surfaceGeometrySteps` already takes extra attributes. An absent `sf` in the tile
  data is 0. `tunnel-apron`, `cutting-floor` and the tunnel floor use the same shader and get 0. The shipped tiles carry `sf` already:
  540 sett, 355 paving, 202 gravel, 7 grass and 8 soil roads, 10,408 without.
- **Terrain**: the tile's `.gm.png`, id = `round(r * 255)`, nearest filter, no mipmaps, `NoColorSpace`, bound per mesh the way part 4
  binds the colour map, with part 4's texture coordinates. The lookup is shifted by up to 1 m of noise so texel steps do not show.
- **Id 255 (building, water) and every id above 5 mean no detail.** The id is clamped before it is used as a layer, and the weight is 0.
- `.gm.png` is loaded here only if the maintainer accepts A6 of #2445. Then this part also owns its request, its own catch (a failure
  gives a 1 x 1 placeholder of 255), its disposal with the tile, and 0.26 MB per tile as `RedFormat` (12 MB at 45 tiles).

### 4. Sampling

- Coordinates are world xz divided by the material's tile size, so ribbon and terrain textures do not turn with the road.
- **Explicit gradients.** The derivatives of world xz are taken outside any branch, divided by the material's tile size, and passed
  with `.depth(id).grad(dx, dy)`. The sample sits inside the `If` of `fadedDetail`, where WGSL does not allow implicit derivatives, and
  the jump in tile size at a material border would otherwise pick a wrong mip there. Both shader builders of 0.187 emit
  `textureSampleGrad` / `textureGrad` with an array layer (read in the source).

### 5. Colour, roughness, normal

- `colour = aerial * mix(1, detail, weight)`. `detail` is the albedo's **linear luminance divided by the layer's mean linear
  luminance**, one factor for all channels, clamped to 0.4-1.8. Dividing per channel would keep the green joints of the sett. The
  means are constants computed from the decoded layers at load.
- The weight fades with the pixel footprint. Start values: full under 0.02 m, gone at 0.12 m for asphalt, grass, gravel and
  soil; gone at 0.3 m for sett and paving, whose joints are larger.
- The detail replaces part 4's asphalt grit where its weight is above 0; both together would double the grain. `mottle` stays.
- Roughness: the texture's value replaces the dry roughness by the weight. Wet film, damp stains and puddles are applied on top as today.
- Normal: planar mapping on a nearly horizontal surface, so tangent = +x and bitangent = -z for OpenGL-style maps (`NormalGL`,
  `nor_gl`): image row 0 is uploaded first, so v grows with z and the image's up is -z. The tilt is multiplied by the weight and by `1 - puddle`, so puddles stay a mirror.
- `emissiveNode` is not touched: the metre grid and the canyon bounce stay. Markings and tram rails are their own meshes on top.

### 6. Footways

No kerb and no separate footway tone: a kerb is new geometry. A footway differs from the carriageway when its `sf` does.

## Testing

- Node: `sf` count equals the vertex count for ribbons, caps and mixed tiles; id clamping with 255; the fade curve; the layer mean in
  linear space; a failed file leaves the weight at 0; `CREDITS.md` and `LICENSE.md` name every shipped file.
- GPU browser, WebGPU and `?webgl=1`: **first task of the plan: a two-layer check that the right layer and a small mip are sampled**.
  Then Limmatquai and Niederdorf at car height, the same spots from the air (no tiling), wet and dry, metre grid on; frame time
  against part 4, `renderer.info.memory` before and after.

## To unblock

1. Finish part 3: merge PR#2474, run the bake and commit the maps.
2. Finish part 4 (#2445), including the answer to its A6 (whether `.gm.png` moves here).
3. Confirm or change the texture set in section 1.
4. Remove `needs-human` from #2446 and run `/enrich 2446` again: it tunes the start values on part 4's result and writes the plan.
