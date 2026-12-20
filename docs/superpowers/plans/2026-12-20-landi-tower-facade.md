# LANDI tower façades Implementation Plan (#2358)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The LANDI silo tower in Eiken looks like the real building: a lower silo block and a taller head tower in weathered cast concrete, with a corrugated loading canopy, a ribbed metal cladding strip, a platform, a roof railing and small dark windows. There is no lettering.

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

const W = 35.4, D = 12.6, H = 56;
const parts = siloTowerParts(W, D, H);
const one = (n) => parts.find((p) => p.name === n);

test('siloTowerParts_realSize_headTowerIsTallestAndReachesH', () => {
  const head = one('headTower'), silo = one('siloBlock');
  assert.equal(head.y + head.h, H);
  assert.equal(silo.y + silo.h, H - 6);
  assert.ok(head.u < silo.u, 'the head tower is the north (-u) block');
  for (const p of parts) if (p.name !== 'headHouse') assert.ok(p.y + p.h <= H + 1e-9, p.name);
});

test('siloTowerParts_realSize_blocksFillTheFootprint', () => {
  const head = one('headTower'), silo = one('siloBlock');
  assert.ok(Math.abs(head.lu + silo.lu - W) < 1e-9);
  assert.ok(Math.abs(head.u - head.lu / 2 + W / 2) < 1e-9 && Math.abs(silo.u + silo.lu / 2 - W / 2) < 1e-9);
  assert.equal(silo.lv, D);
});

test('siloTowerParts_realSize_onlyCanopyPlatformAndFacesLeaveTheFootprint', () => {
  const out = new Set(['canopyDeck', 'canopyBeam', 'platform', 'platformRail', 'cladding']);
  for (const p of parts) {
    if (out.has(p.name) || p.name.startsWith('window') || p.name === 'door' || p.name.startsWith('railing')) continue;
    assert.ok(Math.abs(p.u) + p.lu / 2 <= W / 2 + 1e-9 && Math.abs(p.v) + p.lv / 2 <= D / 2 + 1e-9, p.name);
  }
});

test('siloTowerParts_canopy_isOnTheEastFaceAt14m', () => {
  const deck = one('canopyDeck'), head = one('headTower');
  assert.equal(deck.y, 14);
  assert.ok(deck.v - deck.lv / 2 >= head.lv / 2 - 1e-9, 'starts at the east face');
  assert.equal(deck.lv, 9);
  assert.equal(deck.role, 'ribMetal');
});

test('siloTowerParts_everyPart_hasAKnownRoleAndColour', () => {
  for (const p of parts) {
    assert.ok(SILO_ROLES.includes(p.role), p.name);
    assert.match(p.c, /^#[0-9a-f]{6}$/);
    assert.ok(p.lu > 0 && p.lv > 0 && p.h > 0, p.name);
  }
  assert.ok(parts.filter((p) => p.name.startsWith('window')).length >= 12);
});

test('siloTowerParts_twoCalls_areIdentical', () => {
  assert.deepEqual(siloTowerParts(W, D, H), parts);
});

test('siloToWorld_plusV_isEastForTheRealRotation', () => {
  const rot = 1.4346606451393389, p = siloToWorld(0, 0, rot, 0, 1);
  assert.ok(p.x > 0.95 && Math.abs(p.z) < 0.2, JSON.stringify(p));
  const s = siloToWorld(0, 0, rot, 1, 0);
  assert.ok(s.z > 0.95, 'plus u is south');
});
```

- [ ] **Step 2: Run** `node --test tests/silotower.test.mjs`. Expected: FAIL (module missing).

- [ ] **Step 3: Implement** `silotower.js`

```js
// #2358: the LANDI silo tower by Bahnhof Sisseln (#81) as box parts in its own frame, from the Street View reference
// of July 2022: a lower silo block (south) and a taller head tower (north), a loading canopy and windows on the east
// (Bahnhofstrasse) face. u runs along the long axis (+u south), v across (+v east), y up from the tower base.
// No lettering (docs/07). Fixed layout, no random calls: the same tower every load.
export const SILO_ROLES = ['silo', 'ribMetal', 'rail'];
const CONCRETE = '#f2f0ea', HEAD = '#e2dfd8', METAL = '#ffffff', DARK = '#2b2f36', FRAME = '#3a3f47';
const SINK = 3;   // m below the base, like the other models: the ground falls ~1 m across the footprint (#89)

export function siloToWorld(X, Z, rot, u, v) {
  return { x: X + u * Math.cos(rot) + v * Math.sin(rot), z: Z + u * Math.sin(rot) - v * Math.cos(rot) };
}

const part = (name, u, v, y, lu, lv, h, role, c, dark = 0) => ({ name, u, v, y, lu, lv, h, role, c, dark });

export function siloTowerParts(w, d, h) {
  const siloLen = w * 0.62, headLen = w - siloLen, siloTop = h - 6, headD = d - 2;
  const uHead = -w / 2 + headLen / 2, uSilo = w / 2 - siloLen / 2;
  const parts = [
    part('siloBlock', uSilo, 0, -SINK, siloLen, d, siloTop + SINK, 'silo', CONCRETE, 4.5),
    part('headTower', uHead, 0, -SINK, headLen, headD, h + SINK, 'silo', CONCRETE, 4.5),
    part('headHouse', uHead, 0, h, Math.min(9, headLen - 1), Math.max(3, d - 5), 2.5, 'silo', HEAD),
    part('cladding', -w / 2 + headLen + 2, d / 2 + 0.15, 2, 4, 0.3, siloTop - 2 - 2, 'ribMetal', METAL),
    part('canopyDeck', uHead, headD / 2 + 4.5, 14, headLen + 2, 9, 0.4, 'ribMetal', METAL),
    part('canopyBeam', uHead, headD / 2 + 9 - 0.1, 13.5, headLen + 2, 0.2, 0.5, 'rail', FRAME),
    part('platform', uSilo + 2, d / 2 + 1.1, 6, 6, 2.2, 0.3, 'silo', CONCRETE),
    part('platformRail', uSilo + 2, d / 2 + 2.15, 7.3, 6, 0.06, 0.06, 'rail', FRAME),
    ...siloRoofRailing(uSilo, siloLen, d, siloTop),
    ...headWindows(uHead, headD),
  ];
  return parts;
}

function siloRoofRailing(uSilo, siloLen, d, top) {
  const out = [
    part('railingN', uSilo - siloLen / 2 + 0.1, 0, top + 1.05, 0.06, d, 0.06, 'rail', FRAME),
    part('railingS', uSilo + siloLen / 2 - 0.1, 0, top + 1.05, 0.06, d, 0.06, 'rail', FRAME),
    part('railingE', uSilo, d / 2 - 0.1, top + 1.05, siloLen, 0.06, 0.06, 'rail', FRAME),
    part('railingW', uSilo, -d / 2 + 0.1, top + 1.05, siloLen, 0.06, 0.06, 'rail', FRAME),
  ];
  for (let s = 0; s <= siloLen; s += siloLen / 8) {
    out.push(part(`railingPostE${out.length}`, uSilo - siloLen / 2 + s, d / 2 - 0.1, top, 0.06, 0.06, 1.1, 'rail', FRAME));
    out.push(part(`railingPostW${out.length}`, uSilo - siloLen / 2 + s, -d / 2 + 0.1, top, 0.06, 0.06, 1.1, 'rail', FRAME));
  }
  return out;
}

// [face sign (+1 east, -1 west), sill height m, u offsets from the head tower centre]
const SMALL = [[1, 26, [-1.5, 0.5]], [1, 34, [-3, -1, 1, 3]], [1, 44, [-2, 0, 2]], [-1, 30, [-2, 0]], [-1, 40, [-1, 1, 3]]];
const GROUND = [-5, -2, 2.5, 5];

function headWindows(uHead, headD) {
  const out = [], face = (s) => s * (headD / 2 + 0.03);
  for (const [s, y, us] of SMALL) for (const du of us) out.push(part(`window${out.length}`, uHead + du, face(s), y, 1.4, 0.06, 0.7, 'rail', DARK));
  for (const du of GROUND) out.push(part(`window${out.length}`, uHead + du, face(1), 1.0, 2.0, 0.06, 1.4, 'rail', DARK));
  out.push(part('door', uHead + 0.4, face(1), 0, 1.2, 0.06, 2.4, 'rail', FRAME));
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
function siloTower(x, z, rot, w, d, h) { // #81 LANDI silo tower by Bahnhof Sisseln, #2358 its real façades (silotower.js): silo block and head tower in cast concrete, loading canopy, cladding strip, platform, windows; no lettering (docs/07); solid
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

- [ ] **Step 1: Update and extend the test.** In `test_tower_is_built_once_and_its_west_wall_is_concrete`, the expected role becomes `"silo"` (the material change is this issue). Add:

```python
@needs_tower
def test_tower_has_the_loading_canopy_on_its_east_side(server):
    """#2358: rays from 20 m east of the head tower, swept through canopy height (13-15 m over the terrain at the head
    tower; the base is measured at the tower centre, up to ~1 m away), hit the canopy (deck or edge beam) at least once."""
    import math
    x, z, rot = TOWER["x"], TOWER["z"], TOWER["rot"]
    u = -TOWER["size"][0] / 2 + TOWER["size"][0] * 0.38 / 2   # the head tower's centre
    tx, tz = x + u * math.cos(rot), z + u * math.sin(rot)
    fx, fz = tx + 20 * math.sin(rot), tz - 20 * math.cos(rot)
    with sync_playwright() as p:
        br, page = open_page(p, server)
        roles = [page.evaluate(f"() => window.__mm.wallRoleAt({fx}, {fz}, {tx}, {tz}, {13 + i * 0.25})") for i in range(9)]
        br.close()
    assert any(r in ("ribMetal", "rail") for r in roles), roles
```

- [ ] **Step 2:** `CHANGELOG.md` under `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  ``- `<ts>` The **LANDI tower** in Eiken now looks like the real one: a lower silo block and a taller head tower in weathered **cast concrete**, a corrugated **loading canopy** over the lane, a ribbed metal strip, a small platform, a roof railing and its small windows.``
- [ ] **Step 3: Commit and push**, then run `pytest tests/test_landi_tower.py -x` in the foreground (generous timeout). Expected: PASS.
- [ ] **Step 4: Commit**: `test(world): the LANDI tower's concrete and its canopy (#2358)` (if Step 3 needed changes)
