# Zürich far city culling (#2593) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Far-city tiles outside the camera's view are no longer drawn: at most 849 draw calls at the Limmatquai start pose.

**Architecture:** Each far tile's `InstancedMesh` gets an explicit bounding sphere measured from its boxes. Three's own frustum culling is switched on after the first rendered frame, so compiling and uploading stay behind the loading overlay.

**Tech Stack:** Vanilla ES modules, three.js 0.187 (WebGPURenderer), `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-24-zuerich-far-city-culling-design.md`

## Global Constraints

- Only `poc/webgpu-zuerich/` and `tests/` change. No new dependency. Do not edit `poc/webgpu-zuerich/version.js`.
- Keep one mesh per tile. Do not touch `zuerich-streamer.js`: it already hides the tiles whose buildings are faded in.
- `stats().drawCalls`, `farVisible`, `farInstances` and `farShown` keep their meaning.
- Do not run Playwright in the pipeline (no GPU browser, see `AGENT-NOTES.md`). Push, open the draft PR and let its `Tests` workflow run the browser tests; say so in the PR body.
- Find each place in `main.js` by the quoted code; line numbers drift.

## Review Focus

- A tile with a hidden landmark box (zero matrix): its sphere is still finite. Task 1.
- A landmark model that fails to load gets its box back (`setFarBoxShown`): the box lies in the sphere already. Task 1.
- A box that reaches over its tile's edge: it does not vanish at the edge of the picture. Task 1, corner test.
- The first turn of the camera after loading: no stall from tiles compiled late. Task 2, culling starts after the first frame.
- The page on both sides of the switch: culling is really on when `ready` is true. Task 2, browser test.

### Task 1: A bounding sphere per far tile

**Files:** `poc/webgpu-zuerich/js/zuerich-far-city.js`, `tests/poc-zuerich-far-city.test.mjs`

**Interfaces:**
- Consumes: `farMatrix(box)` and the box format `[cx, cz, w, d, angle, y0, y1]`.
- Produces: `farTileSphere(boxes): { center: [x, y, z], radius }`; `setFarCulling(meshes: Map<id, InstancedMesh>, culled: boolean): void`; `buildFarCity` sets `mesh.boundingSphere` and leaves `mesh.frustumCulled = false`.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-far-city.test.mjs`

Add `farTileSphere` and `setFarCulling` to the import. Extend the fake three:

```js
class Vector3 { constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); } }
class Sphere { constructor(center, radius) { this.center = center; this.radius = radius; } }
const lib = { THREE: { BufferGeometry: Geometry, BufferAttribute: Attribute, InstancedBufferAttribute: Attribute, InstancedMesh, Vector3, Sphere } };
```

Add at the end of the file:

```js
// #2593: three culls a tile by its boundingSphere; a hidden slot (zero matrix) must not break it, and no box may lie outside it
test('farCity_sphere_holdsEveryCorner_hiddenBoxesToo', () => {
  const hidden = new Set(Object.keys(far).filter((id) => far[id].length > 0).map((id) => `${id} 0`));
  for (const [id, mesh] of buildFarCity(far, FIXTURE_GRID, { grey: true }, lib, hidden)) {
    const { center, radius } = mesh.boundingSphere;
    assert.ok([center.x, center.y, center.z, radius].every(Number.isFinite), id);
    for (const box of far[id]) {
      const m = farMatrix(box);
      for (const x of [-0.5, 0.5]) for (const y of [0, 1]) for (const z of [-0.5, 0.5]) {
        const [px, py, pz] = apply(m, 0, [x, y, z]);
        const distance = Math.hypot(px - center.x, py - center.y, pz - center.z);
        assert.ok(distance <= radius + 1e-2, `${id}: corner ${distance} m from the centre, radius ${radius}`);
      }
    }
  }
});

test('farTileSphere_oneTurnedBox_isItsOwnSphere', () => {
  const { center, radius } = farTileSphere([[100, -50, 30, 40, Math.PI / 2, 10, 130]]);
  assert.deepEqual(center.map((v) => Math.round(v * 1e6) / 1e6), [100, 70, -50]);
  assert.ok(Math.abs(radius - 65) < 1e-6, `${radius}`);   // half the diagonal of 30 x 40 x 120
});

test('setFarCulling_offAfterTheBuild_thenOnForEveryTile', () => {
  const built = buildFarCity(far, FIXTURE_GRID, { grey: true }, lib);
  const culled = () => [...built.values()].map((mesh) => mesh.frustumCulled);
  assert.ok(culled().every((value) => value === false), 'the first frame draws every tile');
  setFarCulling(built, true);
  assert.ok(culled().every((value) => value === true));
  setFarCulling(built, false);
  assert.ok(culled().every((value) => value === false));
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/poc-zuerich-far-city.test.mjs`
Expected: FAIL, the module does not export `farTileSphere`.

- [ ] **Step 3: Implement** in `zuerich-far-city.js`

- `export function farTileSphere(boxes)`: the axis-aligned bounds of all boxes, then their centre and half their diagonal. A box reaches `(|w cos| + |d sin|) / 2` in x, `(|w sin| + |d cos|) / 2` in z and `y0..y1` in y.
- `export function setFarCulling(meshes, culled)`: sets `frustumCulled` on every mesh of the map.
- In `buildFarCity`: `mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(...center), radius)` from `farTileSphere(boxes)`, all boxes, whether hidden or not. Leave `mesh.frustumCulled = false`, with a comment that `setFarCulling` turns culling on after the first frame, so every tile is compiled and uploaded behind the loading overlay (#2593).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/poc-zuerich-far-city.test.mjs tests/poc-zuerich-streamer.test.mjs tests/poc-zuerich-tile-fade.test.mjs`
Expected: PASS, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-far-city.js tests/poc-zuerich-far-city.test.mjs
git commit -m "perf(poc): bounding sphere per Zürich far-city tile (#2593)"
```

### Task 2: Culling on after the first frame, draw calls checked

**Files:** `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/CHANGELOG.md`, `tests/test_poc_webgpu_zuerich.py`, `tests/test_poc_webgpu_zuerich_shots.py`

**Interfaces:**
- Consumes: `setFarCulling(meshes, culled)` from Task 1.
- Produces: `__poc.tiles.render()`, a copy of `renderer.info.render` (`drawCalls`, `triangles`, …) of the last frame; `__poc.tiles.cullFar(on)`.

- [ ] **Step 1: Write the failing browser tests**

In `tests/test_poc_webgpu_zuerich.py`, after `test_far_city_leaves_out_the_boxes_of_landmark_buildings`:

```python
def draw_calls_after(page, frames=3):
    """The renderer's draw calls in one frame, read after `frames` new ones."""
    seen = page.evaluate("window.__poc.frames")
    page.wait_for_function("(n) => window.__poc.frames >= n", arg=seen + frames, timeout=60000)
    return page.evaluate(f"{TILES}.render().drawCalls")


def test_far_city_out_of_view_is_not_drawn(poc_page):
    # #2593: about 290 far tiles are shown around the start, about 50 of them in view
    open_rendered_page(poc_page)
    culled = draw_calls_after(poc_page)
    poc_page.evaluate(f"{TILES}.cullFar(false)")
    try:
        everything = draw_calls_after(poc_page)
    finally:
        poc_page.evaluate(f"{TILES}.cullFar(true)")
    assert culled > 0
    assert everything - culled >= 150, (culled, everything)
```

In `tests/test_poc_webgpu_zuerich_shots.py`, after `test_fps_limmatquai_holds`:

```python
MAX_DRAW_CALLS_LIMMATQUAI = 849   # #2593: the level before the frame grew to 345 tiles (#1775)


@local_gpu_checks_only
def test_draw_calls_limmatquai_hold(gpu_browser):
    page = open_gpu_page(gpu_browser)
    page.keyboard.press("Digit1")
    page.wait_for_timeout(2000)
    calls = page.evaluate("() => window.__poc.tiles.render().drawCalls")
    print(f"\nDRAW_CALLS {calls}")
    assert 0 < calls <= MAX_DRAW_CALLS_LIMMATQUAI, calls
```

Do not run them in the pipeline; the PR's `Tests` workflow runs the first one, the second one is local only.

- [ ] **Step 2: Implement** in `main.js`

- Import `setFarCulling` from `./zuerich-far-city.js`.
- In the animation loop, in the `if (!warmedUp) {` block after `renderPipeline.render()`, call `setFarCulling(farMeshes, true)` before `window.__poc.ready = true`.
- In the `tiles` hook object, after `memory: () => ({ ...renderer.info.memory }),`:

```js
      /** #2593: the renderer's counts of the last frame; unlike stats().drawCalls they leave out what the camera culled. */
      render: () => ({ ...renderer.info.render }),
      /** Debug only (#2593): the far city's culling off and on again (the draw-call test's negative control). */
      cullFar: (on) => setFarCulling(farMeshes, on),
```

- [ ] **Step 3: Changelog.** In `poc/webgpu-zuerich/CHANGELOG.md`, as the first entry of `### Fixed` under `[Unreleased]`, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<YYYY-MM-DD HH:MM>` Zürich zeichnet die **Ferne** nur noch dort, wo die Kamera hinschaut: Die grauen Häuser hinter dem Auto kosten keine **Leistung** mehr.
  - en: Zürich now draws the **far city** only where the camera looks: the grey houses behind the car no longer cost **performance**.
```

- [ ] **Step 4: Run the node suite and check the Python syntax**

Run: `node --test tests/*.test.mjs && python3 -m py_compile tests/test_poc_webgpu_zuerich.py tests/test_poc_webgpu_zuerich_shots.py`
Expected: 0 failures, no output from `py_compile`.

- [ ] **Step 5: Commit, push, open the draft PR**

```bash
git add poc/webgpu-zuerich/js/main.js poc/webgpu-zuerich/CHANGELOG.md tests/test_poc_webgpu_zuerich.py tests/test_poc_webgpu_zuerich_shots.py
git commit -m "perf(poc): cull the Zürich far city after the first frame (#2593)"
```

In the PR body, list what is left to the maintainer on a quiet local GPU browser: `PW_GPU_LOCAL_CHECKS=1 PW_CDP_FALLBACKS= pytest tests/test_poc_webgpu_zuerich_shots.py -k "draw_calls_limmatquai or fps_limmatquai" -s`, the fps also on `main` for comparison, and a look around at the frame edge.
