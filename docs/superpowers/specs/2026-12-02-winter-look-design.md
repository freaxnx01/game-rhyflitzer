# Winter look, December to February (#1302): design

## Intent

Since #1062 the game knows two seasons: `seasonFor(date)` (`trees.js:29`) returns
`autumn` for September to November and `green` otherwise, so on 1 December every
deciduous tree jumps back to summer green while the real Fricktal is bare and
dull. This adds a third season, **`winter`** (December, January, February): bare
deciduous trees, green conifers, and dull yellow-brown meadows and fields. Snow
is a follow-up (see Non-goals). Everything is decided **once at world build**,
exactly like the autumn palette; the frame loop does not know about seasons.

## Goals

- Bare, leafless deciduous trees (grey-brown twig crowns) in both tree styles:
  the solid instanced crowns (`smooth`) and the billboards (`original`); spruce
  stays green in both.
- Winter ground: terrain, meadow and field parcels in muted yellow-brown and
  bare-soil tones, in both styles.
- `?season=winter` as a test switch beside `?season=autumn|green`.
- The `green` and `autumn` seasons stay **bit-identical** (same geometry, colours,
  textures and seeded RNG sequence).

## Non-goals (this issue)

- **Snow** (dusting on meadows, roofs, trees; roads clear; only on some days).
  Decided: a separate follow-up issue. Sketch for it: an independent `snow`
  flag (not a fourth season), picked per calendar day from a hash so lowland
  snow stays rare; at build it lerps the winter ground colours and roof tints
  towards `#e9edf2` and adds a white cap to the spruce cone tiers and the bare
  crown tips; roads, water and gravel untouched.
- Spring (March to May) look; a winter sky/fog/light profile (Hochnebel); frost
  in the morning. Fruit on trees, leaves on the ground.
- Any change to #1078 (holiday greetings); it reads the date on its own.

## Anti-goals

- Per-frame work or a second colour source: no shader uniform for the season,
  no runtime re-tinting. Build once.
- Touching the seeded `rr()` sequence: a winter-only texture or geometry must
  not call `rr()`/`rnd()` (#439 lesson: the hand layout shifts).
- A different look for the 1952 layer: `ERA` (index.html:2114) reads no season
  and must not start to; its 1952 field strips go through `FIELD_KINDS` like
  today's parcels and so inherit the winter colours for free.

## Season model (`trees.js`)

- `seasonFor(date)`: months 11, 0, 1 -> `'winter'`; 8..10 -> `'autumn'`; else
  `'green'`. Local time, as today.
- `SEASON` in index.html accepts `winter` from `?season=`. **It moves up** to
  just before `const TEX = {}` (index.html:1289), because the winter tree
  texture and `TREE_GEO` (built at :3798, before today's `SEASON` at :3818)
  need it; a top-level `const` read before its line hangs the module (TDZ).
- `window.__mm.season` keeps reporting it.

## Trees

### Which species are bare

`SPECIES_SHAPE[s].winter` (a palette, like `autumn`) marks a species as
deciduous-in-winter: **deciduous, birch, poplar, fruit**. **Spruce has none and
stays green** (its cone geometry, colours and billboard tint unchanged).
Helper: `export function isBare(species, season)` -> `season === 'winter' &&
!!SPECIES_SHAPE[species].winter`.

### Twig colours (`treeColour`, season `'winter'`)

HSL varieties, picked by `u3` and jittered exactly like the other palettes
(hue +-0.04, saturation +-0.06, lightness +0..0.12). Low saturation
(0.06..0.18), lightness 0.26..0.44, hue 0.06..0.10 (grey-brown):

| species | winter palette (H, S, L) | reads as |
|---|---|---|
| deciduous | `[0.08, 0.14, 0.30]`, `[0.07, 0.10, 0.27]`, `[0.09, 0.18, 0.33]` | grey-brown, dark grey-brown, warm brown |
| birch | `[0.10, 0.08, 0.40]`, `[0.08, 0.06, 0.44]` | pale silvery twigs |
| poplar | `[0.09, 0.12, 0.30]`, `[0.08, 0.10, 0.27]` | grey-brown |
| fruit | `[0.07, 0.16, 0.28]`, `[0.06, 0.12, 0.26]` | dark gnarled brown |

### Solid trees: the bare crown (`treegeo.js`)

New pure `bareCrown(tier, seed)` in the same unit frame (base y 0, top y 1,
widest radius 1) and triangle budget as `lumpyBall` (`CROWN_BUDGET`: fine 80,
coarse 20), so `treeParts` and the instancing in `speciesMeshes` are untouched
and a bare crown fills the same volume the leafy one did.

- A branch is a **thin tapered blade**: one quad = 2 triangles from a base point
  near the crown's foot to a tip. A **primary branch** is two such blades
  crossed at 90 degrees around its axis (4 tris), so it has a silhouette from
  every side; a **secondary twig** is a single blade (2 tris).
- Primary branches start inside a small disc at the foot (radius <= 0.08,
  y 0..0.1) and go to tips on the upper crown shell: azimuth by the golden
  angle (`i * 2.39996`) plus a `dirHash` jitter, elevation 20..75 degrees above
  horizontal, length 0.75..1.0 (hashed). Width 0.09 at the base tapering to
  0.02 at the tip (unit frame; a 12 m deciduous tree then has 0.5 m limbs and
  0.1 m tips).
- Secondary twigs leave a primary branch at 55 % of its length, bend 25..40
  degrees outward and upward, length 0.35, width 0.04 -> 0.01.
- **fine**: 12 primary (48 tris) + 16 secondary (32 tris) = 80. **coarse**:
  5 primary = 20 tris, no twigs.
- Vertex colour as today: `brightness(y)` plus the per-face grain, so the
  crown tint from `treeColour` multiplies a lit top and a shaded foot.
- Deterministic: all jitter from `dirHash(direction, seed + i)`.
- `crownFor(species, tier, season = 'green')` returns `bareCrown` when
  `isBare(species, season)`, otherwise exactly what it returns today.
  `treeGeometries` passes `SEASON`.
- A blade is a single-sided quad, so in winter `TREE_MAT.crown.side =
  THREE.DoubleSide` (set once at build). The spruce cone draws double-sided
  too in winter; harmless. The wind patch (`treeK = position.y^2`) sways the
  tips as it sways leaves.

### Billboards (`original` style)

- New canvas `TEX.treeBare` 128 x 256, drawn only when `SEASON === 'winter'`,
  with a **local LCG** (seed 1302, the `TEX.concrete` pattern), never `rr()`:
  the trunk as in `TEX.tree` (`#5a3a22`, 12 px wide from y 150 to 256) carried
  up to y ~70 tapering to 4 px; 8 primary branches 4..6 px wide forking twice
  into 2..3 px twigs, colours `#5a4634`..`#3e2e22`; ~200 twig strokes 2 px,
  1 px lines avoided (the mip chain plus `alphaTest 0.5` would drop them).
  Transparent elsewhere. The crown region stays sparse so the sky shows
  through -- it is a bare tree, not a brown blob.
- `TEX.treeBare` and the atlas exist **only** when `SEASON === 'winter'`; the
  map choice happens inside `STYLES.original.mat('tree')` (it is rebuilt on
  every style switch), so green and autumn never see them.
- **Atlas**: `TEX.treeAtlas` 256 x 256 built in winter by `drawImage` of
  `TEX.tree.image` into the left half and `TEX.treeBare` into the right half
  (no redraw, no RNG). The `tree` material of the `original` style maps
  `SEASON === 'winter' ? TEX.treeAtlas : TEX.tree`; the leafy half keeps
  today's 128 px width, so green and autumn billboards are pixel-identical.
- Per tree a `bare` attribute (float 0/1; a `BufferAttribute` per vertex on
  the merged `treeBill`, an `InstancedBufferAttribute` per forest tile, built
  beside `trunkTint`) selects the half: the vertex shader does
  `vMapUv.x = vMapUv.x * 0.5 + bare * 0.5` after `#include <uv_vertex>`
  (three r170 names the map varying `vMapUv`). `bare = isBare(species,
  SEASON) ? 1 : 0`.
- `autumnBillboardShader` becomes `seasonBillboardShader`: patched when
  `SEASON !== 'green'`; the autumn trunk/crown split stays; winter adds the
  uv shift. `customProgramCacheKey` = `'tree-' + SEASON`. The `trunkTint`
  attribute is written whenever `SEASON !== 'green'` (today: `=== 'autumn'`).
  On the bare half every texel is brown (r >= g), so the shader's trunk branch
  tints it with the species' green-season tint (white or near-white) -- the
  twigs stay brown. Spruce keeps the leafy half and its green tint.
- `billShape` returns the green-season value for `'winter'` (no winter tint
  table). `billTints(species, 'winter', u)` returns the green crown tint and
  a **white trunk tint `[1, 1, 1]` for bare species** (birch `[1, 1, 0.82]`,
  poplar `[0.88, 1, 0.86]` and fruit `[1, 0.96, 0.86]` would otherwise tint the
  twigs yellow or green); spruce keeps its own tint on both.
- Spruce on the billboard keeps today's round-blob `TEX.tree` half with its
  green tint: that is its look in every season already.
- The only other tree source is `rooms.js` (the underground garden room,
  indoors): it stays green on purpose.

## Ground

All in index.html at build, keyed on `SEASON === 'winter'`; the textures
(`TEX.grass/field/meadow`) stay as they are (they are light multipliers over
the vertex colour and their `noise()` calls `rr()`).

| what | today | winter |
|---|---|---|
| terrain `groundCol` (index.html:2988) lo / mid / hi / forest floor | `#6f8a4a` / `#5d7a40` / `#3f5a35` / `#2f4a2c` | `#9a8f5e` / `#857c52` / `#6b6648` / `#5a4e3a` |
| `FIELD_KINDS` colours (world.js:1471) | per kind | cereal `#9a8a62` (stubble), maize `#8a7652` (bare), rapeseed `#7d925a` (young winter rape, dull green), root `#8d7b58`, fallow `#a39a6a`, bare `#8a6e4c` (wet soil), meadow `#9d9a5e`, meadowDry `#a89e62`, pasture `#99985c`, orchard `#8f8f58`, vine `#8b7d5a` |
| scatter fields in the hand layout (index.html:3060) | `#b9a86a` / `#8fa04e` | `#a09060` / `#8d8a5c` |
| `smooth` style flat colour (index.html:4354) `grass` only | `#7aa356` | `#9a9460` |
| traffic-island grass (index.html:2298, :3392) | `#8aa04e`, `#7aa356` | `#9a9460` |

Pure helpers in `world.js`, node-tested: `export function groundColours(season)`
-> `{ lo, mid, hi, floor }` hex strings (winter table above, else today's),
and `export function fieldColour(kind, season)` -> hex (winter table, else
`FIELD_KINDS[kind].color`).

Styles: in `original` every ground role draws texture x vertex colour, so the
terrain and parcel values above are what shows. In `smooth` the terrain
(`grass`) has **no vertex colours** (`vertexColors: false`, index.html:4354)
and shows its flat colour alone, so only that one flat entry changes
(`WINTER_GRASS = '#9a9460'`, also used for the traffic islands). `field` and
`meadow` in `smooth` multiply their flat colour (`#c2b06e`, `#8aa84f`) with the
parcel vertex colour; those flat tints stay as they are, so a winter parcel
comes out as today's tint times the winter `fieldColour` -- the same ratio
to the `original` look as in summer. Do not also darken the flat tints (a
double multiply makes the fields muddy).

Palette ranges stated in this document are for the table entries, before the
per-tree jitter (as the autumn tests check them).

## Verification hooks

- `window.__mm.winterLook = () => ({ season: SEASON, crownTris: { deciduous,
  spruce } /* TREE_GEO.single.crowns[s].attributes.position.count / 3 */,
  crownSide: TREE_MAT.crown.side, billMap: treeBill.material.map === TEX.treeAtlas
  ? 'atlas' : 'tree' })`.
- Node tests: `seasonFor` months, `isBare`, winter palettes (hue/sat/light
  ranges, spruce none), `treeColour('…', 'winter')`, `bareCrown` budget/frame/
  determinism, `crownFor(.., 'winter')`, `groundColours`, `fieldColour`.
- Playwright (one new test in `tests/test_trees.py`): `?season=winter` ->
  `__mm.season === 'winter'`, deciduous crown 80 tris and spruce unchanged,
  `crownSide` double, `billMap` `'atlas'` in the original style; and the
  default page (no query) still reports `seasonFor(now)`.

## Left to the builder

Exact blade winding and tip jitter inside the stated ranges; the branch
drawing routine of `TEX.treeBare` within the stated widths/colours; where the
`bare` attribute helper lives (beside `trunkTintAttribute`).
