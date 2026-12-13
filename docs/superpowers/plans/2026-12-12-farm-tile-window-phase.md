# Farm tile window phase Implementation Plan (#1962)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The farm photo facade tile shows one whole window per storey with plaster above and below, so old (and all 1952) houses no longer show windows cut by the ground or the eaves.

**Architecture:** The shipped tile `textures/facades/farm_1.png` is periodic but cut with its window across the lower edge. Roll it vertically so the seam sits in the plaster band; add the same roll (`v_phase`) to the tile pipeline so a re-run reproduces it; guard the shipped tiles with a pixel test. No game-code change.

**Tech Stack:** Python 3.12, numpy, Pillow, pytest; static PNGs.

**Spec:** `docs/superpowers/specs/2026-12-12-farm-tile-window-phase-design.md`

## Global Constraints

- No change to `world.js` (`facadeRows`), `game.js` (`gableHouseWalls`, UVs) or the seeded RNG sequence.
- `tests/test_world_fingerprint.py` stays green untouched; its baselines are never re-recorded.
- Roll amount: 80/384 of the module height = `v_phase` `0.2083`; `farm_1.png` up by **40** rows, `farm_1@2x.png` up by **80** rows.
- Guard threshold: in the outer **10 %** of rows (top and bottom) every row's luminance std dev **< 8**.
- No new dependencies (numpy and Pillow are already installed in CI).
- CHANGELOG entry: German first, `  - en:` line below, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.

## Review Focus

- A re-run of `pipeline/facade_tiles.py` without `v_phase` in the manifest would bring the cut tile back — the manifest entry must carry it (Task 2 asserts the manifest value).
- Rolling must keep the tile seamless: the top row and the bottom row stay neighbours of the plaster band, no new visible seam (Task 1 asserts `phase` is a pure roll).
- `v_phase` 0 or missing must leave every other tile byte-identical (Task 1 asserts identity for share 0).
- A future type added to `FACADE_TILES` with a badly cut tile must fail the guard without editing the test (Task 2 reads the types from `facadetiles.js`).
- The door tile (`*_door*.png`) and `bay` layouts are full-plane, not storey modules — the guard skips names containing `_door`.

---

### Task 1: `phase` step in the tile pipeline

**Files:** `pipeline/facade_tiles.py`, `pipeline/tests/test_facade_tiles.py`

**Interfaces:**
- Produces: `phase(tile: np.ndarray, share: float) -> np.ndarray` — `np.roll(tile, -round(share * tile.shape[0]), axis=0)`, same dtype and shape. `make_tiles(entry, photos)` applies it to each storey module after `seamless`, before doubling, when `entry.get("v_phase", 0)` is non-zero.

- [ ] **Step 1: Write the failing tests** (append to `pipeline/tests/test_facade_tiles.py`)

```python
def test_phase_ShareOfHeight_RollsRowsUp():
    t = np.arange(384 * 2 * 3, dtype=np.uint8).reshape(384, 2, 3)
    out = FT.phase(t, 80 / 384)
    assert out.shape == t.shape and out.dtype == t.dtype
    assert np.array_equal(out[0], t[80])
    assert np.array_equal(out[-80], t[0])


def test_phase_ZeroShare_Unchanged():
    t = np.random.default_rng(1).integers(0, 255, (192, 4, 3), dtype=np.uint8)
    assert np.array_equal(FT.phase(t, 0), t)


def test_makeTiles_VPhase_StoreyModuleRolled(tmp_path):
    from PIL import Image
    img = checkerboard(QUAD, 128, 192, 32, 48)
    Image.fromarray(img).save(tmp_path / "p.jpg", quality=100)
    plain = FT.make_tiles({"type": "t", "variant": 1, "photo": "p.jpg", "quad": QUAD}, tmp_path)
    rolled = FT.make_tiles({"type": "t", "variant": 1, "photo": "p.jpg", "quad": QUAD, "v_phase": 0.25}, tmp_path)
    a, b = np.asarray(plain["t_1.png"]), np.asarray(rolled["t_1.png"])
    assert np.array_equal(b, np.roll(a, -48, axis=0))
```

(Use the file's existing `checkerboard` helper; if `make_tiles` reads the photo with another extension in this file's other tests, follow that.)

- [ ] **Step 2: Run to verify they fail**

Run: `cd pipeline && python -m pytest tests/test_facade_tiles.py -k "phase or VPhase" -v`
Expected: FAIL — `AttributeError: module 'facade_tiles' has no attribute 'phase'`

- [ ] **Step 3: Implement `phase` and wire it into `make_tiles`'s storey branch** in `pipeline/facade_tiles.py`; document `v_phase` ("share of the module height rolled upward after the seam fade, so the window sits mid-tile; #1962") in the module docstring's manifest paragraph.

- [ ] **Step 4: Run the whole pipeline test file**

Run: `cd pipeline && python -m pytest tests/test_facade_tiles.py -v`
Expected: all PASS

- [ ] **Step 5: Commit**

```bash
git add pipeline/facade_tiles.py pipeline/tests/test_facade_tiles.py
git commit -m "feat(pipeline): v_phase rolls a facade storey tile so its window sits mid-tile (#1962)"
```

### Task 2: Re-phase the shipped farm tile and guard it

**Files:** `textures/facades/farm_1.png`, `textures/facades/farm_1@2x.png`, `pipeline/facade_tiles.json`, `textures/facades/LICENSE.md`, `tests/test_facade_tiles.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: the `v_phase` manifest field from Task 1.

- [ ] **Step 1: Write the failing guard test** (append to `tests/test_facade_tiles.py`; plain Python, no browser, no `server` fixture)

```python
def shipped_storey_tiles():
    """Every PNG of a type listed in FACADE_TILES, door leaves excluded (full-plane, not a storey)."""
    src = TILES_JS.read_text(encoding="utf-8")
    block = re.search(r"export const FACADE_TILES = \{(.*?)\n\};", src, re.S).group(1)
    types = re.findall(r"^\s*(\w+):\s*\{", block, re.M)
    assert types, "no types parsed from FACADE_TILES"
    return [p for t in types for p in sorted((ROOT / "textures" / "facades").glob(f"{t}_*.png")) if "_door" not in p.name]


def test_shippedStoreyTiles_EdgeRowsPlain_NoCutWindow():
    from PIL import Image
    import statistics
    tiles = shipped_storey_tiles()
    assert tiles
    for path in tiles:
        im = Image.open(path).convert("L"); w, h = im.size; px = im.load(); n = round(h * 0.1)
        for y in list(range(n)) + list(range(h - n, h)):
            sd = statistics.pstdev([px[x, y] for x in range(w)])
            assert sd < 8, f"{path.name} row {y}: std {sd:.1f} -- a window runs into the tile edge (#1962)"


def test_farmManifest_VPhase_MatchesShippedRoll():
    entry = next(e for e in json.loads((ROOT / "pipeline" / "facade_tiles.json").read_text(encoding="utf-8"))["tiles"] if e["type"] == "farm")
    assert abs(entry["v_phase"] - 80 / 384) < 1e-3
```

- [ ] **Step 2: Run to verify they fail**

Run: `python -m pytest tests/test_facade_tiles.py -k "EdgeRowsPlain or VPhase" -v`
Expected: FAIL — `farm_1.png row 0: std 2x.x`-style message (measured max today ≈ 51) and `KeyError: 'v_phase'`.

- [ ] **Step 3: Roll the committed PNGs** (one-off, lossless; the raw photo is not in the repo)

```bash
python3 -c "
from PIL import Image; import numpy as np
for f, s in [('farm_1.png', 40), ('farm_1@2x.png', 80)]:
    p = 'textures/facades/' + f; a = np.asarray(Image.open(p).convert('RGB'))
    Image.fromarray(np.roll(a, -s, axis=0)).save(p)
"
```

- [ ] **Step 4: Manifest and licence note**
  - `pipeline/facade_tiles.json`: add `"v_phase": 0.2083` to the farm entry.
  - `textures/facades/LICENSE.md`, farm "Changes" line: append `, rolled vertically by 80/384 of the storey so the window sits mid-tile (#1962)`.

- [ ] **Step 5: Run the tests**

Run: `python -m pytest tests/test_facade_tiles.py -k "EdgeRowsPlain or VPhase" -v && (cd pipeline && python -m pytest tests/test_facade_tiles.py -q) && node --test tests/*.test.mjs`
Expected: all PASS (edge rows of the rolled tile measure ≈ 1.4)

- [ ] **Step 6: CHANGELOG** under `## [Unreleased]` → `### Fixed`, newest first:

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` Die **alten Häuser** (und alle Häuser der **1952-Ansicht**) zeigen keine **halben Fenster** mehr: jedes Stockwerk hat sein ganzes Fenster mit Verputz darüber und darunter, statt eines Fensters, das am Boden oder unter dem Dach abgeschnitten ist.
  - en: The **old houses** (and every house in the **1952 view**) no longer show **half windows**: each storey has its whole window with plaster above and below, instead of one cut off at the ground or under the eaves.
```

- [ ] **Step 7: Commit**

```bash
git add textures/facades/farm_1.png textures/facades/farm_1@2x.png pipeline/facade_tiles.json textures/facades/LICENSE.md tests/test_facade_tiles.py CHANGELOG.md
git commit -m "fix(world): farm facade tile shows whole windows, not cut by ground or eaves (#1962)"
```

### Task 3: Visual check at the reported spot

**Files:** none (verification only)

- [ ] **Step 1: Run the existing facade browser tests** in the foreground (slow):
  Run: `python -m pytest tests/test_facade_tiles.py tests/test_house_facades.py -v`
  Expected: PASS.
- [ ] **Step 2: Look at the spot.** Serve the repo (`python3 -m http.server 8000`), start a game, `__mm.place(1546.0, -334.2)`, press <kbd>Ctrl</kbd>+<kbd>Y</kbd>, look north-east at `sisseln-04` / `sisseln-06`; take a screenshot. Expected: every farm-tiled window has plaster under its sill at the ground and plaster between its lintel and the eave. On SwiftShader a full-page screenshot can time out (seen during enrichment); a GPU browser (`PW_CDP_ENDPOINT`) or a small viewport avoids it. Attach the screenshot to the PR.
