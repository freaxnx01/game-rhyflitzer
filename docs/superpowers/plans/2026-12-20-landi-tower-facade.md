# LANDI tower façades Implementation Plan (#2358)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The LANDI silo tower in Eiken looks like the real building: a north block with a taller core, a recessed middle clad in ribbed metal and a south block, all in weathered cast concrete, with a corrugated loading canopy at 7 m, a platform, a roof railing and small dark windows. Proportions are measured on swissSURFACE3D. There is no lettering.

**Architecture:** A pure module `silotower.js` returns the tower as box parts in its own frame (u along the long axis, +u = south; v across, +v = east; y above the tower base). `game.js` `siloTower` maps each part onto the existing `box()` helper. Two new material roles, `silo` and `ribMetal` (Task 2), carry the new canvas textures. Windows, door, beams and railings reuse the `rail` role with dark vertex colours.

**Tech Stack:** Vanilla ES modules, three.js (vendored), `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-20-landi-tower-facade-design.md`

## Global Constraints

- No "Landi" lettering, logo or brand colour band (docs/07-brands-and-permissions.md, #81).
- No `rr()`/`rnd()` call added, removed or moved. The textures use a local LCG (seed 2358) and the window layout is a fixed table.
- The footprint, height and anchor (`data/world_hochrhein.json` `anchors.landmarks.landiTurm`: size 35.4 × 12.6, h 56) do not change. No world rebuild.
- Collision unchanged: the one `addOBB(x, z, w, d, rot, b + h)` stays. `window.__mm.counts.landiTurm = 1` stays.
- The 1952 era keeps the tower hidden (`eraBuild`, `game.js:2981`): don't touch that line.
- `TEX.stone` stays: other buildings still use it.
- Playwright tests run in the foreground. Commit and push before running them.

## Review Focus

- The local→world mapping: +v must come out on the **east** side (the Bahnhofstrasse side, where the canopy is). For rot = 1.4347 the east normal is (0.99, −0.14).
- The anchor stays: the DSM shows the tower ~11 m north of the OSM footprint, but the game places everything from OSM. Don't move it here.
- The two blocks still reach the ground on sloping terrain (sunk 3 m below the base, as today).
- Smooth style: `silo` and `ribMetal` get flat colours and are in the "no vertex colours" list, so no part draws black or white.

---

### Task 1: `silotower.js` pure parts module

**Files:** `silotower.js`, `tests/silotower.test.mjs`

**Interfaces:**
- Produces: `siloTowerParts(w, d, h) -> Array<{ name, u, v, y, lu, lv, h, role, c, dark }>`, where `role` ∈ `SILO_ROLES = ['silo', 'ribMetal', 'rail']` and `c` is `'#rrggbb'`.
- Produces: `siloToWorld(X, Z, rot, u, v) -> { x, z }`: `x = X + u·cos(rot) + v·sin(rot)`, `z = Z + u·sin(rot) − v·cos(rot)`.

- [ ] **Step 1: Write the failing tests** (`tests/silotower.test.mjs`)

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siloTowerParts, siloToWorld, SILO_ROLES } from '../silotower.js';

const W = 35.4, D = 12.6, H = 56, EPS = 1e-9;
const parts = siloTowerParts(W, D, H);
const one = (n) => parts.find((p) => p.name === n);
const top = (p) => p.y + p.h;

test('siloTowerParts_realSize_threeBlocksFillTheLengthNorthToSouth', () => {
  const n = one('northBlock'), m = one('middle'), s = one('southBlock');
  assert.ok(n.u < m.u && m.u < s.u, 'north (-u), middle, south (+u)');
  assert.ok(Math.abs(n.lu + m.lu + s.lu - W) < EPS);
  assert.ok(Math.abs(n.u - n.lu / 2 + W / 2) < EPS && Math.abs(s.u + s.lu / 2 - W / 2) < EPS);
  assert.ok(Math.abs(n.u + n.lu / 2 - (m.u - m.lu / 2)) < EPS && Math.abs(m.u + m.lu / 2 - (s.u - s.lu / 2)) < EPS, 'no gaps');
});

test('siloTowerParts_realSize_heightsAndDepthsFromTheDsm', () => {
  assert.equal(top(one('northBlock')), H - 3);
  assert.equal(top(one('core')), H);
  assert.equal(top(one('middle')), H);
  assert.equal(top(one('southBlock')), H + 1);
  assert.equal(one('northBlock').lv, D);
  assert.equal(one('southBlock').lv, D);
  assert.ok(Math.abs(one('middle').lv - 0.55 * D) < EPS);
  assert.equal(one('middle').role, 'ribMetal');
});

test('siloTowerParts_core_sitsInsideTheNorthBlockAndCarriesTheRoofHouse', () => {
  const n = one('northBlock'), c = one('core'), r = one('roofHouse');
  assert.ok(c.u - c.lu / 2 >= n.u - n.lu / 2 - EPS && c.u + c.lu / 2 <= n.u + n.lu / 2 + EPS);
  assert.ok(Math.abs(c.v) + c.lv / 2 <= D / 2 + EPS);
  assert.equal(r.y, top(c));
});

test('siloTowerParts_canopy_isOnTheEastFaceOfTheNorthBlockAt7m', () => {
  const deck = one('canopyDeck'), n = one('northBlock');
  assert.equal(deck.y, 7);
  assert.ok(Math.abs(deck.v - deck.lv / 2 - D / 2) < EPS, 'starts at the east face');
  assert.equal(deck.lv, 7);
  assert.equal(deck.u, n.u);
  assert.equal(deck.role, 'ribMetal');
});

test('siloTowerParts_windows_sitOnTheNorthBlockBelowItsTop', () => {
  const n = one('northBlock'), wins = parts.filter((p) => p.name.startsWith('window'));
  assert.ok(wins.length >= 20);
  for (const p of wins) {
    assert.ok(p.u - p.lu / 2 >= n.u - n.lu / 2 && p.u + p.lu / 2 <= n.u + n.lu / 2, p.name + ' inside the block length');
    assert.ok(top(p) <= top(n), p.name + ' below the roof');
    assert.ok(Math.abs(Math.abs(p.v) - (D / 2 + 0.03)) < EPS, p.name + ' on the east or west face');
  }
});

test('siloTowerParts_everyPart_hasAKnownRoleAndColour', () => {
  for (const p of parts) {
    assert.ok(SILO_ROLES.includes(p.role), p.name);
    assert.match(p.c, /^#[0-9a-f]{6}$/);
    assert.ok(p.lu > 0 && p.lv > 0 && p.h > 0, p.name);
  }
});

test('siloTowerParts_twoCalls_areIdentical', () => {
  assert.deepEqual(siloTowerParts(W, D, H), parts);
});

test('siloToWorld_plusV_isEastForTheRealRotation', () => {
  const rot = 1.4346606451393389, p = siloToWorld(0, 0, rot, 0, 1);
  assert.ok(p.x > 0.95 && Math.abs(p.z) < 0.2, JSON.stringify(p));
  assert.ok(siloToWorld(0, 0, rot, 1, 0).z > 0.95, 'plus u is south');
});
```

- [ ] **Step 2: Run** `node --test tests/silotower.test.mjs`. Expected: FAIL (module missing).

- [ ] **Step 3: Implement** `silotower.js`

```js
// #2358: the LANDI silo tower by Bahnhof Sisseln (#81) as box parts in its own frame. Proportions measured on
// swissSURFACE3D 2020 (tile 2641-1266, docs/superpowers/specs/2026-12-20-landi-tower-facade-design.md): a north block
// (~53 m) with a taller core, a narrow recessed middle clad in ribbed metal, a south block (~57 m); the loading canopy
// and the windows on the east (Bahnhofstrasse) face, after the Street View reference of July 2022.
// u runs along the long axis (+u south), v across (+v east), y up from the tower base. No lettering (docs/07).
// Fixed layout, no random calls: the same tower every load.
export const SILO_ROLES = ['silo', 'ribMetal', 'rail'];
const CONCRETE = '#f2f0ea', CORE = '#e8e5de', METAL = '#ffffff', DARK = '#2f2d2a', FRAME = '#3a3835';
const SINK = 3;   // m below the base, like the other models: the ground falls ~1 m across the footprint (#89)
const NORTH = 0.435, MIDDLE = 0.2, MIDDLE_DEPTH = 0.55, CORE_W = 6, CORE_FROM = 4, CANOPY_Y = 7, CANOPY_OUT = 7;

export function siloToWorld(X, Z, rot, u, v) {
  return { x: X + u * Math.cos(rot) + v * Math.sin(rot), z: Z + u * Math.sin(rot) - v * Math.cos(rot) };
}

const part = (name, u, v, y, lu, lv, h, role, c, dark = 0) => ({ name, u, v, y, lu, lv, h, role, c, dark });
const block = (name, u0, u1, lv, top, role, c) => part(name, (u0 + u1) / 2, 0, -SINK, u1 - u0, lv, top + SINK, role, c, 4.5);

export function siloTowerParts(w, d, h) {
  const n0 = -w / 2, n1 = n0 + NORTH * w, m1 = n1 + MIDDLE * w, s1 = w / 2, uN = (n0 + n1) / 2;
  const core = block('core', n0 + CORE_FROM, n1, CORE_W, h, 'silo', CORE);
  return [
    block('northBlock', n0, n1, d, h - 3, 'silo', CONCRETE),
    core,
    part('roofHouse', core.u, 0, h, 4, 3, 2, 'silo', CORE),
    block('middle', n1, m1, MIDDLE_DEPTH * d, h, 'ribMetal', METAL),
    block('southBlock', m1, s1, d, h + 1, 'silo', CONCRETE),
    part('canopyDeck', uN, d / 2 + CANOPY_OUT / 2, CANOPY_Y, n1 - n0, CANOPY_OUT, 0.4, 'ribMetal', METAL),
    part('canopyBeam', uN, d / 2 + CANOPY_OUT - 0.1, CANOPY_Y - 0.5, n1 - n0, 0.2, 0.5, 'rail', FRAME),
    part('platform', m1 + 3.5, d / 2 + 1.1, 4.5, 6, 2.2, 0.3, 'silo', CONCRETE),
    part('platformRail', m1 + 3.5, d / 2 + 2.15, 5.8, 6, 0.06, 0.06, 'rail', FRAME),
    ...roofRailing((m1 + s1) / 2, s1 - m1, d, h + 1),
    ...northWindows(uN, d),
  ];
}

function roofRailing(u, len, d, top) {
  const out = [
    part('railingN', u - len / 2 + 0.1, 0, top + 1.05, 0.06, d, 0.06, 'rail', FRAME),
    part('railingS', u + len / 2 - 0.1, 0, top + 1.05, 0.06, d, 0.06, 'rail', FRAME),
    part('railingE', u, d / 2 - 0.1, top + 1.05, len, 0.06, 0.06, 'rail', FRAME),
    part('railingW', u, -d / 2 + 0.1, top + 1.05, len, 0.06, 0.06, 'rail', FRAME),
  ];
  for (let i = 0; i <= 6; i++) {
    const at = u - len / 2 + 0.1 + i * (len - 0.2) / 6;
    out.push(part(`railingPostE${i}`, at, d / 2 - 0.1, top, 0.06, 0.06, 1.1, 'rail', FRAME));
    out.push(part(`railingPostW${i}`, at, -d / 2 + 0.1, top, 0.06, 0.06, 1.1, 'rail', FRAME));
  }
  return out;
}

// [face (+1 east, -1 west), sill height m, u offsets from the north block's centre, width, height]
const WINDOWS = [
  [1, 26, [-1.5, 0.5], 1.4, 0.7], [1, 34, [-3, -1, 1, 3], 1.4, 0.7], [1, 44, [-2, 0, 2], 1.4, 0.7],
  [-1, 30, [-2, 0], 1.4, 0.7], [-1, 40, [-1, 1, 3], 1.4, 0.7],
  [1, 1.0, [-5, -2, 2.5, 5], 2.0, 1.4], [1, 4.0, [-5, -2, 2.5, 5], 2.0, 1.4],   // under the canopy: two storeys
];

function northWindows(uN, d) {
  const out = [];
  for (const [s, y, us, ww, wh] of WINDOWS) for (const du of us) out.push(part(`window${out.length}`, uN + du, s * (d / 2 + 0.03), y, ww, 0.06, wh, 'rail', DARK));
  out.push(part('door', uN + 0.4, d / 2 + 0.03, 0, 1.2, 0.06, 2.4, 'rail', FRAME));
  return out;
}
```

- [ ] **Step 4: Run** `node --test tests/silotower.test.mjs` (PASS), then `node --test tests/` (no regressions).
- [ ] **Step 5: Commit**: `feat(world): LANDI tower parts as a pure module (#2358)`

---

### Task 2: `silo` and `ribMetal` textures and roles

**Files:** `game.js`

- [ ] **Step 1:** Next to `TEX.concrete` (`game.js:319`), add:

```js
TEX.silo = makeTex(256, 256, (g, w, h) => {   // #2358: cast concrete of the LANDI tower, an 8 m tile: speckle, formwork every 2.5 m, rain streaks; local LCG (seed 2358), never rr()
  g.fillStyle = '#bdb8ac'; g.fillRect(0, 0, w, h);
  let s = 2358; const lr = (a, b) => a + (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff * (b - a);
  for (let i = 0; i < 1800; i++) { const v = Math.floor(lr(-10, 10)); g.fillStyle = `rgba(${120 + v},${118 + v},${110 + v},.25)`; g.fillRect(lr(0, w), lr(0, h), lr(2, 6), lr(2, 6)); }
  g.fillStyle = 'rgba(70,68,62,.12)'; for (let y = 0; y < h; y += 80) g.fillRect(0, y, w, 2);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(60,58,52,${lr(0.06, 0.16)})`; g.fillRect(lr(0, w), lr(0, h * 0.5), lr(2, 6), lr(h * 0.2, h * 0.8)); }
});
TEX.ribMetal = makeTex(256, 256, (g, w, h) => {   // #2358: plain corrugated sheet, ribs every 8 px (0.125 m on a 4 m tile)
  g.fillStyle = '#cfd3d6'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#b4b9bd'; for (let x = 0; x < w; x += 8) g.fillRect(x, 0, 2, h);
  g.fillStyle = '#e3e6e8'; for (let x = 4; x < w; x += 8) g.fillRect(x, 0, 1, h);
});
```

- [ ] **Step 2:** `STYLES.original.mat`: add `silo: TEX.silo, ribMetal: TEX.ribMetal` to the role → map table.
- [ ] **Step 3:** `STYLES.smooth.mat`: add `silo: '#bdb8ac', ribMetal: '#cfd3d6'` to the `flat` table, and `'silo', 'ribMetal'` to the "no vertex colours" list.
- [ ] **Step 4: Run** `node --test tests/` (no regressions).
- [ ] **Step 5: Commit**: `feat(world): cast-concrete and corrugated-metal materials for the LANDI tower (#2358)`

---

### Task 3: `siloTower` draws the parts

**Files:** `game.js`

- [ ] **Step 1:** `import { siloTowerParts, siloToWorld } from './silotower.js';` next to the other module imports in `game.js` (check that neither name already exists at the top level of `game.js` and `index.html`: a name collision kills the module).
- [ ] **Step 2:** Replace the body of `siloTower` (`game.js:1542`):

```js
function siloTower(x, z, rot, w, d, h) { // #81 LANDI silo tower by Bahnhof Sisseln, #2358 its real façades (silotower.js): north block with core, ribbed middle, south block in cast concrete, loading canopy, platform, windows; no lettering (docs/07); solid
  const b = terrainH(x, z), TILE = { silo: [8, 8], ribMetal: [4, 4], rail: [1, 1] };
  for (const p of siloTowerParts(w, d, h)) {
    const at = siloToWorld(x, z, rot, p.u, p.v);
    box(p.lu, p.h, p.lv, at.x, b + p.y, at.z, rot, col(p.c), p.role, TILE[p.role], p.dark);
  }
  addOBB(x, z, w, d, rot, b + h);
  window.__mm.counts.landiTurm = 1;
}
```

- [ ] **Step 3: Run** `node --test tests/` (no regressions).
- [ ] **Step 4: Commit and push**: `feat(world): draw the LANDI tower from its parts (#2358)`

---

### Task 4: Playwright check and changelog

**Files:** `tests/test_landi_tower.py`, `CHANGELOG.md`

- [ ] **Step 1: Update and extend the test.** In `test_tower_is_built_once_and_its_west_wall_is_concrete`, aim the ray at the **south block's centre** (`u = W/2 − 0.365·W/2`, through `siloToWorld`'s formula) and expect `"silo"` instead of `"stone"`: the material change is this issue. A second ray from 30 m west aimed at the tower centre (`u = 0`, the middle part) expects `"ribMetal"`. Add:

```python
@needs_tower
def test_tower_has_the_loading_canopy_on_its_east_side(server):
    """#2358: rays from 20 m east of the north block, swept through canopy height (6-8 m over the terrain there; the
    base is measured at the tower centre, up to ~1 m away), hit the canopy (deck or edge beam) at least once."""
    import math
    x, z, rot = TOWER["x"], TOWER["z"], TOWER["rot"]
    u = -TOWER["size"][0] / 2 + TOWER["size"][0] * 0.435 / 2   # the north block's centre
    tx, tz = x + u * math.cos(rot), z + u * math.sin(rot)
    fx, fz = tx + 20 * math.sin(rot), tz - 20 * math.cos(rot)
    with sync_playwright() as p:
        br, page = open_page(p, server)
        roles = [page.evaluate(f"() => window.__mm.wallRoleAt({fx}, {fz}, {tx}, {tz}, {6 + i * 0.25})") for i in range(9)]
        br.close()
    assert any(r in ("ribMetal", "rail") for r in roles), roles
```

- [ ] **Step 2:** `CHANGELOG.md` under `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  ``- `<ts>` The **LANDI tower** in Eiken now looks like the real one: two blocks of weathered **cast concrete** joined by a narrow part clad in ribbed metal, a corrugated **loading canopy** over the lane, a small platform, a roof railing and its small windows.``
- [ ] **Step 3: Commit and push**, then run `pytest tests/test_landi_tower.py -x` in the foreground (generous timeout). Expected: PASS.
- [ ] **Step 4: Commit**: `test(world): the LANDI tower's concrete and its canopy (#2358)` (if Step 3 needed changes)
