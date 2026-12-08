# Grass through modern roads (#1270) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the 9 grass-over-modern-road spots of #1270 (plus 4 west-edge spots with the same cause) by fixing their two measured causes, and drop them from `tests/road_scan_known.json`.

**Architecture:** (A) A pure `gridFrac` helper in `world.js` makes a point within 1 mm outside the terrain grid count as on its border, so a Float32 patch vertex on the border reads the patch, not `baseH`. `terrainH`, `unfittedH` and `yieldBaseH` use it. (B) `ribbonLift` takes an optional `nodes(x0, z0, x1, z1)` callback returning the ground's own vertices; it tests those inside each quad, so 1 m patch bumps between its sample points lift the strip. `game.js` supplies `groundNodes` from `CUT_CELLS`/`FIT_CELLS`.

**Tech Stack:** Vanilla JS ES modules (`world.js` pure, `game.js` the game), `node --test` for pure units, pytest + Playwright (swiftshader) for in-browser checks.

**Spec:** `docs/superpowers/specs/2026-12-08-grass-over-modern-roads-design.md`

## Global Constraints

- Buildless: no `package.json` changes, no new dependencies.
- Edit game code in `game.js`, never `index.html` (AGENT-NOTES.md, #631).
- `GRID_EDGE_EPS = 1e-3` (metres). Grid border tolerance applies to `terrainH`, `unfittedH`, `yieldBaseH` only; `meshH` is unchanged.
- `ribbonLift` without `nodes` must behave exactly as today (all existing `tests/world.test.mjs` ribbonLift tests unchanged and green).
- `groundNodes` covers `CUT_CELLS` (`CUT_N` = 16 → 1 m) and `FIT_CELLS` (`FIT_N` = 4 → 4 m) cells only; coarse 16 m cells contribute none.
- `TGRID.x0` in the OSM world is -4688.660478663165 (exposed as `window.__mm.gridX0`).
- Browser checks run in the foreground (never `run_in_background`); commit and push the branch before starting them.
- Do not regenerate `tests/road_scan_known.json` wholesale — fresh spots that differ between runs belong to #1274. Remove only the 13 entries listed in Task 3.
- CHANGELOG entry under `[Unreleased]` → `### Fixed`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.

## Review Focus

1. **The other three borders** (east `fx = nx`, north/south `fz`): a float32 vertex a hair past `nx`/`nz` must also read the patch — covered by `gridFrac` unit tests for all four sides.
2. **A point genuinely outside the grid** (> 1 mm) must still return `null` from `gridFrac`, so `terrainH` keeps falling back to `meshH`/`baseH` there (the car beyond the map edge) — unit test.
3. **A node outside the quad but inside its bounding box** (a diagonal road) must not lift the strip — unit test in Task 2.
4. **Load cost**: `groundNodes` is called for every on-terrain quad; quads over coarse cells must return `[]` cheaply. Verified by `tests/test_road_profiles.py::test_cost_within_budget`.
5. **Clipped paired carriageways (#1231)**: the lift runs on the drawn (clipped) strip; nodes are tested against the same drawn triangles `ribbonLift` already builds, so no extra handling — the A3 spot (paired motorway) in Task 2's browser test covers it.

---

### Task 1: The grid's border belongs to the grid

**Files:**
- Modify: `world.js` (add `GRID_EDGE_EPS`, `gridFrac` next to `terrainGrid`, ~line 38)
- Modify: `game.js:795-802` (`terrainH`), `game.js:806-813` (`unfittedH`), `game.js:816-824` (`yieldBaseH`); add `gridFrac` to the `./world.js` import (game.js:6)
- Test: `tests/world.test.mjs`, `tests/test_road_scan.py`

**Interfaces:**
- Produces: `export const GRID_EDGE_EPS = 1e-3;` and `export function gridFrac(G, x, z, eps = GRID_EDGE_EPS)` → `{ fx, fz }` (fractional grid coordinates, clamped into `[0, G.nx] × [0, G.nz]`) or `null` when more than `eps` metres outside. `G` has `x0, z0, dx, dz, nx, nz` (a `terrainGrid` result).

- [ ] **Step 1: Write the failing unit tests** in `tests/world.test.mjs` (add `gridFrac` to the import from `../world.js`)

```js
// #1270: the OSM world's grid
const EDGE_G = { x0: -4688.660478663165, z0: -2349.79941922077, dx: 16, dz: 16, nx: 592, nz: 497 };
const X1 = EDGE_G.x0 + 16 * 592, Z1 = EDGE_G.z0 + 16 * 497;

test('gridFrac puts a point half a millimetre outside the west border on it', () => {
  assert.deepEqual(gridFrac(EDGE_G, EDGE_G.x0 - 0.0005, 425.9).fx, 0);
});
test('gridFrac clamps a point just past the east, north and south borders', () => {
  assert.equal(gridFrac(EDGE_G, X1 + 0.0005, 0).fx, 592);
  assert.equal(gridFrac(EDGE_G, 0, EDGE_G.z0 - 0.0005).fz, 0);
  assert.equal(gridFrac(EDGE_G, 0, Z1 + 0.0005).fz, 497);
});
test('gridFrac returns null for a point clearly outside', () => {
  assert.equal(gridFrac(EDGE_G, EDGE_G.x0 - 0.01, 0), null);
  assert.equal(gridFrac(EDGE_G, 0, Z1 + 0.01), null);
});
test('gridFrac leaves an inside point unchanged', () => {
  const f = gridFrac(EDGE_G, EDGE_G.x0 + 40, EDGE_G.z0 + 8);
  assert.ok(Math.abs(f.fx - 2.5) < 1e-9 && Math.abs(f.fz - 0.5) < 1e-9);
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test tests/world.test.mjs`
Expected: FAIL — `gridFrac` is not exported.

- [ ] **Step 3: Implement `gridFrac` and `GRID_EDGE_EPS` in `world.js`**, with the comment from the spec (a Float32 vertex on the border can land half a millimetre outside). `eps` is in metres: compare against `eps / G.dx` and `eps / G.dz`.

- [ ] **Step 4: Run the unit tests**

Run: `node --test tests/world.test.mjs`
Expected: PASS

- [ ] **Step 5: Write the failing browser test** in `tests/test_road_scan.py` (uses the module's `page` fixture)

```python
# #1270 group A: the fit patches on the grid's west edge (x0 = -4688.66)
EDGE_SPOTS = [[-4688.6, 425.9], [-4686.0, 258.0], [-4687.8, -728.4], [-4688.3, -784.0], [-4688.1, -1219.7]]


def test_grid_border_vertex_reads_the_patch(page):
    """A Float32 patch vertex on the border lands a hair outside the grid; it must read the patch, not baseH."""
    x0 = page.evaluate("() => window.__mm.gridX0")
    for _, z in EDGE_SPOTS:
        out, inside = page.evaluate("([x0, z]) => [window.__mm.terrainAt(x0 - 0.0005, z), window.__mm.terrainAt(x0 + 0.0005, z)]", [x0, z])
        assert abs(out - inside) < 0.01, (z, out, inside)
    for pt in EDGE_SPOTS:
        hits = page.evaluate("([x, z]) => window.__mm.rayHits(x, z)", pt)
        green, road = highest_ray(hits, GREEN), highest_ray(hits, ROAD)
        assert green is None or road is None or green - road <= 0.01, (pt, green, road)
```

- [ ] **Step 6: Run it to verify it fails**

Run: `python -m pytest "tests/test_road_scan.py::test_grid_border_vertex_reads_the_patch" -v`
Expected: FAIL at z 425.9 with `out - inside` ≈ 1.25 (out ≈ 72.14, inside ≈ 70.89).

- [ ] **Step 7: Use `gridFrac` in `terrainH`, `unfittedH` and `yieldBaseH`** — replace each `fx = …, fz = …` plus `fx >= 0 && fz >= 0 && fx <= G.nx && fz <= G.nz` with `const f = gridFrac(TGRID, x, z)` and the cell-map guard `&& f`; keep the existing `Math.min(Math.floor(…), n - 1)` cell index and `patchH` calls on `f.fx`/`f.fz`. Add a `// #1270` comment on the first one. `meshH` stays as is.

- [ ] **Step 8: Run both tests**

Run: `node --test tests/*.test.mjs && python -m pytest "tests/test_road_scan.py::test_grid_border_vertex_reads_the_patch" -v`
Expected: all PASS

- [ ] **Step 9: Commit and push**

```bash
git add world.js game.js tests/world.test.mjs tests/test_road_scan.py
git commit -m "fix(world): ground patches on the map edge read the fit, not the raw ground (#1270)"
git push
```

### Task 2: `ribbonLift` tests the ground's own vertices

**Files:**
- Modify: `world.js:1454` (`ribbonLift` signature and pre-scan)
- Modify: `game.js` — add `groundNodes` next to `terrainH` (~line 803); pass it in `ribbonGeo` (`game.js:1259`)
- Test: `tests/world.test.mjs`, `tests/test_road_scan.py`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `ribbonLift(left, right, hl, hr, hAt, across = 0.5, along = 1, dist = null, nodes = null)`; `nodes(x0, z0, x1, z1)` → array of `[x, z]` (may include points outside the quad). `game.js`: `function groundNodes(x0, z0, x1, z1)` → the vertices of every `CUT_CELLS`/`FIT_CELLS` cell overlapping the box (lattice `TGRID.dx / n` with n = `CUT_N` or `FIT_N`), `[]` when none.

- [ ] **Step 1: Write the failing unit tests** in `tests/world.test.mjs`, below the existing ribbonLift tests (they reuse `QL`, `QR`)

```js
// #1270: a 5 cm bump narrower than every sample point (pre-scan at x 4/3, 8/3; lattice at whole x, z every 0.5)
const bump = ([x, z]) => Math.max(0, 0.05 - Math.hypot(x - 1.3, z - 0.7));

test('ribbonLift without nodes misses a bump between its sample points', () => {
  const up = ribbonLift(QL, QR, [0, 0], [0, 0], bump);
  assert.equal(up[0], 0);
});
test('ribbonLift lifts a strip over a ground vertex inside the quad', () => {
  const up = ribbonLift(QL, QR, [0, 0], [0, 0], bump, 0.5, 1, null, () => [[1.3, 0.7]]);
  assert.ok(up[0] >= 0.05 - 1e-9 && up[1] >= 0.05 - 1e-9, `up ${[...up]}`);
});
test('ribbonLift ignores a ground vertex outside the quad', () => {
  const far = ([x, z]) => Math.max(0, 0.05 - Math.hypot(x - 10, z));
  const up = ribbonLift(QL, QR, [0, 0], [0, 0], far, 0.5, 1, null, () => [[10, 0]]);
  assert.equal(up[0], 0);
});
test('ribbonLift asks nodes for the quad\'s bounding box', () => {
  const boxes = []; ribbonLift(QL, QR, [0, 0], [0, 0], () => 0, 0.5, 1, null, (...b) => { boxes.push(b); return []; });
  assert.deepEqual(boxes, [[0, -2, 4, 2]]);
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test tests/world.test.mjs`
Expected: the "lifts … over a ground vertex" and "asks nodes" tests FAIL; the other two pass.

- [ ] **Step 3: Implement the `nodes` parameter in `ribbonLift`**: per quad, when `nodes` is given, call it once with the quad's bounding box `(minX, minZ, maxX, maxZ)` over its four corners; for each returned point with `trisHeightAt(tris, x, z) !== -Infinity`, take `hAt([x, z], station) - drawn` into the pre-scan excess (station interpolated from `dist` as the lattice does, by the point's position along the quad; `undefined` without `dist`). The full lattice still runs when the combined pre-scan excess is `> PROBE`. Update the function's header comment (#1270: patch vertices inside the quad).

- [ ] **Step 4: Run the unit tests**

Run: `node --test tests/*.test.mjs`
Expected: all PASS, existing ribbonLift tests included.

- [ ] **Step 5: Write the failing browser test** in `tests/test_road_scan.py`

```python
# #1270 group B: profiled roads over 1 m patches where profileWeight is 0 (Bahndammstrasse; A3 carriageway near Stein)
FINE_SPOTS = [[-867.0776, 1236.3292], [-4015.5577, 490.8682]]


def test_strip_stays_over_fine_ground_bumps(page):
    for x, z in FINE_SPOTS:
        for dx in (-0.5, -0.25, 0, 0.25, 0.5):
            for dz in (-0.5, -0.25, 0, 0.25, 0.5):
                hits = page.evaluate("([x, z]) => window.__mm.rayHits(x, z)", [x + dx, z + dz])
                green, road = highest_ray(hits, GREEN), highest_ray(hits, ROAD)
                assert green is None or road is None or green - road <= 0.01, ((x + dx, z + dz), green, road)
```

- [ ] **Step 6: Run it to verify it fails**

Run: `python -m pytest "tests/test_road_scan.py::test_strip_stays_over_fine_ground_bumps" -v`
Expected: FAIL — measured on main: ≈ 0.02 m at the Bahndammstrasse, ≈ 0.09 m at the A3 spot.

- [ ] **Step 7: Add `groundNodes` to `game.js` and pass it from `ribbonGeo`**: `ribbonLift(left, right, hl, hr, hAt, 0.5, 1, dist, groundNodes)` in the `onTerrain` branch. `groundNodes` walks the cells overlapping the box (`Math.floor((x - TGRID.x0) / TGRID.dx)` …), skips cells in neither map, and returns that cell's lattice points that lie in the box. `// #1270` comment.

- [ ] **Step 8: Run the browser test and the unit tests**

Run: `node --test tests/*.test.mjs && python -m pytest "tests/test_road_scan.py::test_strip_stays_over_fine_ground_bumps" -v`
Expected: all PASS

- [ ] **Step 9: Commit and push**

```bash
git add world.js game.js tests/world.test.mjs tests/test_road_scan.py
git commit -m "fix(world): road strips stay over the 1 m ground patches' bumps (#1270)"
git push
```

### Task 3: Known list, scan, cost and changelog

**Files:**
- Modify: `tests/road_scan_known.json`
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Fixed`)

**Interfaces:**
- Consumes: Tasks 1 and 2 merged on the branch.

- [ ] **Step 1: Remove exactly these 13 entries** (by `x`/`z`) from `tests/road_scan_known.json`, keeping every other entry and the file's format:

  #1270's nine: -674.6/1073.2, -4688.6/425.9, -582.5/1051.2, -4686.0/258.0, -4687.8/-728.4, -4688.3/-784.0, -4012.2/493.1, -867.1/1236.3, -4688.1/-1219.7.
  Same edge cause: -4687.6/9.7 (Wolftürlistrasse), -4686.6/102.7 (Bahnhofstrasse), -4686.6/-1439.9 (Alter Forstweg), -4688.6/4762.8 (unnamed).

- [ ] **Step 2: Run the scan**

Run: `python -m pytest tests/test_road_scan.py -v -s`
Expected: `test_index_heights_match_the_raycaster`, `test_grid_border_vertex_reads_the_patch`, `test_strip_stays_over_fine_ground_bumps` PASS. `test_no_new_grass_over_road_spots` must list **none** of the 13 coordinates above (within 12 m) as fresh. If it fails only on other fresh spots, that is #1274 (red on main before this change): note them in the PR body, do not add them to the list here.

- [ ] **Step 3: Run the load-cost guard**

Run: `python -m pytest "tests/test_road_profiles.py::test_cost_within_budget" -v`
Expected: PASS (if it fails, re-run it on `main` first: #1189 tracks a known CI-runner flake; identical numbers on main mean it is not this change).

- [ ] **Step 4: Add the CHANGELOG entry** under `## [Unreleased]` → `### Fixed`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` **Grass** no longer pokes through the road at the **western map edge** (Schöneggstrasse, Oberdorfweg, Heidigrabenweg) or on the Bahndammstrasse and the **A3** near Stein.
```

- [ ] **Step 5: Run the full unit suite and commit**

```bash
node --test tests/*.test.mjs
git add tests/road_scan_known.json CHANGELOG.md
git commit -m "test(world): drop the fixed #1270 spots from the road-scan known list"
git push
```
