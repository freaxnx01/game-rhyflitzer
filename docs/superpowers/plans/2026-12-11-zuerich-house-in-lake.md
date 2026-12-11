# Zuerich houses in water on deck and piles (#1588) - implementation plan

Spec: `docs/superpowers/specs/2026-12-11-zuerich-house-in-lake-design.md`. Buildless PoC under
`poc/webgpu-zuerich/`. Node tests (`node --test tests/poc-zuerich-<x>.test.mjs`) first; the one browser check is
foreground on the GPU browser (`PW_CDP_ENDPOINT`), no SwiftShader fallback. No new dependencies.

### Task 1: pure rule `pileFootprint` and failing tests

**Files:** `poc/webgpu-zuerich/js/zuerich-building-plan.js`, `tests/poc-zuerich-building-plan.test.mjs`

Add `export function pileFootprint(building, waterRings)`; `waterRings` is `[{ level, rings }]` as in `data/global.json`.
Return `{ level }` when every ring vertex and the ring centre lie in one water ring (`pointInRing` from
`zuerich-geom.js`) and `drawnHeight(building) <= 8`, else `null`. Write the tests first: real data (read
`poc/webgpu-zuerich/data/tiles/9_7.json` and `data/global.json` with `fs`) says 611595644 returns level 13.72;
a house with 2 of 4 vertices in water returns null; a 21.7 m house fully in water returns null; a plain land house
returns null. Watch them fail, then implement.

### Task 2: `buildingPlan` places the house on the deck

**Files:** `poc/webgpu-zuerich/js/zuerich-building-plan.js`, `tests/poc-zuerich-building-plan.test.mjs`

`buildingPlan(building, { ..., waterLevelOf })` where `waterLevelOf(building)` returns the level or null (default
`() => null`, so every existing caller and test stays as is). When it returns a level: `base = level + DECK`
(`DECK = 0.35`), `foot = base - 0.4`, `eaves = base + height`, `plan.piles = { bottom: lowest ground under the footprint
(groundRange lo), top: base - 0.4, posts: [[x, z], ...] }` with a post at every ring vertex plus one about every 4 m
along each edge, at most 24 (thin evenly if more). Test: for 611595644 `plan.foot >= 13.72 - 0.1`, `plan.base ===
13.72 + 0.35`, 4 to 24 posts, `piles.bottom < 12`; a land house has `piles === undefined`. Existing tests pass unchanged.

### Task 3: draw the piles

**Files:** `poc/webgpu-zuerich/js/zuerich-buildings.js`, `tests/poc-zuerich-building-plan.test.mjs`

In `buildTileBuildings` build `waterLevelOf = (b) => pileFootprint(b, view.water)?.level ?? null` and pass it through
`layerSteps` to `buildingPlan`. For each plan with `piles`, add one 0.25 m box per post from `bottom` to `top`
into a merged `piles` mesh (one per tile layer, material `materials.get('piles', 'buildings', ...)`: a dark brown
`MeshStandardNodeMaterial`, rough 0.9; follow how `villageRoof` is added with `addMesh`, `zuerich-buildings.js:391`).
Keep the vertex budget accounting (`spend`) like the walls. The node fake `lib` tests must still pass; add one
assertion that a tile with 611595644 produces a `piles` mesh with `posts * 24` vertices.

### Task 4: patrol check `Haus im Wasser`

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

Add `houseInWater: 'Haus im Wasser'` to `KIND_LABELS`. `checkBuilding(building, { ground, mesh, plan, waterLevel })`
(optional new key): when `waterLevel` is a number and `plan.foot < waterLevel - 0.2`, push a finding
`{ kind: 'houseInWater', id, x, z, value, text: 'Wandfuss X m unter dem Wasserspiegel' }`. Wire `waterLevel` where
`scanEntriesSteps` calls `checkBuilding` (`waterLevelAt(view.water, cx, cz)`). Tests: a plan whose foot is 1 m under
level 13.72 gives the finding; the Task 2 plan gives none; existing patrol tests unchanged.

### Task 5: browser check and changelog

**Files:** `CHANGELOG.md`

On the GPU browser (page with `?webgl=1`), `__poc.setPose({x: 200, z: 860, th: 0})`, wait for `__poc.settle()`,
`__poc.lookFrom({x:205,y:26,z:915},{x:238,y:13,z:884})` and `lookFrom({x:262,y:19,z:870},{x:238,y:13,z:884})`:
the hut stands on piles above the water, no wall below the surface, door above the waterline. Run the patrol
over the Utoquai area (or call the check) and confirm no `houseInWater` finding. Add one hand-written `[Unreleased]`
entry (Zurich time stamp, **bold** keywords) saying houses in the lake now stand on **piles**. List in the PR the
partly-in-water buildings left unchanged. Run the touched node test files once; no full Playwright suite.
