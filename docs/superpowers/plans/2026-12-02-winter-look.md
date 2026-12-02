# Winter look (#1302): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** December to February the deciduous trees are bare twig crowns, spruce stays green, meadows and fields turn dull yellow-brown; `?season=winter` switches it for tests.

**Architecture:** A third value `'winter'` of `seasonFor`, decided once at world build like autumn. Pure data and geometry in `trees.js` / `treegeo.js` / `world.js` (node-tested); index.html wires `SEASON` into the crown geometry, a billboard atlas + shader uv shift, and the ground colours.

**Spec:** `docs/superpowers/specs/2026-12-02-winter-look-design.md` (every colour value, range and budget lives there; copy them).

## Global Constraints

- Use Test-Driven Development for every task: failing test first, then the minimal code.
- `green` and `autumn` stay bit-identical: no new `rr()`/`rnd()` call, textures untouched, existing tests pass except the one `seasonFor` assertion the spec changes (December is now winter).
- index.html is one module: `grep -n "<name>" index.html` before adding a top-level name (a collision or TDZ hangs the page, all browser tests time out). `SEASON` must be defined **before** `const TEX = {}` (:1289).
- Tests: `node --test tests/*.test.mjs`, then ONE Playwright file (`tests/test_trees.py`) in the foreground; never the full browser suite. Commit and push before the browser test.
- `ERA`/1952 reads no season; keep it so.

## Review Focus

- Spruce in winter keeps today's cone, colour and tint (Tasks 1, 2). `bareCrown` keeps the unit frame so tree sizes do not change (Task 2).
- Green/autumn never get the atlas or a `bare` attribute (Task 3, no-query test). `fieldColour(unknown)` is `undefined` so `fieldMeshes` still skips it (Task 4).

---

### Task 1: the season and the winter palettes (trees.js)

**Files:** `trees.js`, `tests/trees.test.mjs`.
**Produces:** `seasonFor(date)` -> `'winter'|'autumn'|'green'`; `isBare(species, season)`; `SPECIES_SHAPE[s].winter` palettes; `treeColour(.., 'winter')`.

- [ ] Tests (`tests/trees.test.mjs`, after the autumn block): `seasonFor` is `'winter'` for months 11, 0, 1 (15th noon), `'autumn'` 8..10, `'green'` else; `new Date(2026, 11, 1, 0, 0, 0)` winter (edit the existing Dec-1 assertion; the spec changes it), `new Date(2027, 1, 28, 23, 59)` winter, `new Date(2027, 2, 1)` green. `isBare`: true for deciduous/birch/poplar/fruit with `'winter'`, false for spruce, false for every species with `'autumn'`/`'green'`/undefined. Winter palettes (table entries, before jitter): `SPECIES_SHAPE[s].winter` exists for the four, `spruce.winter === undefined`, every entry `h` in 0.05..0.12, `s` in 0.05..0.2, `l` in 0.25..0.46. `treeColour(s, u1, u2, u3, 'winter')` for the four samples hue < 0.15 and saturation <= 0.26 over 200 `u3` (jitter included); `treeColour('spruce', .., 'winter')` deepEquals the green call. `billShape(s, 'winter', u)` deepEquals `billShape(s)` for all species; `billTints(s, 'winter', u)` is `{ crown: billShape(s).tint, trunk: [1, 1, 1] }` for the four bare species and deepEquals the green call for spruce.
- [ ] Run `node --test tests/trees.test.mjs`: fails.
- [ ] `trees.js`: `seasonFor`: `if (m === 11 || m <= 1) return 'winter'`. Add the spec's `winter` arrays to the four species. `treeColour`: `pal = (S[season] && (season === 'autumn' || season === 'winter')) ? S[season] : S.colour` (keep the exact jitter formula). Add `export function isBare(species, season) { return season === 'winter' && !!SPECIES_SHAPE[species].winter; }`. `billShape` unchanged (no `BILL_WINTER`); `billTints`: `trunk: isBare(species, season) ? [1, 1, 1] : billShape(species).tint`.
- [ ] Run the file, then all `node --test tests/*.test.mjs`: pass. Commit `feat(trees): winter season and twig palettes (#1302)`.

### Task 2: the bare crown geometry (treegeo.js)

**Files:** `treegeo.js`, `tests/treegeo.test.mjs`.
**Produces:** `bareCrown(tier, seed)` -> `{ position, normal, color, tris }`; `crownFor(species, tier, season = 'green')`.

- [ ] Tests: `bareCrown('fine', 1).tris === CROWN_BUDGET.fine` (80) and `bareCrown('coarse', 1).tris === CROWN_BUDGET.coarse` (20); arrays `tris * 9` long with unit face normals (reuse the existing `faces`/`vec` helpers); y range `[0, 1]` within 1e-6 and `maxRadius <= 1 + 1e-6`, at least one vertex with radius > 0.6; deterministic (`deepEqual` for the same seed, `notDeepEqual` positions for seeds 1 and 2); colour per vertex equals `0.74 + 0.26 * y + grain` within 0.05 (same `brightness` as the ball); `crownFor('deciduous', t, 'winter')` deepEquals `bareCrown(t, SPECIES.indexOf('deciduous'))`, `crownFor('spruce', t, 'winter')` deepEquals `crownFor('spruce', t)`, `crownFor(s, t)` and `crownFor(s, t, 'autumn')` unchanged for all species (deepEqual to the green call).
- [ ] Run: fails. Implement per spec "Solid trees: the bare crown" (blade widths, counts, angles, lengths are all there); all jitter via `dirHash(dir, seed + i)`; `unit()` then `pack()` as the ball does. Import `isBare` from `./trees.js` for `crownFor`.
- [ ] Run the file and `node --test tests/*.test.mjs`: pass. Commit `feat(trees): bare twig crown geometry for winter (#1302)`.

### Task 3: wire the trees in index.html

**Files:** `index.html` (:1289 TEX, :1328 `TEX.tree`, :3784-3799 `treeGeometries`/`TREE_MAT`, :3816-3890 season + billboards, :4351 `original` tree material), `tests/test_trees.py`.
**Consumes:** Task 1 `isBare`, Task 2 `crownFor(.., SEASON)`.

- [ ] Playwright test first (`tests/test_trees.py`): give `open_world(p, server, query="")` a query argument. New `test_winter_switch_bares_the_deciduous_trees`: open with `?season=winter`, `setStyle('original')`, `frames(page, 2)`, read `window.__mm.winterLook()`: `season == 'winter'`, `crownTris['deciduous'] == 80`, `crownTris['spruce'] == 21` (3 tiers x 7 segments, unchanged), `crownSide == 2` (DoubleSide), `billMap == 'atlas'`. Second test `test_default_season_follows_the_date`: no query; `season in ('green', 'autumn', 'winter')`; when `season != 'winter'`: `billMap == 'tree'`, `crownSide == 0` (FrontSide), `crownTris['deciduous'] == 80` and `crownTris['spruce'] == 21` (the leafy ball and the cone, unchanged); when `season == 'winter'` the first test's assertions hold.
- [ ] index.html: move the `SEASON` const (with its comment) from :3816-3818 to just above `const TEX = {}`; accept `'winter'`. Below `TEX.tree`, only when `SEASON === 'winter'`: `TEX.treeBare` (128x256, local LCG seed 1302 like `TEX.concrete`, spec widths/colours, `{ alpha: true }`) and `TEX.treeAtlas = makeTex(256, 256, (g) => { g.clearRect(0,0,256,256); g.drawImage(TEX.tree.image, 0, 0); g.drawImage(TEX.treeBare.image, 128, 0); }, { alpha: true })`. `crownGeometry(s, tier)` -> `crownFor(s, tier, SEASON)`. After `TREE_MAT`: `if (SEASON === 'winter') TREE_MAT.crown.side = THREE.DoubleSide;`. Rename `autumnBillboardShader` -> `seasonBillboardShader`: guard `if (SEASON === 'green') return m;`, add `attribute float bare;`, after `#include <uv_vertex>` (winter only) `vMapUv.x = vMapUv.x * 0.5 + bare * 0.5;`, `customProgramCacheKey = () => 'tree-' + SEASON`. Add `bareAttribute(count, bare, instanced)` beside `trunkTintAttribute`. Replace the two `SEASON === 'autumn'` conditions (:3853, :3862) by `SEASON !== 'green'` and set `bare` (`isBare(sp, SEASON) ? 1 : 0`) next to `trunkTint`, per plane on `treeBill`, per instance on a forest tile. `original.mat('tree')`: `tree: SEASON === 'winter' ? TEX.treeAtlas : TEX.tree`, call `seasonBillboardShader(m)`. Add `window.__mm.winterLook` as in the spec.
- [ ] `grep -n "SEASON" index.html`: every use below the definition. `node --test tests/*.test.mjs` pass; commit `feat(trees): bare deciduous trees in winter, solid and billboard (#1302)`; push; then `pytest tests/test_trees.py -k "winter_switch or default_season" -x` in the foreground (timeout 600 s). Fix, commit.

### Task 4: winter ground (world.js, index.html)

**Files:** `world.js` (:1471), `tests/world.test.mjs`, `index.html` (:2298, :2988, :3060, :3392, :4354).
**Produces:** `groundColours(season)` -> `{ lo, mid, hi, floor }`; `fieldColour(kind, season)` -> hex | undefined; `export const WINTER_GRASS = '#9a9460'` (world.js).

- [ ] Tests (`tests/world.test.mjs`, after the `FIELD_KINDS` test): `groundColours('green')` and `groundColours(undefined)` deepEqual `{ lo: '#6f8a4a', mid: '#5d7a40', hi: '#3f5a35', floor: '#2f4a2c' }`; `groundColours('winter')` deepEquals the spec row; `fieldColour(k, 'green') === FIELD_KINDS[k].color` for every kind; `fieldColour(k, 'winter')` matches `/^#[0-9a-f]{6}$/`, differs from green for every kind, equals the spec for `cereal`, `bare`, `meadow`; `fieldColour('nope', 'winter') === undefined`.
- [ ] Run: fails. Implement with frozen `WINTER_FIELD` and `GROUND_COLOURS = { green, winter }` tables in world.js; export; add to the index.html import at :1080.
- [ ] index.html: `groundCol` reads `groundColours(SEASON)`; `fieldMeshes` uses `fieldColour(f.kind, SEASON)` for `base` (keep `spec.role`); :3060 scatter colours `SEASON === 'winter' ? ['#a09060', '#8d8a5c'] : ['#b9a86a', '#8fa04e']` (keep the `rnd() < 0.5` call); :2298 and :3392 island colours -> `SEASON === 'winter' ? WINTER_GRASS : <today>`; `smooth.mat` flat map: only `grass` -> `SEASON === 'winter' ? WINTER_GRASS : '#7aa356'` (`field`/`meadow` flat tints stay: they multiply the parcel vertex colour, see spec "Styles").
- [ ] `node --test tests/*.test.mjs` pass; commit `feat(world): winter meadows and fields (#1302)`; push; rerun the two Playwright tests once, foreground.

### Task 5: changelog

- [ ] `CHANGELOG.md`, `[Unreleased] / Added`, newest first, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`:
  `- \`<ts>\` Von **Dezember bis Februar** zeigt die Landschaft **Winter**: Laubbäume stehen kahl, Tannen bleiben grün, Wiesen und Felder sind fahl gelbbraun. Zum Testen \`?season=winter\`.`
- [ ] Commit `docs(changelog): winter look (#1302)`; push.
