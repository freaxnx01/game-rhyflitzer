# Zürich PoC: roof colours from the shared aerial bake — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Zürich PoC building gets its real roof colour (and, for flat roofs, a material class) from the same SWISSIMAGE read that bakes the ground maps, and the page uses it instead of the palette.

**Architecture:** `pipeline/roof_photo.py` is a pure sampler (pixels of one roof in one year, then the choice across years). `pipeline/aerial_bake.py` (merged with the ground maps) calls it per tile on the 0.2 m year stack it already holds and writes `pc` / `pm` onto the tile's building records. `roofStyle` in `poc/webgpu-zuerich/js/zuerich-roof-colours.js` prefers `pc` over the OSM `rc` over the palette.

**Tech Stack:** Python 3 (numpy, shapely, rasterio), pytest; vanilla JS ES module, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-22-zuerich-aerial-ground-roofs-design.md` (section E); page rules from `docs/superpowers/specs/2026-12-11-zuerich-roof-photo-colours-design.md`.

## Global Constraints

- No own download: pixels come from `aerial.read_years` at 0.2 m through the driver. `pipeline/terrain.py` is not touched.
- Constants (verbatim): `EDGE = 1.0` m, `SHADOW_LUMA = 40`, `VEG_EXG = 20`, `GREEN_SHARE = 0.4`, `MIN_PIXELS = 50`, `TILE_SAT = 0.3` (hue 0-40°), `GREY_SAT = 0.12`, `SMOOTH_STD = 12`, `GREEN_HUE = (70, 170)`, `GREEN_SAT = 0.2`, `PHOTO_GAIN = 0.5`.
- `pc` is `"#rrggbb"` lowercase; `pm` ∈ `gravel | green | tiles | metal`, set **only** on buildings with `roof == "flat"`.
- Year order: ascending mean ExG of the tile's stack (least green first = leaf-off first).
- Source line, appended once to `meta.json` `sources`: `"Roof colours: SWISSIMAGE © swisstopo"`.
- World to LV95: `E = x + origin.E`, `N = origin.N - z`. A building is sampled in the tile that lists it.
- No new dependency; `tests/fixtures/poc-zuerich/world.json` is not re-sampled. CHANGELOG timestamp: `TZ=Europe/Zurich date '+%F %H:%M'`.
- The real run is a post-merge step (below), not part of the PR.

## Review Focus

- A tree crown over a pitched roof in the leaf-on year only: the leaf-off year gives the colour. Test in Task 2.
- A pitched roof green in every year (moss, or a crown that never clears): `None`, the palette stays. Test in Task 2.
- A flat roof green in one year only: not `pm = green`. Test in Task 2.
- A ring thinner than `EDGE`: falls back to the unshrunk ring. Test in Task 1.
- A building with `pc` and `rc`: `pc` wins; a malformed `pc` falls back to `rc`. Test in Task 4.

---

### Task 1: One roof, one year

**Files:** `pipeline/roof_photo.py`, `pipeline/tests/test_roof_photo.py`

**Interfaces:**
- Produces: `roof_pixels(rgb: np.ndarray (3,H,W) uint8, transform: affine.Affine, ring_lv95: list[tuple[float, float]]) -> np.ndarray (n,3) uint8` (pixel centres inside the ring shrunk by `EDGE`); `sample_roof(pixels, flat: bool) -> dict | None` (`{"pc": ...}` or `{"pc": ..., "pm": ...}`; `None` under `MIN_PIXELS` usable pixels or when vegetation covers more than `GREEN_SHARE` of a pitched roof).

- [ ] **Step 1: Write the failing tests**

```python
def test_SampleRoof_PlainRoof_MedianColour():
    assert sample_roof(np.tile([[120, 70, 50]], (500, 1)).astype(np.uint8), flat=False) == {"pc": "#784632"}

def test_SampleRoof_ShadowAndTreeEdge_Ignored():  # 300 roof + 150 shadow (20,20,25) + 100 tree (40,110,40) pixels -> "#784632"

def test_SampleRoof_PitchedUnderCanopy_None():
    px = np.vstack([np.tile([[40, 110, 40]], (400, 1)), np.tile([[120, 70, 50]], (40, 1))])
    assert sample_roof(px.astype(np.uint8), flat=False) is None

def test_SampleRoof_FlatClasses():
    assert sample_roof(np.tile([[150, 152, 155]], (200, 1)).astype(np.uint8), flat=True)["pm"] == "metal"     # smooth grey
    assert sample_roof(_alternating(80, 160, 200), flat=True)["pm"] == "gravel"                              # rough grey
    assert sample_roof(np.tile([[170, 90, 60]], (200, 1)).astype(np.uint8), flat=True)["pm"] == "tiles"
    assert sample_roof(np.tile([[70, 120, 50]], (200, 1)).astype(np.uint8), flat=True)["pm"] == "green"
    assert "pm" not in sample_roof(np.tile([[150, 152, 155]], (200, 1)).astype(np.uint8), flat=False)

def test_SampleRoof_UnderMinPixels_None():        # 49 pixels -> None
def test_RoofPixels_SquareRing_EdgeShrunk():      # 10 m square on a 0.2 m raster: 8 m x 8 m inside -> 40 * 40 = 1600
def test_RoofPixels_RingThinnerThanEdge_UsesRing():   # 1.6 m x 10 m: buffer(-1.0) is empty -> 8 * 50 = 400
```

- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_roof_photo.py -v` — expected FAIL (module missing).
- [ ] **Step 3: Implement.** `roof_pixels`: pixel-centre grid of the ring's bounding window, `shapely.contains_xy`. Median per channel (`np.median(...).round()`); hue / saturation of the median with `colorsys.rgb_to_hsv`; luma std over the kept pixels. Flat rules in this order: vegetation share over `GREEN_SHARE` → green; hue 0-40° and saturation over `TILE_SAT` → tiles; saturation under `GREY_SAT`: std under `SMOOTH_STD` → metal, else gravel; otherwise gravel.
- [ ] **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(pipeline): sample a roof colour from orthophoto pixels (#1630)`

### Task 2: The choice across years

**Files:** `pipeline/roof_photo.py`, `pipeline/tests/test_roof_photo.py`

**Interfaces:**
- Produces: `year_order(years: dict[str, np.ndarray]) -> list[str]` (ascending mean ExG); `choose(samples: list[dict | None], flat: bool) -> dict | None` (`samples` in year order: the first non-`None` wins; `pm == "green"` is kept only if at least two samples say green, otherwise the next sample that is not green wins, or the first one with `pm = "gravel"`; a pitched result whose hue is in `GREEN_HUE` with saturation over `GREEN_SAT` → `None`).

- [ ] **Step 1: Write the failing tests**

```python
def test_YearOrder_LeastGreenFirst():
    assert year_order({"2022": _flat((60, 120, 50)), "2019": _flat((100, 100, 98)), "2025": _flat((110, 112, 108))})[-1] == "2022"

def test_Choose_FirstUsableYearWins():
    assert choose([None, {"pc": "#784632"}, {"pc": "#101010"}], flat=False) == {"pc": "#784632"}

def test_Choose_FlatGreenInOneYearOnly_NotGreen():
    assert choose([{"pc": "#888888", "pm": "gravel"}, {"pc": "#467832", "pm": "green"}], flat=True)["pm"] == "gravel"
    assert choose([{"pc": "#467832", "pm": "green"}, {"pc": "#888888", "pm": "metal"}], flat=True) == {"pc": "#888888", "pm": "metal"}

def test_Choose_FlatGreenInTwoYears_Green():
    assert choose([{"pc": "#467832", "pm": "green"}, {"pc": "#4a7a35", "pm": "green"}, None], flat=True)["pm"] == "green"

def test_Choose_PitchedGreen_None_AllNone_None():
    assert choose([{"pc": "#467832"}], flat=False) is None and choose([None, None], flat=False) is None
```

- [ ] **Step 2: Run** — expected FAIL. **Step 3: Implement.** **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(pipeline): choose the roof colour across survey years (#1630)`

### Task 3: Roofs in the bake driver

**Files:** `pipeline/aerial_bake.py`, `pipeline/roof_photo.py`, `pipeline/tests/test_aerial_bake.py`

**Interfaces:**
- Consumes: the driver's per-tile year stack at 0.2 m and its transform; Tasks 1-2.
- Produces: `roof_photo.sample_buildings(buildings: list[dict], origin: dict, years: dict, transform) -> dict` (sets `pc`/`pm` in place, removes stale ones; counts `{sampled, green, no_pixels}`); in `aerial_bake.py` `tiles` mode: `--only ground|roofs` (default both), the tile JSON rewritten with `json.dumps(obj, ensure_ascii=False, separators=(",", ":"))`, the source line added once, the counts in the report; a tile counts as finished for roofs when `index.tiles[id].roofs == 1`.

- [ ] **Step 1: Write the failing tests** (fake reader: three years, a red gable roof and a grey flat roof painted into the arrays)

```python
def test_SampleBuildings_SetsPcAndPm_RemovesStale():
def test_Main_OnlyRoofs_PatchesTilesAndMeta_NoMapsWritten(tmp_path):
def test_Main_Default_WritesMapsAndRoofs_OneRead(tmp_path):      # the fake reader is called once per tile
def test_Main_RoofsFinishedTile_Skipped(tmp_path):
```

- [ ] **Step 2: Run** `python -m pytest pipeline/tests/test_aerial_bake.py -v` — expected FAIL. **Step 3: Implement.** **Step 4: Run** `python -m pytest pipeline/tests -q` — expected PASS. **Step 5: Commit** `feat(pipeline): roof colours in the aerial bake (#1630)`

### Task 4: The page prefers the photo colour

**Files:** `poc/webgpu-zuerich/js/zuerich-roof-colours.js`, `tests/poc-zuerich-roof-colours.test.mjs`

**Interfaces:**
- Produces: `roofStyle` unchanged in signature; new exports `PHOTO_GAIN = 0.5`, `PHOTO_KIND = { green: 'green', gravel: 'gravel', tiles: 'clay', metal: 'sheet' }`. `osmKind` is renamed `colourKind` (same rule).

- [ ] **Step 1: Write the failing tests** (append)

```js
test('roofStyle_PhotoColour_UsedAndDamped', () => {
  const style = roofStyle({ id: 1, roof: 'gable', pc: '#a05030' }, { year: 1880 });
  assert.equal(style.tone, 'photo');
  assert.deepEqual(style.base.map((c) => +c.toFixed(4)), [0xa0, 0x50, 0x30].map((c) => +((c / 255) * PHOTO_GAIN).toFixed(4)));
});
test('roofStyle_PhotoBeatsOsm_MalformedPhotoFallsBack', () => {
  assert.equal(roofStyle({ id: 2, roof: 'gable', pc: '#a05030', rc: '#00ff00' }).tone, 'photo');
  assert.equal(roofStyle({ id: 3, roof: 'gable', pc: 'red', rc: '#884422' }).tone, 'osm');
});
test('roofStyle_PhotoMaterial_SetsKind_LightWeather', () => {
  for (const [pm, kind] of Object.entries(PHOTO_KIND)) assert.equal(roofStyle({ id: 4, roof: 'flat', pc: '#808080', pm }).kind, kind);
  assert.ok(roofStyle({ id: 5, roof: 'flat', pc: '#556644', pm: 'green' }).weather <= 0.35 * 0.5 + 1e-9);
});
test('roofStyle_NoPhoto_SameAsBefore', () => {
  for (const { building, row, style } of styled) assert.deepEqual(roofStyle(building, row), style);
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-roof-colours.test.mjs` — expected FAIL.
- [ ] **Step 3: Implement** in `roofStyle` (`zuerich-roof-colours.js:150-169`): a `photoStyle(building, pitched)` helper returning `{ kind, tone: 'photo', base, weather }` with `base = hex(pc).map((c) => clamp(c * PHOTO_GAIN, 0, 1))`, `kind = PHOTO_KIND[pm] ?? colourKind(rgb, pitched)`, `weather = WEATHER[kind][0] * 0.5`; returned first when `isHex(building.pc)`.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — expected PASS. **Step 5: Commit** `feat(poc): Zürich roofs take the aerial photo colour when present (#1630)`

### Task 5: Data guard and docs

**Files:** `tests/poc-zuerich-roof-colours.test.mjs`, `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

- [ ] **Step 1: Data test** (passes before the real run): every `pc` in the shipped tiles matches `/^#[0-9a-f]{6}$/`, every `pm` sits on a flat roof and is one of the four; when any building has `pc`, at least 90 % have one and `meta.sources` holds the roof line once.
- [ ] **Step 2: Docs.** README roof-colours bullet (`README.md:470`): `pc` before `rc` before the palette, `PHOTO_GAIN`, `pm` → kind, year choice; the bake command gains `--only`. `CHANGELOG.md` `[Unreleased]`: ``- `<timestamp>` **Zürich PoC**: roofs can show their **real colour from the aerial photo** (SWISSIMAGE): red tiles, grey gravel and **green roofs** where they really are.``
- [ ] **Step 3: Run** `node --test tests/*.test.mjs` and `python -m pytest pipeline/tests -q` — expected PASS. **Step 4: Commit** `docs(poc): Zürich roof colours from the aerial bake (#1630)`

## After the merge (a session on `agent-jobs`, not the PR)

Run `aerial_bake.py tiles ... --only roofs` under the 2 GB cap (or the full bake if the ground maps are not baked yet); expected sampled share at least 0.9. Add the SWISSIMAGE line to `CREDITS.md:40`, commit as `feat(poc): sample Zürich roof colours into the shipped tiles (#1630)`, then look from the air over the Limmatquai in the GPU browser: roofs vary, none glaring; tune `PHOTO_GAIN` within 0.4-0.6 with its test if needed.
