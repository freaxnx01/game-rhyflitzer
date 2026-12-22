# Zürich roof colours from SWISSIMAGE Implementation Plan

> **Superseded 2026-12-22** for data access, sampling and the plan by `docs/superpowers/specs/2026-12-22-zuerich-aerial-ground-roofs-design.md` and `docs/superpowers/plans/2026-12-22-zuerich-roof-photo-shared-bake.md` (shared bake with #2439). The page rules of the spec still hold.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Zürich PoC building gets its real roof colour (and, for flat roofs, a material class) sampled from the SWISSIMAGE 10 cm orthophoto, and the page uses it instead of the palette.

**Architecture:** A new pipeline module `pipeline/roof_photo.py` (pure sampling core + a square-by-square driver + CLI with `world` and `tiles` modes) writes `pc` / `pm` onto building records. The records ride unchanged into the tile JSONs; `roofStyle` in `poc/webgpu-zuerich/js/zuerich-roof-colours.js` prefers `pc` over the OSM `rc` over the palette. The committed tiles are patched in place with the `tiles` mode.

**Tech Stack:** Python 3 (numpy, rasterio, shapely, requests: all in `pipeline/requirements.txt`), pytest; vanilla JS ES module, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-11-zuerich-roof-photo-colours-design.md`

## Global Constraints

- STAC collection `ch.swisstopo.swissimage-dop10`, gsd `0.1`; newest survey year per 1 km square.
- Constants (spec values, verbatim): `EDGE = 0.5` m, `SHADOW_LUMA = 40`, `VEG_EXG = 20`, `GREEN_SHARE = 0.4`, `MIN_PIXELS = 200`, `TILE_SAT = 0.3` (hue 0-40°), `GREY_SAT = 0.12`, `SMOOTH_STD = 12`, `PHOTO_GAIN = 0.5`.
- `pc` is `"#rrggbb"` lowercase; `pm` ∈ `gravel | green | tiles | metal`, set **only** on buildings with `roof == "flat"`.
- Source line, appended once: `"Roof colours: SWISSIMAGE © swisstopo"`.
- World coordinates: `E = x + origin.E`, `N = origin.N - z`.
- No new dependency, no `package.json`; `tests/fixtures/poc-zuerich/world.json` is not re-sampled.
- Memory: any real-data run under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` (or the CI runner); one square downloaded at a time, deleted after use unless `--keep`.
- CHANGELOG entries: timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, keys in `<kbd>`.

## Review Focus

- A building whose rect centre lies in a square with no STAC asset (frame edge): must keep the palette, counted as `no_square`, no crash. Test in Task 3.
- A tree canopy covering most of a pitched roof: must yield `None` (palette), never a green pitched roof. Test in Task 2.
- A ring shrunk to nothing by `EDGE` (tiny or very thin footprint): falls back to the unshrunk ring. Test in Task 2.
- A square whose download raises (HTTP 404/timeout): logged, its buildings keep the palette, the run completes. Test in Task 3.
- A building carrying both `pc` and `rc`: `pc` wins; a malformed `pc` (`"red"`, `"#12345"`) is ignored and `rc` / palette apply. Test in Task 4.

---

### Task 1: Split the STAC listing and the download out of `swiss_tiles`

**Files:** `pipeline/terrain.py`, `pipeline/tests/test_swiss_hrefs.py`

**Interfaces:**
- Produces: `terrain.swiss_hrefs(bbox, gsd: float, collection: str) -> dict[str, str]` (square id like `"2683-1247"` → href of the newest year); `terrain.swiss_download(href: str, cache: Path) -> Path` (skips when `cache/<name>` exists, writes via `.part` + rename). `swiss_tiles(bbox, cache, gsd, collection)` keeps its signature and returns the same list, built from the two.

- [ ] **Step 1: Write the failing tests** (monkeypatch `terrain.requests.get` with a fake returning one STAC page)

```python
def test_SwissHrefs_SeveralYears_KeepsNewestPerSquare(monkeypatch):
    feats = [_item("swissimage-dop10_2019_2683-1247_0.1_2056.tif"),
             _item("swissimage-dop10_2025_2683-1247_0.1_2056.tif"),
             _item("swissimage-dop10_2025_2683-1247_2_2056.tif"),
             _item("swissimage-dop10_2022_2684-1247_0.1_2056.tif")]
    _fake_stac(monkeypatch, feats)
    got = terrain.swiss_hrefs((8.5, 47.3, 8.6, 47.4), 0.1, "ch.swisstopo.swissimage-dop10")
    assert set(got) == {"2683-1247", "2684-1247"}
    assert got["2683-1247"].endswith("_2025_2683-1247_0.1_2056.tif")

def test_SwissDownload_Cached_NoRequest(tmp_path, monkeypatch):
    (tmp_path / "a_2025_1-2_0.1_2056.tif").write_bytes(b"x")
    monkeypatch.setattr(terrain.requests, "get", lambda *a, **k: pytest.fail("no request expected"))
    assert terrain.swiss_download("https://h/a_2025_1-2_0.1_2056.tif", tmp_path).read_bytes() == b"x"

def test_SwissTiles_StillReturnsNewestPaths(tmp_path, monkeypatch):
    # same fake STAC as above + fake streaming download; swiss_tiles returns two paths named after the 2025/2022 assets
```

- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_swiss_hrefs.py -v` — expected FAIL (`swiss_hrefs` not defined).
- [ ] **Step 3: Implement** the split in `pipeline/terrain.py:66-105`: move the listing loop into `swiss_hrefs`, the download block into `swiss_download`; `swiss_tiles` = `[swiss_download(h, cache) for _, h in sorted(hrefs.items())]` after `cache.mkdir`. Keep the `log(...)` line.
- [ ] **Step 4: Run** `python -m pytest pipeline/tests/test_swiss_hrefs.py pipeline/tests/test_region.py -q` — expected PASS.
- [ ] **Step 5: Commit** `refactor(pipeline): split swisstopo STAC listing and download (#1630)`

### Task 2: Roof sampling core

**Files:** `pipeline/roof_photo.py`, `pipeline/tests/test_roof_photo.py`

**Interfaces:**
- Produces (module constants as in Global Constraints, plus):
  - `roof_pixels(rgb: np.ndarray (3,H,W) uint8, transform: affine.Affine, ring_lv95: list[tuple[float,float]]) -> np.ndarray (n,3) uint8`
  - `masks(pixels) -> tuple[np.ndarray bool, np.ndarray bool]` (shadow, vegetation)
  - `sample_roof(pixels: np.ndarray, flat: bool) -> dict | None` (`{"pc": "#rrggbb"}` or `{"pc": ..., "pm": ...}`)

- [ ] **Step 1: Write the failing tests** (synthetic rasters: a 10 cm `from_origin(E0, N0, 0.1, 0.1)` transform, a 10 m × 10 m square ring)

```python
def test_SampleRoof_PlainRoof_MedianColour():
    px = np.tile([[120, 70, 50]], (5000, 1)).astype(np.uint8)
    assert sample_roof(px, flat=False) == {"pc": "#784632"}

def test_SampleRoof_ShadowAndTreeEdge_Ignored():
    roof = np.tile([[120, 70, 50]], (3000, 1)); shadow = np.tile([[20, 20, 25]], (1500, 1)); tree = np.tile([[40, 110, 40]], (1000, 1))
    assert sample_roof(np.vstack([roof, shadow, tree]).astype(np.uint8), flat=False)["pc"] == "#784632"

def test_SampleRoof_PitchedUnderCanopy_None():
    px = np.vstack([np.tile([[40, 110, 40]], (4000, 1)), np.tile([[120, 70, 50]], (150, 1))]).astype(np.uint8)
    assert sample_roof(px, flat=False) is None

def test_SampleRoof_GreenFlatRoof_Green():
    px = np.vstack([np.tile([[70, 120, 50]], (3000, 1)), np.tile([[110, 110, 105]], (2000, 1))]).astype(np.uint8)
    assert sample_roof(px, flat=True) == {"pc": "#467832", "pm": "green"}

def test_SampleRoof_SmoothGreyFlat_Metal():          # all pixels (150,152,155): std 0
    assert sample_roof(np.tile([[150, 152, 155]], (2000, 1)).astype(np.uint8), flat=True)["pm"] == "metal"

def test_SampleRoof_RoughGreyFlat_Gravel():           # grey pixels alternating luma 80 / 160: std ≈ 40
    ...
    assert sample_roof(px, flat=True)["pm"] == "gravel"

def test_SampleRoof_RedOrangeFlat_Tiles():
    assert sample_roof(np.tile([[170, 90, 60]], (2000, 1)).astype(np.uint8), flat=True)["pm"] == "tiles"

def test_SampleRoof_Pitched_NoMaterial():
    assert "pm" not in sample_roof(np.tile([[150, 152, 155]], (2000, 1)).astype(np.uint8), flat=False)

def test_SampleRoof_UnderMinPixels_None():
    assert sample_roof(np.tile([[120, 70, 50]], (199, 1)).astype(np.uint8), flat=False) is None

def test_RoofPixels_SquareRing_EdgeShrunk():
    # 10 m square ring on a 12 m raster: 9 m × 9 m inside the 0.5 m shrink -> 90*90 = 8100 pixels
    assert len(roof_pixels(rgb, transform, ring)) == 8100

def test_RoofPixels_RingThinnerThanEdge_UsesRing():
    # 0.8 m × 10 m ring: buffer(-0.5) is empty -> pixels of the whole ring (8*100 = 800)
    assert len(roof_pixels(rgb, transform, thin_ring)) == 800
```

- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_roof_photo.py -v` — expected FAIL (module missing).
- [ ] **Step 3: Implement** in `pipeline/roof_photo.py`. `roof_pixels`: pixel-centre grid of the ring's bounding window, `shapely.contains_xy(polygon, xs, ys)`. Luma = `0.2126R + 0.7152G + 0.0722B`. Median per channel with `np.median(...).round()`. Hue/saturation from the median colour (HSV, `colorsys.rgb_to_hsv`); luma std over the kept pixels. Order of rules exactly as the spec's section A.
- [ ] **Step 4: Run** the same command — expected PASS.
- [ ] **Step 5: Commit** `feat(pipeline): sample a roof colour from orthophoto pixels (#1630)`

### Task 3: Square-by-square driver and CLI (`world`, `tiles`)

**Files:** `pipeline/roof_photo.py`, `pipeline/tests/test_roof_photo.py`

**Interfaces:**
- Consumes: Task 1 `swiss_hrefs`, `swiss_download`; Task 2 `roof_pixels`, `sample_roof`.
- Produces:
  - `square_of(E: float, N: float) -> str` (`"2683-1247"` = `f"{int(E // 1000)}-{int(N // 1000)}"`)
  - `group_by_square(buildings: list[dict], origin: dict) -> dict[str, list[dict]]` (by `rect` centre: `E = rect[0] + origin["E"]`, `N = origin["N"] - rect[1]`)
  - `sample_buildings(buildings, origin, bbox, cache: Path, keep=False) -> dict` counts `{sampled, green, no_pixels, no_square, failed_square}`; sets `pc`/`pm` in place.
  - `add_source(sources: list[str]) -> None` (appends `SOURCE` once)
  - `main(argv=None) -> int`; subcommands `world --world W --out OUT --cache DIR [--keep]` and `tiles --tiles DIR --meta META --cache DIR [--keep]`.

- [ ] **Step 1: Write the failing tests.** Fixture: a small GeoTIFF written with rasterio into `tmp_path` (3 bands, 0.1 m, 40 m × 40 m at E 2683000-2683040, N 1247960-1248000), `(120, 70, 50)` inside the 10 m gable roof, `(150, 152, 155)` over the flat roof; monkeypatch `roof_photo.terrain.swiss_hrefs` to `{"2683-1247": "https://h/x_2025_2683-1247_0.1_2056.tif"}` and `swiss_download` to return the file.

```python
def test_SampleBuildings_OneRoof_SetsPcAndDeletesSquare(...):
    counts = sample_buildings([b_flat, b_gable], ORIGIN, BBOX, tmp_path)
    assert b_gable["pc"] == "#784632" and "pm" not in b_gable
    assert b_flat["pm"] in {"gravel", "metal"}
    assert counts["sampled"] == 2 and not tif.exists()          # deleted without keep

def test_SampleBuildings_Keep_FileStays(...)

def test_SampleBuildings_NoAssetForSquare_PaletteStays(...):
    # building centred in square 2690-1247, no href for it
    assert "pc" not in far and counts["no_square"] == 1

def test_SampleBuildings_DownloadFails_RunCompletes(...):
    # swiss_download raises requests.HTTPError
    assert counts["failed_square"] == 1 and "pc" not in b_gable

def test_Main_WorldMode_WritesPcAndSourceOnce(tmp_path, ...):
    main(["world", "--world", str(w), "--out", str(w), "--cache", str(tmp_path / "c")]); main([...same...])
    out = json.loads(w.read_text()); assert out["sources"].count(SOURCE) == 1 and "pc" in out["buildings"][0]

def test_Main_TilesMode_PatchesEveryTileAndMeta(tmp_path, ...):
    # two tile JSONs {"buildings": [...] , ...other keys}, meta {"origin": ..., "bbox": {"lonlat": [...]}, "sources": []}
    # after main(["tiles", ...]): both tiles' buildings have pc, other keys unchanged, meta sources has SOURCE once
```

- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_roof_photo.py -v` — expected FAIL on the new tests.
- [ ] **Step 3: Implement.** Per square: `rasterio.open(path)`, for each building `rasterio.windows.from_bounds` over its ring's LV95 bounds (clipped to the dataset), `ds.read(window=..., boundless=False)`, `ds.window_transform(window)`, then `roof_pixels` + `sample_roof(flat=b["roof"] == "flat")`. Catch `(requests.RequestException, rasterio.errors.RasterioError, OSError)` per square: log, count `failed_square`, continue. Tile JSONs are rewritten with `json.dumps(obj, ensure_ascii=False, separators=(",", ":"))`. Log the counts and the sampled share at the end (stderr, `terrain.log`).
- [ ] **Step 4: Run** `python -m pytest pipeline/tests -q` — expected PASS.
- [ ] **Step 5: Commit** `feat(pipeline): roof_photo world and tiles modes (#1630)`

### Task 4: The page prefers the photo colour

**Files:** `poc/webgpu-zuerich/js/zuerich-roof-colours.js`, `tests/poc-zuerich-roof-colours.test.mjs`

**Interfaces:**
- Consumes: building records `{ id, roof, rc?, pc?, pm? }`.
- Produces: `roofStyle` unchanged in signature; new exports `PHOTO_GAIN = 0.5`, `PHOTO_KIND = { green: 'green', gravel: 'gravel', tiles: 'clay', metal: 'sheet' }`. `osmKind` is renamed `colourKind` (same rule).

- [ ] **Step 1: Write the failing tests** (append to the existing file)

```js
test('roofStyle_PhotoColour_UsedAndDamped', () => {
  const style = roofStyle({ id: 1, roof: 'gable', pc: '#a05030' }, { year: 1880 });
  assert.equal(style.tone, 'photo');
  assert.deepEqual(style.base.map((c) => +c.toFixed(4)), [0xa0, 0x50, 0x30].map((c) => +((c / 255) * PHOTO_GAIN).toFixed(4)));
  assert.equal(style.kind, 'clay');
});

test('roofStyle_PhotoBeatsOsm', () => {
  assert.equal(roofStyle({ id: 2, roof: 'gable', pc: '#a05030', rc: '#00ff00' }).tone, 'photo');
});

test('roofStyle_MalformedPhoto_FallsBackToOsmThenPalette', () => {
  assert.equal(roofStyle({ id: 3, roof: 'gable', pc: 'red', rc: '#884422' }).tone, 'osm');
  assert.notEqual(roofStyle({ id: 3, roof: 'gable', pc: '#12345' }).tone, 'photo');
});

test('roofStyle_PhotoMaterial_SetsKind', () => {
  for (const [pm, kind] of Object.entries(PHOTO_KIND)) assert.equal(roofStyle({ id: 4, roof: 'flat', pc: '#808080', pm }).kind, kind);
});

test('roofStyle_Photo_LightWeather', () => {
  const style = roofStyle({ id: 5, roof: 'flat', pc: '#556644', pm: 'green' });
  assert.ok(style.weather <= 0.35 * 0.5 + 1e-9);   // WEATHER.green[0] * 0.5
});

test('roofStyle_NoPhoto_SameAsBefore', () => {
  for (const { building, row, style } of styled) assert.deepEqual(roofStyle(building, row), style);   // fixture has no pc
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-roof-colours.test.mjs` — expected FAIL (`PHOTO_GAIN` not exported, tone not `'photo'`).
- [ ] **Step 3: Implement** in `roofStyle` (`zuerich-roof-colours.js:150-169`): a small `photoStyle(building, pitched)` helper returning `{ kind, tone: 'photo', base, weather }` with `base = hex(pc).map((c) => clamp(c * PHOTO_GAIN, 0, 1))`, `kind = PHOTO_KIND[pm] ?? colourKind(rgb, pitched)`, `weather = WEATHER[kind][0] * 0.5`; `roofStyle` returns it first when `isHex(building.pc)`. Update the file's header comment (the palette is now the fallback).
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — expected PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich roofs take the aerial photo colour when present (#1630)`

### Task 5: Sample the shipped tiles, credits and docs

**Files:** `poc/webgpu-zuerich/data/tiles/*.json`, `poc/webgpu-zuerich/data/meta.json`, `tests/poc-zuerich-roof-colours.test.mjs`, `CREDITS.md`, `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: Task 3 CLI `tiles` mode; Task 4 `roofStyle`.

- [ ] **Step 1: Write the failing data test** (append)

```js
test('shippedTiles_MostBuildingsHavePhotoColour', () => {
  const dir = new URL('../poc/webgpu-zuerich/data/tiles/', import.meta.url);
  const all = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
    .flatMap((f) => JSON.parse(fs.readFileSync(new URL(f, dir))).buildings ?? []);
  const withPc = all.filter((b) => /^#[0-9a-f]{6}$/.test(b.pc ?? ''));
  assert.ok(withPc.length / all.length >= 0.9, `${withPc.length}/${all.length}`);
  assert.ok(all.every((b) => b.pm === undefined || (b.roof === 'flat' && ['gravel', 'green', 'tiles', 'metal'].includes(b.pm))));
  const meta = JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/meta.json', import.meta.url)));
  assert.equal(meta.sources.filter((s) => s === 'Roof colours: SWISSIMAGE © swisstopo').length, 1);
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-roof-colours.test.mjs` — expected FAIL (no `pc` yet).
- [ ] **Step 3: Run the sampler** (about 4.2 GB downloaded over the run, one 67 MB square on disk at a time):

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 \
  python pipeline/roof_photo.py tiles --tiles poc/webgpu-zuerich/data/tiles \
  --meta poc/webgpu-zuerich/data/meta.json --cache "$(mktemp -d)"
```

(Where `systemd-run --user` is unavailable, e.g. a CI runner, run the `python` line alone.) Expected: the closing log line reports a sampled share ≥ 0.9.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — expected PASS.
- [ ] **Step 5: Docs.** `CREDITS.md:40` (WebGPU PoC Zürich): add `; roof colours sampled from SWISSIMAGE 10 cm © swisstopo (https://www.swisstopo.admin.ch), Open Government Data`. `poc/webgpu-zuerich/README.md:470`: the roof-colours bullet starts with the photo rule (`pc` before `rc` before palette, `PHOTO_GAIN`, `pm` → kind) and the `roof_photo.py` `world`/`tiles` commands go into the build-commands block after the `gwr_ch.py join` line (`world` mode on `build/world.json`). `CHANGELOG.md` `[Unreleased]`, newest first: ``- `<TZ=Europe/Zurich date '+%F %H:%M'>` **Zürich PoC**: roofs now show their **real colour from the aerial photo** (SWISSIMAGE): red tiles, grey gravel and **green roofs** where they really are.``
- [ ] **Step 6: Commit** `feat(poc): sample Zürich roof colours into the shipped tiles (#1630)`

### Task 6: Look check from the air

**Files:** none (verification only)

- [ ] **Step 1:** Serve the repo (`python3 -m http.server 8000`), open `http://localhost:8000/poc/webgpu-zuerich/?webgl=1`, press `V` until Vogelschau over the Limmatquai (`1`), wait for `__poc.waitTiles()`, screenshot with Playwright in the foreground. Expected: roofs vary (tiles, grey, green), none glaring; console empty. If they read clearly too bright or dark, adjust `PHOTO_GAIN` within 0.4-0.6 together with its test (Task 4) and note the value in the PR.
