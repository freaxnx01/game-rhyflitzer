# Zürich public fountains from city open data — design (#1720)

## Intent

#1720 collected seven ideas for a more realistic Zürich world in the PoC (`poc/webgpu-zuerich/`) and asked to split them
into their own issues when picked. This enrichment picks the first one, **fountains**, for #1720 itself and splits the
other six into #1900–#1905 (traffic lights stay with #1578).

Zürich is known for its 1,200+ public fountains: stone troughs at street corners, column fountains in the Altstadt, figure
fountains on the squares. Putting them where they really stand makes streets and squares read as Zürich from the driver's
seat and from the air. Success: driving the Altstadt (Niederdorf, Lindenhof, Neumarkt) shows a fountain at the corners
where the real ones are; the Jupiterbrunnen (Neumarkt/Spiegelgasse) stands at its spot; frame rate and tile build budget
do not move noticeably.

## The data (measured 2026-12-12)

**Stadt Zürich Open Data, "Brunnen"** (`geo_brunnen`), licence **CC0** (`cc-zero` in the catalogue). WFS:

```
https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Brunnen
  ?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=wvz_brunnen&outputFormat=GeoJSON&srsName=EPSG:2056
```

- 1.3 MB GeoJSON, **1,286 features, all `Point`**, LV95. No size, no orientation, no outline.
- Useful properties: `brunnennummer` (unique), `art` (`öffentlich` / `privat` / `Notwasserbrunnen`), `abgestellt`
  (`ja` / `nein`: water switched off, mostly winter shut-off), `material_trog`, `material_saeule` (column material, set
  when the fountain has a column), `material_figur` (set when it has a figure), `historisches_baujahr`,
  `ortsbezeichnung`, `standort`. `baujahr` is always null.
- In the PoC frame (`data/index.json` frame, `x = E − origin.E`, `z = −(N − origin.N)`): **847 fountains** (665 public,
  173 private, 9 emergency) in 159 of the 221 tiles, at most 35 in one tile (`9_5`).
- Without the 9 emergency fountains: **565 trough only, 136 column (no figure), 137 figure**; 37 switched off (`abgestellt: ja`).
- Trough material (first word, in frame): none 159, granite family (Granit, Segheria-/Castionegranit, Gneis, Findling)
  ≈ 156, Bronzeguss 52, Beton 37, Kunststein 34, Sandstein 28, Kalkstein 27, Muschelkalk(stein) 30, Holz 13, marble 9.
- `abgestellt: ja`: 68 of 1,286 overall (data date 2026-12-10; the set changes with the season).
- 40 in-frame points lie inside a building outline of the tiles (21 public, 19 private: courtyards, halls, the HB
  concourse); 17 lie on or within 0.8 m of a drawn road ribbon (traffic islands drawn narrower or wider than real).
- Distance to the nearest drawable road ribbon edge (deciles, m): 2.4, 4.0, 5.9, 7.9, 10.7, 16.3, 25.6, 36.6, 58.9.

Not used: `dib_wvz_brunnenfotos` (photo URLs; internal host), OSM `amenity=fountain` (the city set is the complete one).

## Today (what this touches)

- A tile is built in stages `DETAIL_STAGES = ['terrain', 'roads', 'rail', 'bridges', 'trees']`
  (`poc/webgpu-zuerich/js/zuerich-tile-mesh.js:19`, `STAGES` `:36-68`); every geometry carries the tile cell
  (`addTileCell`), every material comes from the shared cache `materials.get(key, layer, make)`; layer `detail` fades with
  the tile; `disposeTile` frees every mesh of the group. Build work is bounded with `spend(kind, n)`
  (`js/zuerich-step-work.js:8-20`).
- Props today: procedural lamp posts along roads (`js/zuerich-roads.js:78-141`), forest and park trees
  (`js/zuerich-trees.js:413-432`). No fountains. No prop collides with the car.
- Committed tile files `data/tiles/<i>_<j>.json` carry `roads` (`{ cls, w, bridge, layer, pts, … }`) and `buildings`
  (`{ ring, … }`) in world x/z. The tiler (`tools/tile-world.mjs`) needs inputs that only exist on agent-jobs.
- Debug hooks `window.__poc.tiles.*` (`js/main.js:852-880`).
- PoC commits do not touch `CHANGELOG.md`.

## Goals / non-goals / anti-goals

- Goals: every kept in-frame fountain drawn at its real position as one of three simple shapes chosen from the data,
  coloured by trough material, with a water surface unless it is switched off; at most two extra draw calls per tile
  (stone, water); the data step is reproducible and runs without the agent-jobs world build.
- Non-goals: real per-fountain shapes or sizes, sculpted figures, running/animated water, splash sound, collision with the
  car, minimap/big-map icons, labels/jump targets, the photo set, the Hochrhein world and the game.
- Anti-goals: a fountain standing in a road ribbon or inside a building; a draw call per fountain; floating or sunken
  basins; a step that needs agent-jobs or more than 2 GB.

## Approaches

1. **Committed fountain list + `apply` onto the committed tiles (chosen).** Same shape as #1718 (street parking):
   `tools/fountains.mjs fetch` writes a compact committed list `data/fountains.json`; `apply` places each fountain against
   the roads and buildings already in `data/tiles/*.json` and writes a `fountains` key into each tile. Runs in CI and on
   agent-dev in seconds.
2. A sidecar for `tile-world.mjs`. Rejected: the tiler's inputs exist only on agent-jobs, so the implement run could not
   produce data. Approach 1 can be folded into the tiler later.
3. One glTF model per fountain kind, instanced. Rejected: needs modelling assets; three shapes built in code from boxes and
   octagonal prisms read well enough at driving distance and stay a single merged mesh per tile.

## Design

### Pure module `js/zuerich-fountains.js` (no three.js, no DOM; node-tested)

- `fountainKind(props)`: `2` figure when `material_figur` is set, else `1` column when `material_saeule` is set, else `0`
  trough.
- `fountainMaterial(props)`: code from `material_trog` lower-cased, first match wins: `3` metal (`bronze`, `guss`,
  `eisen`, `stahl`, `kupfer`), `4` wood (`holz`), `2` concrete (`beton`, `kunststein`, `zement`), `1` warm stone
  (`sandstein`, `kalk`, `marmor`, `tuff`), `0` grey stone (everything else, empty included).
- `FOUNTAIN_COLOURS`: `[0x8d8f91, 0xbfae90, 0xa3a29c, 0x5d4a30, 0x7b5a3c]`; water `0x3d6f86`.
- `fountainsInFrame(geojson, origin, frame)` → `[[x, z, kind, mat, water, number], …]`: drops `art ===
  'Notwasserbrunnen'` and points outside the frame (counted); `water` = `abgestellt === 'ja' ? 0 : 1`; x/z rounded to
  0.1 m; sorted by x then z.
- `placeFountains(list, roads, buildings)` → `{ placed: [[x, z, a, kind, mat, water], …], dropped: { inBuilding } }`:
  - drop when the point lies inside any building `ring`;
  - nearest drawable road segment within **15 m** (classes other than `footway`, `path`, `cycleway`, `steps`, `track`,
    `bridleway`, `corridor`, `platform`, `pedestrian`; ignoring `bridge: true` and `layer ≠ 0`): `a` = its angle
    `atan2(dz, dx)` (4 decimals), so the trough's long side runs along the street; none → `a = 0`;
  - with `hw = max(road.w || 4, 2.5) / 2` and clearance `c` = **1.2 m** (kinds 0, 1) or **2.3 m** (kind 2): when the
    distance to that centreline is `< hw + c`, the point moves perpendicular to the segment, away from the centreline (to
    the side it lies on; exactly on it → left of the direction of travel), to `hw + c`.
- `fountainShape(f)` → `{ stone: { positions, colours }, water: { positions } }` triangle lists (non-indexed, y relative
  to the ground at x/z, rotated by `a`):
  - kind 0 trough: box 2.4 along × 1.0 across × 0.8 high (5 faces, no bottom) + spout post 0.2 × 0.2 × 1.2 at one short end
    → stone 10 faces; water quad 2.2 × 0.8 at y 0.82.
  - kind 1 column: box 3.0 × 1.4 × 0.8 + octagonal column r 0.25, h 1.8 at one short end → water quad 2.8 × 1.2 at y 0.82.
  - kind 2 figure: octagonal basin r 2.0, h 0.75 + octagonal column r 0.3, h 2.4 at the centre + octagonal figure block
    r 0.4, h 1.2 on top → water octagon r 1.9 at y 0.77.
  - Octagonal prisms: 8 side quads + top fan. Colour per vertex from `FOUNTAIN_COLOURS[mat]`, the figure block always
    metal when `mat` is not already metal (bronze figures are the common case).
  - `water === 0` → no water triangles.

### Tile data

Each tile JSON gets `fountains: [[x, z, a, kind, mat, water], …]` (placed point in the tile box). No key when a tile has
none; the page treats a missing key as none.

### Tool `tools/fountains.mjs`

- `fetch --meta data/meta.json --out data/fountains.json`: GETs the WFS (Node 22 `fetch`), writes `{ source, licence:
  "CC0", fetched, counts: { inFrame, byArt, dropped }, fountains: [[x, z, kind, mat, water, number], …] }`, JSON without
  spaces.
- `apply --fountains data/fountains.json --data data`: reads `index.json` for the grid and every `tiles/*.json`; places
  each fountain against the roads and buildings of the 3 × 3 tile neighbourhood of the tile it falls in; writes the
  `fountains` key into the tile of the placed point (deletes it when empty); prints kept / dropped. Re-running gives
  byte-identical files.

### Drawing

- New stage **`fountains`** at the end of `DETAIL_STAGES` in `js/zuerich-fountain-mesh.js`: per tile with fountains one
  `THREE.Mesh` `fountains` (all stone triangles merged, `position` + `color` attributes, normals computed, cell stamped,
  material `fountain/stone` = `createStructureMaterial`-like node material with `vertexColors`, roughness 0.8, metalness
  0.05) and, when any has water, one `THREE.Mesh` `fountain-water` (material `fountain/water`: `MeshStandardNodeMaterial`
  colour `0x3d6f86`, roughness 0.08, metalness 0, layer `detail`). y = `view.heightAt(x, z)` at the fountain centre
  (one height per fountain, so the basin stays level). Stone casts and receives shadows; water receives. Work:
  `spend('vertex', n)`.
- `group.userData.fountains = { count, byKind: [trough, column, figure], water }` (null for a tile without);
  `__poc.tiles.fountains(id)` returns it (null for a tile not loaded).

### Docs

README "Fountains (#1720)" section (source, licence, measured numbers, kinds and placement rule, the two commands, that
`apply` must follow every `tile-world.mjs` run), the build-commands block gets the `apply` line, the `__poc.tiles` list
gets `fountains(id)`. `CREDITS.md`, the Zürich PoC line: "fountains: Brunnen © Stadt Zürich, Open Government Data, CC0".

## Left to the builder

- Exact colour tuning against the four light moods.
- How tests construct fake roads, buildings and GeoJSON.

## Assumptions and calls made without the maintainer (quick mode)

See the issue body's Assumptions block.
