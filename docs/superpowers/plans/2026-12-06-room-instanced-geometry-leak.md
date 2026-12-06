# Room instanced geometry leak (#457) Implementation Plan

**Goal:** leaving a room frees the geometry of its own instanced meshes (fries stick, Ferris LEDs) and never the shared forest tree geometry.

**Architecture:** tag shared tree meshes in `roomTrees`; `disposeGroup` frees geometry unless tagged. Locate functions by symbol in `game.js` (repo root), not by line.

**Global constraints:** buildless, no new files except one test. Do not touch `m.dispose()` of materials. Run tests in the foreground. Spec: `docs/superpowers/specs/2026-12-06-room-instanced-geometry-leak-design.md`.

---

## Task 1: Failing test and hook

**Files:** create `tests/test_room_geometry_leak.py`; modify `game.js` (debug hooks, next to `window.__mm.fries`).

- [ ] **Step 1: add the hook** in `game.js` right after the `window.__mm.fries = ...` line. `shared` is decided from `TREE_GEO`, independent of the tag:

```js
window.__mm.leaveRoom = (k) => {   // #457: build room k and report, per geometry of the room just left, whether three freed it
  const shared = new Set(['single', 'forest'].flatMap(d => [...Object.values(TREE_GEO[d].crowns), ...Object.values(TREE_GEO[d].trunks)])), rows = [];
  if (ROOM.group) ROOM.group.traverse(o => {
    if (!o.geometry) return;
    const row = { instanced: !!o.isInstancedMesh, shared: shared.has(o.geometry), disposed: false };
    o.geometry.addEventListener('dispose', () => { row.disposed = true; }); rows.push(row);
  });
  ringBuild(ringOf(ROOM.layouts[k].id)); ensureRoom(k);   // as jumpBelow: the ring's levels exist before the room is built
  return rows;
};
```

Check that `ringOf`, `ringBuild`, `ROOM.layouts[k].id` behave as `jumpBelow` uses them; if `ensureRoom` needs no ring, drop the `ringBuild` line.

- [ ] **Step 2: write the test** `tests/test_room_geometry_leak.py`, in the style of `tests/test_gpu_geometry.py` (same `ARGS`, `server` fixture, `READY` waiting for `window.__mm.sim`):

```python
"""#457: leaving a room frees the geometry of its instanced meshes, never the forest's shared tree geometry. Foreground."""
from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && window.__mm.leaveRoom && document.querySelector('#worldstatus')?.textContent"


def test_leaving_a_room_frees_its_own_geometry_and_keeps_the_trees(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_function(READY, timeout=300000)
        page.evaluate("() => window.__mm.leaveRoom(1)")   # build the Atomium room (fries)
        rows = page.evaluate("() => window.__mm.leaveRoom(0)")   # leave it
        b.close()
    own = [r for r in rows if not r["shared"]]
    assert any(r["instanced"] for r in own), rows   # the fries stick: the case under test exists
    assert all(r["disposed"] for r in own), [r for r in own if not r["disposed"]]
    shared = [r for r in rows if r["shared"]]
    assert shared and not any(r["disposed"] for r in shared), shared   # the room trees keep the world's geometry
    assert errors == [], errors
```

- [ ] **Step 3: run it, expect FAIL** (the fries stick is not disposed):
`python -m pytest tests/test_room_geometry_leak.py -x -q` (the one test file only; not the full suite).

## Task 2: The fix

**Files:** modify `game.js` (`roomTrees`, `disposeGroup`).

- [ ] **Step 1: tag the shared meshes.** `roomTrees` becomes:

```js
function roomTrees(group, R) {   // #359: the single trees' species meshes (edge mix), about 1000 trees, no shadows
  const r = rng(278), trees = R.trees.map(([x, z, h]) => [x, z, h, R.y, 'edge']);
  for (const im of speciesMeshes(trees, TREE_GEO.single, trees.map(() => [r(), r()]), false)) { im.userData.sharedGeometry = true; group.add(im); }   // #457: TREE_GEO is the world's too -- disposeGroup must leave it
}
```

- [ ] **Step 2: free the rest.** In `disposeGroup` replace the first line of the traverse body:

```js
    if (o.isInstancedMesh) o.dispose();   // the instance buffers
    if (o.geometry && !o.userData.sharedGeometry) o.geometry.dispose();   // #457: also an instanced mesh's own geometry; the forest's shared tree geometry stays
```

Keep the material loop unchanged. Update the comment above `disposeGroup` to say instanced geometry is freed unless tagged `sharedGeometry`.

- [ ] **Step 3: run the new test, expect PASS:** `python -m pytest tests/test_room_geometry_leak.py -x -q`.

- [ ] **Step 4: run the pure room tests:** `node --test tests/rooms.test.mjs tests/fries.test.mjs tests/ferris.test.mjs`. Do not run the full Playwright suite (about 2 h).

## Task 3: Changelog and commit

**Files:** modify `CHANGELOG.md`.

- [ ] **Step 1:** get the time with `TZ=Europe/Zurich date '+%F %H:%M'` and add under `## [Unreleased]` / `### Fixed` (create the heading if missing), newest first, in the file's existing format:
`- \`<timestamp>\` Walking in and out of the rooms below no longer slowly **uses up graphics memory**.`
- [ ] **Step 2:** commit `fix(world): free the geometry of a room's instanced meshes (#457)`, body: why (InstancedMesh.dispose frees buffers, not geometry; shared tree geometry tagged and kept), `Closes #457`. Open a PR to `main`.
