# Photo facade tiles by building type (#1368)

## Intent

Today every facade is a canvas texture drawn in code (`makeTex`, `index.html:1313`; `TEX.facade`, `TEX.facadeDoor`,
`TEX.plaster`, `TEX.hall`, `TEX.hallBand`, `index.html:1327-1332`, `1459`). MM2 used small, low-resolution
photo textures, so photo tiles make the Original style more authentic, not less. Smooth gets the same tiles at a
higher resolution.

This issue builds the **scaffold**: a tile tool in the pipeline and one material role pair per facade type in the
game. Each type falls back to today's canvas look until its tile exists. The photos themselves come later (a
follow-up issue), so merging this issue changes nothing on screen.

## Decisions (maintainer, 2026-12-05)

1. **No Mapillary pixel ships.** The Mapillary Terms (2024-02-15) put user images under CC BY-SA (some CC BY-NC-SA),
   ask for the Mapillary logo plus a link when downloaded images are served (§11), forbid the logo without written
   permission (§7) and forbid apps that "merely redistribute Content" (§11). That is too unclear to ship. The rectified
   crops of #1367 (`pipeline/facades.py`, `pipeline/facades_sisseln.json`) serve only as reference: which buildings
   represent which type, proportions, colours.
2. **Source: own photos.** CC0 libraries do not help: ambientCG's 31 "facade" assets are all glass skyscrapers
   (API probe 2026-12-05). The maintainer photographs 2-3 facades per type in Sisseln later.
3. **Types from the data the world file already has**, no new pipeline data. No GWR year or category is in the world
   file; only `palette`, `roof`, `h`, `modern` (built after 1952, `pipeline/era_1952.py`) and `use` (83 buildings).
4. **One material role pair per type** (window tile, door tile), separate small PNGs, `RepeatWrapping` as today,
   like the existing `rowHouse` / `bodenacker` roles. Rejected: one atlas with a `fract()` shader
   (`onBeforeCompile`): fewer draw calls, but one more shader hook for the WebGPU port (#1377) to carry, and mip
   bleeding at tile borders.
5. **Scaffold now, photos after.** Rejected: waiting with the whole issue until the photos exist.

## Goals

- A pure classifier `facadeType(b)` maps every OSM building to one of six types.
- Per type and variant, a window role `fac_<type>_<n>` and, for types that draw a door, a door role
  `fac_<type>_<n>Door`, used **only** when the tile manifest lists a tile for that type. Without a tile the building draws exactly as today: same roles, same colours, same
  geometry.
- Both styles: Original maps the 256 px tile (`MeshLambertMaterial`, like `wall`); Smooth maps the 512 px tile
  (`MeshStandardMaterial`) instead of its flat colour.
- A pipeline tool turns a photo plus four corner points into seamless tiles at both sizes.
- Attribution entry in `CREDITS.md` for the maintainer's own photos.

## Non-goals

- Taking the photos, and the follow-up that adds them (separate issue, see Follow-up).
- KTX2 / Basis compression: 12 PNGs of 256×192 are well under 1 MB and a few MB on the GPU; the issue's < 50 MB GPU
  budget is not at risk.
- New world data (GWR year, building category).
- Colour reduction of tiles (the issue lists it as optional; left out until the photos show it is needed).
- Landmark or hero buildings (Bodenackerstrasse 6, row houses): they keep their own roles.

## Anti-goals

- **Any visual change in this PR.** Same screenshots before and after while the manifest is empty.
- **Shifting the seeded RNG sequence.** `osmBuilding()` draws `rr()` / `rnd()` in a fixed order so every later
  building keeps its colours (comments at `index.html:2499-2500`, `2506`). Classification and variant choice must
  not call `rr()` / `rnd()`; a variant is picked from a hash of `b.id`.
- Overriding a tagged colour: a building with `b.fc` (#1316) keeps the canvas path, its colour tag wins.

## The six types

`facadeType(b)` returns, first match wins:

| Type | Rule | Today drawn by |
|---|---|---|
| `public` | `b.use` set (school, kindergarten, gym, station, werkhof) | `gableHouseWalls` or `extrudeFootprint` |
| `industrial` | `b.palette === 'industrial'` | `extrudeFootprint`, role `hallBand` |
| `farm` | pitched roof (`PITCHED.has(b.roof)`) and not `b.modern` | `gableHouseWalls` |
| `house` | pitched roof and `b.modern` | `gableHouseWalls` |
| `block` | flat, `b.h > 8` | `extrudeFootprint`, role `hall` |
| `low` | flat, `b.h <= 8` | `extrudeFootprint`, role `wall` |

Not typed (return `null`, always the canvas path): row houses (`isRowHouse(b)`), Bodenackerstrasse 6
(`isBodenacker6(b)`), landmark replacements (`landmarkReplaces`), buildings with `b.fc`.

The 1952 layer (`ERA_PAST` houses) draws through `gableHouseWalls` too; its houses are typed `farm`.

## Tile format

Each tile is one storey high. The window tile keeps today's UV contract so the wall code does not change shape:
`TEX.facade` is 256×192 px and holds **two** window columns, mapped with tile `[2 * fcw, rows.sh]`
(`index.html:2473`). A photo window tile is therefore one rectified window module placed twice side by side
(256×192, two modules of 128×192), seamless left/right and top/bottom. Smooth: the same layout at 512×384.

Flat-roof types today use `tile = [4, 3]` (`low`) or `[8, wallH]` (`block`, `index.html:2521`). With a photo tile,
`low` and `block` use `[2 * FACADE.half, FACADE.storey]` = `[4, 3]` (`world.js:1048`), one storey per tile row, so the
two window modules repeat every 4 m and every storey.

`industrial` is different: halls have no storeys. Its tile is one wall bay from ground to eaves, rectified to 256×256
(Smooth 512×512), mapped `[8, wallH]` as `hallBand` is today. In the tool manifest such an entry has
`"layout": "bay"`; its `quad` spans the whole bay and is not doubled.

`public` uses the layout of the branch that draws it: pitched like `house`, flat like `low` / `block` by `h`. Its
window tile has the normal two-module layout.

Per type, which roles exist:

| Type | Window role | Door role |
|---|---|---|
| `farm`, `house` | two-module storey tile | yes |
| `public` | two-module storey tile | yes, used only on pitched buildings |
| `low`, `block` | two-module storey tile | no (flat buildings draw no door today) |
| `industrial` | bay tile | no |

Door tile: the **door leaf only** (frame included), the size of `FACADE.door` (1.0 × 2.1 m, `world.js:1048`),
rectified to 96×200 px (Smooth 192×400) and mapped over the whole door plane (UV 0..1). Today's door plane maps into
the door region of `TEX.facadeDoor` (`index.html:2486`); photo door roles use full UVs instead. The plain plaster
column beside the door stays as it is.

Files in `textures/facades/`, `<n>` numbering variants from 1:

- `<type>_<n>.png`, `<type>_<n>@2x.png`: window or bay tile, Original and Smooth.
- `<type>_<n>_door.png`, `<type>_<n>_door@2x.png`: door tile, only for types with a door role.

A building picks variant `facadeVariant(b.id, count)` (a stable hash of the id modulo the count); a role is created
per variant at boot from `FACADE_TILES`.

## Manifest

`facadetiles.js` (ES module, imported in `index.html` like `bodenacker6.js`, `index.html:1111`):

```js
// #1368: photo facade tiles per type; a type missing here draws with the canvas textures
export const FACADE_TILES = {
  // farm: { variants: 2, door: true },   // textures/facades/farm_1.png, farm_1@2x.png, farm_1_door.png, farm_1_door@2x.png, ...
};
export function facadeType(b, { pitched, isRowHouse, isBodenacker6 }) { /* table above */ }
export function facadeVariant(id, count) { /* stable hash of the OSM id, no RNG */ }
```

Empty in this PR. The helpers it needs from `index.html` (`PITCHED`, `isRowHouse`, `isBodenacker6`) are passed in, so
the module stays testable under node.

## Game wiring

- In `osmBuilding()`, after the existing `rr()` / `rnd()` draws and the `landmarkReplaces` check, look up
  `t = facadeType(b, …)` and `tile = t && FACADE_TILES[t]`. Without `tile`, the existing code runs unchanged.
- With `tile`:
  - Pitched: `gableHouseWalls` takes the window role, the door role and the vertex colour as parameters instead of
    the literals `'wall'` / `'wallDoor'`. Photo roles get vertex colour white (`col('#ffffff')`, like `rowHouse`), so
    in Original the photo carries its own colour; the plaster plinth and bands keep `wc` and role `plaster`.
    Smooth walls carry no per-building colour today (flat colour, no vertex colours), and Smooth photo roles are a
    plain `map` with no tint, so nothing changes there either.
  - Flat: `extrudeFootprint` gets the photo role, white, and the tile size above.
- Roles `fac_<type>_<n>` and `fac_<type>_<n>Door` are added to both style tables (`STYLES.original.mat`,
  `STYLES.smooth.mat`, `index.html:4499-4502`). Textures load through `THREE.TextureLoader`, `SRGBColorSpace`,
  `RepeatWrapping`, `anisotropy = 4`, like `makeTex`. Original: `MeshLambertMaterial({ map, vertexColors: true })`.
  Smooth: `MeshStandardMaterial({ map: <@2x texture> })`, roughness as the Smooth wall.
- `applyStyle` already swaps every role in `MESH`, `ERA.mesh`, `ERA.pastMesh` (`index.html:4507`), so new roles need
  no extra code there.
- Debug hook: `window.__mm.facadeTypes()` returns the count per type and how many drew with a photo role, for tests.

## Pipeline tool

`pipeline/facade_tiles.py`, run by hand from the pipeline venv (numpy, Pillow, as `pipeline/facades.py`):

```
python -m pipeline.facade_tiles --photos <dir> --manifest pipeline/facade_tiles.json --out textures/facades
```

`pipeline/facade_tiles.json` lists per tile: `type`, `variant`, `photo` (file name in `--photos`), `quad` (four pixel
corners of one window module, one storey high, in the order top-left, top-right, bottom-right, bottom-left) and
optionally `layout` (`"storey"`, default, or `"bay"` for `industrial`) and `door_quad` (the four corners of the door
leaf, frame included). Steps per entry:

1. Rectify the quad with a homography, bilinear sampling: a storey module to 128×192 (`@2x` 256×384), a bay to
   256×256 (`@2x` 512×512), a door leaf to 96×200 (`@2x` 192×400).
2. Window and bay tiles: make them seamless by cross-fading the outer 8 % on each side with the opposite side
   (left/right and top/bottom). Door tiles are not tiled and stay as they are.
3. Storey tile: place the module twice side by side (256×192). Bay and door tiles are written as they are.
4. Write PNGs and print the file sizes.

Raw photos stay outside the repo (`--photos` points to them, e.g. on the NAS); only tiles are committed. A run with
an empty manifest writes nothing and exits 0.

The shared homography code is new; `pipeline/facades.py`'s `rectify` works from a Mapillary camera model, not from a
pixel quad, and stays as it is.

## Tests

- `tests/facadetiles.test.mjs` (node): `facadeType` for each row of the table, the `null` cases, first match wins
  (`use` beats `industrial`); `facadeVariant` is stable and in range.
- `pipeline/tests/test_facade_tiles.py`: rectifying a synthetic checkerboard quad gives straight lines; seamless
  edges match (left column == right column within a tolerance); output sizes; empty manifest writes nothing.
- One targeted Playwright check: with the empty manifest, `__mm.facadeTypes()` reports all buildings with 0 photo
  roles. A second check serves a test manifest through Playwright's `page.route` (the request for `facadetiles.js`
  answers with `FACADE_TILES = { house: { variants: 1, door: true } }`, the tile requests with fixture PNGs from
  `tests/fixtures/facades/`) and shows that the `fac_house_1` and `fac_house_1Door` roles exist in both styles. The
  game gets no runtime override for this.

## Follow-up (not this issue)

- Maintainer: photograph 2-3 facades per type in Sisseln, frontal, overcast light; a list of addresses per type comes
  from the #1367 reference crops.
- Follow-up issue: fill `pipeline/facade_tiles.json`, run the tool, commit the tiles, fill `FACADE_TILES`, add the
  credit line, check the look in both styles.

## Credits

`CREDITS.md` gets one line in this PR, so the follow-up only adds files: "Facade tiles (`textures/facades/`): own
photos by freaxnx01, Sisseln, licensed with the game".

## Left to the builder

- Exact hash function for `facadeVariant` (any stable integer hash of the OSM id).
- Where in `index.html` the texture loading lives (next to `TEX`, or lazily in the style table).
- Smooth roughness and whether the `@2x` tile gets mipmaps (default yes).
