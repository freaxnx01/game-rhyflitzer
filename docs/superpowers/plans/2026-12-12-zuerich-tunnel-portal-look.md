# Zürich tunnel portal look (#1940): implementation plan

**Goal:** A road tunnel mouth reads as a dark arch in a head wall let into the slope, with a clean cutting in front.

**Architecture:** A node tool bakes the portals into `data/portals.json`. The tunnel index reads them and answers the exact terrain cut, the cutting's floor and the wing walls. The tunnel mesh draws head wall, wings, apron and a shell that starts where the hill covers the tube.

**Spec (read first, it holds every rule and number):** `docs/superpowers/specs/2026-12-12-zuerich-tunnel-portal-look-design.md`

## Global constraints

- Scope: `poc/webgpu-zuerich/` and `tests/`. The game, the tiler and `data/tiles/` stay as they are.
- **Data:** the only new data is `poc/webgpu-zuerich/data/portals.json`, written in this PR by `node poc/webgpu-zuerich/tools/portals.mjs`. It reads committed files, in seconds. No tiles are regenerated, nothing runs on agent-jobs.
- Pure modules stay free of three.js and the DOM (fakes through the trailing `lib`).
- TDD, failing test first. `node --test tests/<file>` per task, `node --test tests/*.test.mjs` at the end.
- Browser: one test added to `tests/test_poc_webgpu_zuerich.py` on the GPU browser (`PW_CDP_ENDPOINT`), in the foreground, never SwiftShader. Run only the two tests of Task 7.
- Changelog: `poc/webgpu-zuerich/CHANGELOG.md`, not the root one. German line, then an indented `- en:` line. Time: `TZ=Europe/Zurich date '+%F %H:%M'`.
- Item 3 of the issue (blue slivers on the rail bridge) is not part of this plan. Do not touch `zuerich-rail*.js` or `zuerich-water.js`.

## Constants (`PORTAL` in `zuerich-portals.js`)

`pier 1.2`, `join 1`, `faceCover 1.5`, `faceHold 4`, `faceReach 16`, `buried 1`, `toeReach 12`, `toeStep 0.3`, `flare 0.5`, `coping 0.35`, `copingDepth 0.4`, `step 0.5`, `sample 2`, `bake 1`. Group: same kind, mouths within `hwA + hwB + 2 * pier`, directions' dot >= 0.8.

### Task 1: Portals from tunnels and terrain

**Files:** `poc/webgpu-zuerich/js/zuerich-portals.js`, `tests/poc-zuerich-portals.test.mjs`

**Interface:** `export const PORTAL`; `export function buildPortals(tunnels, heightAt)` returns `[{ id, kind, cls, name, origin: [x, z], out: [ux, uz], floor, crown, ends: [{ tunnel, end, lat, floor, s }], openings: [[l0, l1]], face, front, ring, top, wings, sill }]`; `export function toWorld(portal, d, lat)`. `d` is positive into the hill. `ring`, `wings`, `sill`, `face`, `front` are null unless `cls` is `'hill'`. 2 decimals.

- [ ] Failing tests on synthetic terrain: a single tube into a 1:1 slope is `hill` with the face where cover reaches 1.5 m and holds 4 m; twin tubes 5.6 m apart give one portal with one opening; tubes 12 m apart give two portals; a mouth under 7 m of ground is `buried`; a tube on flat ground and any rail tube are `open`; `front` is 1 m in front of the first level sample and `-12` when there is none; `ring` has the spec's four corners; an `open` portal's `top` is `max(terrain(origin), crown) + 0.5`.
- [ ] Implement by the spec section "Portal data", with `prepareTube`.
- [ ] Run the test file, commit.

### Task 2: The data file and its tool

**Files:** `poc/webgpu-zuerich/tools/portals.mjs`, `poc/webgpu-zuerich/data/portals.json`, `tests/poc-zuerich-portals-data.test.mjs`, `poc/webgpu-zuerich/js/zuerich-portal-heights.js`

**Interface:** `zuerich-portal-heights.js` exports `tileHeightAt(index, readTile)`: a `heightAt` over the 4 m tiles (`parseZth`, `zuerich-geom.js`), read on demand, NaN outside the frame. The tool writes `{ format: 'PRT1', portals }`.

- [ ] Failing data test: a rebuild from `data/index.json`, `data/tiles/*.zth` and `data/tunnels.json` deep-equals `data/portals.json`; the portal holding ends 64/0 and 66/1 is `hill`, has one opening 12.4 to 13.0 m wide, `face` 4 to 7, `front` -5 to -1; the portal holding 64/1 has four ends and one opening; ends 65/0 and 67/1 are `buried`; road classes count hill 5, buried 2, open 13; every rail portal is `open`.
- [ ] Write the tool, run it, commit the JSON.

### Task 3: Splitting a triangle by a convex ring

**Files:** `poc/webgpu-zuerich/js/zuerich-clip.js`, `tests/poc-zuerich-clip.test.mjs`

**Interface:** `export function splitTriangle(triangle, ring)`: `triangle` is `[[x, y, z] * 3]`, `ring` a convex `[[x, z], ...]` in either winding; returns `{ inside, outside }`, lists of triangles.

- [ ] Failing tests: a triangle outside is returned whole in `outside`; one inside whole in `inside`; a crossing one keeps its area (`inside + outside`, 1e-9); every new point lies on the triangle's plane; two triangles sharing an edge cut by the same ring produce bit-identical points on it.
- [ ] Implement by the spec section "Terrain: exact cut".
- [ ] Run, commit.

### Task 4: The tunnel index knows the portals

**Files:** `poc/webgpu-zuerich/js/zuerich-tunnels.js`, `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/zuerich-worldview.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-tunnels.test.mjs`

**Interface:** `createTunnelIndex(tunnels = [], portals = [])` adds `tubes` (prepared, each with `shell: [s0, s1]`, the arc range the hill covers, and `daylight: [bool, bool]`), `portals`, `insideTwin(x, z, tube)`, `shapesAt(x, z)` returning `[{ ring, drops(x, z, y) }]`, `cuttingFloorAt(x, z)`. `cutsTerrain` is removed. `createTiledWorld({ ..., tunnels, portals })`.

- [ ] Failing tests: `shapesAt` is empty away from tubes; near a hill portal it holds the ring, which drops at any height; a tube segment's triangles drop only under `floor + ceiling + COVER`; an `open` end reaches `MOUTH` m out; `cuttingFloorAt` is the nearest end's floor inside the ring and null outside; `wallsNear` returns the two wing rings of a hill portal; without portals `shell` is the whole tube and no ring exists.
- [ ] Implement. Shapes in a 32 m grid padded by 4 m. An end no portal names is `open`.
- [ ] `zuerich-tiled-world.js:168`: `groundAt` is `floorAt ?? cuttingFloorAt ?? surfaceAt ?? heightAt`. `main.js`: load `data/portals.json` with `loadOptionalJson` next to `tunnels.json` and pass `portals?.portals` on.
- [ ] Run, commit.

### Task 5: Terrain and roads use the cutting

**Files:** `poc/webgpu-zuerich/js/zuerich-terrain.js`, `poc/webgpu-zuerich/js/zuerich-ground.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-terrain.test.mjs`

**Interface:** `terrainSurfaceSteps(terrain, box, cut = null)` with `cut = { shapesAt(x, z) }`. New vertices are appended after the grid's `columns * rows` vertices; `indices` grows as needed.

- [ ] Failing tests: with a square shape that always drops, no triangle has its centroid inside it, the surface area (in plan) is the grid's minus the square's, every appended vertex lies on an edge of the square and on the terrain plane of its cell; a shape whose `drops` is false leaves the area whole; `withSkirts` still works on the result; without `cut` nothing changes.
- [ ] Implement with `splitTriangle`. A triangle with no shape at its centroid takes the old path.
- [ ] `zuerich-tile-mesh.js`: the terrain stage passes `view.tunnels`; the roads stage passes `(x, z) => view.tunnels.cuttingFloorAt(x, z) ?? view.heightAt(x, z)`; the tunnels stage passes `view.tunnels`.
- [ ] Run it and `tests/poc-zuerich-ground-steps.test.mjs`, commit.

### Task 6: Portal and tube meshes, materials

**Files:** `poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js`, `poc/webgpu-zuerich/js/zuerich-materials.js`, `tests/poc-zuerich-tunnel-mesh.test.mjs`

**Interface:** `tunnelGeometrySteps(index, box)` and `tunnelTileSteps(index, box, materials, cell, lib)`; parts `{ floor, apron, walls, lights, portals, voids }`; `walls` carries a `depth` array, one value per vertex. `createPortalConcreteMaterial()` and `createTunnelLiningMaterial()` in `zuerich-materials.js`.

- [ ] Failing tests (move the existing ones to the new signature, do not weaken them): a twin hill portal has one head wall plane at `face`, no `portals` vertex inside an opening below the arch line, the top following the baked `top`; wing walls reach the baked heights; the apron covers the ring at the lane floors; no `walls` vertex lies between mouth and face; no side wall chunk has its middle inside the twin; a `buried` end has no wall; an `open` twin has one wall with one opening; a rail group has one void per opening; `depth` is 0 at a face and grows inwards, 99 in a tube without daylight.
- [ ] Implement by the spec sections "Hill portal" and "Materials". Meshes: `tunnel-floor`, `tunnel-apron` on `roadSurface`; `tunnel-shell` on `tunnel/lining`, `castShadow = true`, attribute via `surfaceGeometrySteps(part, cell, lib, { depth: [part.depth, 1] })`; `tunnel-portals` on `tunnel/concrete`; lights and voids as before. Remove `CONCRETE` and the `heightAt` parameter.
- [ ] Run, commit.

### Task 7: Browser check, docs, changelog

**Files:** `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] Add `test_ulmberg_portal_reads_as_a_dark_opening(poc_page)` on a fresh page (`poc_fresh_page`, as the other screenshot tests): read the Ulmberg west portal from `data/portals.json`; `__poc.setTime('midday')`; `setPose` 25 m in front of the origin, `waitTiles`; `lookFrom` an eye 20 m in front, 2.2 m over the floor, at a point 10 m inside; screenshot. With `__poc.project` find the pixels of the opening's middle (at `face`, 2.5 m over the floor) and of the head wall (at `face`, 0.8 m over the crown). Mean luminance of a 24 px square: opening under 60 and under 0.45 of the wall's; wall under 200.
- [ ] Push the branch, then run it and `test_car_drives_through_ulmbergtunnel_both_ways` in the foreground, generous timeout.
- [ ] README: tunnel section (portal classes, `portals.json`) and the tool after the tiler in the build commands. Changelog under `[Unreleased]` / `### Fixed`, for the player: the tunnel mouths are dark arches in a concrete wall let into the hill, the road runs level into them.
- [ ] `node --test tests/*.test.mjs`, commit, push.
