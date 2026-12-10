# Mountains on the Horizon for Generated Worlds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every newly built generated world ships a `backdrop.mmh` (Copernicus DEM, 45 km pad) that the game draws as a hazy Alpine horizon with rock and snow, while the Hochrhein backdrop stays exactly as it is.

**Architecture:** The worker build (`pipeline/region.py`) reuses `pipeline/backdrop.py` to write `backdrop.mmh` next to `terrain.mmh`, non-fatally. The API serves it like `terrain.mmh`. The game fetches it for a generated world and draws it with a per-backdrop draw scale (fits the far plane), a per-backdrop haze length (`hdr.hazeLen`) and rock/snow tints by absolute height.

**Tech Stack:** Python 3 (numpy, scipy, rasterio — already in `service/requirements.lock`), pytest; Starlette service; buildless ES-module JS, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-11-generated-world-alps-backdrop-design.md`

## Global Constraints

- Generated worlds: `PAD_GENERATED = 45000.0` m, `STEP = 250.0` m (unchanged), `HAZE_LEN_GENERATED = 30000.0` m.
- Hochrhein unchanged: pad 18000, no `hazeLen` in its header, draw scale 0.08, `HAZE.len` 10000, same tints.
- A backdrop failure never fails a world build; the world is ready without `backdrop.mmh` and without the Copernicus source.
- No new progress step name (the backdrop is built inside the existing `terrain` step).
- No `PIPELINE_VERSION` bump; no backdrop in the saved-world zip (`worlds.js` `PARTS`/`LIMITS` unchanged).
- Rock blend from 1800 m a.s.l., snow from 2400 m a.s.l., each over 300 m, colours `#7b776f` (rock) and `#eef1f4` (snow).
- Draw scale: `min(BACKDROP_SCALE, 0.95 * far / reach)`.
- Tests must never hit the network: every `region.build_world` test stubs `region.backdrop.copernicus_dem`.
- Buildless game: no new JS dependency. Playwright runs in the foreground.

## Review Focus

- A world built before this change (no `backdrop.mmh`): the API must say 404 `unknown`, not `expired`, and the game must start normally — Task 3 and Task 5 tests.
- A Copernicus read that raises mid-build (network down, tile missing): ready world, no file, no Copernicus source — Task 2 test.
- Hochrhein regression (scale, haze, tints) — Task 4 tests on `data/backdrop_hochrhein.mmh`.
- Camera at the far corner of the frame: the far grid corner must still lie inside the far plane — Task 4 `backdropScale` test uses the hole's half diagonal.
- Existing `region.build_world` tests silently starting to download Copernicus tiles — Task 2 stubs it in every caller.

---

### Task 1: `backdrop.build()` with a haze length in the header

**Files:** `pipeline/backdrop.py`, `pipeline/tests/test_backdrop.py`

**Interfaces:**
- Produces: `backdrop.build(play_hdr: dict, play_h: np.ndarray, out: Path, cache: Path, pad: float = PAD, step: float = STEP, haze_len: float | None = None) -> dict` — writes the MMH1 file, returns its header. With `haze_len` set, the header carries `"hazeLen": haze_len`; without it the header has no `hazeLen` key. Uses `copernicus_dem(frame, g, cache)` (looked up on the module at call time so tests can monkeypatch it).
- Produces: `backdrop.PAD_GENERATED = 45000.0`, `backdrop.HAZE_LEN_GENERATED = 30000.0`.
- `main()` becomes a thin wrapper calling `build(...)` with no `haze_len`.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_backdrop.py`

```python
def fake_dem(height):
    def dem(frame, g, cache):
        return (lambda X, Z: np.full(np.shape(X), height + 300.0)), (7.0, 46.0, 8.0, 47.0)
    return dem


def test_build_writes_haze_len_and_pad(tmp_path, monkeypatch):
    play_hdr, play_h = PLAY, flat_play()       # the module's existing play-grid fixture
    monkeypatch.setattr(backdrop, "copernicus_dem", fake_dem(2500.0))
    hdr = backdrop.build(play_hdr, play_h, tmp_path / "b.mmh", tmp_path, pad=backdrop.PAD_GENERATED,
                         haze_len=backdrop.HAZE_LEN_GENERATED)
    back, data = mmh.read_mmh(tmp_path / "b.mmh")
    assert back["kind"] == "backdrop" and back["hazeLen"] == 30000.0 == hdr["hazeLen"]
    assert back["hole"] == backdrop.play_extent(play_hdr)
    assert back["x0"] <= play_hdr["x0"] - 45000.0 and back["step"] == 250.0


def test_build_without_haze_len_has_no_key(tmp_path, monkeypatch):
    play_hdr, play_h = PLAY, flat_play()
    monkeypatch.setattr(backdrop, "copernicus_dem", fake_dem(500.0))
    hdr = backdrop.build(play_hdr, play_h, tmp_path / "b.mmh", tmp_path)
    assert "hazeLen" not in hdr and "hazeLen" not in mmh.read_mmh(tmp_path / "b.mmh")[0]
```

- [ ] **Step 2: Run** `cd pipeline && python -m pytest tests/test_backdrop.py -v` — Expected: the two new tests FAIL (`build` not defined).
- [ ] **Step 3: Implement** `build`, the two constants, and refactor `main()` onto `build` in `pipeline/backdrop.py`. `Frame` comes from `geo` (as in `main`).
- [ ] **Step 4: Run** `cd pipeline && python -m pytest tests/test_backdrop.py -v` — Expected: all PASS.
- [ ] **Step 5: Commit** `feat(region): backdrop.build with a per-backdrop haze length (#1309)`

### Task 2: Build the backdrop in every generated world, non-fatally

**Files:** `pipeline/region.py`, `pipeline/tests/test_region.py`

**Interfaces:**
- Consumes: `backdrop.build`, `backdrop.PAD_GENERATED`, `backdrop.HAZE_LEN_GENERATED`, `backdrop.SOURCE` (Task 1).
- Produces: `region._backdrop(header: dict, out_dir: Path, cache: Path) -> bool` — reads `out_dir / "terrain.mmh"`, calls `backdrop.build(..., pad=PAD_GENERATED, haze_len=HAZE_LEN_GENERATED)` to `out_dir / "backdrop.mmh"`; on any `Exception` logs `backdrop failed, world builds without a horizon: <exc>` via `log()` and returns False (removing a partial file). Logs before (`building the horizon backdrop (Copernicus DEM, 45 km)`) and after (`horizon backdrop built in N s`).
- `_world` calls `_backdrop` right after `_terrain` and, when it returns True, appends `backdrop.SOURCE` to `world["sources"]`.
- `TILE_CACHES = ("swissalti3d", "swisssurface3d", "copernicus")`.
- `build_world`'s returned dict gains `"backdrop": out_dir / "backdrop.mmh"` only when the file exists.

- [ ] **Step 1: Stub Copernicus in every existing build_world caller** in `pipeline/tests/test_region.py`: in `build_synth` and in the two monkeypatched tests (`test_terrain_reaching_outside_switzerland_keeps_the_base`, `test_one_boundary_read_and_both_tile_caches_pruned`) add `mp.setattr(region.backdrop, "copernicus_dem", fake_dem(...))` (same helper shape as Task 1: returns `(dem_at, bbox)` with a constant 2500 m).
- [ ] **Step 2: Write the failing tests**

```python
def test_world_ships_a_backdrop_with_its_source(built):
    files, world, meta, steps = built
    hdr, _ = mmh.read_mmh(files["backdrop"])
    assert hdr["kind"] == "backdrop" and hdr["hazeLen"] == 30000.0
    assert any("Copernicus" in s for s in meta["sources"])
    assert "horizon" not in steps and "terrain" in steps


def test_a_failed_backdrop_still_builds_the_world(tmp_path, monkeypatch):
    monkeypatch.setattr(region.terrain, "sample", lambda b, o, s, c, d: flat_terrain(b, o, s, 0.0, c, d))
    monkeypatch.setattr(region.terrain, "swiss_tiles", lambda *a, **k: [])
    def boom(*a): raise OSError("copernicus unreachable")
    monkeypatch.setattr(region.backdrop, "copernicus_dem", boom)
    no_race(monkeypatch)
    files = region.build_world(synth_osm.RECT, tmp_path / "out", pbf=synth_osm.write(tmp_path / "synth.osm"),
                               cache=tmp_path / "cache", dsm=False)
    meta = json.loads(files["meta"].read_text("utf-8"))
    assert "backdrop" not in files and not (tmp_path / "out" / "backdrop.mmh").exists()
    assert not any("Copernicus" in s for s in meta["sources"])


def test_copernicus_cache_is_pruned():
    assert "copernicus" in region.TILE_CACHES
```

- [ ] **Step 3: Run** `cd pipeline && python -m pytest tests/test_region.py -v` — Expected: new tests FAIL.
- [ ] **Step 4: Implement** in `pipeline/region.py` (`import backdrop`, `_backdrop`, the `_world` call and source, `TILE_CACHES`, return dict).
- [ ] **Step 5: Run** `cd pipeline && python -m pytest tests/test_region.py tests/test_backdrop.py -v` — Expected: all PASS, no network access.
- [ ] **Step 6: Commit** `feat(region): generated worlds get a horizon backdrop (#1309)`

### Task 3: Serve `backdrop.mmh` from the world API

**Files:** `service/rhyflitzer_api/app.py`, `service/tests/test_app_worlds.py`

**Interfaces:**
- `FILES["backdrop.mmh"] = ("application/octet-stream", "public, max-age=86400")`.
- `OPTIONAL = {"backdrop.mmh"}`: in `world_file`, a missing optional file in a ready world returns `error(404, "unknown", "no such file")`; a missing required file keeps today's `expired` answer.

- [ ] **Step 1: Write the failing tests**

```python
def test_backdrop_is_served_like_the_terrain(client, store, settings):
    add_ready(store, settings, WID, files=True)
    (settings.worlds_dir / WID / "backdrop.mmh").write_bytes(b"MMH1" + bytes(16))
    r = client.get(f"/worlds/{WID}/backdrop.mmh", headers=ORIGIN)
    assert r.status_code == 200 and r.content.startswith(b"MMH1")
    assert r.headers["cache-control"] == "public, max-age=86400"
    assert r.headers["access-control-allow-origin"] == ORIGIN["Origin"]


def test_a_world_without_backdrop_says_unknown_not_expired(client, store, settings):
    add_ready(store, settings, WID, files=True)
    r = client.get(f"/worlds/{WID}/backdrop.mmh")
    assert r.status_code == 404 and r.json()["error"] == "unknown"
```

- [ ] **Step 2: Run** `cd service && python -m pytest tests/test_app_worlds.py -v` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** in `service/rhyflitzer_api/app.py`.
- [ ] **Step 4: Run** `cd service && python -m pytest -v` — Expected: all PASS.
- [ ] **Step 5: Commit** `feat(api): serve a generated world's backdrop.mmh (#1309)`

### Task 4: Alpine-ready backdrop math (scale, haze length, rock and snow)

**Files:** `backdrop.js`, `tests/backdrop.test.mjs`

**Interfaces:**
- Produces: `backdropScale(hdr, far) -> number` = `Math.min(BACKDROP_SCALE, 0.95 * far / reach)`, `reach` = distance from the hole centre to the farthest grid corner + half the hole's diagonal.
- Produces: `hazeAt(d, y = VALLEY.top, len = HAZE.len)` (existing callers unchanged); `hazeLenOf(hdr) -> number` = `hdr.hazeLen ?? HAZE.len`.
- Produces: `ALPINE = Object.freeze({ rock: [1800, '#7b776f'], snow: [2400, '#eef1f4'], blend: 300 })`; `backdropMesh(hdr, data, rgbOf)` blends each vertex's relative tint towards rock then snow by `y + (hdr.base ?? 0)` (a.s.l.), linear over `blend` metres, before the mottle.
- `horizon(hdr, data, eye, azDeg)` searches to `reach` of the grid instead of 40000.

- [ ] **Step 1: Write the failing tests** in `tests/backdrop.test.mjs`

```js
test('backdropScale: Hochrhein keeps 0.08, a 45 km pad shrinks to fit the far plane from the frame corner', () => {
  const { hdr } = parseMmh(readFileSync(FILE).buffer);
  assert.equal(backdropScale(hdr, 4200), BACKDROP_SCALE);
  const big = { x0: -47000, z0: -47000, w: 377, h: 377, step: 250, hole: [-2000, -2000, 2000, 2000] };
  const s = backdropScale(big, 4200);
  const reach = Math.hypot(47000, 47000) + Math.hypot(2000, 2000);
  assert.ok(s < BACKDROP_SCALE && s * reach <= 0.95 * 4200 + 1e-6);
});

test('hazeAt: a longer haze length keeps far peaks out of the sky colour', () => {
  assert.equal(hazeAt(35000), hazeAt(35000, VALLEY.top, HAZE.len));
  assert.ok(hazeAt(35000, VALLEY.top, 30000) < 0.86 && hazeAt(35000) > 0.94);
  assert.equal(hazeLenOf({}), HAZE.len);
  assert.equal(hazeLenOf({ hazeLen: 30000 }), 30000);
});

test('backdropMesh: snow above 2400 m a.s.l., rock above 1800 m, Hochrhein tints unchanged', () => {
  const hdr = { w: 2, h: 2, step: 100, x0: 0, z0: 0, base: 560, hole: [0, 0, 0, 0] };
  const tintOf = (y) => backdropMesh(hdr, new Float32Array([y, y, y, y]), hex).tint.slice(0, 3);
  const snow = hex('#eef1f4'), rock = hex('#7b776f');
  tintOf(3000 - 560).forEach((v, i) => assert.ok(Math.abs(v - snow[i]) <= snow[i] * MOTTLE + 1e-6));
  tintOf(2100 - 560).forEach((v, i) => assert.ok(Math.abs(v - rock[i]) <= rock[i] * MOTTLE + 1e-6));
  const { hdr: hh, data } = parseMmh(readFileSync(FILE).buffer);
  assert.ok(Math.max(...data.filter(Number.isFinite)) + hh.base < ALPINE.rock[0]);   // the guard that keeps Hochrhein unchanged
});
```

(Import `backdropScale`, `hazeLenOf`, `ALPINE`, `MOTTLE` alongside the existing imports.)

- [ ] **Step 2: Run** `node --test tests/backdrop.test.mjs` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** in `backdrop.js`; keep it pure (no DOM, no three.js).
- [ ] **Step 4: Run** `node --test tests/` — Expected: all PASS (existing `hazeAt`/`backdropMesh` tests unchanged).
- [ ] **Step 5: Commit** `feat(backdrop): per-backdrop scale and haze, rock and snow on high ground (#1309)`

### Task 5: Load the backdrop in a generated world

**Files:** `worlds.js`, `game.js`, `tests/worlds.test.mjs`, `tests/test_backdrop.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `backdropScale`, `hazeLenOf` (Task 4); `GET /worlds/<id>/backdrop.mmh` (Task 3).
- `worldUrls(host, id)` gains `backdrop: \`${host}/worlds/${id}/backdrop.mmh\``.
- `game.js`: the fetch at the `#593` line (`if (REGION.backdrop && !GEN) fetch(...)`) fetches `GEN ? worldUrls(worldHost(location.href), WORLD_ID).backdrop : REGION.backdrop` (import `worldUrls`); non-OK → no backdrop, never awaited. `buildBackdrop` stores `scale: backdropScale(mmh.hdr, camera.far)` in `BACKDROP` and sets the material's `len` uniform to `hazeLenOf(mmh.hdr)`; `camTail` uses `BACKDROP.scale` instead of `BACKDROP_SCALE`. `__mm.backdrop().scale` keeps reporting the mesh scale.

- [ ] **Step 1: Write the failing tests**
  - `tests/worlds.test.mjs`: extend the `worldUrls and editorUrl` expectation with `backdrop: \`${HOST}/worlds/${ID}/backdrop.mmh\``.
  - `tests/test_backdrop.py` (Playwright; add imports `shutil`, `from test_analytics import boot`, `from test_world import make_world, needs_ehr`; the copied file is the module's existing `BACKDROP` path; fixtures `server`, `world_host` from `tests/conftest.py`):

```python
@needs_ehr
def test_generated_world_draws_its_backdrop(server, world_host):
    url, root = world_host
    make_world(root, "aabbccddee01")
    shutil.copy(BACKDROP, root / "worlds/aabbccddee01/backdrop.mmh")
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world=aabbccddee01")
        page.wait_for_function("() => window.__mm.backdrop().loaded", timeout=120000)
        bd = page.evaluate("window.__mm.backdrop()"); b.close()
    assert not errors and bd["visible"] and bd["tris"] > 0


@needs_ehr
def test_generated_world_without_backdrop_starts_normally(server, world_host):
    url, root = world_host
    make_world(root, "aabbccddee02")
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world=aabbccddee02")
        page.wait_for_timeout(3000)
        bd = page.evaluate("window.__mm.backdrop()"); b.close()
    assert not errors and not bd["loaded"]
```

- [ ] **Step 2: Run** `node --test tests/worlds.test.mjs` and `python -m pytest tests/test_backdrop.py -v` (foreground, generous timeout) — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** in `worlds.js` and `game.js`.
- [ ] **Step 4: Run** `node --test tests/` and `python -m pytest tests/test_backdrop.py tests/test_world.py -v` — Expected: all PASS; the Hochrhein backdrop tests still report scale 0.08.
- [ ] **Step 5: Add the CHANGELOG entry** under `[Unreleased]` → `### Added`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  ``- `<timestamp>` Generated worlds get **mountains on the horizon**: in Spiez the Niesen, the Stockhorn and the **Bernese Alps** with their **snow** rise behind the play area (worlds built from now on).``
- [ ] **Step 6: Commit** `feat(region): draw the horizon backdrop in generated worlds (#1309)`

### Task 6: Full suite

**Files:** none (verification only)

- [ ] **Step 1: Run** `node --test tests/`, `cd pipeline && python -m pytest -q`, `cd service && python -m pytest -q`, and `python -m pytest tests/test_backdrop.py tests/test_world.py -q` — Expected: all pass, no network access from pipeline tests.
