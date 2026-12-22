# Zürich PoC: roof shapes from swissBUILDINGS3D, baked as skeleton roofs (#1661)

Supersedes `2026-12-12-zuerich-roof-shapes-design.md` (parametric gable/hip with wall tops that follow the roof).

## Intent

Where the data has no roof shape a Zürich house is a flat-topped box: 9,734 of the frame's 29,848 buildings, among them
most Altstadt houses, which really carry pitched clay roofs. The maintainer decided to take the real roof shape per building
from swissBUILDINGS3D 3.0 (swisstopo LoD2), so the city reads right from street level and from above: gable, hipped,
mansard and flat roofs, with the ridge and the gable sides where they really are.

Look rules set by the maintainer on 2026-12-22 (mock-up v2 approved):

1. **Eaves stay level** at the house's eave height on every footprint. No wall rises with the roof except a gable wall.
2. Irregular, L and T footprints get a **straight-skeleton roof**: two ridges meet, a valley runs into the inner corner.
   Gable = the same roof with the end faces turned vertical. Mansard = two stages, a steep lower band and a shallow top.
3. The skeleton runs **at bake time**; the page only draws a baked mesh.
4. Where the bake fails, the house is **flat as today**.

Success: over the Altstadt the roofs are pitched with ridges along the real ones; at street level every eave is a level
line; a house without a match looks exactly as today; a roof drawn flat is never clay.

## Anti-goals

- Uneven eaves, wall stubs in an inner corner, a roof outside its walls.
- A skeleton computed in the browser, or a package shipped with the page.
- A pipeline step that needs more than 2 GB.
- A second colour path: one colour per roof stays (`roofTint`, #1630's `pc`).

## Evidence (measured 2026-12-22)

**Source.** STAC `ch.swisstopo.swissbuildings3d_3_0`: the frame touches **9 tiled CityGML items of 2025** (1091-14, -23,
-24, -32, -34, -41, -42, -43, -44), 185 to 258 MB zipped each, about 2 GB in all. Tile 1091-41 (Altstadt) is one 2.46 GB
GML file with 11,307 members and 3.54 million polygons: 667,537 under `bldg:RoofSurface`, 915,410 wall, 223,542 ground,
the rest unlabelled solids. The roof faces are **triangles** (FME output), one tag per line. There is no roof-type
attribute; `OBJEKTART` names the building kind only.

**Parsing.** `xml.etree` `iterparse` ran out of a 2 GB cap twice (cleared elements stay as shells under one huge anonymous
`Building`). A line scan that keeps the `posList` lines inside `bldg:RoofSurface` reads the whole tile in **45 s** with flat
memory. The landmark parser's 8 to 25 minutes and 4.5 GB (ch-landmarks SKILL.md) do not apply to this job.

**Matching.** Altstadt, 1 km2, 1,246 OSM houses: **99.7 %** are at least half covered by roof triangles that overlap
their footprint (99.2 % at least 80 %). No id join is needed. A first-guess rule on those triangles calls 1,015 houses
pitched, 177 flat, 52 mansard-like; **380 houses that are flat today become pitched**.

**Real roof faces on the page, evaluated and rejected.** Per OSM house the real roof is 38 triangles on average (median
25, p90 77) with 136 vertices after clipping to the footprint: about 2 kB per house, against about 225 B for a skeleton
roof. Size alone would fit (3 to 5 MB for Kreis 1). But the low edges of the pitched faces of one house spread **1.8 m
(median) and 4.4 m (p90)**: dormers, stepped parts, and roofs that overhang or do not line up with the OSM walls. Drawn on
the OSM footprint that gives uneven eaves, gaps to cap and slivers, the opposite of look rule 1, and a second cleanup path
(merge triangles into planes, cap the uncovered part, wall tops along every edge). Comparison image on 25 Niederdorf
houses: the real side reads fragmented. **Decision: skeleton roofs everywhere, the Altstadt included.** The licence is the
same either way (swisstopo OGD, source line mandatory, already in `CREDITS.md`).

**Sonnendach** (BFE `ch.bfe.solarenergie-eignung-daecher`, opendata.swiss "terms_by": free with source): one polygon per
roof face with pitch and aspect, but no heights, built from swissBUILDINGS3D 2.0 objects of 2014 to 2018, and a
Switzerland-wide GeoPackage. Not used: the 3.0 triangles give more and parse in under a minute per tile.

**Skeleton library.** pip has none that installs (`bpypolyskel`, `polyskel`, `scikit-geometry`: no distribution; the
`cgal` wheel has no straight-skeleton module). npm has **`straight-skeleton` 3.0.0** (MIT wrapper, CGAL compiled to Wasm,
last release 2026-03). In node it needs `globalThis.self = globalThis.window = globalThis` before the import. Run on every
ring of the shipped tiles (rings over 40 vertices left out): see "Budgets". CGAL's skeleton code is GPL: it is a bake tool
outside the repo, nothing of it is shipped.

**Page.** Roofs are one mesh per palette with a per-vertex `roofTint`; the roof material reads world position, not UVs
(`js/zuerich-materials.js:351-360`). A build step is bounded by counted vertices (`houseVertices`,
`js/zuerich-buildings.js:287`), so a denser roof makes more steps, not longer ones. The far-city box top is the drawn
ridge (`js/zuerich-tile-cut.js:171`). The shipped tiles are the source of truth: `world.json` is not in the repo, and
tools patch the tiles in place (`tools/under-deck-tiles.mjs`, `pipeline/surface_osm.py` `patch_tiles`).

## Design

Three steps, each its own issue.

### 1. Roof records from swissBUILDINGS3D (`pipeline/roof_shapes.py`)

`build` reads the building rings from the shipped tiles (game to LV95: `E = x + origin.E`, `N = origin.N - z`), streams
the roof triangles of each swisstopo tile and assigns a triangle to every ring it overlaps by at least 0.3 m2, weighted by
the overlap. Per building:

- **Coverage** under 50 % of the footprint: not listed, the house stays as today.
- **Profile**, by true (sloped) area: `flat` when at least 70 % tilts under 10 degrees; `mansard` when faces of 55 degrees
  or steeper make at least 30 % of the pitched area and the rest lies above them; else `pitched`.
- **Heights**: eaves level = area-weighted 20th percentile of the pitched faces' lowest points; `rr` (ridge rise) =
  95th percentile of the highest points minus the eaves, clamped to 1.0 to 8.0 m; `rb` (mansard break above the eaves) =
  median top of the steep faces minus the eaves, clamped to 1.0 m to `rr`.
- **Edge roles**: per ring edge `e` (eaves: the roof slopes down to this wall) or `g` (gable or party wall: the wall rises
  to the roof). Three points 1 m inside the edge are looked up in the triangles; the edge is `e` when at least half of the
  hits tilt 10 degrees or more and slope down within 50 degrees of the edge's outward normal. An edge under 1.5 m takes
  the role of its longer neighbour. This is what puts the ridge of a row house parallel to the street and gives an L two
  ridges; one ridge angle per building could not.
- **Name** (OSM `roof:shape` words): all `e` gives `hipped` or `mansard`; with any `g`, `gable` or `gambrel`. A pitched
  house without a single `e` edge is not listed.

Output `pipeline/roof_shapes_zuerich.json` (committed, about 1.2 MB): `{"source": {collection, items: [{id, datetime,
sha256}]}, "stats": {...}, "roofs": {"<osm id>": ["flat"] | [name, rr, roles] | [name, rr, roles, rb]}}`, sorted keys.

### 2. The page draws a baked roof mesh (`js/zuerich-roof-mesh.js`)

One new building key carries any roof as a mesh on the footprint ring:

`rm = { n: [dx, dz, h, ...], t: [i, j, k, ...], w: [[edge, i, ...], ...] }`

- `n`: the mesh's own nodes as integers in decimetres: `dx`, `dz` from `ring[0]`, `h` above the eaves.
- `t`: triangles. Index `i < ring.length` is ring vertex `i` at the eaves; `i >= ring.length` is node `i - ring.length`.
- `w`: for a wall that rises (gable), the stored edge and the indices of its top from the edge's start to its end; all
  other wall tops are level. A ring index is always at the eaves, so a raised corner (between two gable walls) is a node
  over the ring vertex.
- A triangle is drawn facing up whatever its winding. Indices refer to the ring as stored in the tile.

With `rm`: the roof geometry is the decoded mesh, the wall tops come from `w`, the rise is `rr`, the far box and the
debug panel use `rr`. Without `rm` nothing changes (today's gable builder stays). `zuerich-roof-colours.js` is not
touched: a meshed roof is never named `flat`, so it takes the pitched palette already, and the bake renames a roof that
falls back to flat. Other keys: `roof` (the name), `rr`, `rs: "sb3d"`. The page reports `state().roofShapes`.

The key is deliberately a plain mesh: a later bake can put other roofs into it without touching the page.

### 3. The bake (`tools/roof-mesh.mjs`, `tools/roof-shapes-tiles.mjs`)

Per listed pitched building: move every `g` edge 30 m outward, corners at the intersections of neighbouring edge lines
(the **eaves polygon**), run the straight skeleton on it, cut the faces back to the inner side of every `g` edge, set heights from the skeleton time `t`
(the distance the roof has run in from the eaves; `tmax` its largest value inside the ring):

- single profile: `h = rr * t / tmax`;
- mansard and gambrel: `tb = min(rb / tan 70 deg, 0.8 * tmax)`; `h = rb * t / tb` up to `tb`, then
  `rb + (rr - rb) * (t - tb) / (tmax - tb)`; faces are cut at `t = tb`.

Faces are triangulated (ear clipping), welded and checked: plan area equals the ring's within 1 %, every node inside the
ring, `0 <= h <= rr`, level edges at 0. **Fallback ladder**: eaves polygon not simple, or the check fails → all edges `e`
(a hip) → `roof: "flat"` without a mesh. Rings over 40 vertices are baked flat.

The tool patches the shipped tiles in place (a building under a rail-bridge deck, `deck`, is left alone): sets `roof`,
`rr`, `rs`, `rm`; removes stale ones; moves the building's
`far.json` box top by the change of its drawn rise; updates `index.json` byte counts and the source line. A building whose
flat-ness changes loses `pm` and its tile loses `index.tiles[id].roofs`, so #1630's `aerial_bake.py --only roofs` samples
it again. The run is idempotent. The skeleton package is installed outside the repo and passed with `--skeleton`
(as `tools/landmark-replaces.mjs` does with draco).

### Fit with #1630 (roof colours from the aerial photo)

#1630 samples the footprint ring shrunk by 1 m and writes one colour per building; `pm` exists only on `roof == "flat"`.
Both hold: the ring does not change, the new names (`gable`, `hipped`, `gambrel`, `mansard`) are all "not flat", and the
mesh needs no UVs. Run the roof bake before the colour bake; the flag reset makes the other order safe too. No part of
this issue edits `js/zuerich-roof-colours.js`, so part 2 and #1630 do not collide.

## Budgets

| | target | measured |
|---|---|---|
| Sidecar build, per swisstopo tile | 3 min, 1 GB | 45 s scan of the largest tile |
| Sidecar | 1.5 MB | n/a |
| Skeleton, per roof | 20 ms mean | 3.8 ms mean (one ring took 15.6 s) |
| Roof mesh `rm` | 300 B mean per roof | about 225 B for a hip (6.1 nodes, 18.3 triangles) |
| `tiles/*.json` (36.96 MB today) | at most +8 MB raw | 6.7 MB for a hip on every ring |
| Page: decode and geometry of one roof | 0.1 ms in node | n/a |
| Page: build step | no step over the 25 ms limit | n/a |

Spike over all shipped rings with `straight-skeleton` 3.0.0 in node: 29,683 rings of at most 40 vertices (165 larger ones
skipped), 10 failed (7 threw, the Wasm heap reaching 2 GB), which the fallback ladder covers.

## Split

1. **Roof records** (pipeline, pytest): `plans/2026-12-22-zuerich-roof-shapes-sidecar.md`.
2. **Baked roof meshes on the page** (node tests, one browser check): `plans/2026-12-22-zuerich-roof-shapes.md`.
3. **The bake into the tiles** (node tests): `plans/2026-12-22-zuerich-roof-shapes-tiles.md`. After 2; the data run after 1.

Parts 1 and 2 share no file. The data run (sidecar on agent-jobs, bake, commit tiles) is a session step after part 3, with
a look check in the GPU browser (Altstadt from the air, Limmatquai and a Kreis 4 block at street level).

## Parked (not issues)

- **Altstadt real roofs or dormers** (#1904): a later pass could bake merged real roof planes, or dormers on the skeleton
  roof, into the same `rm` key; the page would not change. It needs its own cleanup rules and a look check (uneven eaves).
  #1904's plan was written against the superseded interfaces (`Sb3dRoof`, `join`, `apply`) and has to be redone.
- Per-edge half-hips, mono-pitch roofs as their own name, courtyards (the rings have no holes).

## Testing

Pure cores with synthetic input: pytest for the records, `node --test` for the mesh module, the bake and the tile tool
(the skeleton injected as a function; one test runs the real package when `ROOF_SKELETON` points at it, skipped otherwise).
One Playwright check draws three hand-made meshes through a routed tile; its WebGPU run needs `PW_GPU_LOCAL_CHECKS=1`.
