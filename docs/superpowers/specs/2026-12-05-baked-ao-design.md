# Baked ambient occlusion for the Original style (#1366)

## Intent

Buildings and ground look flat. Nothing darkens where a wall meets the ground, in an inner corner or under an eave.
MM2-era games solved this with baked lighting, not with real-time effects. This issue bakes a simple ambient
occlusion term at build time: into the wall vertex colours, plus one thin "contact strip" on the ground around each
building. Only the Original style shows it. Run-time cost is one small transparent mesh per shown era layer and
some extra wall vertices; no shader hook, no texture.

## Decisions (maintainer, 2026-12-05)

1. **Original only, baked into the existing `color` attribute.** `colorize` writes it (`index.html:2240`). Original
   multiplies it into every role: `MeshLambertMaterial({ map, vertexColors: true })` (`index.html:4499`). Smooth gets
   real shadows from #1369. Out of scope: the WebGPU PoC (`poc/webgpu-sisseln/`, it builds its own ground material)
   and the TSL port #1377. No `onBeforeCompile`, no new texture.

   **How Smooth stays unchanged.** Both styles share one geometry per role; only the material differs. Smooth
   switches vertex colours **off** for `road, roadOsm, roadPlain, motorway, grass, water, wall, wallDoor, plaster,
   rowHouse, bodenacker, bodenackerLoggia, hall, hallBand, wood, stone, retaining, gravel` (`index.html:4502`). It
   keeps them **on** for `roof, roofFlat, plasterWhite, glass, dome, field, meadow, tree`. So AO goes only into roles
   Smooth draws without vertex colours:

   `AO_ROLES = wall, wallDoor, plaster, hall, hallBand, rowHouse, bodenacker, bodenackerLoggia`

   Any other role keeps a shade of exactly 1. This matters: the Bodenacker parapet is a wall in role `plasterWhite`
   (`extrudeFootprint(..., 'plasterWhite', ...)`, `index.html:2593`), which Smooth tints by vertex colour. The role
   gate leaves it alone. A Playwright test asserts that Smooth has `vertexColors === false` for every role in
   `AO_ROLES`, so a later change to the Smooth table cannot leak AO into Smooth silently.

2. **Walls: foot, eave, concave corners; one mechanism.** Today `colorize(geo, c, darkBottom)` sets 0.72 on every
   vertex below a height. Only `box()` uses it (`index.html:2241`), with `dark > 0` at `:2404, 2407, 2508, 2644, 3015,
   3526`, roles `wall`, `wallDoor`, `rowHouse`, `stone` (all vertex-colour-free in Smooth). `darkBottom` is replaced by
   a per-vertex shade from one pure function `wallShade` (below). With `AO.foot = 0.28`, a box bottom vertex gets
   0.72 as today, so `box()` houses look the same.

   **Vertex rows.** A wall quad spans its full height with two vertex rows (`wallQuads`, `:2527`;
   `extrudeFootprint`, `:2425`). Interpolating a foot shade over 9 m of wall looks like a gradient over the whole
   wall, not a contact shadow. Decision: **split AO-role wall quads** into horizontal bands at the ground, at
   ground + `AO.footH` (1.0 m) and at eave − `AO.eaveH` (0.6 m). Heights outside the quad are clamped; bands with
   zero height on every column are dropped, so a storey piece far from ground and eave stays one quad. `box()`
   keeps its two rows (`THREE.BoxGeometry` only has uniform segments) and its coarse look.

   **Eaves.** Only walls under a roof overhang: in `gableHouseWalls` (`:2459`) the faces parallel to the ridge.
   `gable()` always runs the ridge along local x (`:2244-2249`), so these are faces `+z` and `−z` (`F[0]`, `F[2]`);
   for a hipped roof all four faces. Flat roofs have no overhang and get no eave term. Gable-end faces get none.

   **Concave corners.** Only `extrudeFootprint` rings can have them; `gableHouseWalls` draws the rectangle `b.rect`.
   At a concave ring vertex the wall gets one extra vertex column `AO.cornerW` (1.0 m) along the edge; the corner
   column is darkened by `AO.corner`.

3. **Ground: a contact strip, alpha-blended black.** The terrain grid is 16 m (`MESH_CELL`, `world.js:37`), too
   coarse. Each OSM building gets a band `AO.stripW` (1.5 m) wide around its footprint: alpha `AO.ground` at the
   wall, 0 outward. Material: `MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })` with
   vertex colour black and per-vertex alpha (colour itemSize 4).

   Rejected: `THREE.MultiplyBlending`. Fog breaks it: the fog colour is multiplied into the ground, so distant
   strips stay dark lines or tint. With alpha blending the result is `ground · (1 − a)` near, the same as multiply,
   and three.js fog fades it to the fogged ground far away.

   The strip is a normal role, `contactShade`, filed by `push()`. So it lands in the right era layer by itself
   (`parts`, `partsModern`, `partsPast`, `index.html:2239`, `3881-3883`) and is merged like every role.
   Heights follow `terrainH` (it returns the drawn surface, `:1871`), sampled every `AO.stripStep` (4 m) along each
   edge, lifted `AO.stripLift` (0.03 m). Depth offset: `contactShade: -3` in `SURFACE_DEPTH_OFFSET`
   (`world.js:1504`), between roads (−2) and decals (−4); `applyStyle` applies it (`:4507`). Smooth returns the
   same material with `visible = false` (as it does for `tree`), so the renderer skips it.

4. **Forest ground: dropped.** See Non-goals.

5. **Strength: one constant per effect** in `AO` (`foot`, `eave`, `corner`, `ground`). They act only where Original
   reads vertex colours, so they are Original-only by construction. Performance is checked with `__mm.gpuGeometry()`
   (`:6764`, vertices and bytes per role) and the visible strip meshes, not on a device.

6. **Seeded RNG order unchanged.** No new `rr()` / `rnd()` call. Wall shading and strips are deterministic
   functions of geometry and `terrainH`. The strip is built after each branch's `landmarkReplaces` check
   (`:2507`, `:2517`), after all draws.

7. **Tests:** pure math in `ao.js` with `tests/ao.test.mjs` (like `bodenacker6.js`), one targeted Playwright file.

## Goals

- Wall vertices of `AO_ROLES` are darker at the ground, under eaves and at concave corners in Original.
- Everywhere else the shade is exactly 1: the flat-lit MM2 look stays.
- A soft dark band on the ground around every OSM building in Original.
- Smooth looks exactly as before.
- `box()` houses keep today's foot darkening (0.72 at the bottom).

## Non-goals

- **Darkening under dense forest.** Forests are large polygons. The 16 m terrain grid cannot carry an edge
  gradient, and a transparent overlay over hectares of forest is a real fill-rate cost on the iPhone, against "no
  run-time cost". A later issue can paint it into the terrain's own colours if wanted.
- Smooth (shadows via #1369), the WebGPU PoC, the TSL port #1377.
- Roofs, gable-end triangles, attic windows, trees, props, bridges.
- Strips for landmark replacements (swissBUILDINGS3D GLBs) and for the hand-traced layout (`house()`, `church()`,
  `hall()`; their `box()` foot darkening stays).
- Strips that wrap road ribbons lifted above `terrainH`: where a road lies higher, the road covers the strip.

## Anti-goals

- Any visual change in Smooth.
- Shifting the seeded RNG sequence in `osmBuilding()` (`:2496-2523`).
- A shader hook, a new texture, or a new draw call in Smooth.
- The strip being hit by rays: `__mm.topAt`, `meshAt`, camera and wall rays must not see it.
- Shade below 1 outside the three wall zones.

## Design

### `ao.js` (pure, no three.js)

```js
export const AO = Object.freeze({ foot: 0.28, footH: 1.0, eave: 0.15, eaveH: 0.6, corner: 0.15, cornerW: 1.0,
  ground: 0.35, stripW: 1.5, stripStep: 4, stripLift: 0.03 });
export const AO_ROLES = new Set(['wall', 'wallDoor', 'plaster', 'hall', 'hallBand', 'rowHouse', 'bodenacker', 'bodenackerLoggia']);
export function wallShade(y, ground, eave, corner) {}  // product of the foot, eave (eave may be null) and corner (boolean) terms
export function wallRows(y0, y1, ground, eave) {}      // [y0, ground, ground+footH, (eave-eaveH), y1] clamped, non-decreasing, fixed length
export function wallColumns(len, concaveA, concaveB) {} // [0, (cornerW), (len-cornerW), len]; no inner column if len <= 2*cornerW
export function concaveCorners(ring) {}                 // boolean per vertex, any winding
export function stripOuter(ring, width) {}              // outward offset ring, miters clamped to 2*width
```

Foot term: `1 − foot` at or below `ground`, linear to 1 at `ground + footH`. Eave term: 1 up to `eave − eaveH`, linear
to `1 − eave` at `eave`. Corner: `× (1 − corner)` when `corner` is true.

### `index.html`

- `colorize(geo, c, shade = null)`: `shade(i) -> factor` replaces `darkBottom`. `box()` passes
  `(i) => wallShade(y_i, y + dark, null, false)` when `dark > 0`.
- One builder for AO wall quads used by `wallQuads` and `extrudeFootprint`: per wall it takes columns from
  `wallColumns`, ground per column from `terrainH`, rows from `wallRows`, drops empty bands, and interpolates UV
  linearly in u and y. The texture mapping is therefore identical to today. Roles outside `AO_ROLES` keep the
  single quad and shade 1.
- `wallQuads(walls, base, h, c, role, tile, below = 2, eave = null)`; a wall piece may carry `ca` / `cb` (concave
  ends). `gableHouseWalls` passes `eave = base + h` on eave faces. Its door plane (`wallDoor`) gets `wallShade` on
  its four vertices, so its bottom edge matches the wall beside it.
- `extrudeFootprint` computes `concaveCorners(ring)` once (after its winding fix) and passes the flags per edge.
- `contactStrip(ring)`: outer ring from `stripOuter`, each edge cut into `ceil(len / stripStep)` segments, vertices at
  `terrainH + stripLift`, colour `[0, 0, 0, alpha]`, `push('contactShade', geo)`. Pitched houses use the corners of
  `b.rect` (that is what their walls stand on); flat buildings, row houses and Bodenacker 6 use `b.ring`.
- `compactAttribute` keeps the alpha when the colour has 4 components (today it returns early, `:3862`), so the
  strip passes the `Uint8Array/4` colour check of `tests/test_gpu_geometry.py:33`.
- `roleMesh`: `contactShade` gets `castShadow = false` and `raycast = () => {}`.
- `STYLES.original.mat('contactShade')`: the strip material, `fog: true`. `STYLES.smooth.mat('contactShade')`: the
  same with `visible = false`.

### Cost

- Draw calls: `contactShade` is one mesh per era layer, like every role. Original draws +1 per shown layer: +2 in
  today's view (base and post-1952 layer), +2 in the 1952 view. Smooth: +0. Accepted by the maintainer on 2026-12-05 (one single mesh would show strips around later houses in the 1952 view).
- Vertices: AO-role walls about double (a storey wall touching the ground gains one or two bands). Smooth draws
  these extra vertices too, with no visual change. The strip adds about 6 vertices per 4 m of footprint edge.

### Debug hooks

- `window.__mm.ao() -> { AO, meshes: [{ layer, verts, visible, materialVisible }] }`
- `window.__mm.aoBuilding(id) -> { footMin, eaveMin, corners, flatShare, stripVerts } | null`, recorded while
  `osmBuilding` runs: lowest shade within 0.05 m of the ground, lowest shade at the eave, concave corners darkened,
  share of wall vertices with shade exactly 1, strip vertices.

## Tests

- `tests/ao.test.mjs` (node): `wallShade` values at ground, footH, mid-wall, eave, with and without corner; the box
  equivalence (below ground = 0.72); `wallRows` length, order, clamping; `wallColumns`; `concaveCorners` for a
  square (none) and an L (one, both windings); `stripOuter` for a square (13×13 from 10×10) and an acute spike
  (clamped).
- `tests/world.test.mjs`: a new test that `contactShade` lies between the road offset and `DECAL_DEPTH_OFFSET`.
- `tests/test_baked_ao.py` (Playwright, foreground): building values from `__mm.aoBuilding`; Smooth has no vertex
  colours on `AO_ROLES` and an invisible strip; strip meshes per layer and not raycast; vertex budget against a
  baseline measured on `main`.
- Existing tests that may need care (never edit one just to make it green):
  - `tests/test_gpu_geometry.py`: colour format `Uint8Array/4` for every role; total bytes ≤ 170 MB.
  - `tests/test_house_facades.py`, `tests/test_row_houses.py`, `tests/test_bodenacker6.py`: roles, doors and
    roof rays per building; the split must not move roles or doors.
  - `tests/world.test.mjs:1641-1655`: depth offset ordering and the frozen table.
  - Any test using `__mm.topAt` / `meshAt` / `rayHits`: stable only if the strip stays out of rays.

## Left to the builder

- Final strengths after a look in Original (keep `AO.foot = 0.28` unless the box look is meant to change).
- The id of an L-shaped flat building for the corner test (find one with `concaveCorners` over
  `data/world_hochrhein.json`).
- `renderOrder` of the strip if water or glass sort badly against it.
- Whether the strip mesh is indexed (`mergeRole` decides by size today).
