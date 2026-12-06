# Photo Facade Tiles Scaffold Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Six facade types with per-type photo tile roles and a tile-cutting tool; with the empty manifest the game looks exactly as before.

**Architecture:** A pure ES module `facadetiles.js` classifies buildings and holds the (empty) tile manifest. `index.html` routes a typed building's walls into `fac_<type>_<n>` roles only when the manifest lists its type. `pipeline/facade_tiles.py` rectifies photos into seamless tiles.

**Tech Stack:** vanilla JS + three.js (no build), node:test, Python 3 (numpy, Pillow), pytest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-photo-facade-tiles-design.md`

## Global Constraints

- No visual change while `FACADE_TILES` is `{}`: same roles, colours and geometry for every building.
- Classification and variant choice never call `rr()` / `rnd()`; the seeded draw order in `osmBuilding()` (`index.html:2496-2523`) stays as it is.
- Not typed (canvas path always): `isRowHouse(b)`, `isBodenacker6(b)`, landmark replacements, any `b.fc`.
- Role names: `fac_<type>_<n>` (window/bay), `fac_<type>_<n>Door` (door); `<n>` from 1.
- Files: `textures/facades/<type>_<n>.png`, `<type>_<n>@2x.png`, `<type>_<n>_door.png`, `<type>_<n>_door@2x.png`.
- Sizes: storey module 128×192 doubled to 256×192 (`@2x` 512×384); bay 256×256 (`@2x` 512×512); door 96×200 (`@2x` 192×400).
- No Mapillary image or crop is committed. No KTX2, no colour reduction. No CHANGELOG entry (nothing visible changes).

## Review Focus

- A pitched `public` building with a tile but `door: false`: must keep today's `wallDoor` door, not draw an untextured plane. Test in Task 3.
- The 1952 layer (`ERA_PAST`) houses go through `gableHouseWalls`: they must type as `farm`, and with no `farm` tile stay unchanged. Test in Task 1 (`modern` absent → `farm`).
- `facadeVariant` with a negative or huge OSM id (relations, `w`-prefixed strings): stays in `[0, count)`. Test in Task 1.
- A tool manifest entry whose photo file is missing: clear error naming the file, exit non-zero, nothing half-written. Test in Task 2.
- Switching style Original ↔ Smooth with a photo role present: both materials resolve (no `undefined` map). Test in Task 3.

---

### Task 1: Classifier and manifest module

**Files:**
- Create: `facadetiles.js`
- Test: `tests/facadetiles.test.mjs`

**Interfaces:**
- Produces: `export const FACADE_TILES = {}` (entries `{ variants: number, door: boolean }` keyed by type); `export const FACADE_TYPES = ['public', 'industrial', 'farm', 'house', 'block', 'low']`; `export function facadeType(b, { pitched, isRowHouse, isBodenacker6 }) -> string | null` (`pitched` is a `Set` of roof kinds); `export function facadeVariant(id, count) -> number` (integer in `[0, count)`); `export function tileFor(b, helpers, tiles = FACADE_TILES) -> { type, n, door } | null` (`n` is 1-based; `null` when untyped or the type has no entry).

- [ ] **Step 1: Write the failing tests** (`tests/facadetiles.test.mjs`, node:test as `tests/bodenacker6.test.mjs`)

```js
const H = { pitched: new Set(['gable', 'hipped']), isRowHouse: () => false, isBodenacker6: () => false };
const B = (o) => ({ id: 1, palette: 'village', roof: 'gable', h: 6, ...o });
test('facadeType_eachRule_matchesSpecTable', () => {
  assert.equal(facadeType(B({ use: 'school', palette: 'industrial' }), H), 'public');   // use beats industrial
  assert.equal(facadeType(B({ palette: 'industrial', roof: 'flat' }), H), 'industrial');
  assert.equal(facadeType(B({}), H), 'farm');                    // no modern flag: 1952 houses too
  assert.equal(facadeType(B({ roof: 'hipped', modern: true }), H), 'house');
  assert.equal(facadeType(B({ roof: 'flat', h: 8.5 }), H), 'block');
  assert.equal(facadeType(B({ roof: 'flat', h: 8 }), H), 'low');
});
test('facadeType_excluded_returnsNull', () => {
  assert.equal(facadeType(B({ fc: '#a0522d' }), H), null);
  assert.equal(facadeType(B({}), { ...H, isRowHouse: () => true }), null);
  assert.equal(facadeType(B({}), { ...H, isBodenacker6: () => true }), null);
});
test('facadeVariant_anyId_stableAndInRange', () => {
  for (const id of [0, 1, 171822842, -5, 2 ** 53 - 1, 'w123']) {
    const v = facadeVariant(id, 3); assert.ok(Number.isInteger(v) && v >= 0 && v < 3); assert.equal(facadeVariant(id, 3), v);
  }
  assert.equal(facadeVariant(42, 1), 0);
});
test('tileFor_emptyManifest_null', () => assert.equal(tileFor(B({}), H, {}), null));
test('tileFor_listedType_variantAndDoor', () =>
  assert.deepEqual(tileFor(B({ id: 7, modern: true }), H, { house: { variants: 1, door: true } }), { type: 'house', n: 1, door: true }));
test('FACADE_TILES_shipped_isEmpty', () => assert.deepEqual(FACADE_TILES, {}));
```

- [ ] **Step 2: Run** `node --test tests/facadetiles.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `facadetiles.js`.** `facadeVariant`: hash `String(id)` with FNV-1a 32-bit, `>>> 0`, then `% count`. No imports from `index.html`.
- [ ] **Step 4: Run** `node --test tests/facadetiles.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(world): facade type classifier and empty tile manifest (#1368)`

### Task 2: Tile tool

**Files:**
- Create: `pipeline/facade_tiles.py`, `pipeline/facade_tiles.json` (content `{"tiles": []}`)
- Test: `pipeline/tests/test_facade_tiles.py`

**Interfaces:**
- Produces: `homography(src_quad, w, h) -> np.ndarray (3×3)` mapping output px to source px; `rectify(img: np.ndarray, quad, w, h) -> np.ndarray` (bilinear); `seamless(tile: np.ndarray, share=0.08) -> np.ndarray` (cross-fade left/right and top/bottom); `make_tiles(entry: dict, photos: Path) -> dict[str, PIL.Image]` (file name → image); `main(argv) -> int`. Manifest entry: `type`, `variant`, `photo`, `quad` (TL, TR, BR, BL px), optional `layout` (`"storey"` default | `"bay"`), optional `door_quad`.

- [ ] **Step 1: Write the failing tests**

```python
def test_rectify_checkerboardQuad_straightEdges(tmp_path): ...
    # synthetic 400×300 checkerboard warped by a known perspective; rectify its quad to 128×192;
    # assert the column of each vertical edge varies by <= 1 px over the height
def test_seamless_tile_edgesMatch():
    t = seamless(np.random.default_rng(1).random((192, 128, 3)))
    assert np.abs(t[:, 0] - t[:, -1]).max() < 0.05 and np.abs(t[0] - t[-1]).max() < 0.05
def test_make_tiles_storeyWithDoor_namesAndSizes(tmp_path):
    # photo fixture written to tmp_path; entry {"type":"house","variant":1,...,"door_quad":[...]}
    assert {k: v.size for k, v in out.items()} == {"house_1.png": (256, 192), "house_1@2x.png": (512, 384),
        "house_1_door.png": (96, 200), "house_1_door@2x.png": (192, 400)}
def test_make_tiles_bay_sizes(tmp_path): ...   # {"industrial_1.png": (256, 256), "industrial_1@2x.png": (512, 512)}
def test_main_emptyManifest_writesNothing(tmp_path): ...  # returns 0, out dir empty
def test_main_missingPhoto_failsNamingFile(tmp_path, capsys): ...  # returns != 0, stderr names the file, out dir empty
```

- [ ] **Step 2: Run** `pipeline/.venv/bin/python -m pytest pipeline/tests/test_facade_tiles.py -q`. Expected: FAIL (import).
- [ ] **Step 3: Implement.** Homography by solving the 8×8 DLT system with `np.linalg.solve`. Storey tile = `seamless(module)` placed twice side by side; door not made seamless. Write all PNGs of all entries only after every entry built (all-or-nothing). CLI: `--photos`, `--manifest` (default `pipeline/facade_tiles.json`), `--out` (default `textures/facades`); prints each file with its size.
- [ ] **Step 4: Run** the tests, then the whole pipeline suite `pipeline/.venv/bin/python -m pytest pipeline/tests -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(pipeline): facade tile tool, photo quad to seamless tiles (#1368)`

### Task 3: Game wiring

**Files:**
- Modify: `index.html` (import near `:1111`; `gableHouseWalls` `:2459-2493`; `osmBuilding` `:2496-2523`; `STYLES` `:4499-4502`; debug hooks near `:6526`)
- Modify: `CREDITS.md` (one line, spec "Credits")
- Create: `tests/test_facade_tiles.py`, `tests/fixtures/facades/house_1.png`, `house_1@2x.png`, `house_1_door.png`, `house_1_door@2x.png` (flat-colour fixtures at the sizes above)

**Interfaces:**
- Consumes: `tileFor`, `FACADE_TILES`, `FACADE_TYPES` from Task 1.
- Produces: `gableHouseWalls(b, base, h, wc, roles = { wall: 'wall', door: 'wallDoor', c: wc, doorUv: 'facadeDoor' })`; `window.__mm.facadeTypes() -> { byType: {type: count}, photo: count }`; `window.__mm.roleMaps(role) -> { original: bool, smooth: bool } | null` (whether each style's material for `role` has a `map`; `null` when the role is not in `__mm.roles()`).

- [ ] **Step 1: Write the failing Playwright tests** (`tests/test_facade_tiles.py`, `open_page` pattern of `tests/test_house_facades.py`, foreground)
  - `test_emptyManifest_noPhotoRoles`: `__mm.facadeTypes().photo == 0` and `sum(byType.values()) > 0`; no entry of `__mm.roles()` starts with `fac_`.
  - `test_houseManifest_rolesInBothStyles`: `page.route("**/facadetiles.js", …)` serves the real file with `FACADE_TILES = {}` replaced by `FACADE_TILES = { house: { variants: 1, door: true } }`; `page.route("**/textures/facades/*", …)` serves the fixtures. Assert `facadeTypes().photo > 0`, `roleMaps('fac_house_1') == {original: True, smooth: True}`, same for `fac_house_1Door`, again after `__mm.setStyle('smooth')` and `__mm.setStyle('original')`.
  - `test_publicTileWithoutDoor_keepsCanvasDoor`: manifest `{ public: { variants: 1, door: false } }`; every pitched public house still has its door in `wallDoor` (count of `HOUSE_DOORS` unchanged vs empty manifest) and no `fac_public_1Door` role exists.
- [ ] **Step 2: Run** `python -m pytest tests/test_facade_tiles.py -v` (foreground, timeout 600 s). Expected: FAIL.
- [ ] **Step 3: Implement.**
  - In `osmBuilding`, after `landmarkReplaces`/`isBodenacker6` and all `rr()`/`rnd()` draws: `const tile = tileFor(b, { pitched: PITCHED, isRowHouse, isBodenacker6 })`. `null` → existing code untouched.
  - Pitched with tile: pass `roles = { wall: 'fac_<type>_<n>', door: tile.door ? 'fac_<type>_<n>Door' : 'wallDoor', c: col('#ffffff'), doorUv: tile.door ? 'full' : 'facadeDoor' }`; plinth and bands keep `wc` and `'plaster'`. `doorUv: 'full'` keeps the plane's 0..1 UVs.
  - Flat with tile: `extrudeFootprint(b.ring, base, wallH, col('#ffffff'), 'fac_<type>_<n>', roofC, type === 'industrial' ? [8, wallH] : [4, 3])`.
  - Textures: for each manifest entry and variant, `THREE.TextureLoader` loads `textures/facades/<type>_<n>[_door][@2x].png` with `SRGBColorSpace`, `RepeatWrapping`, `anisotropy = 4`. Original `mat(role)`: `MeshLambertMaterial({ map, vertexColors: true })`; Smooth: `MeshStandardMaterial({ map: <@2x> })` with the Smooth wall's roughness. A role not starting with `fac_` resolves as today.
  - `__mm.facadeTypes` counts `facadeType` per OSM building and photo roles drawn; `__mm.roleMaps` reads `STYLES[k].mat(role).map`.
  - `CREDITS.md`: `- Facade tiles (\`textures/facades/\`): own photos by freaxnx01, Sisseln, licensed with the game`
- [ ] **Step 4: Run** `node --test tests/*.test.mjs`, then `python -m pytest tests/test_facade_tiles.py tests/test_house_facades.py -v` (foreground). Expected: PASS; `test_house_facades.py` unchanged proves no visual change.
- [ ] **Step 5: Commit** `feat(world): photo facade roles per building type, off until tiles exist (#1368)`
