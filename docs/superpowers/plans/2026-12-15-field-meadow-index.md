# Index the meadow and field meshes Implementation Plan (#2147)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The merged `meadow` and `field` roles are drawn indexed (66.1 MB -> about 24 MB GPU), with the same triangles, uv, colour and light.

**Architecture:** A pure `weldTris` in `world.js` (node-tested) builds positions plus an index from the `pts` ids carried on the draped triangles; `fieldGeo` in `game.js` uses it; the `original` style draws the two roles flat-shaded so the stored face normals are no longer needed for the light. `mergeRole` already picks the indexed layout.

**Tech Stack:** Vanilla JS ES modules, `node --test`, Playwright (pytest) in the existing `tests/test_fields.py`.

**Spec:** `docs/superpowers/specs/2026-12-15-field-meadow-index-design.md`

## Global Constraints

- Touch only the `field` / `meadow` builder, their material flag and one test hook. `mergeRole`, `freeCpuCopy`, `pickGeometry`, every other role and `FIELD_TOL` / `FIELD_MIN_EDGE` / `FIELD_STEP` stay as they are.
- No string-key welding (9 s for 830 k triangles); weld by the `pts` id.
- Browser check in the foreground, one file, on the GPU browser: `PW_CDP_ENDPOINT=http://192.168.1.120:9223 python3 -m pytest tests/test_fields.py -k indexed`. Never the full suite.
- CHANGELOG entry: German, indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`.
- Buildless game: no package.json, no framework.

## Review Focus

- Every triangle keeps its corner order and winding (the +y facing fix at `game.js:1206`).
- Clipped band triangles have no `ids` and get their own vertices.
- Only `field` and `meadow` gain `flatShading`; the `smooth` style is unchanged.

---

### Task 1: `weldTris` in `world.js` (TDD)

**Files:** `world.js`, `tests/fieldweld.test.mjs`

- [ ] **Step 1: Write the failing test** in `tests/fieldweld.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weldTris } from '../world.js';

const tri = (a, b, c, ids) => Object.assign([a, b, c], ids ? { ids } : {});
const A = [0, 1, 0], B = [4, 2, 0], C = [0, 3, 4], D = [4, 4, 4];

test('weldTris (#2147): corners with the same id share one vertex, triangles keep order and winding', () => {
  const { pos, index } = weldTris([tri(A, B, C, [0, 1, 2]), tri(B, D, C, [1, 3, 2])]);
  assert.equal(pos.length / 3, 4);
  assert.deepEqual(index, [0, 1, 2, 1, 3, 2]);
  assert.deepEqual(pos.slice(0, 3), A);
  assert.deepEqual(index.map((v) => pos.slice(v * 3, v * 3 + 3)), [A, B, C, B, D, C]);
});

test('weldTris (#2147): a triangle without ids (a band cut) gets its own vertices', () => {
  const { pos, index } = weldTris([tri(A, B, C, [0, 1, 2]), tri(B, D, C)]);
  assert.equal(pos.length / 3, 6);
  assert.deepEqual(index, [0, 1, 2, 3, 4, 5]);
});

test('weldTris (#2147): no triangles, no vertices', () => {
  assert.deepEqual(weldTris([]), { pos: [], index: [] });
});
```

- [ ] **Step 2:** `node --test tests/fieldweld.test.mjs` -> fails (`weldTris` is not exported).
- [ ] **Step 3: Implement** in `world.js`, right after `splitByBands`:

```js
// #2147: positions plus an index for draped triangles. A corner carrying its `pts` id (tri.ids) shares one vertex with every
// other corner of that id; a corner without one (a vertex a crossing band's cut created) keeps its own.
export function weldTris(tris) {
  const pos = [], index = [], byId = [];
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const id = t.ids ? t.ids[k] : undefined;
    let v = id === undefined ? undefined : byId[id];
    if (v === undefined) { v = pos.length / 3; pos.push(t[k][0], t[k][1], t[k][2]); if (id !== undefined) byId[id] = v; }
    index.push(v);
  }
  return { pos, index };
}
```

- [ ] **Step 4:** the test passes; run `node --test tests/world.test.mjs tests/fieldweld.test.mjs`.

### Task 2: `fieldGeo` builds an indexed geometry

**Files:** `game.js`

- [ ] **Step 1:** add `weldTris` to the `./world.js` import on `game.js:6`.
- [ ] **Step 2:** in `fieldMeshes`, tag each draped triangle with its ids (inside the `tris.map`, `game.js:1203-1207`):

```js
    const draped = tris.map(([a, b, c]) => {
      let [ib, ic] = [b, c];
      const A = pts[a], B = pts[b], C = pts[c];
      if ((B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) < 0) [ib, ic] = [c, b];   // face up (+y), as in waterPolys
      return Object.assign([a, ib, ic].map((i) => [pts[i][0], h[i] + up[i], pts[i][1]]), { ids: [a, ib, ic] });   // #2147: the ids let fieldGeo share the corners
    });
```

- [ ] **Step 3:** replace `fieldGeo`'s body (`game.js:1179-1188`):

```js
function fieldGeo(tris, cx, cz, dir, base) {
  const { pos, index } = weldTris(tris), uv = [], colr = [];   // #2147: shared corners, so the merged role is stored indexed
  for (let i = 0; i < pos.length; i += 3) { uv.push(...fieldUV(pos[i], pos[i + 2], cx, cz, dir)); colr.push(base.r, base.g, base.b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
```

- [ ] **Step 4:** `node --check game.js`; open the page once on the GPU browser and confirm an empty console.

### Task 3: Flat shading for the two roles, plus the hook

**Files:** `game.js`

- [ ] **Step 1:** in the `original` style's `mat` (`game.js:4090`) build the Lambert as `new THREE.MeshLambertMaterial({ map, vertexColors: true, flatShading: role === 'field' || role === 'meadow' })` with a comment `// #2147: the face normal the non-indexed mesh stored, now from the derivatives`. The `smooth` style stays.
- [ ] **Step 2:** next to `window.__mm.gpuGeometry` (`game.js:6771`) add `window.__mm.roleFlat = (role) => !!MESH[role]?.material.flatShading;   // #2147`.

### Task 4: Playwright check on the GPU browser

**Files:** `tests/test_fields.py`

- [ ] **Step 1:** add to `tests/test_fields.py`, under `@needs_fields_world`, in the style of the existing test:

```python
@needs_fields_world
def test_meadow_and_field_are_stored_indexed(server):
    """#2147: the two roles share their corners again (main: 2.48 M vertices, 66 MB, no index) and look the same."""
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 320, "height": 180})
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.gpuGeometry && window.__mm.counts && window.__mm.counts.fields && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        g = page.evaluate("() => window.__mm.gpuGeometry()")
        tris = page.evaluate("() => window.__mm.counts.fields.tris")
        flat = page.evaluate("() => [window.__mm.roleFlat('field'), window.__mm.roleFlat('meadow'), window.__mm.roleFlat('grass')]")
        br.close()
    roles = [g[r] for r in ("field", "meadow") if r in g]
    assert roles, g
    for r in roles:
        assert r["index"] >= 2 * r["verts"], r
    assert sum(r["bytes"] for r in roles) <= 0.35 * sum(r["flatBytes"] for r in roles), roles   # expected 0.20-0.25, main 0.61
    drawn = sum(r["index"] for r in roles) // 3
    assert 0.95 * tris <= drawn <= tris, (drawn, tris)                                         # same triangles as before
    assert flat == [True, True, False], flat                                                    # only the two roles are flat-shaded
```

- [ ] **Step 2:** run it on main's `game.js` first (red: `index` is 0), then on the change (green): `PW_CDP_ENDPOINT=http://192.168.1.120:9223 python3 -m pytest tests/test_fields.py -k indexed`.
- [ ] **Step 3:** run the existing field tests once: `-k "drawn_on_the_terrain"` in the same file.

### Task 5: Before/after screenshots, CHANGELOG, PR

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** on the GPU browser (`PW_CDP_ENDPOINT`, never SwiftShader) take one 1920x1080 screenshot at the same spot and camera on main and on the branch, default style `original`, over fields near the Staffelweg (`-1011, 4713`); also with the style `smooth`. Attach both pairs to the PR and quote the `gpuGeometry` numbers (main: 2.48 M vertices, 66.1 MB for `meadow` + `field`).
- [ ] **Step 2:** under `### Changed` in `[Unreleased]` add, with the stamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<stamp>` Die **Felder** und **Wiesen** brauchen rund **40 MB** weniger Grafikspeicher, damit läuft das Spiel auf schwächeren Geräten besser. Aussehen und Licht bleiben gleich.
  - en: The **fields** and **meadows** use about **40 MB** less graphics memory, so the game runs better on weaker devices. Look and lighting stay the same.
```

- [ ] **Step 3:** commit (`perf(world): index the meadow and field meshes again`, `Closes #2147`), open the PR with the before/after numbers and screenshots.
