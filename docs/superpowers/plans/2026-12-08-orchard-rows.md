# Orchard Rows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Plant Hochstamm fruit trees in straight rows along the long side of every `orchard` farm field (#738).

**Architecture:** A pure `orchardRows(fields, rnd, spec)` in `world.js` places the rows; `trees.js` gets an `orchard` species
mix that is always `fruit`; `game.js` filters the trees like forest trees, gives them trunk colliders and draws them as
their own 512 m tiles through the existing forest tile builder (billboards, LOD, wind, seasons for free), flagged
`orchard: true`.

**Tech Stack:** Vanilla ES modules, three.js r170 (vendored), `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-08-orchard-rows-design.md`

## Global Constraints

- `ORCHARD = { along: 10, across: 12, inset: 4, jitter: 0.6, h: [7, 10], cap: 4000 }` (metres).
- Rows run along the field's long side: frame `a = dx cos dir + dz sin dir`, `b = -dx sin dir + dz cos dir` (`world.js:1548-1551`).
- Only `kind === 'orchard'` fields (LWB and OSM).
- Orchard RNG seeds: placement `rng(738)`, tile jitter `rng(739)`. The forest (`rng(13)`, `rng(31)`) and scattered tree streams must not move.
- Orchard colliders are `treeCollider` (not `forestCollider`), registered after the placement loop.
- No new dependency, no build step; no change to `KINDS`, `SPECIES_WEIGHTS.single|edge|fill`, `FOREST_BUDGET` or the scattered trees.
- `window.__mm.treeLod()`'s existing keys keep their forest-only meaning (`tests/test_trees.py` stays unchanged and green).
- CHANGELOG entry under `[Unreleased]` → `### Added`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, written for the player.

## Review Focus

- A field with a **hole** (one in the real data): no tree inside the hole or within `inset` of its edge — pinned in Task 1 (`orchardRows_hole_keepsTreesOut`).
- A **narrow or tiny** field (narrower than `2 * inset`): no trees, no NaN — pinned in Task 1 (`orchardRows_narrowField_givesNothing`).
- An orchard tree on a **road or the rail** after the in-game filters: `treesOnRoad()`/`treesOnRail()` must include `__ORCHARD` and stay 0 — pinned in Task 2's Playwright test.
- **Original style / caves / below-ground levels**: orchard tiles must hide and show with the forest (`treesVisible`) — pinned in Task 2 (`orchardVisible` is 0 in the Original style).
- A world **without fields** (Ehrendingen, hand layout `L == null`): no crash, `counts.orchard.trees === 0` — pinned in Task 2 by the guard and in Task 3 by the existing Ehrendingen smoke tests staying green.

---

### Task 1: `orchardRows` placement and the `orchard` species mix

**Files:**
- Modify: `world.js` (next to `FOREST_BUDGET`/`forestTrees`, `world.js:1188-1207`)
- Modify: `trees.js:6-10` (`SPECIES_WEIGHTS`)
- Test: `tests/world.test.mjs`, `tests/trees.test.mjs`

**Interfaces:**
- Produces: `export const ORCHARD` (values in Global Constraints);
  `export function orchardRows(fields, rnd, spec = ORCHARD) -> { trees: [[x, z, h], ...], fields: number /* orchard fields seen */, thinned: number }`;
  `SPECIES_WEIGHTS.orchard = { spruce: 0, deciduous: 0, birch: 0, poplar: 0, fruit: 1 }` so `treeSpecies(x, z, 'orchard') === 'fruit'`.

- [ ] **Step 1: Write the failing tests**

In `tests/world.test.mjs` (add `orchardRows, ORCHARD` to the import):

```js
const rect = (w, d, dir = 0, cx = 0, cz = 0) => {   // a w x d rectangle, its long side w along dir
  const c = Math.cos(dir), s = Math.sin(dir);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([a, b]) => [cx + a * c - b * s, cz + a * s + b * c]);
};
const edgeDist = (ring, x, z) => Math.min(...ring.map((p, i) => nearestOnPolyline([p, ring[(i + 1) % ring.length]], x, z).d));
const rowsOf = (trees, dir) => new Set(trees.map(([x, z]) => Math.round((-x * Math.sin(dir) + z * Math.cos(dir)) / 3)));

test('orchardRows_rectangle_gives5RowsOf10AlongTheLongSide', () => {
  const ring = rect(100, 60), r = orchardRows([{ kind: 'orchard', ring, dir: 0 }], rng(1));
  assert.equal(r.trees.length, 50); assert.equal(r.fields, 1); assert.equal(r.thinned, 0);
  assert.equal(rowsOf(r.trees, 0).size, 5);
  for (const [x, z, h] of r.trees) { assert.ok(edgeDist(ring, x, z) >= ORCHARD.inset); assert.ok(h >= 7 && h <= 10); }
});

test('orchardRows_rotatedField_rowsFollowDir', () => {
  const dir = Math.PI / 4, ring = rect(100, 60, dir, 500, -300), r = orchardRows([{ kind: 'orchard', ring, dir }], rng(1));
  assert.equal(r.trees.length, 50);
  assert.equal(rowsOf(r.trees.map(([x, z, h]) => [x - 500, z + 300, h]), dir).size, 5);
});

test('orchardRows_hole_keepsTreesOut', () => {
  const ring = rect(100, 60), hole = rect(20, 20), r = orchardRows([{ kind: 'orchard', ring, holes: [hole], dir: 0 }], rng(1));
  assert.ok(r.trees.length > 0 && r.trees.length < 50);
  for (const [x, z] of r.trees) assert.ok(edgeDist(hole, x, z) >= ORCHARD.inset && !(Math.abs(x) < 10 && Math.abs(z) < 10));
});

test('orchardRows_otherKindsAndNarrowFields_giveNothing', () => {
  assert.equal(orchardRows([{ kind: 'meadow', ring: rect(100, 60), dir: 0 }, { kind: 'vine', ring: rect(100, 60), dir: 0 }], rng(1)).trees.length, 0);
  assert.equal(orchardRows([{ kind: 'orchard', ring: rect(100, 7), dir: 0 }], rng(1)).trees.length, 0);   // narrower than 2 * inset
});

test('orchardRows_overCap_thinsToCapEvenly', () => {
  const r = orchardRows([{ kind: 'orchard', ring: rect(100, 60), dir: 0 }], rng(1), { ...ORCHARD, cap: 20 });
  assert.equal(r.trees.length, 20); assert.equal(r.thinned, 30);
});

test('orchardRows_sameSeed_sameTrees', () => {
  const f = [{ kind: 'orchard', ring: rect(80, 50, 0.3), dir: 0.3 }];
  assert.deepEqual(orchardRows(f, rng(7)), orchardRows(f, rng(7)));
});
```

In `tests/trees.test.mjs`:

```js
test('treeSpecies_orchardKind_isAlwaysFruit', () => {
  for (let i = 0; i < 500; i++) assert.equal(treeSpecies(i * 3.7, i * -5.3, 'orchard'), 'fruit');
  assert.deepEqual(KINDS, ['single', 'edge', 'fill']);   // orchard is its own one-species mix, not a forest kind
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/world.test.mjs tests/trees.test.mjs`
Expected: FAIL — `orchardRows` is not exported; `Unknown tree kind 'orchard'`.

- [ ] **Step 3: Implement**

`trees.js`: add `orchard: { spruce: 0, deciduous: 0, birch: 0, poplar: 0, fruit: 1 }` to `SPECIES_WEIGHTS` with a `// #738` comment (the orchard rows: Hochstamm only; not in KINDS, which are the forest/scatter mixes).

`world.js`: `ORCHARD` and `orchardRows` next to `forestTrees`, with a `// #738` comment. Per orchard field: centre = vertex mean of the outer ring; project every outer-ring vertex into `(a, b)`; `na = max(0, floor((maxA - minA - 2 * inset) / along) + 1)`, same for `nb` with `across`; grid points `a = (minA + maxA) / 2 + (i - (na - 1) / 2) * along`, likewise `b`; jitter both by `(rnd() - 0.5) * 2 * jitter`; back to world `x = cx + a cos dir - b sin dir`, `z = cz + a sin dir + b cos dir`; height `h[0] + rnd() * (h[1] - h[0])`. Draw the two jitter values and the height for **every** grid point (kept or not), so the stream does not depend on the filter. Keep the point if `inRing(outer)`, in no hole, and `ringDist(ring, x, z) >= inset` for the outer ring and every hole (both helpers already in `world.js:44,52`). Cap: the same even-thinning expression as `forestTrees` (`world.js:1204-1206`).

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/`
Expected: PASS, the whole node suite green.

- [ ] **Step 5: Commit**

```bash
git add world.js trees.js tests/world.test.mjs tests/trees.test.mjs
git commit -m "feat(world): place Hochstamm fruit trees in rows on orchard fields (#738)"
```

### Task 2: Orchard trees in the world stage, drawn as their own tiles

**Files:**
- Modify: `game.js:6` (world.js import: add `orchardRows`)
- Modify: `game.js:2851-2860` (after the forest block: placement, filters, colliders, counts)
- Modify: `game.js:3285-3305` (extract `treeTile`, add orchard tiles)
- Modify: `game.js:3318` (`treeLod`), `game.js:3327` (`treeSpecies`), `game.js:5956,5961` (`treesOnRail`, `treesOnRoad`)
- Test: `tests/test_trees.py`

**Interfaces:**
- Consumes: `orchardRows(fields, rnd)`, `ORCHARD` (Task 1); `treeSpecies(x, z, 'orchard')`.
- Produces: `window.__ORCHARD = [[x, z, h, y, 'orchard'], ...]`;
  `window.__mm.counts.orchard = { fields, placed, thinned, trees, solid }` (always set when the world stage runs; zeros without fields);
  `FOREST_MESHES` entries with `orchard: true`;
  `window.__mm.treeLod()` adds `orchardTiles`, `orchardTrees`, `orchardFine`, `orchardVisible` (orchard entries never count into the existing keys);
  `window.__mm.treeSpecies()` adds `orchard: { fruit: n }`.

- [ ] **Step 1: Write the failing Playwright test** in `tests/test_trees.py`

```python
@needs_world
def test_orchard_rows_stand_on_the_orchard_fields(server):
    """#738: the orchard fields carry Hochstamm fruit trees in rows, solid, off roads and rail, switched with the style."""
    with sync_playwright() as p:
        b, page = open_world(p, server)
        try:
            c = page.evaluate("() => window.__mm.counts.orchard")
            n = page.evaluate("() => window.__mm.treeSpecies()")
            on = page.evaluate("() => [window.__mm.treesOnRoad(), window.__mm.treesOnRail()]")
            page.evaluate("() => window.__mm.setStyle('smooth')"); frames(page, 3)
            smooth = page.evaluate("() => window.__mm.treeLod()")
            page.evaluate("() => window.__mm.setStyle('original')"); frames(page, 2)
            original = page.evaluate("() => window.__mm.treeLod()")
        finally:
            b.close()
    assert c["fields"] >= 70 and 1000 <= c["trees"] <= 4000 and c["solid"] == c["trees"], c
    assert n["orchard"] == {"fruit": c["trees"]}, n
    assert on == [0, 0], on
    assert smooth["orchardTrees"] == c["trees"] and smooth["orchardTiles"] > 0 and smooth["orchardVisible"] == smooth["orchardTiles"], smooth
    assert original["orchardVisible"] == 0, original
```

- [ ] **Step 2: Run to verify it fails**

Run: `pytest tests/test_trees.py::test_orchard_rows_stand_on_the_orchard_fields -v`
Expected: FAIL — `counts.orchard` is undefined (`TypeError`/`KeyError`).

- [ ] **Step 3: Placement, filters and colliders** (`game.js`, right after `window.__FOREST = FOREST_TREES;`)

`ORCHARD_TREES = []`; when `L && L.fields.length`: `placed = orchardRows(L.fields, rng(738))`; keep each `[x, z, h]` that passes exactly the forest filter chain at `game.js:2856` (`free(x, z, 2) && railDist(x, z) > 7 && streamH(x, z) === -Infinity && !(HIDE && inHideout(x, z)) && PARKING.clear(x, z, TREE_CROWN * h)`) as `[x, z, h, 0, 'orchard']`; after the loop `addSolid(treeCollider(x, z, h, terrainH(x, z)))` for each. Set `window.__ORCHARD = ORCHARD_TREES` and `window.__mm.counts.orchard = { fields: placed.fields, placed: placed.trees.length, thinned: placed.thinned, trees: ORCHARD_TREES.length, solid: ORCHARD_TREES.length }` (all zeros without fields).

- [ ] **Step 4: Tiles**

Extract the per-tile body of the forest loop (`game.js:3290-3302`, from the `seasonal` line through the `FOREST_MESHES.push`) into `function treeTile(list, frnd)` that returns the entry instead of pushing; `fbill`, `m`, `q`, `c` move to module scope beside it. The forest loop becomes `for (const list of tiles.values()) FOREST_MESHES.push(treeTile(list, frnd));` with the same `frnd = rng(31)`, so the forest is unchanged. Then: for each `t` of `window.__ORCHARD` set `t[3] = terrainH(t[0], t[1])`, group by `tileKey(t[0], t[1], FOREST_BUDGET.tile)` in a separate map, and `const ornd = rng(739); for (const list of otiles.values()) FOREST_MESHES.push({ ...treeTile(list, ornd), orchard: true });`.

- [ ] **Step 5: Debug hooks**

`treeLod`: an `orchard` entry adds to `orchardTiles`, `orchardTrees`, `orchardFine` (when `tier === 'fine'`) and `orchardVisible` (when a tier is visible), then `continue`s — the four forest keys and `visibleSolid` stay forest-only. `treeSpecies`: orchard entries' crowns add into `n.orchard`, not `n.forest`. `treesOnRail`/`treesOnRoad`: add `...(window.__ORCHARD || [])` to the spread.

- [ ] **Step 6: Run the tree tests**

Run: `pytest tests/test_trees.py tests/test_tree_collision.py -v` (in the foreground, generous timeout)
Expected: PASS, including the four existing `test_trees.py` tests unchanged.

- [ ] **Step 7: Commit**

```bash
git add game.js tests/test_trees.py
git commit -m "feat(world): draw the orchard rows as LOD tree tiles with trunk colliders (#738)"
```

### Task 3: Changelog and full suite

**Files:**
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Added`)
- Modify: `docs/11-pipeline-osm.md:154` (one sentence: the game plants `orchard` parcels with fruit-tree rows, spec path)

- [ ] **Step 1: Changelog entry** — newest first under `### Added`, e.g.
  ``- `<TZ=Europe/Zurich date '+%F %H:%M'>` The **orchards** of the Fricktal now stand full of **Hochstamm fruit trees** in neat rows along each field.``

- [ ] **Step 2: Docs sentence** in `docs/11-pipeline-osm.md` after the farm-fields paragraph's first sentence: the game plants `orchard` parcels with Hochstamm rows (10 m x 12 m, `world.js` `orchardRows`), design `docs/superpowers/specs/2026-12-08-orchard-rows-design.md`.

- [ ] **Step 3: Full suite**

Run: `node --test tests/` then `pytest tests/test_trees.py tests/test_tree_collision.py tests/test_fields.py tests/test_smoke.py -x` (foreground)
Expected: all PASS.

- [ ] **Step 4: Commit**

```bash
git add CHANGELOG.md docs/11-pipeline-osm.md
git commit -m "docs(world): changelog and pipeline note for the orchard rows (#738)"
```
