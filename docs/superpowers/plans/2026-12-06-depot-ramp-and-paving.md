# Sprungschanze out of the depot, depot paved (#1409): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** The Sprungschanze moves to (265, -50); no field, meadow or grass shows through the depot slab, which is asphalt.

**Architecture:** anchor move (pipeline + one-value world patch); pure `cutRect` in `world.js` cuts the slab rectangle out of
field triangles at runtime; `depotGround()` lifts its grid with `meshLift` and uses `TEX.roadPlain`.

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-06-depot-ramp-and-paving-design.md` (measurements, A1-A7).

## Global Constraints

- TDD per task: failing test first, watch it fail, minimal code, green.
- `game.js` is one module: `grep -n "<name>" game.js` before adding a top-level name.
- Tests: the node files named below, then only `tests/test_jump.py` and `tests/test_depot.py` (plus the new test) in the
  foreground, never `run_in_background`; push before the browser tests. Never the full suite. Local Playwright:
  `env -u PW_CDP_ENDPOINT`, memory cap `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Known red on main, do not fix: #1322 `test_sprungschanze_run_up_launches_the_car`, #993, #977. Report #1322's result.
- CHANGELOG by hand; never `git cliff -o`.

## Review Focus

- `cutRect` keeps area exactly (minus the overlap) and the upward winding; fields far from the depot unchanged.
- The world file diff is the one `jumpRamp` value, nothing else.
- The car still drives on `groundH` (terrain) on the slab: `maxLift` stays small.

### Task 1: move the Sprungschanze

**Files:** Modify `pipeline/anchors.json:15`, `data/world_hochrhein.json`, `tests/landmarks.test.mjs:171-173`;
Test `tests/depot.test.mjs`

- [ ] Step 1: failing test (append to `tests/depot.test.mjs`):
```js
test('jumpRamp_NewSite_ClearOfDepotAndBuildRadius (#1409)', () => {
  const a = JSON.parse(readFileSync(new URL('../pipeline/anchors.json', import.meta.url))).landmarks.jumpRamp.game;
  assert.deepEqual(a, [265.0, -50.0]);
  const w = new URL('../data/world_hochrhein.json', import.meta.url);
  if (existsSync(w)) { const r = JSON.parse(readFileSync(w)).anchors.landmarks.jumpRamp; assert.deepEqual([r.x, r.z], a); }
  const [x, z] = a, lane = { x0: x - 12.7 - 40, x1: x + 12.7 + 40, z0: z - 17.8, z1: z + 17.8 };
  const slab = { x0: DEPOT.x - DEPOT.len / 2 - 3, x1: DEPOT.x + DEPOT.len / 2 + 3, z0: DEPOT.z - DEPOT.depth / 2 - 3, z1: DEPOT.z + DEPOT.depth / 2 + 3 };
  assert.ok(lane.x1 < slab.x0 || lane.x0 > slab.x1 || lane.z1 < slab.z0 || lane.z0 > slab.z1, 'ramp lane overlaps the depot');
  assert.ok(Math.hypot(lane.x0 - DEPOT.x, z - DEPOT.z) > DEPOT.build, 'J run-up builds the depot');
});
```
- [ ] Step 2: `node --test tests/depot.test.mjs` → FAIL (`[410, 170.2]`).
- [ ] Step 3: `pipeline/anchors.json:15` `"game": [265.0, -50.0]`, `src`: "#1409: meadow 258 m north-west of the depot,
  terrain range 0.55 m over run-up + ramp + landing, 45 m from the nearest road; at 410/170.2 it stood in the depot (#1301)".
  World file (one line, one value): `sed -i 's/"jumpRamp":{"x":410.0,"z":170.2,/"jumpRamp":{"x":265.0,"z":-50.0,/' data/world_hochrhein.json`;
  `git diff --stat` must show 1 line changed. In `tests/landmarks.test.mjs:171,173` replace the fixture `337.8`/`170.2` with
  `265`/`-50` (spec A7; `tests/vehicle.test.mjs:89` stays).
- [ ] Step 4: `node --test tests/depot.test.mjs tests/landmarks.test.mjs` → PASS.
- [ ] Step 5: `git commit -m "fix(world): move the Sprungschanze out of the vehicle depot (#1409)"`

### Task 2: `cutRect` in `world.js`

**Files:** Modify `world.js` (next to `subdivideTris`, `:1075`); Test `tests/world.test.mjs`

**Interface:** `cutRect(pts, tris, { x0, x1, z0, z1 }) -> { pts, tris }`; `pts` `[x, z]`, triangles keep their winding.

- [ ] Step 1: failing tests (import `cutRect`):
  - triangle `[[0,0],[10,0],[0,10]]` with rect 20..30 → output equals input (same area, 1 triangle);
  - same triangle with rect `{x0:-1,x1:11,z0:-1,z1:11}` → 0 triangles;
  - square of two triangles `0..10` with rect `{x0:4,x1:6,z0:-5,z1:15}` → total area 80, every triangle's centroid outside
    the rect, every signed area has the input's sign; rect `{x0:4,x1:6,z0:4,z1:6}` → area 96.
  Area helper: shoelace over each output triangle.
- [ ] Step 2: `node --test tests/world.test.mjs` → FAIL (`cutRect` not exported).
- [ ] Step 3: implement: per triangle, if its bbox misses the rect keep it; else clip the polygon (Sutherland–Hodgman)
  into `x < x0`, `x > x1`, `x0 ≤ x ≤ x1 ∧ z < z0`, `x0 ≤ x ≤ x1 ∧ z > z1`, drop pieces under 1e-6 m², fan each convex
  piece; new points appended. Guard clause for an empty rect list is the caller's.
- [ ] Step 4: rerun → PASS.
- [ ] Step 5: `git commit -m "feat(world): cutRect cuts a rectangle out of a triangle set (#1409)"`

### Task 3: fields keep off the depot, asphalt slab, hook

**Files:** Modify `game.js` (`fieldMeshes :1213`, `depotGround :2034`, hooks near `:5662`); Test new
`tests/test_depot_paving.py`

- [ ] Step 1: failing test `tests/test_depot_paving.py` (OSM world + measured terrain; skip like `needs_measured` in
  `tests/test_jump.py:502`; wait as `test_jump.py:513` plus `window.__mm.counts.depotGround`):
```python
def test_depot_slab_is_one_asphalt_surface_over_the_fields(server):
    """#1409: 237 of 306 points showed field or meadow above the slab (up to 1.0 m), grass up to 4.9 cm."""
    ...
    g = page.evaluate("() => window.__mm.counts.depotGround")
    bad = page.evaluate("""() => { const g = window.__mm.counts.depotGround, out = [];
      for (let x = g.x0 + 1; x < g.x0 + g.length; x += 6) for (let z = g.z0 + 1; z < g.z0 + g.width; z += 6) {
        const s = window.__mm.depotSlabAt(x, z), h = window.__mm.rayHits(x, z);
        if (s === null) { out.push([x, z, 'no slab']); continue; }
        for (const k of ['field', 'meadow']) if (h[k] != null && h[k] > s - 0.01) out.push([x, z, k, h[k] - s]);
        if (h.grass != null && h.grass > s - 0.01) out.push([x, z, 'grass', h.grass - s]); }
      return out; }""")
    assert g["surface"] == "asphalt" and g["maxLift"] < 0.15, g
    assert not bad, bad[:10]
```
- [ ] Step 2: `git push`, then run it (foreground, capped) → FAIL (`depotSlabAt` missing / field above slab).
- [ ] Step 3: implement:
  - `const DEPOT_FIELD_GAP = 3;` and `depotSlabRect()` returning the slab rect (strip + 3 m apron) shared by `depotGround`.
  - `fieldMeshes`: after `subdivideTris`, `if (DEPOT_ON) ({ pts, tris } = cutRect(pts, tris, grow(depotSlabRect(), DEPOT_FIELD_GAP)));`
    (skip the parcel when no triangle is left).
  - `depotGround`: same grid; `h = terrainH + 0.04`, `up = meshLift(gridPts, gridTris, h, ([x, z]) => terrainH(x, z), 1)`,
    vertex y `h + up`; material `MeshLambertMaterial({ map: TEX.roadPlain, color: col('#b8b0a0'), polygonOffset … -3 })`;
    counts `{ …, surface: 'asphalt', maxLift: Math.max(...up) }`.
  - `window.__mm.depotSlabAt = (x, z) => …` raycast down on `DEPOT_GROUND` → `hit.point.y` or null.
- [ ] Step 4: rerun the new test → PASS; then `tests/test_depot.py::test_depot_slab_covers_the_strip_trees_keep_out_and_1952_hides_it`
  → PASS; `node --test tests/world.test.mjs tests/depot.test.mjs` → PASS.
- [ ] Step 5: `git commit -m "fix(depot): fields keep off the depot, the slab is one asphalt surface (#1409)"`

### Task 4: the ramp on its new site in the browser

**Files:** Test only (`tests/test_jump.py`)

- [ ] Step 1: run `test_sprungschanze_puts_the_ramp_right_ahead`, `test_sprungschanze_drawn_where_the_car_drives_on_measured_terrain`,
  `test_sprungschanze_stands_on_level_ground_and_launches_on_measured_terrain`, `test_hand_layout_still_draws_the_ramp`
  (foreground, capped) → PASS. These read the anchor, so they already pin the new site; no edit expected.
- [ ] Step 2: run #1322's `test_sprungschanze_run_up_launches_the_car` once; note pass/fail in the PR body, do not change it.
- [ ] Step 3: if a test fails 3 times, stop and report.

### Task 5: CHANGELOG

**Files:** Modify `CHANGELOG.md`

- [ ] Step 1: `TZ=Europe/Zurich date '+%F %H:%M'`; under `## [Unreleased]` → `### Fixed` (create if missing), newest first:
  ``- `<timestamp>` Die **Sprungschanze** steht nicht mehr im Fahrzeug-Depot: Sie ist auf eine Wiese nordwestlich davon umgezogen, <kbd>J</kbd> bringt Dich weiterhin auf den Anlauf. Das **Depot** ist jetzt **durchgehend geteert**, ohne Feld- und Wiesenstreifen.``
- [ ] Step 2: `git commit -m "docs(changelog): Sprungschanze moved, depot paved (#1409)"`; push; PR with `Closes #1409`.
