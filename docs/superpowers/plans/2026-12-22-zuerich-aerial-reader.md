# Zürich PoC: shared SWISSIMAGE reader — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One pipeline module reads SWISSIMAGE windows for every survey year straight from the cloud-optimised GeoTIFFs and masks shadow and vegetation; the ground bake and the roof sampler (#1630) both build on it.

**Architecture:** `pipeline/aerial.py` is the only module that touches SWISSIMAGE: a STAC listing per square and year, window reads from the COG overviews over HTTP (no whole-file download), and the two masks. No CLI, no data, nothing on the page.

**Tech Stack:** Python 3 (numpy, rasterio, requests: all in `pipeline/requirements.txt`), pytest.

**Spec:** `docs/superpowers/specs/2026-12-22-zuerich-aerial-ground-roofs-design.md` (section B)

## Global Constraints

- STAC collection `ch.swisstopo.swissimage-dop10` (`COLLECTION`), assets with `_0.1_` in the name; **every** year per square is kept.
- Reads go through `/vsicurl/` with `out_shape` (COG overviews 2/4/8/16/32); a whole file is never downloaded. Tests use local GeoTIFFs only: no network in the test suite.
- Row 0 of every array is north. `box = (E0, N0, E1, N1)` in LV95 metres.
- Constants (verbatim): `VEG_EXG = 20`, `SHADOW_MIN = 60`, `SHADOW_MAX = 100`. Luma = `0.2126R + 0.7152G + 0.0722B`; ExG = `2G - R - B`.
- No new dependency.

## Review Focus

- A box that spans two km squares, one of them missing a year: that year is dropped, no crash. Test in Task 2.
- A box reaching past the last square that has data (frame edge): the year is dropped, not zero-filled. Test in Task 2.
- A tile without any shadow (uniform luma): the clamp keeps the threshold at 60, nothing is masked. Test in Task 2.

---

### Task 1: STAC listing per year

**Files:** `pipeline/aerial.py`, `pipeline/tests/test_aerial.py`

**Interfaces:**
- Produces: `aerial.hrefs_by_year(bbox_lonlat, collection=COLLECTION) -> dict[str, dict[str, str]]` (`{"2683-1247": {"2019": href, ...}}`, only `_0.1_` `.tif` assets, paged through `links[rel=next]` as `terrain.swiss_tiles` does, `pipeline/terrain.py:66-78`).

- [ ] **Step 1: Write the failing test** (monkeypatch `aerial.requests.get` with a fake returning two pages)

```python
def test_HrefsByYear_TwoPages_AllYearsPerSquare_Only10cm(monkeypatch):
    pages = [_page([_item("swissimage-dop10_2019_2683-1247_0.1_2056.tif"), _item("swissimage-dop10_2019_2683-1247_2_2056.tif")], next_="p2"),
             _page([_item("swissimage-dop10_2025_2683-1247_0.1_2056.tif"), _item("swissimage-dop10_2022_2684-1247_0.1_2056.tif")])]
    _fake_stac(monkeypatch, pages)
    got = aerial.hrefs_by_year((8.5, 47.3, 8.6, 47.4))
    assert set(got) == {"2683-1247", "2684-1247"} and set(got["2683-1247"]) == {"2019", "2025"}
    assert all("_0.1_" in h for years in got.values() for h in years.values())
```

- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_aerial.py -v` — expected FAIL (module missing).
- [ ] **Step 3: Implement.** Square and year from the file stem (`parts[2]`, `parts[1]`).
- [ ] **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(pipeline): list SWISSIMAGE assets per square and year (#2443)`

### Task 2: Window reader and masks

**Files:** `pipeline/aerial.py`, `pipeline/tests/test_aerial.py`

**Interfaces:**
- Produces: `read_years(box, hrefs, res, opener=rasterio.open) -> dict[str, np.ndarray]` (`box = (E0, N0, E1, N1)`; arrays `(3, H, W)` uint8 with `H = round((N1 - N0) / res)`; a year is returned only if every square under the box has it; `href` is opened as `"/vsicurl/" + href` unless it is a local path); `luma(rgb)`, `exg(rgb)`, `otsu(values) -> int`, `masks(rgb, ground) -> (shadow, vegetation)` (shadow threshold = `otsu(luma[ground])` clamped to `SHADOW_MIN..SHADOW_MAX`).

- [ ] **Step 1: Write the failing tests.** Fixture: `_tif(path, E0, N1, value)` writes a 3-band uint8 GeoTIFF of 100 m x 100 m at 0.1 m with rasterio (`from_origin`), EPSG:2056.

```python
def test_ReadYears_BoxAcrossTwoSquares_Mosaicked(tmp_path):
    west = _tif(tmp_path / "w.tif", 2683000, 1248000, 50); east = _tif(tmp_path / "e.tif", 2683100, 1248000, 200)
    hrefs = {"a": {"2025": str(west)}, "b": {"2025": str(east)}}
    got = aerial.read_years((2683080, 1247960, 2683120, 1248000), hrefs, 0.2)
    assert got["2025"].shape == (3, 200, 200)
    assert got["2025"][0, 0, 0] == 50 and got["2025"][0, 0, -1] == 200

def test_ReadYears_YearMissingInOneSquare_Dropped(tmp_path):
    # square a has 2019 + 2025, square b only 2025 -> the result has only "2025"

def test_ReadYears_BoxPastTheLastSquare_YearDropped(tmp_path):
    # the box reaches 20 m east of the only square -> {} (no zero-filled strip)

def test_Masks_BimodalGround_ShadowBelowOtsu_VegetationByExg():
    rgb = np.zeros((3, 10, 10), np.uint8); rgb[:, :, :5] = 130; rgb[:, :, 5:] = 35; rgb[:, 0, 0] = (40, 120, 40)
    shadow, veg = aerial.masks(rgb, np.ones((10, 10), bool))
    assert shadow[:, 5:].all() and not shadow[1:, :5].any() and veg[0, 0] and veg.sum() == 1

def test_Masks_AllLitTile_ThresholdClampedTo60():       # uniform luma 130: nothing is shadow
```

- [ ] **Step 2: Run** — expected FAIL. **Step 3: Implement.** Per square: `rasterio.windows.from_bounds` of the intersection, `ds.read(window=..., out_shape=...)`, pasted into the result at its offset; squares found from the box with `int(E // 1000)`-`int(N // 1000)`. Wrap the reads in `rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR")`.
- [ ] **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(pipeline): read SWISSIMAGE windows from COG overviews (#2443)`
