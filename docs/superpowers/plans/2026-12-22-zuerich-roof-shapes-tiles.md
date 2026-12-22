# Zürich PoC: bake skeleton roofs into the tiles — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A node tool turns the roof records of part 1 into roof meshes (`rm`, drawn by part 2) in the shipped tiles: straight-skeleton roofs on level eaves, gable walls vertical, mansards in two stages, flat as the fallback.

**Architecture:** `tools/roof-mesh.mjs` is pure (ring + record + an injected skeleton function → mesh). `tools/roof-shapes-tiles.mjs` patches `data/tiles/*.json`, `far.json` and `index.json` in place, as `tools/under-deck-tiles.mjs` does. The PR ships tools and tests; the data run is a session step after the merge.

**Spec:** `docs/superpowers/specs/2026-12-22-zuerich-roof-shapes-design.md` (section 3)

## Global Constraints

- Record (part 1): `["flat"]`, `[name, rr, roles]`, `[name, rr, roles, rb]`; `roles[i]`: `e` (eaves) or `g` (gable) for the stored edge `ring[i] -> ring[i + 1]`.
- `rm`: see `js/zuerich-roof-mesh.js` (part 2). A ring index is always at the eaves, so a raised corner is a node over the ring vertex.
- Skeleton function: `(closed counter-clockwise polygon) -> { vertices: [[x, z, t], ...], polygons: [[index, ...], ...] } | null`; `t`: distance run in from the edges; one polygon per edge.
- The npm package `straight-skeleton` 3.0.0 (CGAL as Wasm) is **not** added to the repo (no `package.json`, no `node_modules`): installed outside, passed as `--skeleton <path>`, as `tools/landmark-replaces.mjs` takes draco.
- Constants: `PUSH = 30` m, `MANSARD_TILT = 70` degrees, `BREAK_MAX = 0.8`, `MAX_RING = 40`, `AREA_TOLERANCE = 0.01`.
- Budgets (the CLI prints them and exits 1 over one): skeleton 20 ms mean per roof, `rm` 300 B mean (compact JSON), all tiles at most +8 MB.
- Tests: the three node files below.

## Review Focus

- A roof failing its check is never written: hip, then flat (Task 2).
- A second run changes no file; `far.json` keeps the order and length of `tile.buildings` (Task 3).

---

### Task 1: Roof faces from the skeleton

**Files:** `poc/webgpu-zuerich/tools/roof-mesh.mjs` (new), `tests/poc-zuerich-roof-bake.test.mjs` (new)

**Interfaces:**
- Produces: `eavesPolygon(ring, roles) -> [[x, z], ...] | null` (every `g` edge moved `PUSH` outward, corners = intersections of neighbouring edge lines; `null`: parallel neighbours with different roles, or the result is not simple); `roofFaces(ring, roles, skeleton) -> [[[x, z, t], ...], ...] | null` (the eaves polygon's skeleton faces, cut to the inner side of every `g` edge).

- [ ] **Step 1: Write the failing tests.** Helper `rectSkeleton(polygon)`: the exact skeleton of an axis-aligned rectangle (two nodes on the long axis at `t = short / 2`, four faces).

```js
const RING = [[10, 20], [18, 20], [18, 32], [10, 32]];          // 8 x 12 m
test('eavesPolygon_GableEdgesPushedOut_EavesEdgesStay', () => {
  assert.deepEqual(eavesPolygon(RING, 'gege'), [[10, -10], [18, -10], [18, 62], [10, 62]]);
  assert.deepEqual(eavesPolygon(RING, 'eeee'), RING);
});
test('eavesPolygon_CollinearNeighboursWithDifferentRoles_Null', () => { /* [[0,0],[5,0],[10,0],[10,8],[0,8]], 'egeee' */ });
test('roofFaces_Gable_RidgeRunsFromWallToWall', () => {
  const faces = roofFaces(RING, 'gege', rectSkeleton);
  assert.equal(faces.length, 2);                                 // the end faces lie outside
  assert.ok(faces.flat().every(([x, z, t]) => z >= 20 && z <= 32 && Math.abs(t - Math.min(x - 10, 18 - x)) < 1e-9));
});
test('roofFaces_SkeletonNull_Null', () => { assert.equal(roofFaces(RING, 'eeee', () => null), null); });
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-roof-bake.test.mjs` — expected FAIL.
- [ ] **Step 3: Implement.** Orient for the skeleton (reverse a clockwise ring, close it). One clipper `cutByValue(points, valueOf, keep)` (Sutherland-Hodgman on the sign of `valueOf`; `x`, `z`, `t` interpolated) serves the `g` half-planes and Task 2's mansard break. Drop faces under 0.01 m2.
- [ ] **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(poc): Zürich roof faces from a straight skeleton (#1661)`

### Task 2: Heights, the mesh, the check and the fallback ladder

**Files:** `poc/webgpu-zuerich/tools/roof-mesh.mjs`, `tests/poc-zuerich-roof-bake.test.mjs`

**Interfaces:**
- Consumes: Task 1; `roofMeshPositions`, `roofMeshWallTop` (part 2) in the tests.
- Produces: `meshOf(ring, faces, rr, rb) -> rm`; `checkMesh(ring, rr, rm) -> string | null` (the reason it fails); `bakedRoof(ring, record, skeleton) -> { roof, rr, rm, fallback } | { roof: 'flat', fallback }` (`fallback`: `null`, `'hip'`, `'flat'`).

- [ ] **Step 1: Write the failing tests**

```js
const decoded = (baked, eaves = 100) => roofMeshPositions({ id: 1, ring: RING, rm: baked.rm }, eaves);
test('bakedRoof_Gable_WallsRiseToTheRidge_EavesLevel', () => {
  const baked = bakedRoof(RING, ['gable', 5, 'gege'], rectSkeleton);
  const top = roofMeshWallTop({ id: 1, ring: RING, rm: baked.rm }, 100);
  assert.deepEqual(top([10, 20], [18, 20]), [{ x: 10, z: 20, y: 100 }, { x: 14, z: 20, y: 105 }, { x: 18, z: 20, y: 100 }]);
  assert.equal(planArea(decoded(baked)), 96);                    // helper: the triangles' plan area, rounded
});
test('bakedRoof_Mansard_BreakAtRbThenShallowTop', () => {
  const baked = bakedRoof(RING, ['mansard', 4.5, 'eeee', 3.0], rectSkeleton);
  assert.deepEqual([...new Set(baked.rm.n.filter((_, i) => i % 3 === 2))].sort(), [30, 45]);
  assert.equal(baked.rm.n.length / 3, 6);                        // 4 break corners, 2 ridge ends
});
test('bakedRoof_Ladder_HipWhenTheRolesFail_FlatWhenTheSkeletonFails', () => {
  let calls = 0;
  const hip = bakedRoof(RING, ['gable', 4.8, 'gege'], (p) => (calls++ === 0 ? null : rectSkeleton(p)));
  assert.deepEqual([hip.roof, hip.fallback], ['hipped', 'hip']);
  assert.deepEqual(bakedRoof(RING, ['gambrel', 4.5, 'gege', 3], () => null), { roof: 'flat', fallback: 'flat' });
});
// also: bakedRoof_FlatRecord_And_RingOver40Vertices_Flat, checkMesh_AreaOff_NodeOutside_HeightOverRr_NamesTheReason,
// bakedRoof_RealSkeleton_LShape_HasAValleyAndFullArea ({ skip: !process.env.ROOF_SKELETON })
```

- [ ] **Step 2: Run** — expected FAIL.
- [ ] **Step 3: Implement.**
  - Heights: `tmax` = largest `t` of the faces. Single profile `h = rr * t / tmax`. With `rb`: `tb = min(rb / tan(MANSARD_TILT), BREAK_MAX * tmax)`; cut every face at `t = tb`; `h = rb * t / tb` below, `rb + (rr - rb) * (t - tb) / (tmax - tb)` above.
  - Mesh: ear-clip each face in plan; round to decimetres relative to `ring[0]`; a point on a ring vertex with `h = 0` is that ring index, every other point a node (welded by its rounded triple); drop triangles that collapse. `w`: per `g` edge the mesh points within 0.05 m of it, sorted from its start; at a corner the raised node if there is one, else the ring index; only when a point is above 0.
  - `checkMesh`: plan area within `AREA_TOLERANCE` of the ring's; every node inside the ring (0.15 m slack); `0 <= h <= rr * 10 + 1`.
  - Ladder: the record's roles → all `e` (`gable` → `hipped`, `gambrel` → `mansard`) → flat. A throwing `skeleton` counts as `null`.
  - `export async function loadSkeleton(path)`: `globalThis.self = globalThis.window = globalThis`, `(await import(path)).default.SkeletonBuilder`, `await init()`, returns `(polygon) => buildFromPolygon([polygon])`.
- [ ] **Step 4: Run** — expected PASS. **Step 5: Commit** `feat(poc): Zürich roof meshes with gable walls, mansard break and fallbacks (#1661)`

### Task 3: Patch the tiles, the far boxes and the index

**Files:** `poc/webgpu-zuerich/tools/roof-shapes-tiles.mjs` (new), `tests/poc-zuerich-roof-shapes-tiles.test.mjs` (new), `tests/poc-zuerich-roof-data.test.mjs` (new), `poc/webgpu-zuerich/README.md`

**Interfaces:**
- Consumes: `bakedRoof`, `loadSkeleton`; `drawnRise` (part 2).
- Produces: `patchTiles({ tiles, far, index }, roofs, skeleton) -> { meshed, flat, fallback: { hip, flat }, changedTiles, msPerRoof, bytesPerRoof }` (`tiles`: `Map(id -> json)`); CLI `node tools/roof-shapes-tiles.mjs --records <sidecar> --skeleton <path> [--dir data]`.

- [ ] **Step 1: Write the failing tests**

```js
test('patchTiles_ListedBuilding_GetsRoofRrRsRm_FarTopMovesByTheRise', () => {});   // old rise 3.1, rr 4.8: y1 + 1.7
test('patchTiles_FlatRecordOnAGable_DropsRmRr_FarTopComesDown', () => {});
test('patchTiles_FlatnessChanges_DropsPm_AndTheTilesRoofsFlag', () => {});         // #1630 samples it again
test('patchTiles_UnlistedBuilding_Untouched', () => {});
test('patchTiles_SecondRun_ChangesNothing', () => {});
test('patchTiles_Index_BytesFollowTheTile_SourceLineOnce', () => {});   // "Roof shapes: swissBUILDINGS3D © swisstopo"
// poc-zuerich-roof-data.test.mjs, over the shipped data:
test('shippedTiles_EveryRoofMeshDecodes_RrInRange_NameKnown', () => {});
test('shippedTiles_FarBoxesMatchBuildings_MeanRmUnder300Bytes', () => {});
```

- [ ] **Step 2: Run** — expected FAIL.
- [ ] **Step 3: Implement.** Per listed building: `before = drawnRise(building)`; set `roof`, `rs: 'sb3d'`, and `rr` + `rm` or delete both; `far[tile][k][6] += drawnRise(building) - before` (one decimal). A building with `rs` that is no longer listed loses `rm`, `rr`, `rs`. `index.tiles[id].bytes` = bytes of the tile's `.json` + `.zth`. Write only changed tiles (`JSON.stringify`, as the other tools). Log before and after the run: counts per name, fallbacks, ms and bytes per roof, growth.
- [ ] **Step 4: Docs.** README "Roof shapes (#1661)": the bake command, `npm i --prefix <scratch> straight-skeleton@3.0.0`, the ladder, the order with #1630's roof bake.
- [ ] **Step 5: Run** `node --test tests/poc-zuerich-roof-bake.test.mjs tests/poc-zuerich-roof-shapes-tiles.test.mjs tests/poc-zuerich-roof-data.test.mjs` — expected PASS. **Step 6: Commit** `feat(poc): bake Zürich skeleton roofs into the tiles (#1661)`
