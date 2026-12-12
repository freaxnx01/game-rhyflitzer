# Hideout open grass edges (#1325) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pin that the Hübel hideout shows no sky from inside, and document that its 62 m open grass edges are by design, so #1325 closes without a geometry change.

**Architecture:** The 302 open edges are the rims of the cave's grass lid (`cellTris(…, meshH, underLid, underLid)`) and its grass floor, closed by the stone ceiling and walls, not by grass. A Playwright probe measured no sky through it (spec). This plan adds one debug hook that raycasts against cropped local copies of the visible meshes, one test that uses it from inside the hall and T1, and one comment at the lid build.

**Tech Stack:** Vanilla JS ES modules (`game.js`, three.js r170), pytest + Playwright (`tests/test_hideout.py`).

**Spec:** [`docs/superpowers/specs/2026-12-08-hideout-open-edges-design.md`](../specs/2026-12-08-hideout-open-edges-design.md)

## Global Constraints

- Buildless game: no new dependencies, no `package.json`.
- Run memory-heavy jobs under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`, and run Playwright in the foreground.
- Browser tests: run only the affected Playwright test, not the full suite.
- No geometry change: do not weld, add or remove any grass, stone or wall mesh.
- No CHANGELOG entry: nothing changes for the player.
- Every commit references #1325.
- Watch for name collisions in `game.js`: the hook's local names must not shadow or reuse a top-level name.

## Review Focus

- **Back faces:** a ray that meets a face the renderer culls (`FrontSide` seen from behind) must not count as a hit; the hook keeps each source material's `side`.
- **Portal view:** the open tunnel mouth is legitimately sky. Only elevations ≥ 30° are asserted (the portal needs < 24°: 12 m ceiling, ≥ 27 m away); a lower elevation would make the test flaky-red by design.
- **Hidden groups:** meshes under an invisible parent (`CAVE_MODE.group` when the cave look is off) are skipped; the hook checks visibility up the parent chain, not only `o.visible`.
- **Instanced meshes** (trees) and the sky dome are skipped; trees on the lid must not hide a hole.
- **Speed:** the hook crops to the box once per call; raycasting the merged world meshes directly took > 15 min.

---

### Task 1: `sceneRayFirst` hook, the inside test and the lid comment

**Files:**
- Modify: `game.js` next to `window.__mm.rayFirst` (~line 5937): add `window.__mm.sceneRayFirst`.
- Modify: `game.js` at the lid build (`if (HIDE) { // #102: the hill's own surface back over the roofed part`, ~line 2448): add a one-line comment.
- Test: `tests/test_hideout.py`: add `test_no_sky_through_the_hideout_from_inside`.

**Interfaces:**
- Produces `window.__mm.sceneRayFirst(rays, box)`:
  - `rays`: array of `[ox, oy, oz, dx, dy, dz, far]` (direction need not be normalised).
  - `box`: `[x0, x1, z0, z1]`.
  - Returns an array, one entry per ray: `{ role, dist, y }` of the first hit, or `null`.
  - Builds the local copies once per call: every mesh with `isMesh`, not `isInstancedMesh`, visible along its whole parent chain, not named `sky`, whose world bounding box meets `box`; keep the triangles (world space, `matrixWorld` applied) whose centroid lies in `box`; one `THREE.Mesh` per source with `MeshBasicMaterial({ side })` copied from the source material (first entry for a material array) and `userData.role = source.userData.role || source.name || source.type`. Dispose the local geometries before returning.

- [ ] **Step 1: Write the failing test** in `tests/test_hideout.py` (reuses `open_page`, `HEADING`, `needs_world`):

```python
@needs_world
def test_no_sky_through_the_hideout_from_inside(server):
    """#1325: the lid's and the floor's grass rims are open edges by design (the stone ceiling and walls close the cave). From
    2 m over the floor in the hall and down T1, every ray at 30 degrees or steeper hits something: no sky through the hideout."""
    with sync_playwright() as p:
        br, page, errors = open_page(p, server)
        h = page.evaluate("() => window.__mm.hideout()")
        cx, cz = h["centre"]; ux, uz = math.cos(HEADING), math.sin(HEADING)
        pts = [(cx + 12, cz), (cx - 12, cz), (cx, cz + 12), (cx, cz - 12)] + [(cx - ux * s, cz - uz * s) for s in (30, 50, 70)]
        ys = page.evaluate("(pts) => pts.map(([x, z]) => window.__mm.terrainAt(x, z) + 2)", pts)
        rays = []
        for (x, z), y in zip(pts, ys):
            for k in range(24):
                for el in (30, 45, 60, 80):
                    a, e = 2 * math.pi * k / 24, math.radians(el)
                    rays.append([x, y, z, math.cos(e) * math.cos(a), math.sin(e), math.cos(e) * math.sin(a), 400])
        hits = page.evaluate("([r, b]) => window.__mm.sceneRayFirst(r, b)", [rays, [-780, -640, 1380, 1600]])
        br.close()
    assert errors == []
    assert len(hits) == 7 * 24 * 4
    through = [r[:6] for r, hit in zip(rays, hits) if hit is None]
    assert through == [], (len(through), through[:6])
    assert any(hit["role"] == "stone" for hit in hits), {hit["role"] for hit in hits}
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 pytest tests/test_hideout.py::test_no_sky_through_the_hideout_from_inside -x`
Expected: FAIL, `TypeError: window.__mm.sceneRayFirst is not a function`.

- [ ] **Step 3: Implement `window.__mm.sceneRayFirst(rays, box)`** in `game.js` per the Interfaces block. Use one `THREE.Raycaster` with `far` per ray and `intersectObjects(locals, false)`.

- [ ] **Step 4: Add the comment** above the lid loop: the lid's rim and the cave floor's rim are open grass edges by design; the stone ceiling and the trough/ring walls close the cave between them, so a grass-only seam check reports them (#1325).

- [ ] **Step 5: Run it and confirm it passes**

Run: the command of Step 2.
Expected: PASS. Measured in the spec: all 384 rays per point hit (`stone`, `tunnelDark`, lift meshes); the whole probe incl. world load took ~2.5 min.

- [ ] **Step 6: Prove the test can fail (do not commit this).** Temporarily replace the stone ceiling push in the lid loop (`push('stone', ceil)`) by nothing and make the ring wall's `lidTop` return `fl + 3`; re-run Step 2's command. Expected: FAIL with rays in `through`. Restore with `git checkout -p game.js` (keep the hook and the comment) and re-run Step 2: PASS. If it stays green, the hook ignores side or visibility; fix the hook, not the test.

- [ ] **Step 7: Re-run the neighbouring hideout tests**

Run: `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 pytest tests/test_hideout.py -k "floor_lid_hall or ring_wall_stays or corridor_edges_are_covered" -x`
Expected: PASS. If red, re-run on `main` first to tell a pre-existing failure from a new one.

- [ ] **Step 8: Commit**

```bash
git add game.js tests/test_hideout.py
git commit -m "test(world): pin no sky through the hideout from inside (#1325)"
```
