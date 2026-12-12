# Zürich churches as landmarks — Implementation Plan (#1717)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every church in the Zürich PoC frame can stand as a swissBUILDINGS3D model: selected from OSM, exported into a
separate tile-homed church set, drawn with one shared church facade rule.

**Architecture:** A pipeline script (`pipeline/churches_osm.py`) turns an OSM cut into a generated landmark config
(`poc/webgpu-zuerich/landmarks-churches.yaml`); the existing `ch-landmarks` export writes the models into
`poc/webgpu-zuerich/assets/landmarks/churches/`. The page gets a pure church look/style module and a pure homing module;
church GLBs are downloaded with their 500 m tile's fetch and added to that tile's buildings layer, so they fade and unload
with it. The heavy export itself is an operator step on agent-jobs (as #1661); this PR ships tools, page code, tests, docs.

**Tech Stack:** Python 3 (pyosmium, pyproj, shapely, pytest) in `pipeline/`; buildless ES modules + three.js WebGPU in
`poc/webgpu-zuerich/js/`; `node --test` for pure modules; Playwright (`tests/test_poc_webgpu_zuerich.py`) for the page.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-churches-design.md`

## Global Constraints

- Never type, guess or remember coordinates; every selection polygon comes from OSM node positions (pyproj EPSG:4326 → EPSG:2056).
- Never adjust an `expect` until it matches; a failing church goes to `skipped` with its reason.
- The 19 hand landmarks (`landmarks.yaml`, `assets/landmarks/*.glb`, `index.json`, `replaces.json`, `LANDMARK_LOOK`, `LANDMARK_STYLE`) stay byte-identical.
- Church ids: `church-<osm way id>` (relation: `church-r<id>`).
- Candidate: `building` ∈ {church, cathedral, chapel}, or any `building=*` with `amenity=place_of_worship` + `religion=christian`; footprint ≥ 120 m²; centre inside the frame (`data/index.json` frame).
- Bell tower join distance 3 m; selection polygon = outline (∪ joined towers) buffered 2 m.
- Budget: ≤ 12 000 triangles per church after `withoutDuplicates`; ≤ 300 000 for the set; ≤ 60 000 homed in any 3 × 3 tile block.
- Church look: walls `[0xb0957a, 0xcdc2a7, 0xd2c3a8]` by `osm % 3`; roof `0x7a4c38`; spire `0x5e9683` (year ≥ 1850 or unknown) else `0x6a5e55`; `spireFrom = groundY + 0.6·(top − groundY)` only when `top − groundY ≥ 25`.
- Opening shape: year < 1530 or 1840–1914 → `pointed`; 1950+ → slits; otherwise or unknown → `arch`.
- No new npm package in the repo; no `package.json` changes. Missing church files → empty church set, page works as today.
- Run Playwright in the foreground; commit and push before long verification.

## Review Focus

- A church whose GLB 404s: its OSM outline must stand (pinned in Task 5).
- A tile that unloads while its church GLBs are still downloading: no model may be added to a disposed group (Task 5, `churchTileFetch` test with a late resolve).
- `churches/index.json` absent (today's state until the operator run): page must load clean (Task 5).
- A candidate already replaced by a hand landmark (Grossmünster, Fraumünster, …): never in the church set (Task 1).
- A church with a separate tower object (St.-Peter-like): the tower is inside the selection polygon (Task 1).

---

### Task 1: OSM church selection

**Files:** `pipeline/churches_osm.py`, `pipeline/tests/test_churches_osm.py`

**Interfaces:**
- Produces: `is_candidate(tags: dict) -> bool`; `is_bell_tower(tags: dict) -> bool`; `select_churches(outlines: list[dict], towers: list[dict], hand_replaced: set[int], frame: dict) -> tuple[list[dict], list[dict]]` returning `(entries, skipped)`; `read_osm(pbf: Path, meta: dict) -> tuple[list[dict], list[dict]]` (outlines and towers, each `{id, type, tags, ring_lv95: [[e, n], ...]}`); `to_yaml_entries(entries, tiles_gwr: dict, grid: dict) -> list[dict]`; CLI `python pipeline/churches_osm.py --pbf CUT --meta poc/webgpu-zuerich/data/meta.json --frame poc/webgpu-zuerich/data/index.json --replaces poc/webgpu-zuerich/assets/landmarks/replaces.json --tiles poc/webgpu-zuerich/data/tiles --out poc/webgpu-zuerich/landmarks-churches.yaml`.

- [ ] **Step 1: Write the failing tests** (synthetic outlines in LV95, no network; pattern of `pipeline/tests/test_stations_osm.py`)

```python
import churches_osm as C

def sq(e, n, s):  # square outline, side s
    return [[e, n], [e + s, n], [e + s, n + s], [e, n + s]]

FRAME = {"e0": 2679000.0, "n0": 1244000.0, "e1": 2687500.0, "n1": 1250500.0}

@pytest.mark.parametrize("tags", [{"building": "church"}, {"building": "cathedral"}, {"building": "chapel"},
                                  {"building": "yes", "amenity": "place_of_worship", "religion": "christian"}])
def test_is_candidate_churchTags_true(tags):
    assert C.is_candidate(tags)

@pytest.mark.parametrize("tags", [{"building": "yes", "amenity": "place_of_worship", "religion": "muslim"},
                                  {"amenity": "place_of_worship", "religion": "christian"}, {"building": "house"}])
def test_is_candidate_otherTags_false(tags):
    assert not C.is_candidate(tags)

def test_select_churches_towerWithin3m_joinsPolygon():
    nave = {"id": 1, "type": "way", "tags": {"building": "church", "name": "St. X"}, "ring_lv95": sq(2683000, 1247000, 20)}
    tower = {"id": 2, "type": "way", "tags": {"building": "bell_tower"}, "ring_lv95": sq(2683022, 1247005, 6)}
    entries, _ = C.select_churches([nave], [tower], set(), FRAME)
    poly = shapely.Polygon(entries[0]["select"]["polygon"])
    assert poly.contains(shapely.Polygon(tower["ring_lv95"])) and poly.contains(shapely.Polygon(nave["ring_lv95"]))
    assert entries[0]["id"] == "church-1"

def test_select_churches_towerFarther_notJoined():
    nave = {"id": 1, "type": "way", "tags": {"building": "church"}, "ring_lv95": sq(2683000, 1247000, 20)}
    tower = {"id": 2, "type": "way", "tags": {"building": "bell_tower"}, "ring_lv95": sq(2683030, 1247005, 6)}
    entries, _ = C.select_churches([nave], [tower], set(), FRAME)
    assert not shapely.Polygon(entries[0]["select"]["polygon"]).intersects(shapely.Polygon(tower["ring_lv95"]))

def test_select_churches_handReplaced_skippedWithReason():
    church = {"id": 36916418, "type": "way", "tags": {"building": "church"}, "ring_lv95": sq(2683000, 1247000, 30)}
    entries, skipped = C.select_churches([church], [], {36916418}, FRAME)
    assert entries == [] and skipped == [{"id": "church-36916418", "reason": "hand landmark"}]

def test_select_churches_under120m2OrOutsideFrame_skipped():
    small = {"id": 5, "type": "way", "tags": {"building": "chapel"}, "ring_lv95": sq(2683000, 1247000, 10)}
    outside = {"id": 6, "type": "way", "tags": {"building": "church"}, "ring_lv95": sq(2690000, 1247000, 20)}
    entries, skipped = C.select_churches([small, outside], [], set(), FRAME)
    assert entries == [] and {s["reason"] for s in skipped} == {"under 120 m²", "outside frame"}

def test_select_churches_entry_hasMinCountExpectAndBlockMode():
    church = {"id": 7, "type": "way", "tags": {"building": "church"}, "ring_lv95": sq(2683000, 1247000, 20)}
    entry = C.select_churches([church], [], set(), FRAME)[0][0]
    assert entry["expect"] == {"min_count": 1} and entry["mode"] == "block"
```

- [ ] **Step 2: Run** `cd pipeline && python -m pytest tests/test_churches_osm.py -q` — Expected: FAIL (`No module named 'churches_osm'`).
- [ ] **Step 3: Implement** the functions above. `read_osm` uses `osmium.FileProcessor(...).with_areas()` with a `KeyFilter("building", "man_made")` and pyproj as `stations_osm.py:65-72`; frame from `meta.json` origin + `index.json` frame (world x/z → LV95: `e = origin.E + x`, `n = origin.N − z`). `to_yaml_entries` adds `name` (OSM `name`, else `Kirche <st> <addr>` of the tile building with that id) and `meta: {osm, religion, denomination, year, tile}` — `year` from the tile `gwr` row of the OSM way id (or null), `tile` from the outline centre with the tile grid of `data/index.json`. The CLI writes YAML with `crs` and `origin` copied from `poc/webgpu-zuerich/landmarks.yaml`, then `landmarks:` and `skipped:`.
- [ ] **Step 4: Run** the same command — Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "feat(poc): select Zürich churches from OSM (#1717)"`

### Task 2: Shared church look and style

**Files:** `poc/webgpu-zuerich/js/zuerich-church-look.js`, `poc/webgpu-zuerich/js/zuerich-landmark-plan.js`, `tests/poc-zuerich-churches.test.mjs`

**Interfaces:**
- Consumes: `OPENING`, `belfry`-shaped rules and `landmarkGeometry` from `zuerich-landmark-plan.js`.
- Produces: `churchLook(entry: {osm: number, year: number|null}, top: number, groundY: number) -> {wall, roof, spire?, spireFrom?}`; `churchStyle(entry, height: number) -> {frame, notched: true, rules: [...]}`; `openingShape(year: number|null) -> 'pointed'|'arch'|'slit'`; `landmarkGeometry(raw, id, groundAt, override = null)` where `override = {look, style}` replaces the id lookup.

- [ ] **Step 1: Write the failing tests**

```js
test('openingShape_byYear_gothicNeoGothicModernRound', () => {
  assert.equal(openingShape(1240), 'pointed');
  assert.equal(openingShape(1896), 'pointed');
  assert.equal(openingShape(1925), 'arch');
  assert.equal(openingShape(1971), 'slit');
  assert.equal(openingShape(null), 'arch');
});
test('churchLook_tallModel_spireFromAt60PercentInCopper', () => {
  const look = churchLook({ osm: 61412467, year: 1908 }, 60, 10);
  assert.equal(look.spireFrom, 40);
  assert.equal(look.spire, 0x5e9683);
  assert.equal(look.roof, 0x7a4c38);
  assert.equal(look.wall, [0xb0957a, 0xcdc2a7, 0xd2c3a8][61412467 % 3]);
});
test('churchLook_lowModel_noSpire', () => {
  assert.equal(churchLook({ osm: 3, year: 1960 }, 30, 10).spireFrom, undefined);
});
test('churchStyle_belfryFirstThenNave_notched', () => {
  const style = churchStyle({ osm: 1, year: 1100 }, 50);
  assert.equal(style.notched, true);
  assert.equal(style.rules[0].kind, 'belfry');
  assert.equal(style.rules[0].when.maxLength, 12);
  assert.equal(style.rules[0].when.minTop, 27.5);
  assert.equal(style.rules[1].shape, 'pointed');
});
test('churchStyle_lowModel_belfryMinTopAtLeast18', () => {
  assert.equal(churchStyle({ osm: 1, year: 1925 }, 20).rules[0].when.minTop, 18);
});
test('landmarkGeometry_withOverride_usesOverrideNotIdTable', () => {
  // reuse the existing synthetic wall+roof fixture of poc-zuerich-landmarks.test.mjs
  const plain = landmarkGeometry(RAW, 'church-1', () => 0);
  const styled = landmarkGeometry(RAW, 'church-1', () => 0, { look: churchLook({ osm: 1, year: 1100 }, 30, 0), style: churchStyle({ osm: 1, year: 1100 }, 30) });
  assert.equal(plain.openings, 0);
  assert.ok(styled.openings > 0);
});
test('landmarkGeometry_handLandmarkWithoutOverride_unchanged', () => {
  assert.deepEqual(landmarkGeometry(RAW, 'grossmuenster', () => 0).openings, landmarkGeometry(RAW, 'grossmuenster', () => 0, null).openings);
});
```

`RAW` is a tall synthetic box (a 20 m × 8 m nave wall 16 m high) defined in the test file; build it like the wall fixture at the top of `tests/poc-zuerich-landmarks.test.mjs`.

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-churches.test.mjs` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement.** `churchStyle`: `belfry(...)` with `minTop: max(18, 0.55·height)`, `maxLength: 12`, shape `'arch'` unless `openingShape` is `'pointed'`; nave rule `{...GOTHIC_NAVE}` or `{...ROUND_NAVE}`; for `'slit'` a `single` rule `{ when: {minLength: 4, minHeight: 8}, bay: 1.6, minBay: 1.2, width: 0.5, sill: 1.2, head: 1.2, maxHeight: 14 }`. Export `GOTHIC_NAVE`, `ROUND_NAVE`, `belfry` from `zuerich-landmark-plan.js` (no value change). In `landmarkGeometry` replace the two lookups with `override?.look ?? LANDMARK_LOOK[id] ?? DEFAULT_LOOK` and `override?.style ?? LANDMARK_STYLE[id] ?? {}`.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-churches.test.mjs tests/poc-zuerich-landmarks.test.mjs` — Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "feat(poc): one shared church facade rule (#1717)"`

### Task 3: Tile homing and budget (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-church-plan.js`, `tests/poc-zuerich-churches.test.mjs`

**Interfaces:**
- Consumes: `tileOf(x, z, grid)`, `parseTileId(id)`, `tileId(i, j)` from `zuerich-tile-grid.js`.
- Produces: `homeTile(bounds: {min, max}, grid) -> string`; `churchesOfTile(churchIndex, tileId: string) -> [id, entry][]` (entry `tile` field wins, else `homeTile(entry.bounds)`); `budgetReport(churchIndex) -> {perModelMax, total, worstBlock: {tile, triangles}}` from each entry's `triangles`; `churchTileFetch(fetchFiles, loadGlb, churchIndex) -> (id) => Promise<{...files, churches: Map<id, gltf|null>}>`; `BUDGET = {perModel: 12000, total: 300000, block: 60000}`.

- [ ] **Step 1: Write the failing tests**

```js
const IDX = { landmarks: {
  'church-1': { file: 'church-1.glb', tile: '8_6', triangles: 3000, bounds: { min: [0, 0, 0], max: [10, 30, 10] } },
  'church-2': { file: 'church-2.glb', bounds: { min: [-1500, 0, -2000], max: [-1480, 20, -1980] }, triangles: 2000 } } };
test('churchesOfTile_explicitTile_returnsOnlyThatTilesChurches', () => {
  assert.deepEqual(churchesOfTile(IDX, '8_6').map(([id]) => id), ['church-1']);
  assert.deepEqual(churchesOfTile(IDX, '0_0'), []);
});
test('churchesOfTile_noTileField_homesByBoundsCentre', () => {
  const home = homeTile(IDX.landmarks['church-2'].bounds);
  assert.deepEqual(churchesOfTile(IDX, home).map(([id]) => id), ['church-2']);
});
test('churchTileFetch_glbFails_churchIsNullAndTileStillResolves', async () => {
  const fetch = churchTileFetch(async () => ({ json: {}, zth: null }), async () => { throw new Error('404'); }, IDX);
  const result = await fetch('8_6');
  assert.equal(result.churches.get('church-1'), null);
  assert.deepEqual(result.json, {});
});
test('churchTileFetch_noIndex_emptyMap', async () => {
  const result = await churchTileFetch(async () => ({ json: {}, zth: null }), async () => ({}), {})('8_6');
  assert.equal(result.churches.size, 0);
});
test('churchSet_checkedIn_withinBudget', () => {
  // skips when assets/landmarks/churches/index.json is not there yet (before the operator export)
  const index = readChurchIndexOrNull();
  if (!index) return;
  const report = budgetReport(index);
  assert.ok(report.perModelMax <= BUDGET.perModel && report.total <= BUDGET.total && report.worstBlock.triangles <= BUDGET.block, JSON.stringify(report));
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-churches.test.mjs` — Expected: FAIL on the new tests.
- [ ] **Step 3: Implement** `zuerich-church-plan.js` (pure, no three.js). `churchTileFetch` runs `fetchFiles(id)` and every `loadGlb(entry.file)` of `churchesOfTile` with `Promise.all`, catching each GLB to `null`.
- [ ] **Step 4: Run** the same command — Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "feat(poc): home Zürich church models on their tile (#1717)"`

### Task 4: Export the church set index with triangles and tiles

**Files:** `.claude/skills/ch-landmarks/scripts/fetch_landmarks.py`, `.claude/skills/ch-landmarks/SKILL.md`, `pipeline/tests/test_fetch_landmarks_meta.py`

**Interfaces:**
- Produces: in the written `index.json`, every entry also carries `triangles` (count after removing exact duplicate triangles) and, when the config entry has `meta`, the `meta` fields merged in (`osm`, `year`, `tile`, `religion`, `denomination`); new flag `--require-objektart-prefix Sakral` that moves an entry whose hits have no `OBJEKTART` starting with that prefix into a `skipped.json` beside `index.json` (with the hits' attributes) instead of exporting it; `--max-triangles 12000` does the same for an over-budget model. Without the new flags and `meta`, output for the hand set is unchanged except the added `triangles` key — **do not** rewrite the hand `index.json` in this PR.

- [ ] **Step 1: Write the failing tests** for the pure helpers you extract: `index_entry(name, file, bounds, triangles, meta) -> dict` (meta merged, no `meta` key → no extra keys besides `triangles`), `objektart_ok(hits_attrs: list[dict], prefix: str) -> bool` (`[{"OBJEKTART": "Sakraler Turm"}]` → True; `[{"OBJEKTART": "Gebaeude Einzelhaus"}]` → False), `unique_triangle_count(triangles) -> int` (a list with every triangle twice → half).
- [ ] **Step 2: Run** `cd pipeline && python -m pytest tests/test_fetch_landmarks_meta.py -q` (import the script via `importlib` from `.claude/skills/ch-landmarks/scripts/`) — Expected: FAIL.
- [ ] **Step 3: Implement** the helpers and wire the flags; document both flags and the church run in `SKILL.md` ("Viele Landmarks aus generierter Config").
- [ ] **Step 4: Run** — Expected: pass.
- [ ] **Step 5: Commit** `git commit -m "feat(landmarks): sacral check, triangle budget and meta for generated configs (#1717)"`

### Task 5: Load church models with their tile

**Files:** `poc/webgpu-zuerich/js/zuerich-landmarks.js`, `poc/webgpu-zuerich/js/main.js`, `tests/test_poc_webgpu_zuerich.py`

**Interfaces:**
- Consumes: `churchTileFetch`, `churchesOfTile` (Task 3); `churchLook`, `churchStyle` (Task 2); `landmarkGeometry(..., override)`.
- Produces: `buildLandmarkGroup(id, gltf, groundAt, yOffset, override = null) -> THREE.Group` exported from `zuerich-landmarks.js` (the existing `landmarkGroup`, sharing the same three materials); `window.__poc.churches.state()` → `{ [id]: { tile, status: 'idle'|'loading'|'loaded'|'missing', triangles } }`.

- [ ] **Step 1: Write the failing Playwright tests** (route-injected church set; the test serves the bytes of `assets/landmarks/liebfrauenkirche.glb` as `church-test.glb`, with `replaces` empty and the tile of the Liebfrauenkirche's bounds centre):

```python
def test_church_model_loads_with_its_tile_and_not_before(poc_page):
    route_church_set(poc_page, glb="liebfrauenkirche.glb")   # helper in this file: serves churches/index.json, replaces.json, church-test.glb
    open_rendered_page(poc_page)                             # car at Limmatquai: Liebfrauenkirche tile within 1500 m
    poc_page.wait_for_function("window.__poc.churches.state()['church-test'].status === 'loaded'", timeout=READY_TIMEOUT)
    assert poc_page.evaluate("window.__poc.churches.state()['church-test'].triangles") > 0

def test_church_far_away_stays_idle(poc_page):
    route_church_set(poc_page, glb="liebfrauenkirche.glb", tile="0_0")
    open_rendered_page(poc_page)
    assert poc_page.evaluate("window.__poc.churches.state()['church-test'].status") == "idle"

def test_church_glb_404_leaves_its_osm_building_standing(poc_page):
    replaced = json.loads((LANDMARK_DIR / "replaces.json").read_text(encoding="utf-8"))["liebfrauenkirche"]
    route_church_set(poc_page, glb=None, replaces=replaced, hide_hand="liebfrauenkirche")   # church GLB 404, hand model 404
    open_rendered_page(poc_page)
    poc_page.wait_for_function("window.__poc.churches.state()['church-test'].status === 'missing'", timeout=READY_TIMEOUT)
    assert set(replaced) <= set(poc_page.evaluate(f"{LANDMARKS}.drawnBuildings()"))

def test_no_church_set_page_loads_clean(poc_page):
    poc_page.route("**/assets/landmarks/churches/**", lambda route: route.fulfill(status=404, body=""))
    open_rendered_page(poc_page)
    assert poc_page.evaluate("window.__poc.churches.state()") == {}
```

- [ ] **Step 2: Run** `direnv exec . pipeline/.venv/bin/python -m pytest tests/test_poc_webgpu_zuerich.py -k church -q` in the foreground (timeout ≥ 15 min) — Expected: FAIL (`__poc.churches` undefined).
- [ ] **Step 3: Implement.** `loadFrame` (`main.js:93`) also fetches `assets/landmarks/churches/index.json` and `replaces.json` with `.catch(() => ({}))`. Merge the church `replaces` into `buildingOptions.landmarks.replaces` (`main.js:267`). Wrap `fetchTile` (`main.js:89`) with `churchTileFetch(fetchTileFiles-based fetch, file => gltfLoader.loadAsync(LANDMARKS_URL + 'churches/' + file), churchIndex)`; before the result is returned, add every `null` church to `missingLandmarks` so the buildings layer draws its outlines. In `layers.buildingSteps` (`main.js:188`), after `buildTileBuildings`, add `buildLandmarkGroup(id, gltf, view.heightAt, yOffset, {look: churchLook(entry, top, ground), style: churchStyle(entry, top - ground)})` for each loaded church of the tile into the layer group (`ground = view.heightAt` at the bounds centre + yOffset). Keep parsed GLBs in a `Map<tileId, Map<id, gltf|null>>` and delete the tile's entry in `layers.dispose`; a result that arrives for a tile already disposed is dropped. `disposeTile` already frees geometry only. Status: `idle` until the tile fetch starts, `loading` while it runs.
- [ ] **Step 4: Run** the church tests and then the existing landmark tests: `... -k "church or landmark" -q` — Expected: all pass.
- [ ] **Step 5: Commit and push** `git commit -m "feat(poc): load Zürich church models with their tile (#1717)" && git push`

### Task 6: Docs and the operator run

**Files:** `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

- [ ] **Step 1:** README: new "Churches (#1717)" section after "Landmarks": selection rule (Global Constraints), the separate set and its files, the shared look (year → shape, spire rule), tile homing, budget, `__poc.churches`, and the **operator run on agent-jobs**: (1) Geofabrik Switzerland extract → `osmium extract -b <frame bbox WGS84 + 1 km> -s simple`; (2) `python pipeline/churches_osm.py …` (Task 1 CLI); (3) `fetch_landmarks.py --config poc/webgpu-zuerich/landmarks-churches.yaml --inspect`, then the export with `--draco --require-objektart-prefix Sakral --max-triangles 12000 --out poc/webgpu-zuerich/assets/landmarks/churches` as a transient user service (`systemd-run --user --collect --unit=churches -p MemoryMax=8G -p MemorySwapMax=0 …`, see SKILL "Hintergrundlauf"), one swissBUILDINGS3D tile group per run so a run that dies keeps its finished tiles; (4) `tools/landmark-replaces.mjs` against `assets/landmarks/churches`; (5) check St. Anton (OSM church beside Neptunstrasse 70; GWR bldg 61412467, Neptunstrasse 68) is in `index.json`; (6) `node --test tests/poc-zuerich-churches.test.mjs` (budget test now active); commit.
- [ ] **Step 2:** CHANGELOG `[Unreleased]` entry (`TZ=Europe/Zurich date '+%F %H:%M'`): "**Churches** across Zürich can now stand as real 3D models, loaded with the part of the city around you."
- [ ] **Step 3: Commit** `git commit -m "docs(poc): Zürich churches as landmarks (#1717)"`; PR body states the operator export run is still to do.

### Task 7: Full verification

**Files:** none (verification only)

- [ ] **Step 1:** `node --test tests/poc-zuerich-*.test.mjs` — Expected: all pass.
- [ ] **Step 2:** `cd pipeline && python -m pytest -q` — Expected: all pass.
- [ ] **Step 3:** `direnv exec . pipeline/.venv/bin/python -m pytest tests/test_poc_webgpu_zuerich.py -q` in the foreground — Expected: all pass, console clean.
