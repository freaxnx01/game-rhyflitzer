# Zürich sidewalks and traffic islands Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Zürich WebGPU PoC draws the official survey's sidewalks (`Trottoir`) and traffic islands (`Verkehrsinsel`) as slabs raised 12 cm over the road by a kerb, and the car steps up onto them.

**Architecture:** `pipeline/av_walks.py` fetches the two AV Bodenbedeckung classes from the geodienste.ch WFS into a frame-wide `walks.json` (world metres). One JS clipping rule (`cutWalks` in `js/zuerich-walks.js`) puts them into the tile JSONs, from `cutWorld` on a full re-tile and from `tools/tile-walks.mjs` for the committed tiles. The tiled world raises `groundAt` inside walks; a new tile build stage `walks` draws slab and kerb faces.

**Tech Stack:** Python 3 (`requests`, `shapely`, `xml.etree`), pytest; vanilla ES modules, three.js 0.187 WebGPU/TSL, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-11-zuerich-sidewalks-design.md`

## Global Constraints

- WFS: `https://geodienste.ch/db/av_0/deu`, WFS 2.0.0, `TYPENAMES=ms:LCSF`, `SRSNAME=EPSG:2056`, filter `Art = Trottoir OR Art = Verkehrsinsel` AND the square's BBOX. No key.
- Frame: `meta.json` `bbox.lv95` = `2679000 1243500 2687500 1250000`, queried in 500 m squares; world `x = E - origin.E`, `z = origin.N - N`.
- `KERB_HEIGHT = 0.12` m over the road surface; `WALK_TOP = ROAD_LIFT + KERB_HEIGHT = 0.18` m over the terrain (`ROAD_LIFT = 0.06`, `js/zuerich-roads.js:15`).
- Walk record: `{ id: string, kind: 'trottoir' | 'insel', ring: [[x, z], ...], holes: [[[x, z], ...], ...] }`; doc `{ version: 1, source, fetched, walks }`.
- `MIN_AREA = 1` m²; slab lattice cell `WALK_CELL = 4` m; kerb edges subdivided to <= 2 m; kerb top band 0.15 m.
- Colours: kerb stone `#cfcbc2`, paving `#a19d95`.
- Without walks, every tile JSON and every existing test stays exactly as it is (`walks` key only when non-empty).
- A bridge deck wins over a walk (`surfaceAt ?? terrain + walk`).
- Memory: any run over ~1 GB under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Source line (meta): `Sidewalks and traffic islands: Amtliche Vermessung © Kanton Zürich`.
- Game code (`game.js`, root modules) untouched. No new npm or pip packages.

## Review Focus

- A WFS response truncated by a server cap: the fetch must fail, not write a partial `walks.json` (Task 1, `test_fetch_square_fails_when_truncated`).
- A walk polygon reaching over the Limmat / lake under a bridge deck: removed in the pipeline, and a deck beats a walk in `groundAt` (Task 1 water test, Task 3 deck test).
- A walk with a hole (a tree pit, a building cut-out): the hole stays road level in `groundAt` and in the slab (Task 3, Task 4).
- A tile without walks (forest, lake, the fixture): no `walks` key, no mesh, no draw call (Task 2, Task 4).
- A car driving over the kerb at speed or along it at a shallow angle: no launch, no stuck car (Task 3 drive tests).

---

### Task 1: Fetch the AV walks (`pipeline/av_walks.py`)

**Files:** `pipeline/av_walks.py`, `pipeline/tests/test_av_walks.py`, `pipeline/tests/fixtures/av_lcsf_sample.gml`

**Interfaces:**
- Produces: `parse_gml(xml: bytes) -> tuple[list[dict], int, int]` (features `{"id", "art", "rings"}` with LV95 tuples, plus `numberMatched`, `numberReturned`); `to_world(rings, origin: dict) -> list[list[list[float]]]`; `walks_from(features, origin, water_rings) -> list[dict]` (walk records); `fetch_square(session, e0, n0, e1, n1, cache: Path | None) -> list[dict]`; CLI `python pipeline/av_walks.py --meta M --global G --out OUT [--cache DIR]`.

- [ ] **Step 1: Write the fixture** `pipeline/tests/fixtures/av_lcsf_sample.gml`: a `wfs:FeatureCollection` (namespaces as the live response: `ms`, `gml` 3.2, `wfs` 2.0) with `numberMatched="3" numberReturned="3"` and three `ms:LCSF` members:
  `LCSF.1` Art `Trottoir`, square 2683400 1247200 → 2683410 1247210 with an interior ring 2683402 1247202 → 2683404 1247204;
  `LCSF.2` Art `Verkehrsinsel`, triangle 2683420 1247220, 2683424 1247220, 2683420 1247224;
  `LCSF.3` Art `Trottoir`, 0.5 m × 0.5 m square at 2683430 1247230. Coordinates in `gml:posList` "E N E N …", rings closed.

- [ ] **Step 2: Write the failing tests** in `pipeline/tests/test_av_walks.py` (`sys.path` as the other pipeline tests):

```python
ORIGIN = {"E": 2683375.0, "N": 1247375.0}

def test_parse_gml_reads_features_with_holes():
    feats, matched, returned = A.parse_gml(FIXTURE.read_bytes())
    assert (matched, returned) == (3, 3)
    assert [f["art"] for f in feats] == ["Trottoir", "Verkehrsinsel", "Trottoir"]
    assert len(feats[0]["rings"]) == 2 and feats[0]["rings"][0][0] == (2683400.0, 1247200.0)

def test_to_world_flips_north_to_z():
    assert A.to_world([[(2683400.0, 1247200.0)]], ORIGIN) == [[[25.0, 175.0]]]

def test_walks_from_dedupes_keeps_holes_drops_tiny():
    feats, _, _ = A.parse_gml(FIXTURE.read_bytes())
    walks = A.walks_from(feats + feats[:1], ORIGIN, [])
    assert [(w["id"], w["kind"]) for w in walks] == [("LCSF.1", "trottoir"), ("LCSF.2", "insel")]
    assert len(walks[0]["holes"]) == 1

def test_walks_from_cuts_away_water():
    feats, _, _ = A.parse_gml(FIXTURE.read_bytes())
    water = [[[25, 175], [30, 175], [30, 165], [25, 165]]]   # west half of LCSF.1 (world x 25..35, z 165..175)
    w = A.walks_from(feats[:1], ORIGIN, water)[0]
    assert min(x for x, _ in w["ring"]) >= 30 - 1e-6

def test_fetch_square_fails_when_truncated(tmp_path):
    # a fake session returning the fixture with numberMatched="5"
    with pytest.raises(RuntimeError, match="truncated"):
        A.fetch_square(FakeSession(FIXTURE.read_bytes().replace(b'numberMatched="3"', b'numberMatched="5"')), 2683000, 1247000, 2683500, 1247500, None)
```

- [ ] **Step 3: Run to verify they fail**
Run: `cd pipeline && python -m pytest tests/test_av_walks.py -q`
Expected: FAIL, `ModuleNotFoundError: av_walks`.

- [ ] **Step 4: Implement `pipeline/av_walks.py`** per spec section A: `xml.etree.ElementTree` with the `wfs`/`ms`/`gml` namespaces; `walks_from` dedupes by `id` (first wins), builds `shapely.Polygon(ring, holes)`, `shapely.make_valid`, subtracts `shapely.union_all` of the water polygons, splits Multi/GeometryCollection into polygons, drops area < `MIN_AREA = 1.0`, ids `LCSF.1` for a single part else `LCSF.1#0`, `#1`…, kind `trottoir` for `Trottoir`, `insel` for `Verkehrsinsel`, coordinates rounded to 0.01, rings unclosed (no repeated last point). `fetch_square` builds the FES 2.0 filter XML (BBOX on `msGeometry` in `urn:ogc:def:crs:EPSG::2056` AND an `Or` of two `PropertyIsEqualTo` on `Art`), GET with `timeout=120`, three tries, reads/writes `cache/<e0>_<n0>.gml` when a cache is given, raises `RuntimeError("truncated …")` when matched != returned. `main` iterates the 500 m squares of `meta["bbox"]["lv95"]`, water rings from `global["water"][*]["rings"]`, logs counts per kind, writes `{"version": 1, "source": "Amtliche Vermessung Kanton Zürich (geodienste.ch av_0, LCSF)", "fetched": <UTC ISO date>, "walks": [...]}` with `separators=(",", ":")`.

- [ ] **Step 5: Run to verify they pass**
Run: `cd pipeline && python -m pytest tests/test_av_walks.py -q`
Expected: 5 passed.

- [ ] **Step 6: Commit**
`git add pipeline/av_walks.py pipeline/tests/test_av_walks.py pipeline/tests/fixtures/av_lcsf_sample.gml && git commit -m "feat(pipeline): fetch Zürich sidewalks and traffic islands from the AV (#1634)"`

### Task 2: Walks in the tile data (`zuerich-walks.js`, `cutWorld`, tilers)

**Files:** `poc/webgpu-zuerich/js/zuerich-walks.js`, `poc/webgpu-zuerich/js/zuerich-tile-cut.js`, `poc/webgpu-zuerich/tools/tile-world.mjs`, `poc/webgpu-zuerich/tools/tile-walks.mjs`, `tests/poc-zuerich-walks.test.mjs`, `tests/poc-zuerich-tile-cut.test.mjs`

**Interfaces:**
- Consumes: the `walks.json` doc of Task 1; `ringTouches`, `clipRing` from `js/zuerich-slice.js`.
- Produces: `parseWalks(doc) -> { walks: Walk[] }` (throws on `version !== 1` or `walks` not an array; drops bad records); `cutWalks(walks: Walk[], box) -> Walk[]`; `cutWorld` reads optional `inputs.walks` (the raw doc); tile JSON key `walks` (only when non-empty); `index.totals.walks`; `patchTiles(dir, doc, metaFile) -> { tiles, walks }` exported from `tools/tile-walks.mjs` (CLI `node tools/tile-walks.mjs --walks F --tiles DIR --meta M`).

- [ ] **Step 1: Write the failing tests** (`tests/poc-zuerich-walks.test.mjs`):

```js
const SQUARE = { id: 'a', kind: 'trottoir', ring: [[0, 0], [10, 0], [10, 10], [0, 10]], holes: [[[2, 2], [4, 2], [4, 4], [2, 4]]] };
test('parseWalks_badRecords_areDropped', () => {
  const { walks } = parseWalks({ version: 1, walks: [SQUARE, { id: 'b', kind: 'lawn', ring: [[0, 0], [1, 0], [0, 1]], holes: [] }, { id: 'c', kind: 'insel', ring: [[0, 0], [1, 0]], holes: [] }] });
  assert.deepEqual(walks.map((w) => w.id), ['a']);
});
test('parseWalks_wrongVersion_throws', () => assert.throws(() => parseWalks({ version: 2, walks: [] })));
test('cutWalks_clipsRingAndHoles_toTheBox', () => {
  const [w] = cutWalks([SQUARE], { x0: 3, x1: 20, z0: -5, z1: 20 });
  assert.ok(w.ring.every(([x]) => x >= 3));
  assert.equal(w.holes.length, 1);
  assert.equal(w.kind, 'trottoir');
});
test('cutWalks_outsideTheBox_isEmpty', () => assert.deepEqual(cutWalks([SQUARE], { x0: 50, x1: 60, z0: 50, z1: 60 }), []));
test('patchTiles_setsWalksAndAddsTheSourceOnce', () => { /* tmp dir with two tile JSONs (boxes 0..500 and 500..1000), meta with sources [] ; run patchTiles twice */
  // tile 1 gets ['a'], tile 2 has no `walks` key, meta.sources has the source line exactly once
});
```

In `tests/poc-zuerich-tile-cut.test.mjs` add:

```js
test('cutWorld_withoutWalks_tileJsonHasNoWalksKey', () => { /* existing fixture cut: every tile json lacks 'walks' */ });
test('cutWorld_withWalks_putsClippedWalksInTheirTiles', () => { /* fixture inputs + walks: { version: 1, walks: [SQUARE moved into tile 1_1] } -> tile 1_1 json.walks length 1, others none, index.totals.walks === 1 */ });
```

- [ ] **Step 2: Run to verify they fail**
Run: `node --test tests/poc-zuerich-walks.test.mjs tests/poc-zuerich-tile-cut.test.mjs`
Expected: FAIL, module `zuerich-walks.js` not found.

- [ ] **Step 3: Implement** `parseWalks` and `cutWalks` in the new pure `js/zuerich-walks.js` (cut as `cutParks`, `js/zuerich-tile-cut.js:204-214`); in `cutWorld` set `tile.walks` when `inputs.walks` is given (else `[]`), in `tileJson` spread `walks` only when non-empty (as `treeKeepOut`), count it in `tileStats`/`totals`. `tile-world.mjs`: optional `--walks` read into `inputs.walks`. `tools/tile-walks.mjs`: `patchTiles` as spec B, JSON written with plain `JSON.stringify`; CLI wrapper only when run directly.

- [ ] **Step 4: Run to verify they pass**
Run: `node --test tests/poc-zuerich-walks.test.mjs tests/poc-zuerich-tile-cut.test.mjs tests/poc-zuerich-tiled-world.test.mjs`
Expected: all pass, the existing tile-cut and tiled-world tests unchanged.

- [ ] **Step 5: Commit**
`git commit -m "feat(poc): carry Zürich walks into the tile data (#1634)"` (the six files).

### Task 3: Ground and car on walks

**Files:** `poc/webgpu-zuerich/js/zuerich-walks.js`, `poc/webgpu-zuerich/js/zuerich-roads.js`, `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `tests/poc-zuerich-walks.test.mjs`

**Interfaces:**
- Consumes: `Walk`, `parseWalks` (Task 2); `ROAD_LIFT` now exported from `js/zuerich-roads.js`; `makeGrid`, `gridAdd`, `gridQuery` from `world.js`; `pointInRing` from `js/zuerich-geom.js`; `createCarSim` (`js/zuerich-carsim.js`).
- Produces: `KERB_HEIGHT = 0.12`, `WALK_TOP` (= `ROAD_LIFT + KERB_HEIGHT`), `walkIndex(walks) -> (x, z) => boolean` in `zuerich-walks.js`; the tiled world's `walkAt(x, z) -> boolean` and `bridges.groundAt` raised by `WALK_TOP` inside a walk (deck first).

- [ ] **Step 1: Write the failing tests** (append to `tests/poc-zuerich-walks.test.mjs`; build a one-tile tiled world over flat terrain at 0 from a synthetic tile JSON with `walks: [SQUARE]`, as `tests/poc-zuerich-tiled-world.test.mjs` builds its worlds):

```js
test('walkTop_isKerbOverTheRoad', () => assert.ok(Math.abs(WALK_TOP - 0.18) < 1e-9));
test('walkIndex_insideRing_outsideHole', () => { const at = walkIndex([SQUARE]); assert.equal(at(8, 8), true); assert.equal(at(3, 3), false); assert.equal(at(12, 5), false); });
test('groundAt_onAWalk_isTerrainPlusWalkTop', () => { assert.ok(Math.abs(world.bridges.groundAt(8, 8, Infinity) - 0.18) < 1e-6); assert.equal(world.bridges.groundAt(3, 3, Infinity), 0); assert.equal(world.bridges.groundAt(20, 5, Infinity), 0); });
test('groundAt_onADeckOverAWalk_isTheDeck', () => { /* tile with a bridge deck area over the square at 5 m: groundAt(8, 8, 6) === deck height */ });
test('carSim_drivingOntoAWalk_stepsUpWithoutLaunch', () => {
  // car at (-10, 5) heading +x at 10 m/s, full gas for 2 s through the square
  // every step: P.vy <= 0.5; frames with P.y > groundAt + 0.05 total < 0.1 s; while x in 1..9 (not over the hole row) P.y ≈ 0.18
});
test('carSim_drivingOffAWalk_landsWithoutBump', () => { /* start at (8, 8) heading +x, 2 s: after x > 11, P.y === 0 and P.vy <= 0.5 throughout */ });
test('carSim_alongTheKerbAtAShallowAngle_keepsGoing', () => { /* start (-10, -1) heading 5° towards +z, 10 m/s: after 2 s P.x > 5 (not stuck) */ });
```

- [ ] **Step 2: Run to verify they fail**
Run: `node --test tests/poc-zuerich-walks.test.mjs`
Expected: FAIL, `WALK_TOP` / `walkIndex` not exported.

- [ ] **Step 3: Implement**: `export const ROAD_LIFT` in `zuerich-roads.js:15` (value unchanged); `KERB_HEIGHT`, `WALK_TOP`, `walkIndex` (32 m grid over ring boxes, inside ring and no hole) in `zuerich-walks.js`; in `buildTileSteps` (`js/zuerich-tiled-world.js:58`) one more `yield` and `inWalk: walkIndex(data.walks ?? [])`; `walkAt = (x, z) => tilesMeeting(x, z, 0).some((tile) => tile.inWalk(x, z))`; `groundAt: (x, z, y) => surfaceAt(x, z, y) ?? field.heightAt(x, z) + (walkAt(x, z) ? WALK_TOP : 0)`; `walkAt` on the returned view.

- [ ] **Step 4: Run to verify they pass**
Run: `node --test tests/poc-zuerich-*.test.mjs`
Expected: all pass (bridge-drive and patrol tests unchanged: their tiles carry no walks).

- [ ] **Step 5: Commit**
`git commit -m "feat(poc): Zürich car steps up onto sidewalks (#1634)"`

### Task 4: Draw slab and kerb

**Files:** `poc/webgpu-zuerich/js/zuerich-walks.js`, `poc/webgpu-zuerich/js/zuerich-walk-mesh.js`, `poc/webgpu-zuerich/js/zuerich-materials.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-walks.test.mjs`, `tests/poc-zuerich-tile-mesh.test.mjs`

**Interfaces:**
- Consumes: `WALK_TOP`, `ROAD_LIFT`, `clipRing`, `ringTouches`; `surfaceGeometrySteps(surface, cell, lib, attributes)`, `appendSurface`, `emptySurface` (`js/zuerich-surface.js`); `spend`, `startStep` (`js/zuerich-step-work.js`); `materials.get(key, layer, make)`.
- Produces: `WALK_CELL = 4`, `KERB_STONE`, `PAVING` (linear colours via `linearColour` from `zuerich-ground.js`); `walkSlab(walk, groundAt, triangulate) -> { positions, indices, uvs, colors }`; `kerbFaces(walk, groundAt) -> { positions, indices, uvs, colors }`; `walkTileSteps(walks, groundAt, materials, cell, lib) -> THREE.Mesh | null` (mesh name `walks`, `castShadow = false`, `receiveShadow = true`); `createWalkSurfaceMaterial()`; `STAGES.walks`; `DETAIL_STAGES = ['terrain', 'roads', 'walks', 'rail', 'bridges', 'trees']`.

- [ ] **Step 1: Write the failing tests** (`tests/poc-zuerich-walks.test.mjs`, `triangulate` faked with a fan when there are no holes, `lib` faked as the other mesh tests do; `groundAt = (x, z) => 0.1 * x` (a slope)):

```js
test('walkSlab_everyVertexOnTheSlopePlusWalkTop', () => { const s = walkSlab(SQUARE_NO_HOLE, slope, fan); for (let i = 0; i < s.positions.length; i += 3) assert.ok(Math.abs(s.positions[i + 1] - (0.1 * s.positions[i] + 0.18)) < 1e-6); });
test('walkSlab_cutIntoFourMetreCells', () => { const s = walkSlab(SQUARE_NO_HOLE, slope, fan); const xs = new Set(); for (let i = 0; i < s.positions.length; i += 3) xs.add(s.positions[i]); for (const x of [0, 4, 8, 10]) assert.ok(xs.has(x)); });
test('walkSlab_cellInsideAHole_isSkipped', () => { /* 12 m square with hole 4..8 x 4..8: no triangle centroid inside 4..8 x 4..8 */ });
test('kerbFaces_reachFromTheRoadToTheSlabTop', () => { const k = kerbFaces(SQUARE_NO_HOLE, () => 0); const ys = []; for (let i = 1; i < k.positions.length; i += 3) ys.push(k.positions[i]); assert.ok(Math.abs(Math.min(...ys) - 0.04) < 1e-6); assert.ok(Math.abs(Math.max(...ys) - 0.18) < 1e-6); });
test('kerbFaces_edgesSubdividedToTwoMetres', () => { /* a 10 m edge gives >= 5 quads */ });
```

In `tests/poc-zuerich-tile-mesh.test.mjs`: `buildTile_tileWithWalks_hasAWalksMesh` (a `walks` mesh exists, its vertex count > 0) and `buildTile_tileWithoutWalks_hasNoWalksMesh`; `DETAIL_STAGES` order assertion updated to the new list.

- [ ] **Step 2: Run to verify they fail**
Run: `node --test tests/poc-zuerich-walks.test.mjs tests/poc-zuerich-tile-mesh.test.mjs`
Expected: FAIL, `walkSlab` not exported / no `walks` mesh.

- [ ] **Step 3: Implement** `walkSlab` (clip the ring and its holes against every `WALK_CELL` lattice box the ring's bounds touch, lattice phase 0 in world metres; skip a cell whose box lies wholly inside a hole; triangulate each piece with `triangulate(contour, holes)`; y = `groundAt + WALK_TOP`; colour `PAVING`; uvs `(x, -z)`), `kerbFaces` (each ring and hole edge in <= 2 m pieces: a vertical quad from `groundAt + ROAD_LIFT - 0.02` to `groundAt + WALK_TOP`, plus a horizontal 0.15 m band at `WALK_TOP + 0.005` on the walk's side, colour `KERB_STONE`), `walkTileSteps` in `js/zuerich-walk-mesh.js` (pattern of `roadTileSteps`, `js/zuerich-roads.js:133-142`; `spend('sample', vertices)` per walk; `null` when no walks), `createWalkSurfaceMaterial` in `zuerich-materials.js` (vertex colour, 0.5 m joint lines on the top faces, roughness 0.85, wet darkening `mix(1, 0.75, smoothstep(0.2, 0.8, cityUniforms.uRoadWetness))`; exported in the module's export list), `STAGES.walks` in `zuerich-tile-mesh.js` (`walkTileSteps(tile.data.walks ?? [], view.heightAt, materials, tile.cell, lib)`, added only when not null).

- [ ] **Step 4: Run to verify they pass**
Run: `node --test tests/*.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**
`git commit -m "feat(poc): draw Zürich sidewalks as raised slabs with kerbs (#1634)"`

### Task 5: Real data, credits and docs

**Files:** `poc/webgpu-zuerich/data/tiles/*.json`, `poc/webgpu-zuerich/data/index.json`, `poc/webgpu-zuerich/data/meta.json`, `CREDITS.md`, `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`, `tests/poc-zuerich-walks.test.mjs`

**Interfaces:**
- Consumes: the CLI of Task 1, `patchTiles` of Task 2.

- [ ] **Step 1: Write the failing data test** (`tests/poc-zuerich-walks.test.mjs`):

```js
test('committedTiles_carryTheSurveyWalks', () => {
  // sum of json.walks?.length over poc/webgpu-zuerich/data/tiles/*.json > 5000; every walk passes parseWalks' record check
  // meta.json sources includes 'Sidewalks and traffic islands: Amtliche Vermessung © Kanton Zürich'
});
```

Run: `node --test tests/poc-zuerich-walks.test.mjs` — Expected: FAIL (0 walks).

- [ ] **Step 2: Fetch and patch**

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python pipeline/av_walks.py \
  --meta poc/webgpu-zuerich/data/meta.json --global poc/webgpu-zuerich/data/global.json \
  --out build/walks.json --cache cache/av
node poc/webgpu-zuerich/tools/tile-walks.mjs --walks build/walks.json --tiles poc/webgpu-zuerich/data/tiles \
  --meta poc/webgpu-zuerich/data/meta.json
```

Expected: the fetch logs about 6,600 features (6,658 probed 2026-12-11, minus water parts and parts under 1 m²); the patch logs the tiles touched. Update `index.json` `totals.walks` to the sum (the tile-walks tool may do it; else by the same tool, not by hand).

- [ ] **Step 3: Docs.** `CREDITS.md` line 40 gains "sidewalks and traffic islands from the Amtliche Vermessung, Bodenbedeckung © Kanton Zürich, via geodienste.ch, Freie Nutzung (OGD)"; check the attribution wording against the Kanton Zürich OGD terms on opendata.swiss (dataset "Amtliche Vermessung") and use theirs if it differs. README: "Sidewalks" bullet under "What it draws" (source, kerb 12 cm, slab 18 cm over terrain, gaps are crossings and driveways, the car steps up), the two commands under "Tiles" build commands, the source under "Sources and licences", `walks` in the tile file table. `CHANGELOG.md` `[Unreleased]` newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: "Zürich PoC: **sidewalks** and **traffic islands** from the official survey, raised by a kerb the car bumps up onto."

- [ ] **Step 4: Verify**
Run: `node --test tests/*.test.mjs && (cd pipeline && python -m pytest -q)`
Expected: all pass.

- [ ] **Step 5: Commit**
`git commit -m "feat(poc): Zürich tiles carry the survey sidewalks; credits (#1634)"`

### Task 6: Look check in the browser

**Files:** none (verification only)

- [ ] **Step 1:** Serve the repo (`python3 -m http.server 8000`) and run the Zürich page tests in the foreground on the GPU browser: `python -m pytest tests/test_poc_webgpu_zuerich.py -q` (`PW_CDP_ENDPOINT` set). Expected: pass.
- [ ] **Step 2:** In a Playwright session, spot `3` (Bahnhofstrasse) and `1` (Limmatquai): `__poc.waitTiles()`, then `__poc.lookFrom` a kerb at 6 m; screenshot. Expected: a light kerb line, a paving slab distinct from the asphalt, no slab floating or sunk, gaps at crossings. Drive across a kerb with `W`: the car steps up, no jump.
