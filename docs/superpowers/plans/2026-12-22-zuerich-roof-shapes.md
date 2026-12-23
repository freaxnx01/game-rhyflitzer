# Zürich PoC: the page draws baked roof meshes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A building with a roof mesh `rm` in its tile is drawn with that roof on level eaves, its gable walls rising to it. Without `rm` it is drawn as today.

**Architecture:** A pure decoder `js/zuerich-roof-mesh.js`; `roofOf` takes the mesh before today's gable builder; `rr` feeds the facts panel and the far box. No tile data changes (part 3 of #1661 bakes `rm`).

**Spec:** `docs/superpowers/specs/2026-12-22-zuerich-roof-shapes-design.md` (section 2)

## Global Constraints

- `rm = { n: [dx, dz, h, ...], t: [i, j, k, ...], w: [[edge, i, ...], ...] }`. `n`: integers in decimetres, `dx`/`dz` from `building.ring[0]`, `h` above the eaves. An index under `building.ring.length` is that ring vertex at the eaves, any other is node `index - ring.length`. `w` (optional): per rising wall the stored edge and the indices of its top from the edge's start to its end.
- Indices refer to the **stored** `building.ring`. `plan.ring` in `layerSteps` may be the reversed ring: decode from `building.ring`, look wall tops up by the end points' coordinates.
- No UVs, material or mesh is added: the roof stays in the `village` / `industrial` roof batch. `zuerich-roof-colours.js` is not touched (a meshed roof is never named `flat`, so `isPitched` holds).
- Budget: decode and positions of one roof at most 0.1 ms in node; no build step over 25 ms (`maxStepMs`).
- Tests: the three node files named below, then the one Playwright test of Task 3. Never the whole browser suite.

## Review Focus

- A building without `rm` is drawn as before; no existing test changes.
- A bad index in `rm` throws with the building id. Every roof triangle faces up, whatever its winding.

---

### Task 1: Decode a roof mesh

**Files:** `poc/webgpu-zuerich/js/zuerich-roof-mesh.js` (new), `tests/poc-zuerich-roof-mesh.test.mjs` (new)

**Interfaces:**
- Produces: `hasRoofMesh(building) -> boolean` (`rm.n` and `rm.t` are arrays, `rm.t` not empty); `roofMeshPositions(building, eaves) -> Float32Array` (9 numbers per triangle, x y z, every triangle wound so its normal points up); `roofMeshWallTop(building, eaves) -> (from, to) => [{ x, z, y }, ...] | null` (the top of the wall between two neighbouring ring points `[x, z]`, in the direction asked; `null` for a level wall).

- [ ] **Step 1: Write the failing tests**

```js
const RING = [[10, 20], [18, 20], [18, 32], [10, 32]];                      // 8 x 12 m
const HIP = { n: [40, 40, 30, 40, 80, 30], t: [0, 1, 4, 1, 2, 5, 1, 5, 4, 2, 3, 5, 3, 0, 4, 3, 4, 5] };   // ridge (14,24)-(14,28), 3 m
const GABLE = { n: [40, 0, 30, 40, 120, 30], t: [1, 2, 5, 1, 5, 4, 3, 0, 4, 3, 4, 5], w: [[0, 0, 4, 1], [2, 2, 5, 3]] };
const house = (rm) => ({ id: 7, ring: RING, rm });

test('roofMeshPositions_Hip_NodesInMetresAboveTheEaves', () => {
  const p = roofMeshPositions(house(HIP), 100);
  assert.equal(p.length, 54);
  assert.deepEqual([...p.slice(0, 9)].sort((a, b) => a - b), [10, 14, 18, 20, 20, 24, 100, 100, 103]);
});
test('roofMeshPositions_AnyWinding_EveryTriangleFacesUp', () => {
  for (const t of [HIP.t, [...HIP.t].reverse()]) {
    const p = roofMeshPositions(house({ ...HIP, t }), 100);
    for (let i = 0; i < p.length; i += 9) assert.ok((p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]) > 0);
  }
});
test('roofMeshWallTop_GableEdge_RisesToTheNode_BothDirections_LevelEdgeNull', () => {
  const top = roofMeshWallTop(house(GABLE), 100);
  assert.deepEqual(top([10, 20], [18, 20]), [{ x: 10, z: 20, y: 100 }, { x: 14, z: 20, y: 103 }, { x: 18, z: 20, y: 100 }]);
  assert.deepEqual(top([10, 32], [18, 32]).map((q) => q.x), [10, 14, 18]);   // stored edge 2 runs the other way
  assert.equal(top([18, 20], [18, 32]), null);
});
test('roofMesh_IndexOutOfRange_ThrowsWithBuildingId', () => {
  assert.throws(() => roofMeshPositions(house({ ...HIP, t: [0, 1, 9] }), 100), /7/);
});
test('hasRoofMesh_NeedsNodesAndTriangles', () => { /* {} and { rm: { n: [], t: [] } } false, house(HIP) true */ });
test('roofMeshPositions_Budget_ThousandRoofsUnder100ms', () => { /* 1000 decodes of HIP */ });
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-roof-mesh.test.mjs` — expected FAIL.
- [ ] **Step 3: Implement.** One helper `pointAt(building, eaves, index) -> [x, y, z]` (throws `RangeError` naming `building.id`). Facing up: for `a, b, c` swap `b` and `c` when `(b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) <= 0`. Wall tops: a `Map` keyed `"x,z|x,z"` of the stored edge's end points, read in both directions (reversed profile for the reversed key).
- [ ] **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(poc): decode a baked Zürich roof mesh (#1661)`

### Task 2: The rise of a meshed roof in the facts and the far box

**Files:** `poc/webgpu-zuerich/js/zuerich-building-facts.js`, `poc/webgpu-zuerich/js/zuerich-tile-cut.js`, `tests/poc-zuerich-building-facts.test.mjs`, `tests/poc-zuerich-tile-cut.test.mjs`

**Interfaces:**
- Consumes: `hasRoofMesh` (Task 1).
- Produces: `drawnRise(building) -> number` in `zuerich-building-facts.js` (`building.rr` with a roof mesh, else `ridgeRise(building.rect[3])` for a drawn gable, else 0); `farBox` exported from `zuerich-tile-cut.js` (part 3 uses it).

- [ ] **Step 1: Write the failing tests** (added; no existing test changes)

```js
test('drawnRise_MeshTakesRr_GableTheRectRule_FlatZero', () => {
  assert.equal(drawnRise({ roof: 'hipped', rr: 3.4, rm: HIP, ring: RING }), 3.4);
  assert.equal(drawnRise({ roof: 'gable', rect: [0, 0, 12, 8, 0] }), ridgeRise(8));
  assert.equal(drawnRise({ roof: 'hipped', rr: 3.4, ring: RING }), 0);        // no mesh: drawn flat, as today
});
test('buildingFacts_MeshedRoof_RidgeIsEavesPlusRr', () => { /* h 9, base 400, rr 3.4 -> rise 3.4, ridge 412.4, gable true */ });
test('farBox_MeshedRoof_TopIncludesRr', () => { /* ground 400, h 9, rr 3.4 -> box[6] === 412.4; without rm 409 */ });
```

- [ ] **Step 2: Run** — expected FAIL. **Step 3: Implement.** `buildingFacts` and `farBox` call `drawnRise`; nothing else in them changes.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-roof-mesh.test.mjs tests/poc-zuerich-building-facts.test.mjs tests/poc-zuerich-tile-cut.test.mjs` — expected PASS. **Step 5: Commit** `feat(poc): a meshed Zürich roof counts in the facts and the far box (#1661)`

### Task 3: Draw the mesh, count it, check it in the browser

**Files:** `poc/webgpu-zuerich/js/zuerich-buildings.js`, `poc/webgpu-zuerich/js/main.js`, `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`

**Interfaces:**
- Consumes: Tasks 1-2.
- Produces: `roofOf` returns `{ geometry, topOf }` from the mesh for a meshed building; the layer's `userData.roofShapes` (`{ [building.roof]: count }` of the meshed roofs drawn) and `userData.roofMeshGap` (largest `|roofBase - wallTop|` of them, 0 without any); `window.__poc.state().roofShapes` (summed over the loaded tiles, as `roofKinds`) and `.roofMeshGap` (their maximum).

- [ ] **Step 1: Write the failing browser test** (after `test_roofs_take_a_colour_per_building_in_one_mesh`)

```python
@fresh_page
@BOTH_BACKENDS
def test_baked_roof_meshes_are_drawn_on_level_eaves(poc_page):
    zoo = jump_pose("Zoo Zürich")
    home = tile_of(tile_index(), zoo["x"], zoo["z"])
    tile = json.loads(json.dumps(tile_file(home)))            # a copy: tile_file caches
    meshed = [b for b in tile["buildings"] if len(b["ring"]) == 4]
    for b in meshed:
        cx = sum(p[0] for p in b["ring"]) / 4 - b["ring"][0][0]
        cz = sum(p[1] for p in b["ring"]) / 4 - b["ring"][0][1]
        b.update(roof="hipped", rr=3.0, rs="sb3d", rm={"n": [round(cx * 10), round(cz * 10), 30], "t": [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4]})
    assert len(meshed) >= 5, len(meshed)
    poc_page.route(f"**/data/tiles/{home}.json", lambda route: route.fulfill(json=tile))
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    assert poc_page.evaluate("(pose) => window.__poc.setPose(pose)", zoo) is not None
    state = poc_page.evaluate("window.__poc.state()")
    assert state["roofShapes"].get("hipped", 0) >= len(meshed) - 2, state["roofShapes"]   # a landmark may replace a house
    assert state["roofMeshGap"] < 0.01, state["roofMeshGap"]
    assert set(state["roofMeshes"]) <= {"villageRoof", "industrialRoof"}, state["roofMeshes"]
    if poc_page.backend == "webgpu":
        assert poc_page.evaluate(f"{TILES}.stats().maxStepMs") <= 25
    assert errors == []
```

Under 5 such houses in the Zoo tile: take another `jump_pose` label, keep the count.

- [ ] **Step 2: Run** `python -m pytest tests/test_poc_webgpu_zuerich.py -k baked_roof_meshes -q` (WebGL2 path; WebGPU with `PW_CDP_ENDPOINT` and `PW_GPU_LOCAL_CHECKS=1`) — expected FAIL (`roofShapes` missing).
- [ ] **Step 3: Implement.**
  - `roofOf`: first branch `if (hasRoofMesh(building))`: a `BufferGeometry` from `roofMeshPositions(building, eaves)` with the trivial index and `computeVertexNormals()`, as `gableGeometry` ends; `topOf = (from, to) => meshTop(from, to) ?? level(from, to)` with `meshTop = roofMeshWallTop(building, eaves)` and `level` today's two-point top (extract it; both branches use it).
  - `layerSteps`: for a meshed building count `roofShapes[building.roof]` and keep the largest gap; return both beside `roofKinds`; `buildTileBuildings` / `buildBuildings` pass them into `userData` the same way.
  - `main.js`: `roofShapes()` and `roofMeshGap()` next to `roofKinds()`, both in `state()`.
- [ ] **Step 4: Run** the node files and the one browser test — expected PASS.
- [ ] **Step 5: Docs.** README: the `rm` key (as in Global Constraints), `rr`, `rs`, `state().roofShapes`.
- [ ] **Step 6: Commit** `feat(poc): Zürich draws baked roof meshes (#1661)`
