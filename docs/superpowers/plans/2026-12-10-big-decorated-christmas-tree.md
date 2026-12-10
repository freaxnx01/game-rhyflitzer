# A much bigger, visibly decorated Christmas tree (#1726) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Advent tree at (490, 170) is 30 m tall with a five-tier crown, 200 baubles of 0.8 m, a 420-bulb light garland spiralling from foot to tip, a 3 m star and 8 gift boxes — still 6 draw calls.

**Architecture:** Numbers and placements stay pure in `adventtree.js` (new `crownRadiusAt`, `garlandPoints`; `conePoints` follows the tiered skin). `buildAdventTree()` (`game.js:1375-1394`) swaps the `ConeGeometry` for `tieredCone` from `treegeo.js` and the random lights for the garland. `advent.js:7` scales `keep`/`reach`.

**Tech Stack:** Vanilla JS ES modules (buildless), three.js, `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-big-decorated-christmas-tree-design.md`

## Global Constraints

- No new packages. Draw calls stay ≤ 6 (`tests/test_advent.py:71`).
- No world RNG (`rr()`/`rnd()`) in `adventtree.js`; `conePoints` keeps taking the caller's seeded generator, `garlandPoints` needs none.
- Never edit `tests/test_advent.py` assertions to go green; only its comment on the 14 m reach may say 18 m.
- Commit and push before the Playwright run; run it in the foreground.
- CHANGELOG timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, written for the player.

---

### Task 1: Numbers, tiered silhouette, garland (`adventtree.js`)

**Files:** `adventtree.js`, `tests/adventtree.test.mjs`

**Interfaces:**
- `TREE` gains `tiers`, `segments`, `garlandTurns`; new exports `BAUBLE_R = 0.8`, `LIGHT_R = 0.28`.
- `crownRadiusAt(y, cfg = TREE) -> number` (world height above ground → outer radius, 0 above the tip).
- `garlandPoints(n, cfg = TREE) -> [x, y, z][]`, deterministic.
- `conePoints` unchanged signature, uses `crownRadiusAt`.

- [ ] **Step 1: Failing tests** — in `tests/adventtree.test.mjs` import `crownRadiusAt, garlandPoints, BAUBLE_R, LIGHT_R`; delete the local `radiusAt` helper; replace the hard-coded `120`, `1.2`/`0.5`, `6` with `TREE.baubles`, `STAR.outer`/`STAR.inner`, `TREE.boxes`; add:

```js
test('TREE_IsThirtyMetres_WithAThreeMetreTrunk', () => { assert.equal(TREE.h, 30); assert.equal(TREE.r, 6); assert.equal(TREE.trunkH, 3); });
test('crownRadiusAt_Tiers_WidestTierWins', () => {
  assert.ok(Math.abs(crownRadiusAt(TREE.trunkH) - TREE.r) < 1e-9);
  assert.ok(crownRadiusAt(TREE.trunkH + TREE.h) < 1e-9);
  const y2 = TREE.trunkH + TREE.tiers[1][1] * TREE.h;   // the second tier's foot: wider than the first tier's remnant there
  assert.ok(Math.abs(crownRadiusAt(y2) - TREE.r * TREE.tiers[1][0]) < 1e-9, `${crownRadiusAt(y2)}`);
  assert.ok(crownRadiusAt(y2) > TREE.r * (1 - TREE.tiers[1][1] / TREE.tiers[0][2]));
});
test('garlandPoints_Helix_ClimbsAndWindsTheTurns', () => {
  const pts = garlandPoints(TREE.lights, TREE);
  assert.equal(pts.length, 420);
  let turns = 0, prev = Math.atan2(pts[0][2], pts[0][0]);
  for (let i = 1; i < pts.length; i++) {
    assert.ok(pts[i][1] > pts[i - 1][1], `y climbs at ${i}`);
    const a = Math.atan2(pts[i][2], pts[i][0]); let d = a - prev; if (d < 0) d += Math.PI * 2; turns += d / (Math.PI * 2); prev = a;
  }
  for (const [x, y, z] of pts) assert.ok(Math.hypot(x, z) <= crownRadiusAt(y, TREE) + LIGHT_R + 0.05, `r at y ${y}`);
  assert.ok(turns >= TREE.garlandTurns - 0.1 && turns <= TREE.garlandTurns + 0.1, `turns ${turns}`);
});
```

and change `conePoints_SeededDraw_SitsOnTheConeSurface` to `crownRadiusAt(y, TREE) + 0.05`, `pts.length === TREE.baubles` (200). Run `node --test tests/adventtree.test.mjs` → red (missing exports, 120 ≠ 200).

- [ ] **Step 2: Implement** — `TREE = { h: 30, r: 6, trunkR: 1, trunkH: 3, baubles: 200, lights: 420, boxes: 8, boxR: 7, solid: 3, tiers: [[1, 0, 0.34], [0.84, 0.2, 0.32], [0.66, 0.4, 0.3], [0.46, 0.6, 0.28], [0.26, 0.8, 0.2]], segments: 14, garlandTurns: 7 }`; `export const BAUBLE_R = 0.8, LIGHT_R = 0.28; export const STAR = { outer: 3, inner: 1.3, points: 5 };`

```js
// the crown's outer radius at a world height: the widest of the stacked tiers there (unit tiers [r, y0, h] × TREE.r / TREE.h)
export function crownRadiusAt(y, cfg = TREE) {
  const u = (y - cfg.trunkH) / cfg.h; let best = 0;
  for (const [r, y0, h] of cfg.tiers) if (u >= y0 && u <= y0 + h) best = Math.max(best, cfg.r * r * (1 - (u - y0) / h));
  return best;
}
// n lights on one helix from the foot to the tip, garlandTurns turns, each bulb half outside the skin -- a string, not a scatter
export function garlandPoints(n, cfg = TREE) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n, y = cfg.trunkH + FOOT + t * (cfg.h - FOOT - TIP), a = t * cfg.garlandTurns * Math.PI * 2, rad = crownRadiusAt(y, cfg) * INSET + LIGHT_R;
    return [Math.cos(a) * rad, y, Math.sin(a) * rad];
  });
}
```

`conePoints`: `r = crownRadiusAt(y, cfg) * INSET`; delete `radiusAt`. Update the header comment (tiers, garland). Run the file → green.

### Task 2: Site numbers (`advent.js`)

**Files:** `advent.js`, `tests/advent.test.mjs`

- [ ] **Step 1: Failing test** — add to `tests/advent.test.mjs`:

```js
test('ADVENT_Site_FitsTheThirtyMetreTree', () => {
  assert.equal(ADVENT.keep, 16); assert.equal(ADVENT.reach, 18); assert.equal(ADVENT.near, 60);
  assert.ok(inAdventSite(490 + 15.9, 170)); assert.ok(!inAdventSite(490 + 16.1, 170));
});
```

(import `ADVENT`, `inAdventSite` if missing). Red.

- [ ] **Step 2: Implement** — `advent.js:7`: `reach: 18`, `keep: 16`; the comment above says the keep circle covers the 12 m crown and the 8 m box ring. Green.

### Task 3: The mesh (`game.js`)

**Files:** `game.js`, `tests/test_advent.py`

- [ ] **Step 1: Crown** — in `buildAdventTree()` (`game.js:1378`) replace the `ConeGeometry` with a `BufferGeometry` from `tieredCone(TREE.tiers, TREE.segments)` (import from `./treegeo.js`, already imported at the top for `crownFor` — extend that import), setting `position`/`normal`/`color` like `crownGeometry` (`game.js:3326-3329`), then `geo.scale(TREE.r, TREE.h, TREE.r); geo.translate(0, TREE.trunkH, 0)` (the unit frame is y 0..1, radius 1, so no `position.y` offset: set `crown.position.y = 0`). Material: `MeshLambertMaterial({ vertexColors: true, color: setHSL(...snowTreeHSL([0.36, 0.55, 0.2], SNOW)) })` — the packed grey grain multiplies the green.
- [ ] **Step 2: Decorations** — baubles `IcosahedronGeometry(BAUBLE_R, 1)`; lights `IcosahedronGeometry(LIGHT_R, 0)` placed with `garlandPoints(TREE.lights, TREE)` (no `rng`); star `position.y = TREE.trunkH + TREE.h + 1`; boxes `BoxGeometry(2, 1.7, 2)` body at `[0, 0.85, 0]`, ribbons `BoxGeometry(2.1, 1.75, 0.4)` / `(0.4, 1.75, 2.1)`. Import `BAUBLE_R, LIGHT_R` from `./adventtree.js` (`game.js:15`). Trunk reads `TREE.trunkR`/`trunkH` as today. The comment at `game.js:1374` keeps "six draw calls".
- [ ] **Step 3: Breathing floor** — `game.js:1436`: `0.85 + 0.15 * Math.sin(ADV.t * 2.2)`.
- [ ] **Step 4: Test comment** — `tests/test_advent.py:55`: "within the 18 m reach". No assertion changes.
- [ ] **Step 5: Unit tests** — `node --test tests/adventtree.test.mjs tests/advent.test.mjs tests/landmarks.test.mjs` green.

### Task 4: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] **Step 1** — under `## [Unreleased]` → `### Changed` (create if missing), newest first:

`- \`<TZ=Europe/Zurich date '+%F %H:%M'>\` Der **Weihnachtsbaum** beim Depot ist jetzt **30 m hoch** und voll geschmückt: fünf Astkränze, grosse Kugeln, eine **Lichterkette** in Spiralen um den Baum und ein grösserer Stern.`

### Task 5: Verification

**Files:** none (verification only)

- [ ] **Step 1** — commit, push the branch.
- [ ] **Step 2** — foreground: `python -m pytest tests/test_advent.py -s -v --timeout 900` (Hochrhein world; GPU browser via `PW_CDP_ENDPOINT` if set, SwiftShader otherwise). Expected: `drawCalls <= 6`, `near` false at the J landing, true at (502, 170).
- [ ] **Step 3** — one screenshot from the J landing (`?advent=6`, `window.__mm.jump` to Weihnachtsbaum) attached to the PR: the tiers, the garland and the star are visible at 23 m. If the crown shows its inside (black faces) the tier winding is inverted — check `tieredCone`'s `[apex, next, this]` order was kept, do not flip to `DoubleSide`.
