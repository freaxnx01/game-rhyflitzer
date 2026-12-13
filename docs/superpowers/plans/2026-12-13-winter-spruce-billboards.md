# Winter trees: no green round crowns (#1954) Implementation Plan

> **For agentic workers:** implement task by task, TDD: write the failing test, watch it fail, implement, watch it pass, commit.

**Goal:** From December to February no tree in either world shows a green round (deciduous-looking) crown. In
the Hochrhein Original style the spruce billboards get a conifer silhouette from a third winter atlas slot. In
the Zürich world the park trees stand bare, and `?season=` works there too.

**Architecture:** Pure helpers in `trees.js` (`seasonFromQuery`, `billSlot`, `BILL_SLOTS`). In `game.js`, a winter-only
`TEX.treeSpruce`, a 3-slot `TEX.treeAtlas`, and the `bare` attribute generalised to `treeSlot`. In
`poc/webgpu-zuerich/js/zuerich-trees.js`, a season argument down to the park crowns plus a bare-crown material.

**Tech Stack:** vanilla ES modules, `node --test` for pure modules and the Zürich fake-three tests, pytest + Playwright
for the Hochrhein browser test.

**Spec:** `docs/superpowers/specs/2026-12-13-winter-spruce-billboards-design.md`

**Root cause (measured, `?season=winter`):** 60 114 of 139 910 forest trees plus 68 single trees are spruces. In the
Original style they sample the leafy half of the winter atlas (`isBare('spruce','winter')` is false), and that half
is `TEX.tree`, a round deciduous crown (`game.js:295`).

## Global Constraints

- Green and autumn must stay bit-identical: no atlas, no new shader patch, no new texture drawn outside winter.
- Never call `rr()` in a texture: local LCG only (#439). The seeded hand layout must not shift.
- `trees.js` stays pure (no DOM, no three.js).
- Run the full node suite after each code task: `node --test tests/`.
- Playwright runs in the **foreground** with a generous timeout; never `run_in_background`.
- CHANGELOG: German entry with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`,
  1–3 bold keywords, keys in `<kbd>`.

---

### Task 1: Pure helpers — `seasonFromQuery`, `billSlot`

**Files:** `trees.js`, `tests/trees.test.mjs`

- [ ] **Step 1: Write the failing tests**

In `tests/trees.test.mjs`, extend the import on line 3 with `SEASONS, seasonFromQuery, BILL_SLOTS, billSlot` and append:

```js
test('seasonFromQuery: a valid ?season= wins over the date, anything else falls back to seasonFor', () => {
  const dec = new Date(2026, 11, 13, 12), jul = new Date(2026, 6, 1, 12);
  assert.deepEqual(SEASONS, ['green', 'autumn', 'winter']);
  assert.equal(seasonFromQuery('?season=green', dec), 'green');
  assert.equal(seasonFromQuery('?season=winter', jul), 'winter');
  assert.equal(seasonFromQuery('?x=1&season=autumn', jul), 'autumn');
  assert.equal(seasonFromQuery('?season=summer', dec), 'winter');
  assert.equal(seasonFromQuery('', jul), 'green');
  assert.equal(seasonFromQuery(undefined, dec), 'winter');
});

test('billSlot: in winter the spruce takes the conifer slot, the bare species the bare slot; other seasons are leafy', () => {
  assert.deepEqual(BILL_SLOTS, { leafy: 0, bare: 1, conifer: 2 });
  assert.equal(billSlot('spruce', 'winter'), BILL_SLOTS.conifer);
  for (const s of ['deciduous', 'birch', 'poplar', 'fruit']) assert.equal(billSlot(s, 'winter'), BILL_SLOTS.bare, s);
  for (const season of ['green', 'autumn']) for (const s of SPECIES) assert.equal(billSlot(s, season), BILL_SLOTS.leafy, `${s} ${season}`);
  for (const s of SPECIES) assert.notEqual(billSlot(s, 'winter'), BILL_SLOTS.leafy, `${s}: no winter billboard samples the leafy texture`);
  assert.throws(() => billSlot('oak', 'winter'));
});
```

- [ ] **Step 2: Run, watch it fail**

`node --test tests/trees.test.mjs` → fails: `seasonFromQuery` / `billSlot` not exported.

- [ ] **Step 3: Implement**

In `trees.js`, below `seasonFor` (line 34):

```js
// #1954: the seasons a ?season= query may force, and the one parser both worlds use: a valid query wins, else the date
export const SEASONS = ['green', 'autumn', 'winter'];
export function seasonFromQuery(search, date) { const q = new URLSearchParams(search || '').get('season'); return SEASONS.includes(q) ? q : seasonFor(date); }
```

Below `isBare` (line 37):

```js
// #1954: the winter atlas slot a billboard samples -- 0 the leafy texture, 1 the bare tree, 2 the spruce cone. Only winter
// has an atlas; in every other season the billboard is the one leafy texture.
export const BILL_SLOTS = Object.freeze({ leafy: 0, bare: 1, conifer: 2 });
export function billSlot(species, season) {
  const S = SPECIES_SHAPE[species]; if (!S) throw new Error(`Unknown tree species '${species}'`);
  if (season !== 'winter') return BILL_SLOTS.leafy;
  if (S.crown === 'cone') return BILL_SLOTS.conifer;
  return isBare(species, season) ? BILL_SLOTS.bare : BILL_SLOTS.leafy;
}
```

- [ ] **Step 4: Run, watch it pass**

`node --test tests/trees.test.mjs`, then `node --test tests/`.

- [ ] **Step 5: Commit** — `fix(world): add season query parser and winter billboard slots (#1954)`

---

### Task 2: Failing browser test — no leafy billboard in winter

**Files:** `tests/test_trees.py`

- [ ] **Step 1: Write the failing test**

In `test_winter_switch_bares_the_deciduous_trees` (`tests/test_trees.py:92`), add after the existing `look` asserts:

```python
    slots = look["billSlots"]   # #1954: billboards per winter atlas slot, single-tree planes plus forest instances
    assert slots["leafy"] == 0, slots   # no winter billboard wears the round leafy crown
    assert slots["conifer"] > 0 and slots["bare"] > 0, slots
```

and after the existing `green` asserts:

```python
    assert green["billSlots"] == {"leafy": 0, "bare": 0, "conifer": 0}, green   # green: no slot attribute at all
```

- [ ] **Step 2: Run, watch it fail**

`python3 -m pytest tests/test_trees.py -k winter_switch -x` (foreground, timeout ≥ 600 s) → `KeyError: 'billSlots'`.

- [ ] **Step 3: Commit** — `test(world): pin winter billboard slots (#1954)`

---

### Task 3: Hochrhein — spruce slot in the winter atlas

**Files:** `game.js`

- [ ] **Step 1: Imports and SEASON**

`game.js:3`: drop `isBare`, add `billSlot, BILL_SLOTS, seasonFromQuery`:

```js
import { SPECIES, treeSpecies, treeParts, treeColour, billShape, billTints, treeHash, lodTier, seasonFor, billSlot, BILL_SLOTS, seasonFromQuery } from './trees.js';
```

(If `seasonFor` has no other use left in `game.js` after the next line, drop it from the import too. Check with `grep -n "seasonFor(" game.js`.)

`game.js:251`:

```js
const SEASON = seasonFromQuery(location.search, new Date());
```

- [ ] **Step 2: The spruce texture and the 3-slot atlas**

Inside the `if (SEASON === 'winter') {` block (`game.js:301`), after `TEX.treeBare = …;` and before the atlas:

```js
  // #1954: the spruce billboard -- a dark tiered cone on TEX.tree's trunk, so a winter spruce no longer wears the leafy
  // ball beside the bare trees. Local LCG (seed 1954), never rr() (#439). Six tiers from the tip at y 10 to the widest at
  // y 214 (half width 62 px); every green texel has g > r, so the billboard shader still reads it as crown, not trunk.
  TEX.treeSpruce = makeTex(128, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    let s = 1954; const lr = (a, b) => a + (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff * (b - a);
    g.fillStyle = '#5a3a22'; g.fillRect(58, 190, 12, 66);   // the trunk as in TEX.tree, showing under the lowest tier
    const tiers = 6, top = 10, foot = 214, halfAt = (y) => 14 + 48 * (y - top) / (foot - top);
    for (let i = 0; i < tiers; i++) {
      const base = top + (foot - top) * (i + 1) / tiers, apex = top + (foot - top) * Math.max(0, i - 0.8) / tiers, half = halfAt(base);
      g.fillStyle = `rgb(${28 + Math.floor(lr(0, 14))},${70 + Math.floor(lr(0, 26))},${40 + Math.floor(lr(0, 16))})`;
      g.beginPath(); g.moveTo(64, apex); g.lineTo(64 + half, base); g.lineTo(64 - half, base); g.closePath(); g.fill();
    }
    for (let i = 0; i < 60; i++) { const y = lr(24, 205); g.fillStyle = 'rgba(70,120,70,.35)'; g.fillRect(64 + lr(-1, 1) * halfAt(y) * 0.7, y, 2, 2); }   // needle highlights
  }, { alpha: true });
```

Replace the atlas line (`game.js:326-327`) with:

```js
  // the atlas: today's leafy texture in slot 0, the bare one in slot 1, the spruce in slot 2 (#1954) -- drawImage only, no RNG
  TEX.treeAtlas = makeTex(384, 256, (g) => { g.clearRect(0, 0, 384, 256); g.drawImage(TEX.tree.image, 0, 0); g.drawImage(TEX.treeBare.image, 128, 0); g.drawImage(TEX.treeSpruce.image, 256, 0); }, { alpha: true });
```

- [ ] **Step 3: The shader and the slot attribute**

In `seasonBillboardShader` (`game.js:3370-3372`) replace the winter patch:

```js
    if (SEASON === 'winter') shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float treeSlot;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv.x = (vMapUv.x + treeSlot) / 3.0;');   // #1954: three slots, trees.js BILL_SLOTS
```

Update the comment block above `seasonBillboardShader` (`game.js:3360-3363`): "a per-tree `treeSlot` attribute picks the atlas slot (leafy, bare, spruce; trees.js `billSlot`)" instead of "a per-tree `bare` attribute shifts u into the bare half".

Rename `bareAttribute` (`game.js:3381-3382`) to `slotAttribute(count, slot, instanced)`, same body, comment: `// #1302/#1954: the per-tree winter atlas slot (0/1/2; per vertex on the merged treeBill, per instance on a forest tile)`.

`game.js:3401` (single trees): replace
`g.setAttribute('bare', bareAttribute(g.attributes.position.count, isBare(sp, SEASON) ? 1 : 0, false));`
with
`g.setAttribute('treeSlot', slotAttribute(g.attributes.position.count, billSlot(sp, SEASON), false));`

`game.js:3425-3426` (forest tiles):

```js
      const trunk = seasonal ? trunkTintAttribute(list.length, [1, 1, 1], true) : null, slot = seasonal ? slotAttribute(list.length, 0, true) : null;   // #1062/#1302/#1954: per tile its own geometry carries the per-tree trunk tint and the atlas slot
      const bill = new THREE.InstancedMesh(seasonal ? fbill.clone().setAttribute('trunkTint', trunk).setAttribute('treeSlot', slot) : fbill, new THREE.MeshBasicMaterial(), list.length);
```

`game.js:3431`: `if (slot) slot.setX(i, billSlot(sp, SEASON));`

Then `grep -n "isBare\|bareAttribute\|'bare'" game.js` must print nothing.

- [ ] **Step 4: The debug hook**

Replace `window.__mm.winterLook` (`game.js:3460`) with:

```js
// #1954: billboards per winter atlas slot -- the single-tree planes (4 vertices each on the merged treeBill) and the forest instances
const billSlotCounts = () => { const n = { leafy: 0, bare: 0, conifer: 0 }, names = Object.keys(BILL_SLOTS), add = (a, step) => { if (a) for (let i = 0; i < a.count; i += step) n[names[a.getX(i)]]++; }; add(treeBill.geometry.getAttribute('treeSlot'), 4); for (const f of FOREST_MESHES) add(f.bill.geometry.getAttribute('treeSlot'), 1); return n; };
window.__mm.winterLook = () => ({ season: SEASON, crownTris: { deciduous: TREE_GEO.single.crowns.deciduous.attributes.position.count / 3, spruce: TREE_GEO.single.crowns.spruce.attributes.position.count / 3 }, crownSide: TREE_MAT.crown.side, billMap: treeBill.material.map === TEX.treeAtlas ? 'atlas' : 'tree', billSlots: billSlotCounts() });
```

(`Object.keys(BILL_SLOTS)` is `['leafy', 'bare', 'conifer']`, in slot order, so `names[slot]` is the slot's name.)

- [ ] **Step 5: Run the tests**

`node --test tests/`, then `python3 -m pytest tests/test_trees.py -x` in the foreground (timeout ≥ 900 s). Task 2's test passes. The other tree tests stay green.

- [ ] **Step 6: Commit and push** — `fix(world): give winter spruce billboards a conifer silhouette (#1954)`

---

### Task 4: Zürich — season and bare park trees

**Files:** `poc/webgpu-zuerich/js/zuerich-trees.js`, `tests/poc-zuerich-tile-mesh.test.mjs`

- [ ] **Step 1: Write the failing test**

In `tests/poc-zuerich-tile-mesh.test.mjs`, add `import { crownFor } from '../treegeo.js';` and append after `trees_materialKeysAndTileCell`:

```js
// #1954: the Zürich park trees follow the season -- bare twig crowns with their own double-sided material in winter, the
// leafy ball and today's material otherwise; ?season= reaches them through ZUERICH_SEASON (trees.js seasonFromQuery)
test('trees_parkCrowns_followTheSeason', () => {
  const id = tileIds.find((key) => view.tile(key).data.parkTrees.length > 0);
  const crownsOf = (season) => {
    const materials = stubCache();
    const group = buildTreesForTile(view.tile(id), view, materials, fakeLib, season);
    const park = group.children.find((child) => child.name === 'park-trees');
    return { keys: materials.keys(), crowns: park.children[2] };
  };
  const winter = crownsOf('winter'), green = crownsOf('green');
  assert.deepEqual([...winter.crowns.geometry.getAttribute('position').array], [...crownFor('deciduous', 'fine', 'winter').position]);
  assert.deepEqual([...green.crowns.geometry.getAttribute('position').array], [...crownFor('deciduous', 'fine', 'green').position]);
  assert.ok(winter.keys.includes('parkTree/crownBare') && !winter.keys.includes('parkTree/crown'), winter.keys.join());
  assert.ok(green.keys.includes('parkTree/crown') && !green.keys.includes('parkTree/crownBare'), green.keys.join());
});
```

`trees_materialKeysAndTileCell` calls `buildTreesForTile(…, fakeLib)` without a season, so it then depends on the date.
Pin it: pass `'green'` as the fifth argument there.

- [ ] **Step 2: Run, watch it fail**

`node --test tests/poc-zuerich-tile-mesh.test.mjs` → the winter crown positions differ (leafy ball) and `parkTree/crownBare` is missing.

- [ ] **Step 3: Implement**

In `zuerich-trees.js`, next to the `crownFor` import:

```js
import { SPECIES_SHAPE, seasonFromQuery } from '../../../trees.js';
```

Below the material imports:

```js
/** #1954: the Zürich world's season, once at load: ?season=green|autumn|winter, else the local date (as the Hochrhein world). */
export const ZUERICH_SEASON = seasonFromQuery(globalThis.location?.search ?? '', new Date());
```

`crownGeometry` (line 98) takes the season:

```js
function crownGeometry(lib = threeLib, season = 'green') {
  const { THREE } = lib;
  const crown = crownFor('deciduous', 'fine', season);
```

Add beside `createBlobMaterial`:

```js
// #1954: a bare winter crown is single-sided twig blades (treegeo.js bareCrown): drawn from both sides, in the game's
// grey-brown deciduous twig colour (trees.js), shaded by the crown's own vertex colours like the leafy one
function createBareCrownMaterial(lib = threeLib) {
  const { THREE } = lib;
  return new THREE.MeshStandardNodeMaterial({ color: new THREE.Color().setHSL(...SPECIES_SHAPE.deciduous.winter[0]), roughness: 1, metalness: 0, vertexColors: true, flatShading: true, side: THREE.DoubleSide });
}
```

`parkTreeSteps(spots, heightOf, materials, cell, lib, season)`: pick the crown's material by season:

```js
  const bare = season === 'winter';
  const crownMaterial = bare ? () => createBareCrownMaterial(lib) : () => {
    const foliage = createFoliageMaterial();
    foliage.vertexColors = true;
    foliage.flatShading = true;
    return foliage;
  };
```

and further down:

```js
  const crownShape = crownGeometry(lib, season);
  if (setupStep()) yield;
  const crowns = instanced('park-tree-crowns', crownShape, materials.get(bare ? 'parkTree/crownBare' : 'parkTree/crown', 'detail', crownMaterial), spots.length, cell, lib);
```

`treeTileSteps(tile, view, materials, lib = threeLib, season = ZUERICH_SEASON)` passes `season` to `parkTreeSteps(…, lib, season)`.
`buildTreesForTile = (tile, view, materials, lib = threeLib, season = ZUERICH_SEASON) => finish(treeTileSteps(tile, view, materials, lib, season))`.
Update the JSDoc of `treeTileSteps`: the materials list gains `parkTree/crownBare` (winter), and `season` defaults to `ZUERICH_SEASON`.

The forest trees (`forestTreeSteps`) are conifer cones and stay as they are.

- [ ] **Step 4: Run, watch it pass**

`node --test tests/poc-zuerich-tile-mesh.test.mjs`, then `node --test tests/`.

- [ ] **Step 5: Commit and push** — `fix(poc): bare Zürich park trees in winter, ?season= in Zürich (#1954)`

---

### Task 5: Changelogs

**Files:** `CHANGELOG.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Fixed` in `CHANGELOG.md` (newest first), with the timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Im Winter stehen die **Tannen** jetzt als **Tannen** da: im Stil Original hatten sie noch die runde, grüne Krone eines **Laubbaums**, sodass ganze Wälder neben den kahlen Bäumen sommerlich aussahen.
  - en: In winter the **spruces** now look like **spruces**: in the Original style they still wore the round green crown of a **deciduous tree**, so whole forests looked like summer next to the bare trees.
```

- [ ] **Step 2:** Under `## [Unreleased]` → `### Fixed` in `poc/webgpu-zuerich/CHANGELOG.md` (create the `### Fixed` heading if missing):

```markdown
- `YYYY-MM-DD HH:MM` Die **Parkbäume** stehen von Dezember bis Februar **kahl**, wie in der Hochrhein-Welt; `?season=winter` und `?season=green` gehen jetzt auch in Zürich.
  - en: The **park trees** stand **bare** from December to February, as in the Hochrhein world; `?season=winter` and `?season=green` now work in Zürich too.
```

- [ ] **Step 3: Commit and push** — `docs(changelog): winter spruces and Zürich park trees (#1954)`

---

### Task 6: Visual check

**Files:** none (verification only)

- [ ] Headless (foreground), `index.html?season=winter`, Original style: `__mm.place(1546, -334)` (Flössergasse) and
  `__mm.place(-1011, 4714)` (Staffelweg). Take a screenshot at each. Behind the houses, no round green crown; the spruces
  read as dark cones, the deciduous trees bare. `?season=green` at the same spot looks as before.
- [ ] Zürich (`poc/webgpu-zuerich/index.html?season=winter`, needs WebGPU or `&webgl=1`): the Lindenhof's park
  trees are bare twig crowns. `?season=green` gives the leafy ball. If no browser can render it here, say so in
  the PR; the node test is the gate.
