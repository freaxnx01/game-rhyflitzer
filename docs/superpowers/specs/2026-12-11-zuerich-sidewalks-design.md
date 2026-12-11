# Zürich sidewalks and traffic islands from the official survey (#1634)

## Intent

The Zürich WebGPU PoC (`poc/webgpu-zuerich/`) has no sidewalks (maintainer: "es fehlen trottoirs"). The streets are an
asphalt ribbon per OSM centreline over grey cobble ground (`js/zuerich-pavement.js`), so nothing separates carriageway from
footway. The maintainer decided the source and the timing in the issue: the **amtliche Vermessung (AV) Kanton Zürich,
Bodenbedeckung**, classes `befestigt.Trottoir` and `befestigt.Verkehrsinsel`, as exact polygons from geodienste.ch (not OSM
`sidewalk=*`), fed through the pipeline into the tile data (#1551, done).

## Goals

- A pipeline step fetches the two AV classes for the tiles frame, converts them to world metres and writes one frame-wide
  sidecar `walks.json`.
- The tile data carries each tile's walk polygons (`walks` key, clipped to the tile box), both for a full re-tile
  (`tile-world.mjs --walks`) and for the committed tiles in `poc/webgpu-zuerich/data/tiles/` (patched in place by a small
  node tool, since the full-frame `build/world.json` is not in the repo).
- The page draws each walk as a slab raised by a kerb (top 12 cm above the road surface) with a light kerb-stone face along
  its outline, in a paving material distinct from the asphalt.
- The car feels it: inside a walk the ground is the slab top, so the game's kerb rule (`vehicle.js` `isKerb`, ported in
  `js/zuerich-drive.js:61-64`) steps the car up onto it and down off it instead of launching it.
- Credits: AV Kanton Zürich in `CREDITS.md`, `data/meta.json` `sources` and the README's "Sources and licences".

## Non-goals

- No change to the main game, its regions or the generated-world service (`pipeline/osm.py`).
- No OSM `sidewalk=*`, no pedestrians (#637), no paved squares (#1719, #1488).
- No trimming of the road ribbon: the slab simply lies over it.
- No explicit lowered kerbs: crossings and driveways (#1578) are lowered **where the survey has gaps** — the AV polygon is
  interrupted there, so the road level shows through with no extra rule.
- The test fixture `tests/fixtures/poc-zuerich/` is not re-fetched; walk tests use synthetic polygons.

## Anti-goals

- A tile file that changes when `--walks` is not given (existing tiles and their tests must stay byte-identical).
- A slab that floats over a slope or sinks under the road ribbon (the slab follows the terrain on a 4 m lattice).
- A slab drawn on the river bed under a bridge, or a car standing 18 cm above a bridge deck.
- A car that hops or launches at every kerb.
- A fetch that needs a key, costs money or eats the agent box.

## Constraints found in the repo and the data

- **Data (probed 2026-12-11).** WFS `https://geodienste.ch/db/av_0/deu`, feature type `ms:LCSF` (Bodenbedeckung
  surfaces), attributes `Art`, `BFSNr`, `GWR_EGID`, `Kanton`, `Qualitaet`, geometry `gml:Polygon` with `gml:posList`
  (2D, EPSG:2056) and holes (`gml:interior`, 15 of 101 rings in a 500 m sample). `Art` values include `Trottoir` and
  `Verkehrsinsel`. A server-side FES filter on `Art` (OR) plus a BBOX works: 66 Trottoir + 20 Verkehrsinsel in one 500 m
  square at the Hauptbahnhof; **6,658** features over the whole frame (`RESULTTYPE=hits`). One 500 m GML response is ~1 MB.
- **Terms (probed).** `https://geodienste.ch/info/services.json?base_topics=av&cantons=ZH`: `publication_data: "Frei
  erhältlich"`, `contract_required_data: "Nein"`, `opendata_terms_data: "Freie Nutzung"`, terms
  `https://geo.zh.ch/terms-of-use` (a JS page; the fetch shows no text). No key, no fee for Zürich.
- **Frame.** `data/meta.json` `bbox.lv95` = `2679000 1243500 2687500 1250000` is exactly the `TILE` grid
  (`js/zuerich-tile-grid.js:6`: 17 x 13 tiles of 500 m, x0 -4376, z0 -2628). World coordinates: `x = E - origin.E`,
  `z = origin.N - N` (`pipeline/geo.py:39-43`; `meta.json` `origin.E/N`).
- **Tiles.** `cutWorld` (`js/zuerich-tile-cut.js:367`) cuts every layer; `cutParks` (`:204-214`) already clips rings with
  holes by `clipRing` (`js/zuerich-slice.js:91`). `tileJson` (`:336-344`) adds an optional key only when non-empty
  (`treeKeepOut`); the tiler CLI is `tools/tile-world.mjs` with a `REQUIRED` list (`:13`).
- **Roads** lie at `groundAt + ROAD_LIFT` (0.06 m, `js/zuerich-roads.js:15`), material `roadSurface` from the shared cache
  (`materials.get(key, 'detail', make)`, `:135`); flat caps come from `capSurface` (`js/zuerich-surface.js:38`, earcut
  without holes).
- **Tile build stages** `DETAIL_STAGES = ['terrain', 'roads', 'rail', 'bridges', 'trees']`
  (`js/zuerich-tile-mesh.js:19`), each a generator in `STAGES`.
- **Car ground.** `createTiledWorld().bridges.groundAt = surfaceAt ?? field.heightAt` (`js/zuerich-tiled-world.js:162`);
  the car sim asks only `bridges.groundAt` (`js/zuerich-carsim.js:21`). A rise steeper than 1:2 over 0.25 m is a kerb
  (stepped onto, `vehicle.js:10-27`), a drop under 0.6 m snaps (`zuerich-drive.js:53`). The body pitch leaves kerb
  samples out (`bodypitch.js:2`).
- **Water** rings with levels live in `data/global.json` `water[].rings`.

## Approaches considered

1. **Frame-wide sidecar + one JS clipping rule, two entry points (chosen).** `pipeline/av_walks.py` fetches and writes
   `walks.json`; `cutWorld` takes optional `inputs.walks` and clips them per tile with the existing `clipRing`;
   `tools/tile-walks.mjs` applies the same `cutWalks` to the committed tiles in place. One rule, the committed data gets
   real walks now, and a future full re-tile keeps them.
2. **Python patches the tiles directly (shapely clip per tile box).** No JS tool, but a second clipping rule next to
   `cutWorld`'s, and `tile-world.mjs` would drop the walks on the next re-tile.
3. **Fetch at runtime from the WFS.** No pipeline work, but the page would depend on geodienste.ch, parse 1 MB of GML per
   tile, and fail offline. Rejected.

For drawing: (a) a slab cut into 4 m lattice cells so each vertex sits on the terrain (chosen), (b) a cap over the ring's
own vertices (floats or sinks on slopes on wide islands), (c) raising the terrain mesh inside walks (the terrain is a 4 m
grid, kerbs would be 4 m ramps).

## Design

### A. Fetch (`pipeline/av_walks.py`)

- Pure core, unit-tested on a stored GML snippet:
  - `parse_gml(xml_bytes)` -> `[{"id", "art", "rings": [[(E, N), ...], ...]}]` (first ring exterior, the rest holes) from
    `wfs:member/ms:LCSF`, `gml:id`, `ms:Art`, every `gml:posList`.
  - `to_world(rings, origin)` -> rings in world metres (`x = E - E0`, `z = N0 - N`), rounded to 0.01 m.
  - `walks_from(features, origin, water_rings)` -> walk records `{ "id", "kind": "trottoir" | "insel", "ring",
    "holes" }`: dedupe by `id` (a polygon crossing two squares comes back twice), shapely `Polygon(ring, holes)`,
    `make_valid`, subtract the union of the water rings (walk parts over the Limmat, Sihl and lake: these are bridge
    decks the PoC draws itself), split multipolygons into one record each (`id` + `#k`), drop parts under `MIN_AREA = 1`
    m².
- `fetch_square(e0, n0, e1, n1)`: one WFS 2.0 GetFeature, `TYPENAMES=ms:LCSF`, `SRSNAME=EPSG:2056`, FES filter `BBOX AND
  (Art = Trottoir OR Art = Verkehrsinsel)`, `requests`, timeout 120 s, three tries; it fails loudly when
  `numberMatched != numberReturned` (a server cap would silently drop walks).
- CLI: `python pipeline/av_walks.py --meta poc/webgpu-zuerich/data/meta.json --global poc/webgpu-zuerich/data/global.json
  --out build/walks.json [--cache DIR]`: iterates the 500 m squares of `meta.bbox.lv95` (221 of 17 x 13 hold anything;
  all 221 queried), caches each response as `DIR/<E>_<N>.gml`, logs counts per class, writes
  `{ "version": 1, "source": "Amtliche Vermessung Kanton Zürich (geodienste.ch av_0, LCSF)", "fetched": <UTC date>,
  "walks": [...] }` compactly.

### B. Tiles (`js/zuerich-tile-cut.js`, `tools/tile-world.mjs`, `tools/tile-walks.mjs`)

- `parseWalks(doc)` in a new pure `js/zuerich-walks.js`: validates the version and each record (kind in the two values,
  ring >= 3 points of finite numbers, holes an array of such rings); a bad record is dropped, a bad doc throws.
- `cutWalks(walks, box)` (exported from `zuerich-walks.js`): like `cutParks`, `ringTouches` then `clipRing` for the ring
  and the touching holes; parts under 3 points are dropped. Output records keep `id` and `kind`.
- `cutWorld`: when `inputs.walks` is given, `tile.walks = cutWalks(parseWalks(inputs.walks).walks, tile.box)`;
  `tileJson` adds `walks` only when non-empty; `tileStats` and `index.totals` count `walks`. Without `inputs.walks`
  nothing changes.
- `tile-world.mjs`: optional `--walks FILE` (not in `REQUIRED`).
- `tools/tile-walks.mjs --walks FILE --tiles DIR --meta META`: for every `DIR/*.json`, sets `walks` from `cutWalks` on the
  tile's `box` (removes the key when empty), writes back with `JSON.stringify` (as the tiler), and appends the source
  line `"Sidewalks and traffic islands: Amtliche Vermessung © Kanton Zürich"` to `META.sources` once. Logs tiles touched
  and walks written.

### C. Ground and car (`js/zuerich-walks.js`, `js/zuerich-tiled-world.js`)

- Constants: `KERB_HEIGHT = 0.12` (above the road surface), `WALK_TOP = ROAD_LIFT + KERB_HEIGHT = 0.18` above the
  terrain. `zuerich-roads.js:15` exports its `ROAD_LIFT` (node tests already import that module), and `zuerich-walks.js`
  imports it.
- `walkIndex(walks)` -> `(x, z) => boolean`: a grid of the rings' boxes (`makeGrid`/`gridAdd` from `world.js`, cell 32 m),
  inside the ring and outside every hole (`pointInRing`).
- `buildTileSteps` builds `inWalk` per tile (one more `yield`); the tiled world gets `walkAt(x, z)` (any meeting tile) and
  `bridges.groundAt = surfaceAt ?? (field.heightAt + (walkAt ? WALK_TOP : 0))`. A deck still wins, so a walk polygon under
  a bridge never lifts a car on the deck. `walkAt` is added to the view (debug and tests).
- Nothing else in the car changes: the kerb rule steps it up (0.18 m over < 0.25 m is steeper than 1:2) and snaps it down.

### D. Drawing (`js/zuerich-walk-mesh.js`, `js/zuerich-materials.js`, `js/zuerich-tile-mesh.js`)

- `walkSlab(walk, groundAt)` (pure, in `zuerich-walks.js`): the walk ring cut into the 4 m lattice cells it touches
  (`clipRing` against each cell box; cells wholly inside a hole skipped), each piece capped at `groundAt + WALK_TOP` per
  vertex with holes respected by triangulating each piece with its clipped holes. Implementation: earcut via an injected
  `triangulate(contour, holes)` so node tests pass a fake; the page passes `THREE.ShapeUtils.triangulateShape`.
- `kerbFaces(walk, groundAt)` (pure): for every outline edge (ring and holes), subdivided to <= 2 m, a vertical quad from
  `groundAt + ROAD_LIFT - 0.02` up to `groundAt + WALK_TOP`, plus a 0.15 m wide top band along the edge drawn in the kerb
  colour (vertex colour attribute: `KERB_STONE` light grey `#cfcbc2`, the game's kerb at `game.js:1887`; slab
  `PAVING` `#a19d95`).
- `walkTileSteps(walks, groundAt, materials, cell, lib)`: one merged surface (slab + kerbs) per tile via
  `surfaceGeometrySteps` with a `color` attribute, material `walkSurface` (layer `detail`) from the cache; yields per walk
  through `spend('sample', …)` like the roads. Returns the mesh or `null` without walks.
- `createWalkSurfaceMaterial()` in `zuerich-materials.js`: vertex colour times a faint 0.5 m slab joint pattern on the
  top (from world x/z), roughness 0.85, darkening when wet with the same `uRoadWetness` as the road
  (`mix(1, 0.75, smoothstep(0.2, 0.8, uRoadWetness))`).
- `STAGES.walks` after `roads`; `DETAIL_STAGES` becomes `['terrain', 'roads', 'walks', 'rail', 'bridges', 'trees']`.
  Walk slabs are not shadow casters (they receive).

### E. Data, credits, docs

- Run the fetch on `agent-jobs` or under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`, then
  `tile-walks.mjs` on `poc/webgpu-zuerich/data`; commit the patched tiles and `meta.json` (not `walks.json`, a build
  artefact in `build/`).
- `CREDITS.md` line 40 (WebGPU PoC Zürich): "sidewalks and traffic islands from the Amtliche Vermessung, Bodenbedeckung
  © Kanton Zürich, via geodienste.ch, Freie Nutzung (OGD)".
- README: a "Sidewalks" bullet under "What it draws", the two build commands under "Tiles", the source line under
  "Sources and licences", the stage in the tile description; `CHANGELOG.md` `[Unreleased]` one player-facing line.

## Left to the builder

- The exact paving and kerb colours after one look in Golden Hour and Nacht (`T`); change constants and tests together.
- Whether the slab's 4 m lattice cells use the terrain grid's phase (tile box origin) — preferred — or any 4 m grid.

## Acceptance criteria

- `pipeline/av_walks.py` parses the stored GML sample into features with holes, converts to world metres, dedupes by id,
  removes the parts over water, drops parts under 1 m², and fails on `numberMatched != numberReturned`.
- `cutWorld` with `walks` gives each tile its clipped walks (holes kept); without `walks` every tile JSON is unchanged.
- `tile-walks.mjs` patches a tile directory and the meta source line exactly once.
- In the tiled world, `groundAt` inside a walk is terrain + 0.18, outside unchanged, inside a hole unchanged, on a deck the
  deck.
- A simulated car driving at 10 m/s across a kerb onto a walk ends on the slab with `vy` never above 0.5 and never airborne
  more than 0.1 s; driving off it lands without a bump.
- The walk mesh of a tile has slab vertices at terrain + 0.18 and kerb faces down to the road; a tile without walks adds no
  mesh.
- The committed tiles carry the walks (> 5,000 walk records over all tiles), `CREDITS.md` and `data/meta.json` name the AV
  Kanton Zürich.
- `node --test tests/*.test.mjs` and `python -m pytest pipeline/tests` pass.
