# Zürich PoC: horizon ring and a drivable Uetliberg (#1657)

## Intent

The maintainer asked "können wir auch Uetliberg und Hügelkette haben?". Today the Zürich WebGPU PoC
(`poc/webgpu-zuerich/`) ends at its tile frame and haze fills the rest. From the Quaibrücke or from the air you see no
Uetliberg–Albis chain, no Zürichberg, no Pfannenstiel and no Alps: exactly what makes the place read as Zürich.

Two parts, both decided in the issue:

1. **Horizon ring** around the play area, not drivable: coarse swissALTI3D out to ~25 km with forest/meadow colouring
   (Uetliberg–Albis, Zürichberg, Pfannenstiel, Lindenberg), and the Alps as a distant silhouette.
2. **Drivable Uetliberg:** the road up, forest, the observation tower and Uto Kulm as real tiles, landmark candidates via
   ch-landmarks, inspected first.

## What exists (measured 2026-12-12 on `main`)

- **The summit is already inside the frame.** `data/coarse.zth` has its maximum, 478.4 m above base 392 (= 870.4 m
  a.s.l.), at world (−3876, 2512): tile `1_10`. Uto Kulm (WGS84 47.3494 / 8.4911) converts to LV95 2679524 / 1244816,
  world (−3851, 2559). The frame (#1551, `data/index.json`) is x −4376…4124, z −2628…3872.
- **The tower is a 52 m grey box today:** OSM building `334161815` in `data/tiles/1_10.json` (`h: 52`, rect centre
  −3830.1 / 2543.2, 16 × 16 m). The hotel Uto Kulm is building `640830946` (48 × 23 m, `h: 8.4`, centre −3867.5 / 2535.4).
  Neither is a landmark model (`poc/webgpu-zuerich/landmarks.yaml` has no Uetliberg entry).
- **The road up leaves the frame.** On the summit tiles there are only paths, steps and two unnamed 4 m service roads
  (`1_10`, 793–807 m). `Gratstrasse` and `Uetlibergstrasse` (4 m `service`, 788–816 m) are in tile `0_9`, and the west
  frame edge x = −4376 runs along the ridge at up to 796.6 m (`coarse.zth` west column max). Uetlibergstrasse comes up from
  Ringlikon (Uitikon), west of the frame. So "drivable to the summit by road" needs the frame to grow **west**, not south.
- **#1775** (open, `needs-enrichment`) extends the frame west to the Zürich city boundary at Schlieren: new columns on the
  west, origin and grid alignment kept, tiler re-run on agent-jobs. Ringlikon lies inside the frame's N range
  (z ≈ 1500), so a west extension by whole columns is the same operation this issue needs.
- **Fog:** `js/lighting.js` uses an aerial fog node (`createAerialFogNode`, Gaussian in `fogDensity · dist`), golden
  preset `fogDensity` 0.00072. At 6 km the scene fog is saturated; the camera far plane is 6000 m (`js/main.js:301`).
  Nothing drawn through the scene fog can show the Albis (8–10 km) or the Alps (50–110 km).
- **House pattern:** the main game's horizon backdrop (`backdrop.js`, #593/#617, `game.js:3056`) is drawn right after the
  sky with no depth test, scaled about the camera so 45 km fit inside the far plane, with its own distance and valley
  haze and earth curvature (`curveDrop`). Its self-occlusion is a painter's sort from the hole centre, which is only right
  for a camera near the centre; on the Uetliberg the PoC camera stands 500 m from the frame edge.
- Generated worlds got rock and snow tints on the backdrop (#1309 spec, `2026-12-11-generated-world-alps-backdrop-design.md`):
  rock from 1800 m a.s.l., snow from 2400 m a.s.l.

## Goals

- From anywhere in the frame (street level and air), the hills around the frame are visible as forest-and-meadow
  terrain out to ~25 km: Uetliberg–Albis to the south-west, Zürichberg/Adlisberg, Pfannenstiel, Lindenberg/Heitersberg,
  Lägern, the lake shores beyond the frame.
- The Alps (Glärnisch, Tödi, Säntis, the Central Swiss Alps) read as a pale silhouette on the southern horizon in the
  day presets, with correct parallax.
- The frame edge never shows a gap, a step or sky between the tiles and the ring.
- The car can drive from Ringlikon up Uetlibergstrasse/Gratstrasse to Uto Kulm, all inside streamed tiles.
- The observation tower and Uto Kulm are landmark models if swissBUILDINGS3D has them in a usable form.
- fps at the comparison spot (Limmatquai chase view, GPU browser) stays within 5 % of `main`.

## Non-goals

- Driving on the ring. The ring has no collision and no streaming; the car is still clamped to the frame box.
- Buildings, roads or trees on the ring. Settlements beyond the frame read as a grey-brown land-use tint, nothing more.
- The Uetlibergbahn (S10) up the hill, the cable car, the Felsenegg, the Albis ridge as tiles.
- Any change to the main game (`game.js`, `backdrop.js`): the PoC gets its own modules. Pure helpers from `backdrop.js`
  (`curveDrop`, `CURVE_R`) may be imported, as the PoC already imports `debug.js` and `world.js`.
- A night look beyond darkening the ring with the preset (no town lights on the ring).

## Anti-goals

- Washing out the city. The scene fog (`TIME_PRESETS.*.fogDensity`, `fogColor`) does not change. The ring and the Alps
  get their own haze.
- A ridge that shows through a nearer one, or the ring drawn over a building or the tile terrain.
- A slower start. The horizon loads after the first frame and the loading overlay never waits for it.
- Re-recording any fingerprint or tile-count baseline to make a change green.

## Approaches

1. **Backdrop-style ring with depth in the far slice (chosen).** One static ring mesh in two LOD bands plus an Alps
   ridge-curtain mesh, all drawn scaled about the camera (angles kept) and written into the last 0.1 % of the depth
   range, monotonic in true distance. The world always covers it, the ring occludes itself correctly from any camera
   position, and the far plane stays 6000 m. Own haze per vertex. Fits the house pattern (#593) and needs no change to
   the renderer, the post-processing chain or the scene fog.
2. **Raise the camera far plane to 30 km and draw the ring as ordinary terrain.** Simplest geometry, but the depth
   precision of the whole city drops (z-fighting on facades and decks at 6000→30000 far), the scene fog would have to
   thin out to let the ring through, and that washes out or un-hazes the city. Rejected.
3. **Painter's sort (as `backdrop.js`) with no depth.** Proven in the main game, but the sort is from a fixed centre. On
   the Uetliberg, 500 m from the frame edge, the Albis ridge next to the camera would be drawn under farther ridges.
   Per-frame re-sorting 380k triangles is too slow. Rejected.

For the Alps, a 360° skyline profile seen from the frame centre was rejected: across the 8.5 km frame its parallax is
up to ~5° at 60 km. **Ridge curtains** in true 3D positions keep parallax right at the same size.

For the Uetliberg road, **building on #1775's west extension** was chosen over a separate south/west extension here: both
re-run the full tiler and rewrite every data file, so two independent frame changes would collide on ~450 binary files.

## Design

### Data: `data/horizon.zhr` (new format `ZHR1`)

Built by a new pipeline script `pipeline/horizon_ring.py` on **agent-jobs** (16 GB) and committed.

```
"ZHR1" | uint32 LE header length (multiple of 4) | header JSON | per band: uint16 LE heights | uint8 classes | pad to 2
header: { version: 1, base, q: 0.1, hole: [x0, z0, x1, z1],
          bands: [ { x0, z0, w, h, step, off, hole: [x0, z0, x1, z1] }, … ],
          ridges: { layers: 3, az: 2880, from: 25000, to: 120000 },
          sources: [ … ] }
height = off + v · q   (q = 0.1 m; 0xFFFF = no sample, i.e. inside the band's hole)
class: 0 open, 1 forest, 2 water, 3 built-up
then the ridge block: float32 LE [layer][az] × (x, y, z)   (3 × 2880 × 3 × 4 B = 104 KB)
```

- **Band 0:** 50 m step, from the frame box out to 6 km beyond it (box x −10376…10124, z −8628…9872 for today's frame;
  derived from `index.json` frame, never hard-coded). Hole = the frame box. About 130k samples.
- **Band 1:** 200 m step, from band 0's box out to a 25 km radius around the frame centre (square, cut to the circle by
  marking samples beyond 25 km as no-sample). Hole = band 0's box minus one band-1 cell, so the bands overlap by one cell.
  About 45k samples.
- **Heights:** swissALTI3D (`terrain.swiss_tiles` with `gsd=2.0`, the existing STAC fetch), block-averaged to the band
  step, processed **tile by tile**: each 1 km tile is downloaded, reduced and deleted, so the cache never holds more than
  a few tiles (~2000 tiles over the 25 km disc). Heights relative to `index.json` `base`. swissALTI3D covers Switzerland only; the
  25 km disc reaches the German border in the north (~20 km), so samples with no swissALTI3D tile fall back to
  Copernicus GLO-30 (`backdrop.copernicus_dem`), shifted by the median difference over the overlapping band-1 cells
  (as `terrain.dgm_shift` does for DGM1). Copernicus is a surface model; the forest bias is accepted beyond the border.
- **Band 0 rim** (samples on the frame edge) take the exact `coarse.zth` heights there, so ring and frame meet.
- **Classes** from the OSM extract the frame build already uses (`osmium extract` of the band-1 box, `-s simple`):
  `landuse=forest`/`natural=wood` → forest; `natural=water`/`water=*`/`landuse=reservoir` → water;
  `landuse=residential|industrial|commercial|retail` → built-up; else open. Rasterised at the sample point.
- **Water flattening:** a water sample's height is set to the minimum height of its connected water component, so the
  Zürichsee beyond the frame is flat and meets the frame's lake.
- **Ridge curtains** (the Alps): Copernicus GLO-30 via `backdrop.copernicus_dem`, sampled at 250 m over the annulus
  25–120 km around the frame centre. For each of 2880 azimuths (0.125°) from the frame centre, march outward and record
  up to 3 **layers**: the global elevation-angle maximum, and the two strongest earlier local maxima that are at least
  1° lower in elevation angle and at least 5 km nearer. Each record is a true 3D point (world x, y relative to base,
  z), not an angle. Azimuths whose maximum is below the 25 km ring's own skyline from the centre store `NaN`.
- **Budget:** ≤ 1.0 MB raw for `horizon.zhr` (estimate ~0.65 MB: 175k samples × 3 B + 104 KB ridges). The script
  fails above it.

`ZHR1` gets its own `parseZhr` / `encodeZhr` in `js/zuerich-horizon-data.js`; `ZTH1` and `parseZth` stay untouched
(their length check is strict and their range is 655 m; the ring spans ~800 m).

### Runtime

New modules:

- `js/zuerich-horizon-data.js` (pure, node-testable): `parseZhr`, `encodeZhr`, `ringHeightAt(zhr, x, z)` (band 0 first,
  then band 1, `NaN` outside), `ringClassAt`.
- `js/zuerich-horizon.js` (pure): `ringGeometry(zhr)` → `{position, tint, index}` per band (quads with all four samples
  valid, vertex tint from class with the per-vertex mottle of `backdrop.js`), `curtainGeometry(zhr)` → a triangle strip
  per layer from each ridge point down to `y = 0` (the valley datum) with a tint from height (rock above 1800 m a.s.l.,
  snow above 2400 m a.s.l., blend over 300 m, as #1309), `horizonHaze(d, y, preset)` (the per-vertex haze, below),
  `HORIZON` constants.
- `js/zuerich-horizon-mesh.js` (three/TSL): `createHorizon(zhr, lighting)` → a `THREE.Group` of three meshes (band 0,
  band 1, curtains) with one shared `MeshBasicNodeMaterial`:
  - `fog = false`, `castShadow = receiveShadow = false`, `frustumCulled = false`, `raycast` disabled.
  - **Position:** the vertex is moved towards the camera by `HORIZON.scale` (0.2; 120 km × 0.2 = 24 km is still too far,
    so the scale per vertex is `min(0.2, 0.95 · 6000 / d)`, i.e. everything is drawn within 5700 m, angle unchanged), and
    lowered by `curveDrop(d)` on its true distance `d`.
  - **Depth:** `depthNode` = `1 − 0.001 · (1 − d / 130000)` in the renderer's depth convention (adapt the sign if the
    renderer uses reversed depth), i.e. the last 0.1 % of the depth range, monotonic in true distance. `depthTest` and
    `depthWrite` on. So ridges occlude each other correctly from any camera position, and any world fragment (depth
    < 0.999) wins.
  - **Colour:** the class tint lit by the sun direction from `lighting` (flat-shaded from screen derivatives, as #617),
    then mixed towards the preset's fog colour by the haze, and towards the sky horizon colour beyond 0.8 haze, so the
    far crests dissolve into the sky.
  - `renderOrder = −1`.
- **Haze** (`horizonHaze`): `distanceHaze(d) = min + (max − min) · (1 − exp(−max(d − d0, 0) / len))` with
  `d0` = the distance where the scene fog reaches 0.5 at the current preset (computed from `fogDensity`), `min` = 0.5,
  `max` = 0.97; `len` = 12 km for the ring and 35 km for the curtains (the Alps stay ~0.8–0.9 hazy at 60–90 km and still
  stand out of the sky); valley term as `backdrop.js` (`VALLEY.k` 0.9, `top` 350 m) for the ring only. The night
  presets (`dusk`, `night`) multiply the lit colour by the preset's ambient factor, so the ring goes dark with the city.
- **Main:** `main.js` fetches `horizon.zhr` after the first frame (`requestIdleCallback`-style, never in the
  `Promise.all` of `loadFrame`), builds the group and adds it to the scene. A failed fetch logs one warning and the page
  runs without a horizon. `applyPreset` calls `horizon.applyPreset(id)`.
- **Debug hook:** `__poc.horizon()` → `{ loaded, visible, bands: [samples, …], ridges, tris, ms, bytes }`.

### The seam at the frame edge

| What | How |
|---|---|
| Ring rim vs. tile terrain | Band 0's rim samples are the `coarse.zth` edge heights. Because the ring is depth-behind everything, a rim slightly below the edge shows the ring behind it, never sky. |
| Coarse tiles on the frame boundary | The tiler gives every coarse tile with an edge on the frame boundary an **outer skirt** 25 m deep on that edge (the inner skirts stay as #1551 computed them), so no thin crack between terrain and ring shows under a grazing view. |
| Detail tiles on the frame boundary | Same 25 m outer skirt on the frame-boundary edges. |
| Band 0 vs. band 1 | One cell of overlap plus a 30 m skirt on band 0's outer edge. |
| Water | The global water mesh ends at the frame; the ring's water class carries the lake on, flat, at its component's minimum height. |

### Frame edge collision

The car and the flight stay clamped to `index.frame` as today (`keepInBox`). The only new case is a steep slope at the
frame edge on the Uetliberg after the west extension: the clamp is a hard stop, so the car stops at the edge instead of
falling. No invisible wall mesh.

### Drivable Uetliberg

- **Frame:** this issue lands **after #1775**. Its first task verifies that #1775's frame covers the whole of
  `Uetlibergstrasse` from Ringlikon to the summit and `Gratstrasse`: in `map.json`, every polyline point of those names
  that lies within 3 km of Uto Kulm is at least 50 m inside the frame. If not, the plan adds the missing west columns
  with the same tiler run #1775 uses (`--lv95` west edge moved out by whole 500 m columns) before anything else.
- **Road:** `Uetlibergstrasse` and `Gratstrasse` are `service` roads, 4 m, already drawn by the tile road builder.
  Nothing to add except the check that they reach the summit.
- **Forest:** already in the tiles (`forests` on `1_10`, `0_10`, `1_11` …) with the per-tile tree scatter.
- **Landmarks** via the ch-landmarks skill, **inspected first**: add `uetliberg-tower` (OSM `334161815`) and
  `uto-kulm` (OSM `640830946`) to `poc/webgpu-zuerich/landmarks.yaml` with `select.point` from the OSM outlines (8 m
  inside, as the file's convention) and `expect` filled from the first inspection run. Also inspect the Swisscom
  transmitter mast on the Uetliberg as a candidate. A candidate becomes a landmark only if its swissBUILDINGS3D model is
  within 10 % of the expected height and looks like the object in the render (the observation tower is a steel lattice;
  a solid block of its envelope is acceptable, a missing or wrong-height model is not). A rejected candidate stays the
  OSM box and the README says why.

## Budgets

| Item | Budget |
|---|---|
| `horizon.zhr` | ≤ 1.0 MB raw (estimate 0.65 MB) |
| Ring triangles | ≤ 400k (band 0 ~250k, band 1 ~90k, curtains ~17k) |
| Draw calls | +3 |
| Build at runtime | ≤ 150 ms once, after the first frame |
| fps, Limmatquai chase view, GPU browser 1920 × 1080 | within 5 % of `main` |
| fps, Uto Kulm looking east over the city | recorded in the README, no gate |

## Acceptance

- `pipeline/horizon_ring.py` writes `horizon.zhr` within budget; its pytest covers the band layout from a frame, the
  water flattening, the class rasterisation and the ridge layer extraction on synthetic data.
- `parseZhr(encodeZhr(x))` round-trips; a malformed file fails with a reason (magic, header length, length).
- `ringGeometry` skips quads with a no-sample corner; band 0's rim heights equal `coarse.zth` at the frame edge.
- The horizon material's depth is in [0.999, 1] and increases with distance (node test on the pure depth function).
- In the page: `__poc.horizon().loaded && visible` within 10 s of the first frame; the loading overlay does not wait.
- GPU browser screenshots (golden preset): from the Quaibrücke looking south-west, the Uetliberg ridge is visible above
  the city; from Uto Kulm looking south, the Alps curtain pixels differ from the sky by a measurable luminance step
  (test asserts a minimum contrast along a fixed screen row); from the air at 1500 m, no gap between frame and ring.
- Scene fog values of every preset are unchanged (asserted).
- After #1775: the car drives from Ringlikon along Uetlibergstrasse to Uto Kulm without leaving streamed tiles
  (patrol or a scripted drive in the GPU test).
- Landmark candidates inspected; each one either in `landmarks.yaml` with a lock entry or listed as rejected with a reason.
- Limmatquai fps within 5 % of `main`.

## Left to the builder

- Exact tint colours per class (start from `backdrop.js` `TINT_STOPS` for open/forest, `#8a8478` for built-up,
  the PoC water colour for water) and the mottle strength; tune by eye.
- Exact `len`/`min` values of the haze within the stated intent (Alps readable, rim matching the scene fog).
- Whether the curtains need a soft top edge (alpha) or a hard silhouette reads better.
- The renderer's depth convention detail for `depthNode`.
