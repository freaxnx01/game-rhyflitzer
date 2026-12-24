# Spring Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** March to May gets its own look: blossoming fruit trees, young leaves, fresh meadows, yellow rapeseed; also selectable in Settings (#2582).

**Architecture:** `spring` becomes a fourth season value in the pure tables of `trees.js` and `world.js`. `game.js` reads those tables already; it additionally draws a blossom texture into the right half of the tree atlas, the mechanism the bare winter trees use. Settings gets one more option.

**Tech Stack:** Vanilla ES modules, three.js, `node --test`, Playwright (pytest). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-23-spring-look-design.md`

## Global Constraints

- **Precondition:** #2581 is on `main`, i.e. `trees.js` exports `SEASONS` and `seasonFromQuery`. If not, stop and report; do not re-implement #2581.
- Season values: `spring`, `green`, `autumn`, `winter`, in this order. `green` stays the value for Summer; never introduce `summer`.
- `green`, `autumn` and `winter` stay bit-identical: same colours, no texture drawn and no shader changed that was not before.
- Never call `rr()` or `rnd()` for the new texture; use a local LCG (#439), or the hand-placed world shifts.
- `isBare` stays winter-only, and so does `TREE_MAT.crown.side = THREE.DoubleSide`.
- `trees.js` and `world.js` stay pure (no DOM, no three.js).
- Do not run browser tests or start Chromium in the pipeline (`AGENT-NOTES.md`, "No SwiftShader"). The PR's `Tests` workflow runs them; say so in the PR.
- Existing tests are changed only where this plan says so: they pin "spring looks like summer", which is what this issue changes.
- Find code by the quoted text, not by line number. If #1954 has landed, `bare`/`isBare` in the billboard code is called `treeSlot`/`billSlot`: add blossom as one more slot there instead of `billHalf`.

## Review Focus

- A player who stored "Summer" (`green`) before this change still gets summer in April (Task 1).
- First and last minute of spring in local time (Task 1).
- A field kind missing in the spring table would be `undefined` and break the world build (Task 1).
- Blossom petals tinted yellowish because the shader takes white texels for trunk (Task 1, `billTints`).
- The unpinned "season follows the date" browser test in March to May (Task 2).

---

### Task 1: Season rule and colour tables

**Files:** `trees.js`, `world.js`, `tests/trees.test.mjs`, `tests/world.test.mjs`

**Interfaces:**
- Consumes: `SEASONS`, `seasonChoiceFrom`, `seasonFromQuery` (#2581).
- Produces:
  - `SEASONS` = frozen `['spring', 'green', 'autumn', 'winter']`; `seasonFor(date)` may return `'spring'`
  - `trees.js`: `isBlossoming(species: string, season: string): boolean`
  - `trees.js`: `billHalf(species: string, season: string): 0 | 1` (1 = the right half of the tree atlas)
  - `world.js`: `SPRING_GRASS: string`, `grassColour(season: string, green: string): string`

- [ ] **Step 1: Change the tests that pin the old rule** in `tests/trees.test.mjs`

- `seasonFor` test: in the month loop expect `'spring'` for `m >= 2 && m <= 4`; replace the "first of March" assertion with the ones below; rename the test accordingly.
- `seasonChoiceFrom_StoredValue_KnownOrAuto`: `SEASONS` is now `['spring', 'green', 'autumn', 'winter']`.

```js
  assert.equal(seasonFor(new Date(2027, 2, 1)), 'spring', 'the first of March');
  assert.equal(seasonFor(new Date(2027, 4, 31, 23, 59)), 'spring', 'the last minute of May');
  assert.equal(seasonFor(new Date(2027, 5, 1)), 'green', 'the first of June');
```

- [ ] **Step 2: Write the new tests**

`tests/trees.test.mjs` (add `isBlossoming`, `billHalf` to the import):

```js
// #2582: spring, March to May -- young leaves, the fruit trees in blossom, the spruce unchanged
const LEAFY_SPRING = ['deciduous', 'birch', 'poplar'];

test('seasonFromQuery_Spring_QueryStoredAndDate', () => {
  const april = new Date(2027, 3, 15, 12), july = new Date(2027, 6, 15, 12);
  assert.equal(seasonFromQuery('', april), 'spring');
  assert.equal(seasonFromQuery('', april, 'green'), 'green', 'a stored Summer stays summer in April');
  assert.equal(seasonFromQuery('', july, 'spring'), 'spring');
  assert.equal(seasonFromQuery('?season=spring', july, 'winter'), 'spring');
});

test('treeColour_Spring_YoungLeavesAndBlossom', () => {
  for (const s of LEAFY_SPRING) {
    const mean = (season) => { let l = 0; for (let i = 0; i < 100; i++) l += treeColour(s, 0.5, 0, i / 100, season)[2] / 100; return l; };
    assert.ok(mean('spring') > mean('green') + 0.05, `${s}: lighter than in summer`);
    for (let i = 0; i < 100; i++) { const h = treeColour(s, 0.5, 0, i / 100, 'spring')[0]; assert.ok(h >= 0.18 && h <= 0.27, `${s}: hue ${h} is yellow-green`); }
  }
  for (let i = 0; i < 100; i++) { const l = treeColour('fruit', 0.5, 0, i / 100, 'spring')[2]; assert.ok(l >= 0.78 && l <= 0.86, `blossom lightness ${l}`); }
  assert.deepEqual(treeColour('spruce', 0.3, 0.6, 0.9, 'spring'), treeColour('spruce', 0.3, 0.6, 0.9));
});

test('billHalf_BareInWinterAndBlossomInSpring_RightHalf', () => {
  for (const s of SPECIES) {
    assert.equal(isBlossoming(s, 'spring'), s === 'fruit', s);
    assert.equal(billHalf(s, 'spring'), s === 'fruit' ? 1 : 0, s);
    assert.equal(billHalf(s, 'winter'), isBare(s, 'winter') ? 1 : 0, s);
    assert.equal(isBare(s, 'spring'), false, s);
    for (const season of ['green', 'autumn', undefined]) { assert.equal(billHalf(s, season), 0, `${s} ${season}`); assert.equal(isBlossoming(s, season), false); }
  }
});

test('billTints_Spring_FreshLeavesAndOneTintForTheWholeBlossomTree', () => {
  for (const u of [0, 0.34, 0.67, 0.999]) {
    const b = billTints('fruit', 'spring', u);
    assert.deepEqual(b.trunk, b.crown, 'white petals fall into the shader\'s trunk branch, so both tints are the same');
    assert.equal(b.crown[0], 1); assert.ok(b.crown[1] >= 0.85 && b.crown[1] <= b.crown[2], `white or pink, never yellow: ${b.crown}`);
    for (const s of LEAFY_SPRING) {
      const t = billTints(s, 'spring', u);
      assert.ok(t.crown[0] > t.crown[1] && t.crown[1] > 1 && t.crown[2] <= 1, `${s}: lighter and yellower (${t.crown})`);
      assert.deepEqual(t.trunk, billShape(s).tint, s);
      assert.equal(billShape(s, 'spring', u).w, billShape(s).w, s);
    }
    assert.deepEqual(billTints('spruce', 'spring', u), billTints('spruce', 'green', u));
  }
});
```

`tests/world.test.mjs` (add `SPRING_GRASS`, `grassColour` to the import):

```js
// #2582: the spring ground -- fresh meadows, yellow rapeseed, young cereal
test('groundColours_fieldColour_grassColour_Spring', () => {
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  assert.deepEqual(groundColours('spring'), { lo: '#7fa24a', mid: '#688c42', hi: '#45633a', floor: '#3d5c32' });
  for (const k of PIPELINE_KINDS) assert.match(fieldColour(k, 'spring'), /^#[0-9a-f]{6}$/, k);
  assert.equal(fieldColour('rapeseed', 'spring'), '#ffe81a');
  for (const k of ['meadow', 'meadowDry', 'pasture', 'orchard']) assert.ok(rgb(fieldColour(k, 'spring'))[1] > rgb(FIELD_KINDS[k].color)[1], `${k}: a lighter green`);
  const [r, g] = rgb(fieldColour('cereal', 'spring')); assert.ok(g > r, 'young cereal is green, not straw');
  assert.equal(fieldColour('nope', 'spring'), undefined);
  assert.equal(grassColour('spring', '#7aa356'), SPRING_GRASS);
  assert.equal(grassColour('winter', '#7aa356'), WINTER_GRASS);
  for (const season of ['green', 'autumn', undefined]) assert.equal(grassColour(season, '#7aa356'), '#7aa356');
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/trees.test.mjs tests/world.test.mjs`
Expected: both files fail with missing exports.

- [ ] **Step 4: Implement `trees.js`**

- `seasonFor`: months 2 to 4 return `'spring'`. `SEASONS` gets `'spring'` first. Correct the comments that say `green` also covers spring.
- `SPECIES_SHAPE` gets `spring` palettes, and `treeColour` uses them (today it only accepts `autumn` and `winter`):

| Species | `spring` (HSL) |
|---|---|
| `deciduous` | `[0.24, 0.52, 0.42], [0.22, 0.50, 0.40], [0.26, 0.46, 0.38]` |
| `birch` | `[0.20, 0.55, 0.48], [0.19, 0.52, 0.50]` |
| `poplar` | `[0.22, 0.48, 0.40], [0.24, 0.45, 0.38]` |
| `fruit` | `[0.12, 0.15, 0.84], [0.10, 0.12, 0.82], [0.96, 0.45, 0.82]` (white, white, pale pink) |

- New `BILL_SPRING`, used by `billShape` the way `BILL_AUTUMN` is:

| Species | Tints |
|---|---|
| `deciduous` | `[2.2, 1.45, 0.9], [1.8, 1.35, 0.8], [2.8, 1.7, 1.0]` |
| `birch` | `[2.8, 1.75, 0.9], [2.4, 1.65, 0.9]` |
| `poplar` | `[2.0, 1.4, 0.85], [1.8, 1.3, 0.8]` |
| `fruit` | `[1, 1, 1], [1, 1, 1], [1, 0.88, 0.91]` (same order as the palette, so a tree is pink in both styles or in none) |

- `isBlossoming`: the species `fruit` in `spring`. `billHalf`: 1 when bare or blossoming.
- `billTints`: a blossoming tree's trunk tint equals its crown tint.

- [ ] **Step 5: Implement `world.js`**

- `GROUND_COLOURS.spring` with the values from the test. `SPRING_GRASS = '#8cbc54'`. `grassColour` returns the winter or spring grass, else its `green` argument.
- `SPRING_FIELD`, used by `fieldColour`:

```js
{ cereal: '#7db548', maize: '#a08058', rapeseed: '#ffe81a', root: '#94805a', fallow: '#a3b35e', bare: '#94734d', meadow: '#9ccc52', meadowDry: '#a9c25a', pasture: '#98c856', orchard: '#8cc04e', vine: '#8a8f5a' }
```

- [ ] **Step 6: Run them to see them pass**

Run: `node --test tests/trees.test.mjs tests/world.test.mjs tests/snow.test.mjs tests/treegeo.test.mjs`
Expected: all pass.

- [ ] **Step 7: Commit**

```bash
git add trees.js world.js tests/trees.test.mjs tests/world.test.mjs
git commit -m "feat(world): spring season rule and colours (#2582)"
```

---

### Task 2: Blossom billboards and spring grass in the game

**Files:** `game.js`, `tests/three_r187_shaders.test.mjs`, `tests/test_trees.py`

**Interfaces:**
- Consumes: `billHalf`, `grassColour` from Task 1.
- Produces: `TEX.treeAtlas` exists in winter and in spring only; `window.__mm.winterLook().billMap` is `'atlas'` in both.

- [ ] **Step 1: Write the failing node test** in `tests/three_r187_shaders.test.mjs`

```js
test('the billboards sample the atlas half whenever an atlas was built (#2582: winter and spring)', () => {
  assert.match(HTML, /if \(TEX\.treeAtlas\) shader\.vertexShader = shader\.vertexShader/);
  assert.match(HTML, /tree: TEX\.treeAtlas \|\| TEX\.tree\b/);
  assert.doesNotMatch(HTML, /isBare\(sp, SEASON\) \? 1 : 0/, 'both billboard builders ask billHalf');
});
```

Run: `node --test tests/three_r187_shaders.test.mjs`
Expected: the new test fails.

- [ ] **Step 2: Write the browser test** in `tests/test_trees.py`, after `test_winter_switch_bares_the_deciduous_trees`

```python
@needs_world
def test_spring_switch_shows_blossom_billboards(server):
    """#2582: ?season=spring -- the billboards sample the atlas (its right half is the blossom), the crowns stay leafy and
    single-sided, there is no snow, and the patched shader compiles."""
    errors = []
    with sync_playwright() as p:
        b, page = open_world(p, server, "?season=spring")
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "WebGLProgram" in m.text else None)
        try:
            page.evaluate("() => window.__mm.setStyle('original')"); frames(page, 2)
            look = page.evaluate("() => ({ ...window.__mm.winterLook(), snow: window.__mm.snow, ground: window.__mm.snowLook().ground })")
        finally:
            b.close()
    assert look["season"] == "spring" and look["billMap"] == "atlas", look
    assert look["crownTris"]["deciduous"] == 80 and look["crownSide"] == 0, look
    assert look["snow"] is False and look["ground"] == "#7fa24a", look
    assert errors == []
```

- [ ] **Step 3: Fix the date test** `test_default_season_follows_the_date`: allow `"spring"`; `billMap` is `"atlas"` in winter and spring, else `"tree"`; `crownSide` is 2 in winter only; the crown triangle check stays for every season but winter.

Run: `python3 -m py_compile tests/test_trees.py`
Expected: no output. The PR's `Tests` workflow runs the browser tests on a GPU runner.

- [ ] **Step 4: Draw the blossom texture** in `game.js`, directly below the `if (SEASON === 'winter') { … }` block that builds `TEX.treeBare`:

```js
// #2582: the fruit trees' blossom, drawn only in spring: TEX.tree with petal dabs over its crown (source-atop keeps the
// silhouette, y < 150 keeps the trunk), about a fifth of the green shows through. Local LCG, never rr() (#439)
if (SEASON === 'spring') {
  TEX.treeBlossom = makeTex(128, 256, (g, w, h) => {
    let s = 2582; const lr = (a, b) => a + (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff * (b - a);
    const petals = ['#fbf7f5', '#f4ebea', '#f6e4e8', '#e4dad8'];
    g.clearRect(0, 0, w, h); g.drawImage(TEX.tree.image, 0, 0); g.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < 260; i++) { g.fillStyle = petals[Math.floor(lr(0, 4))]; g.beginPath(); g.arc(lr(6, 122), lr(18, 140), lr(3, 8), 0, 7); g.fill(); }
  }, { alpha: true });
}
```

Build the atlas once for both seasons: a small function `treeAtlas(right)` with today's two `drawImage` calls, called with `TEX.treeBare` in winter and `TEX.treeBlossom` in spring.

- [ ] **Step 5: Use it**

1. `seasonBillboardShader`: the UV patch runs `if (TEX.treeAtlas)` instead of only in winter.
2. The Original style's texture map: `tree: TEX.treeAtlas || TEX.tree`.
3. Both places that fill the `bare` attribute (single trees and forest tiles) use `billHalf(sp, SEASON)`. Keep the attribute's name; say in its comment that it picks the right atlas half: bare in winter, blossom in spring.
4. The three `SEASON === 'winter' ? WINTER_GRASS : '<green>'` expressions (roundabout island, second island, Smooth `grass`) become `grassColour(SEASON, '<green>')` with their own green.
5. Update imports (drop `WINTER_GRASS` and `isBare` if unused) and the comment above `SEASON`.

- [ ] **Step 6: Run the node tests**

Run: `node --test tests/*.test.mjs`
Expected: all pass.

- [ ] **Step 7: Commit**

```bash
git add game.js tests/three_r187_shaders.test.mjs tests/test_trees.py
git commit -m "feat(world): blossoming fruit trees and fresh grass in spring (#2582)"
```

---

### Task 3: Spring in Settings, changelog

**Files:** `game.js`, `strings.js`, `tests/test_settings.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `SEASONS` with `spring` (Task 1); `SEASON_LABEL` and the `#setseason` select in `game.js` (#2581), which lists `auto` and then `SEASONS`.
- Produces: string key `setSeasonSpring`.

- [ ] **Step 1: Change the browser test** `test_season_choice_applies_after_the_reload` in `tests/test_settings.py`: the labels are now `["Automatic", "Spring", "Summer", "Autumn", "Winter"]` and `["Automatisch", "Frühling", "Sommer", "Herbst", "Winter"]`.

Run: `python3 -m py_compile tests/test_settings.py`
Expected: no output.

- [ ] **Step 2: Add the option:** `setSeasonSpring` before `setSeasonGreen` in `strings.js` (en `Spring`, de `Frühling`) and `spring: 'setSeasonSpring'` in `SEASON_LABEL`. Correct the comments there that say Summer also covers spring.

- [ ] **Step 3: Changelog**, newest first under `## [Unreleased]` → `### Added`, time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Von März bis Mai ist jetzt **Frühling**: Die Hochstammbäume **blühen**, Wiesen und junges Laub sind hellgrün, und der **Raps** leuchtet gelb. In den Einstellungen kannst Du ihn das ganze Jahr wählen.
  - en: March to May is now **spring**: the orchard trees are in **blossom**, meadows and young leaves are light green, and the **rapeseed** glows yellow. You can choose it all year round in Settings.
```

- [ ] **Step 4: Run the node tests**

Run: `node --test tests/*.test.mjs`
Expected: all pass, among them the check that `de` and `en` have the same keys.

- [ ] **Step 5: Commit**

```bash
git add game.js strings.js tests/test_settings.py CHANGELOG.md
git commit -m "feat(settings): offer spring in the season choice (#2582)"
```

In the PR, ask the reviewer to look at `?season=spring` in both styles: the colours were calculated, not viewed.
