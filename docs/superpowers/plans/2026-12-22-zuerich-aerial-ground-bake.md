# Zürich PoC: ground maps from the aerial photo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One bake step per tile takes the SWISSIMAGE years from the shared reader and writes a ground colour map and a ground material map per tile, plus one coarse colour map of the frame.

**Architecture:** `pipeline/aerial.py` (already merged: `hrefs_by_year`, `read_years`, `masks`, `luma`, `exg`) is the only module that touches SWISSIMAGE. `pipeline/ground_photo.py` is the pure ground core (composite, outliers, colour map, material map). `pipeline/aerial_bake.py` is the resumable per-tile driver and CLI; #1630's roof sampler hooks into it later. The page does not read the maps yet.

**Tech Stack:** Python 3 (numpy, scipy, rasterio, shapely, requests: all in `pipeline/requirements.txt`), pytest; one node data test.

**Spec:** `docs/superpowers/specs/2026-12-22-zuerich-aerial-ground-roofs-design.md` (sections C, D)

## Global Constraints

- Every survey year `aerial.hrefs_by_year` lists is used; all reads go through `aerial.read_years`.
- Read resolution 0.2 m; the ground core works on the 2x reduced stack (0.4 m) over the tile box grown by `MARGIN = 8` m.
- World to LV95: `E = x + origin.E`, `N = origin.N - z`. Row 0 of every raster is north (smallest z).
- Constants (verbatim): `VEG_EXG = 20`, `SHADOW_MIN = 60`, `SHADOW_MAX = 100`, `OUTLIER_LUMA = 22`, `OUTLIER_WINDOW = 9` px, `YELLOW_HUE = (40, 65)`, `YELLOW_SAT = 0.35`, `WEAK_WEIGHT = 0.25`, `BOX = 5` px, `BUILDING_GROW = 1.0` m, `MAP_PX = 512`, `COARSE_PX = 64`, `GRAVEL = (sat > 0.12, luma > 110, R > B + 12)`, `PAVING = (luma > 150, sat < 0.10)`, `MAJORITY = 3` px on the 512 map, `NONE = 255`.
- Material ids: 0 asphalt, 1 sett, 2 paving, 3 gravel, 4 grass, 5 soil (`pipeline/surface_osm.py` `MATERIALS`).
- Map texels: 512 x 512, **texel centres on the box edges** (pitch `500 / 511` m), so neighbouring tiles share edge texels.
- Outputs per tile: `tiles/<id>.gc.webp` (RGB, WebP `QUALITY=80`), `tiles/<id>.gm.png` (1 band uint8), both written with rasterio. Frame: `data/ground-coarse.webp`. `index.json`: `ground = {"px": 512, "materials": [...]}` and `tiles[id].gnd = 1`. `meta.json` `sources` gets `"Ground colours: SWISSIMAGE © swisstopo"` once.
- Luma = `0.2126R + 0.7152G + 0.0722B`; ExG = `2G - R - B`.
- No new dependency. Real-data runs only under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`; the full run is a post-merge step (below), not part of the PR.

## Review Focus

- A pixel that is shadow or vegetation in every year: brightest year times the gain, weight 0.25, never NaN. Test in Task 1.
- A building footprint must not bleed black into the colour map. Test in Task 1.
- The east column of tile `i` equals the west column of tile `i+1` on the same data. Test in Task 1.
- A run stopped half-way resumes and skips finished tiles. Test in Task 3.

---

### Task 1: Composite and colour map

**Files:** `pipeline/ground_photo.py`, `pipeline/tests/test_ground_photo.py`

**Interfaces:**
- Consumes: `aerial.masks`, `aerial.luma`.
- Produces: `composite(years: dict, ground) -> (rgb float32 (3,H,W), weight float32 (H,W))`; `drop_outliers(rgb, weight) -> weight`; `colour_map(rgb, weight, ground, margin_px) -> uint8 (3, 512, 512)`.

- [ ] **Step 1: Write the failing tests** (synthetic 0.4 m stacks, `H = W = 1290` = 500 m + 2 x 8 m)

```python
def test_Composite_ShadowInOneYear_TakesTheOtherYears():
    a = _flat(120); b = _flat(124); c = _flat(122); c[:, 100:200, 100:200] = 30     # shadow patch in one year
    rgb, weight = G.composite({"2019": a, "2022": b, "2025": c}, _all())
    assert abs(rgb[0, 150, 150] - 122) <= 2 and weight[150, 150] == 1

def test_Composite_NoUsableYear_BrightestTimesGain_WeakWeight():
    # the same patch is shadow in all three years -> value near the lit median, weight 0.25, no NaN anywhere

def test_DropOutliers_CarAndYellowStripe_WeightZero():
    rgb = _flat(120).astype(np.float32); rgb[:, 300:305, 300:310] = 230; rgb[:, 400:402, 400:420] = np.array([200, 170, 40])[:, None, None]
    weight = G.drop_outliers(rgb, np.ones(rgb.shape[1:], np.float32))
    assert weight[302, 305] == 0 and weight[401, 410] == 0 and weight[600, 600] == 1

def test_ColourMap_BuildingFootprint_FilledFromGround_NotBlack():
    ground = _all(); ground[500:600, 500:600] = False
    out = G.colour_map(_flat(120).astype(np.float32), ground.astype(np.float32), ground, 20)
    assert out.shape == (3, 512, 512) and out.min() >= 110

def test_ColourMap_NeighbourTiles_ShareEdgeTexels():
    # one 1000 m x 500 m gradient; left tile's column 511 == right tile's column 0
```

- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_ground_photo.py -v` — expected FAIL.
- [ ] **Step 3: Implement.** `composite`: `np.nanmedian` over the years masked by `~shadow & ~veg`; where all are masked, the year with the highest luma times `median(lit luma) / median(shadow luma)` of the ground (1 when there is no shadow). `drop_outliers`: `scipy.ndimage.median_filter` of the luma only. `colour_map`: weighted `uniform_filter(BOX)` (sum / weight sum), holes filled with `scipy.ndimage.distance_transform_edt(return_indices=True)`, then bilinear sampling at the 512 texel centres.
- [ ] **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(pipeline): ground colour map from several survey years (#2444)`

### Task 2: Material map and agreement

**Files:** `pipeline/ground_photo.py`, `pipeline/tests/test_ground_photo.py`

**Interfaces:**
- Produces: `prior_map(tile: dict, areas: list, box) -> uint8 (512, 512)` (`NONE` where OSM is silent; later entries win: forests 5, parks by `ground` (grass 4, gravel 3, paved 2), surface areas, road ribbons `pts` buffered by `w / 2` with `sf` or 0, buildings `NONE` last); `photo_rule(rgb, green_years) -> uint8`; `material_map(prior, photo) -> uint8` (prior where not `NONE`, else photo, then the majority filter, buildings stay `NONE`); `agreement(prior, photo) -> dict` (`{"pixels", "agree", "matrix"}` over the pixels where the prior is set).

- [ ] **Step 1: Write the failing tests**

```python
def test_PriorMap_SettRoadOverPark_RoadWins_BuildingIsNone():
def test_PhotoRule_GreenInTwoYears_Grass_GreenInOne_NotGrass():
def test_PhotoRule_WarmLight_Gravel_BrightGrey_Paving_DarkGrey_Asphalt():
    rgb = np.zeros((3, 1, 3), np.float32); rgb[:, 0, 0] = (170, 150, 120); rgb[:, 0, 1] = (170, 170, 168); rgb[:, 0, 2] = (90, 90, 92)
    assert G.photo_rule(rgb, np.zeros((1, 3), int)).tolist() == [[3, 2, 0]]
def test_MaterialMap_SpeckleRemoved_PriorKept():
def test_Agreement_CountsOnlyPriorPixels():
```

- [ ] **Step 2: Run** — expected FAIL. **Step 3: Implement** with `rasterio.features.rasterize` on the 512 grid (transform from the texel-centre pitch) and `scipy.ndimage.generic_filter`-free majority (per-class `uniform_filter` argmax).
- [ ] **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(pipeline): ground material map from OSM surfaces and the photo (#2444)`

### Task 3: Driver and CLI

**Files:** `pipeline/aerial_bake.py`, `pipeline/tests/test_aerial_bake.py`

**Interfaces:**
- Consumes: Tasks 1-2, `aerial.hrefs_by_year`, `aerial.read_years`. `SURFACES` is `poc/webgpu-zuerich/data/surfaces.json` (`SFC1`); a missing file means no areas.
- Produces: `bake_tile(tile, box, origin, hrefs, areas, out_dir, read=aerial.read_years) -> dict` (report row: `usable`, `agreement`, `years`); `coarse_map(tiles_dir, grid) -> uint8`; `main(argv=None) -> int`: `tiles --tiles DIR --meta META --index INDEX [--surfaces FILE] [--report FILE] [--ids ID ...] [--force]`.

- [ ] **Step 1: Write the failing tests** (`read` replaced by a fake returning three flat years)

```python
def test_BakeTile_WritesBothMaps_512(tmp_path):            # reads them back with rasterio: (3,512,512) and (512,512)
def test_Main_SkipsFinishedTiles_UnlessForce(tmp_path):    # second run: the fake reader is not called
def test_Main_NoYearForATile_TileSkipped_RunCompletes(tmp_path):
def test_Main_UpdatesIndexMetaAndCoarse(tmp_path):         # index.ground.px == 512, tiles[id].gnd == 1, source line once, coarse is cols*64 x rows*64
```

- [ ] **Step 2: Run** — expected FAIL. **Step 3: Implement.** Tile box from `index.tile` (`x0 + i * size`), LV95 via the origin; the report goes to `--report` (default `build/ground-report.json`) with frame totals; log per tile to stderr.
- [ ] **Step 4: Run** `python -m pytest pipeline/tests -q` — expected PASS. **Step 5: Commit** `feat(pipeline): aerial_bake driver for the Zürich tiles (#2444)`

### Task 4: Data guard and docs

**Files:** `tests/poc-zuerich-ground-maps.test.mjs`, `poc/webgpu-zuerich/README.md`

- [ ] **Step 1: Write the data test** (passes before the real run): when `index.json` has `ground`, every tile with `gnd` has both files, the PNG header says 512 x 512, the map files total under 20 MB and `meta.sources` holds the ground line once.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-ground-maps.test.mjs` — expected PASS.
- [ ] **Step 3: Docs.** README: the bake command in the build-commands block after `surface_osm.py`, and a "Ground maps" paragraph (files, texel rule, material ids, the report). No CHANGELOG or CREDITS entry yet: the player sees nothing until the page reads the maps.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — expected PASS. **Step 5: Commit** `docs(poc): Zürich ground-map bake (#2444)`

## After the merge (a session on `agent-jobs`, not the PR)

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python pipeline/aerial_bake.py tiles \
  --tiles poc/webgpu-zuerich/data/tiles --meta poc/webgpu-zuerich/data/meta.json \
  --index poc/webgpu-zuerich/data/index.json --surfaces poc/webgpu-zuerich/data/surfaces.json
```

About 3.2 GB of range reads, 40-90 minutes, resumable. Accept the run when the report shows a usable-year share of at least 0.6 and an agreement of at least 0.6 frame-wide; otherwise tune the constants with their tests first. Look at five colour maps (old town, Hardbrücke, Seebecken, Zürichberg, Altstetten) before committing as `feat(poc): Zürich ground maps from SWISSIMAGE`, with the SWISSIMAGE line added to `CREDITS.md`.
