# Winkelackerstrasse 10 wood house — implementation plan (#2359)

> **For agentic workers:** implement task by task, TDD. Commit **and push** after every task.

**Goal:** draw OSM building 1326045746 (Winkelackerstrasse 10, Sisseln) as its own model: two wood-clad storeys with
blinded windows, a projecting white roof slab, a set-back top floor, a concrete east side, solar-panel railings and a
south-west loggia on the road, instead of the generic plaster gable house.

**Architecture:** the LANDI tower pattern (#2358, `silotower.js`): a pure module `winkelacker10.js` lists box parts in
the house's own frame; `game.js` draws them with `box()` from a hook in `osmBuildingDraw`'s pitched branch, after all
of that branch's seeded `rr()`/`rnd()` draws. Spec: `docs/superpowers/specs/2026-12-20-winkelacker-wood-house-design.md`.

**Global constraints**
- Never call `rr()` or `rnd()` in new code: the seeded sequence must stay the same for every later building. The
  textures use their own LCG.
- The world file is not changed (`roof: gable`, `h` 12 stay); the model replaces the drawing only.
- Edit `game.js` by the text anchors given, not by line numbers (main moves). If PR#2368 (LANDI) has merged, the
  style-table lines also hold `silo`/`ribMetal` entries; insert next to `wood` all the same.
- No lettering, no logos.

### Task 1: the pure layout module

**Files:** `winkelacker10.js`, `tests/winkelacker10.test.mjs`

- [ ] **Step 1: write the failing test** `tests/winkelacker10.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WINKELACKER10, WINKELACKER_ROLES, isWinkelacker10, winkelToWorld, winkelackerParts, winkelackerStreetPoint, windowCentres } from '../winkelacker10.js';

const RECT = [1965.18, -323.04, 17.19, 15.48, -1.7484];   // data/world_hochrhein.json, building 1326045746
const parts = winkelackerParts(RECT);
const byName = (name) => parts.find((p) => p.name === name);
const world = (p) => winkelToWorld(RECT[0], RECT[1], RECT[4], p.u, p.v);

test('isWinkelacker10_matchesOnlyTheOsmId', () => {
  assert.equal(isWinkelacker10({ id: 1326045746 }), true);
  assert.equal(isWinkelacker10({ id: 171822634 }), false);
  assert.equal(isWinkelacker10(null), false);
});

test('winkelackerParts_everyPart_hasFiniteSizesAndAKnownRole', () => {
  assert.ok(parts.length >= 12);
  for (const p of parts) {
    for (const k of ['u', 'v', 'y', 'lu', 'lv', 'h']) assert.ok(Number.isFinite(p[k]), `${p.name}.${k}`);
    assert.ok(p.lu > 0 && p.lv > 0 && p.h > 0, p.name);
    assert.ok(WINKELACKER_ROLES.includes(p.role), `${p.name}: ${p.role}`);
  }
});

test('winkelackerParts_concreteSkins_lieOnTheEastSide', () => {
  for (const name of ['concreteBody', 'concreteAttic']) assert.ok(world(byName(name)).x > RECT[0] + 6, name);
});

test('winkelackerParts_topFloor_standsInTheNorthernPart', () => {
  const a = world(byName('attic'));
  assert.ok(a.z < RECT[1] - 2, `attic z ${a.z}`);   // game z grows to the south
  assert.ok(a.x > RECT[0], `attic x ${a.x}: set back from the west edge`);
});

test('winkelackerParts_loggia_isAtTheSouthWestCorner_onTheRoad', () => {
  const b = world(byName('balcony'));
  assert.ok(b.x < RECT[0] - 3 && b.z > RECT[1] + 3, `balcony ${b.x} ${b.z}`);
});

test('winkelackerParts_heights_matchTheStoreys', () => {
  const top = Math.max(...parts.map((p) => p.y + p.h));   // windows sit below the attic roof
  assert.ok(Math.abs(top - WINKELACKER10.top) < 1e-9, `top ${top}`);
  assert.equal(byName('roofSlab').y, WINKELACKER10.bodyTop);
  const body = byName('bodyMain');
  assert.ok(Math.abs(body.y + body.h - WINKELACKER10.bodyTop) < 1e-9);
  assert.ok(Math.abs(WINKELACKER10.floor0 - body.y - 3) < 1e-9, 'the storey grid starts one 3 m tile above the box foot');
});

test('winkelackerParts_noPart_reachesPastTheSlabOverhang', () => {
  const [, , w, d] = RECT, m = WINKELACKER10.overhang + 1e-9;
  for (const p of parts) {
    assert.ok(Math.abs(p.u) + p.lu / 2 <= w / 2 + m, `${p.name} along u`);
    assert.ok(Math.abs(p.v) + p.lv / 2 <= d / 2 + m, `${p.name} along v`);
  }
});

test('winkelackerStreetPoint_liesOnTheWestFront', () => {
  const s = winkelackerStreetPoint(RECT), p = winkelToWorld(RECT[0], RECT[1], RECT[4], s.u, s.v);
  assert.ok(p.x < RECT[0] - 6, `street point x ${p.x}`);
});

test('windowCentres_keepEveryWindowAMetreFromTheFaceEnds', () => {
  for (const len of [3.5, 7.0, 11.48, 12.19, 15.48, 17.19]) {
    for (const c of windowCentres(len)) assert.ok(Math.abs(c) + 0.9 <= len / 2 - 1.0 + 1e-9, `len ${len}, centre ${c}`);
  }
  assert.equal(windowCentres(15.48).length, 3);
});

test('winkelackerParts_windows_sitOnTheStoreysAndClearOfTheCorners', () => {
  const [, , w, d] = RECT, wins = parts.filter((p) => p.role === 'blindWindow');
  assert.ok(wins.length >= 12, `windows ${wins.length}`);
  for (const p of wins) {
    assert.ok(p.y >= WINKELACKER10.floor0 + 0.9 - 1e-9, `${p.name} sill ${p.y}`);
    if (p.lv < p.lu) assert.ok(Math.abs(p.u) + p.lu / 2 <= w / 2 - 1.0 + 1e-9, `${p.name} near a corner`);
    else assert.ok(Math.abs(p.v) + p.lv / 2 <= d / 2 - 1.0 + 1e-9, `${p.name} near a corner`);
  }
});
```

- [ ] **Step 2: run it, expect failure** (module missing): `node --test tests/winkelacker10.test.mjs`

- [ ] **Step 3: write `winkelacker10.js`** at the repo root:

```js
// #2359: Winkelackerstrasse 10, Sisseln (OSM way 1326045746, built 2021) as box parts in its own frame: two storeys of
// wood-look boards, a projecting white roof slab, a set-back top floor, a concrete east side, solar-panel railings and a
// covered loggia at the south-west corner, open to the road (not to the Hallenbad in the north). Read off the user's photos of 2026-12-20 (swissSURFACE3D 2020 predates the
// house); see docs/superpowers/specs/2026-12-20-winkelacker-wood-house-design.md.
// u runs along the rect's w, v along its d, y up from the base: the ground at the middle of the street (west) front,
// see winkelackerStreetPoint -- the lowest ring ground lies ~1.1 m lower at the back and left the street windows near the ground. Pure: no three.js, no DOM, no
// random calls -- the same house every load.
export const WINKELACKER10 = { id: 1326045746, floor0: 0.6, bodyTop: 6.6, slab: 0.35, overhang: 0.8, atticTop: 9.85, atticSlab: 0.3, top: 10.15 };
export const WINKELACKER_ROLES = ['woodFacade', 'exposedConcrete', 'solarRail', 'plasterWhite', 'blindWindow'];
// the ground floor stands on a 0.6 m plinth, so the 3 m storey grid of the façade tile starts at floor0: the boxes
// reach SINK below the base and SINK + floor0 = 3 m is exactly one tile
const TEXTURED = '#ffffff', WHITE = '#f4f2ee', SINK = 2.4, RAIL = 1.0;
const LOGGIA_S = 5, LOGGIA_E = 4, ATTIC_BACK = 4, ATTIC_SOUTH_END = 1, BALCONY_Y = 3.6;
// windows: separate panels (blinds + sill texture), evenly spread per face, never nearer than END_GAP to a face end
const WIN = { w: 1.8, h: 1.4, sill: 0.9, pitch: 4.5, endGap: 1.0, proud: 0.03 };

export function isWinkelacker10(b) { return !!b && b.id === WINKELACKER10.id; }

// the frame signs: the rect's u axis runs roughly north-south here (rot ~ -100 deg)
const signs = (rot) => ({ n: Math.sin(rot) < 0 ? 1 : -1, e: Math.sin(rot) > 0 ? 1 : -1 });

// the middle of the street (west) front in the frame: game.js stands the house on the ground there
export function winkelackerStreetPoint(rect) {
  const { e } = signs(rect[4]);
  return { u: 0, v: -e * rect[3] / 2 };
}

// window centres along a face of length len: about one per pitch, kept only where the whole window stays endGap clear
export function windowCentres(len) {
  const n = Math.round(len / WIN.pitch), out = [];
  for (let i = 0; i < n; i++) {
    const c = -len / 2 + len * (i + 0.5) / n;
    if (Math.abs(c) + WIN.w / 2 <= len / 2 - WIN.endGap + 1e-9) out.push(c);
  }
  return out;
}

export function winkelToWorld(X, Z, rot, u, v) {
  return { x: X + u * Math.cos(rot) + v * Math.sin(rot), z: Z + u * Math.sin(rot) - v * Math.cos(rot) };
}

// n is the sign of u that points north (-z), e the sign of v that points east (+x). Parts are written in (north, east)
// metres from the centre.
export function winkelackerParts(rect) {
  const [, , w, d, rot] = rect, { n, e } = signs(rot);
  const H = w / 2, Q = d / 2, W = WINKELACKER10;
  const part = (name, a, b, y, la, lb, h, role, c = TEXTURED, dark = 0) => ({ name, u: n * a, v: e * b, y, lu: la, lv: lb, h, role, c, dark });
  const atticN = (H - ATTIC_SOUTH_END) / 2, atticLen = H + ATTIC_SOUTH_END, atticE = ATTIC_BACK / 2, atticW = d - ATTIC_BACK;
  const slabTop = W.bodyTop + W.slab, edge = W.overhang - 0.1, loggiaN = -H + LOGGIA_S / 2;
  return [
    part('bodyMain', LOGGIA_S / 2, 0, -SINK, w - LOGGIA_S, d, W.bodyTop + SINK, 'woodFacade', TEXTURED, 3.1),
    part('bodyCorner', loggiaN, LOGGIA_E / 2, -SINK, LOGGIA_S, d - LOGGIA_E, W.bodyTop + SINK, 'woodFacade', TEXTURED, 3.1),
    part('concreteBody', 0, Q + 0.05, -SINK, w, 0.1, W.bodyTop + SINK, 'exposedConcrete', TEXTURED, 3.1),
    part('roofSlab', 0, 0, W.bodyTop, w + 2 * W.overhang, d + 2 * W.overhang, W.slab, 'plasterWhite', WHITE),
    part('attic', atticN, atticE, slabTop, atticLen, atticW, W.atticTop - slabTop, 'woodFacade'),
    part('concreteAttic', atticN, Q + 0.05, slabTop, atticLen, 0.1, W.atticTop - slabTop, 'exposedConcrete'),
    part('atticRoof', atticN, atticE, W.atticTop, atticLen + 0.6, atticW + 0.6, W.atticSlab, 'plasterWhite', WHITE),
    part('roofRailWest', 0, -Q - edge, slabTop, w + 2 * W.overhang, 0.05, RAIL, 'solarRail'),
    part('roofRailSouth', -H - edge, 0, slabTop, 0.05, d + 2 * W.overhang, RAIL, 'solarRail'),
    part('balcony', loggiaN, -Q + LOGGIA_E / 2, BALCONY_Y, LOGGIA_S, LOGGIA_E, 0.25, 'plasterWhite', WHITE),
    part('balconyRailWest', loggiaN, -Q + 0.05, BALCONY_Y + 0.25, LOGGIA_S, 0.05, RAIL, 'solarRail'),
    part('balconyRailSouth', -H + 0.05, -Q + LOGGIA_E / 2, BALCONY_Y + 0.25, 0.05, LOGGIA_E, RAIL, 'solarRail'),
    part('cornerPost', -H + 0.15, -Q + 0.15, -SINK, 0.25, 0.25, W.bodyTop + SINK, 'plasterWhite', WHITE),
    ...windows(part, H, Q, w, d, slabTop),
  ];
}

// [face, the face line (north for 'N'/'S' faces, east for 'W'), centre along it, length, sill heights]
function windows(part, H, Q, w, d, slabTop) {
  const f0 = WINKELACKER10.floor0 + WIN.sill, f1 = f0 + 3, fa = slabTop + WIN.sill, p = WIN.proud;
  const faces = [
    ['W', -Q - p, LOGGIA_S / 2, w - LOGGIA_S, [f0, f1]],                     // street front, north of the loggia
    ['N', H + p, 0, d, [f0, f1]],
    ['S', -H - p, LOGGIA_E / 2, d - LOGGIA_E, [f0, f1]],                     // behind the loggia's south side
    ['W', -Q + ATTIC_BACK - p, (H - ATTIC_SOUTH_END) / 2, H + ATTIC_SOUTH_END, [fa]],
    ['N', H + p, ATTIC_BACK / 2, d - ATTIC_BACK, [fa]],
    ['S', -ATTIC_SOUTH_END - p, ATTIC_BACK / 2, d - ATTIC_BACK, [fa]],
  ];
  const out = [];
  for (const [face, line, mid, len, sills] of faces) for (const y of sills) for (const c of windowCentres(len)) {
    const name = `window${out.length}`;
    out.push(face === 'W'
      ? part(name, mid + c, line, y, WIN.w, 0.06, WIN.h, 'blindWindow')
      : part(name, line, mid + c, y, 0.06, WIN.w, WIN.h, 'blindWindow'));
  }
  return out;
}

```

- [ ] **Step 4: run it, expect 10 passing:** `node --test tests/winkelacker10.test.mjs`, then the whole node suite
  `node --test tests/*.test.mjs`.
- [ ] **Step 5: commit and push** `feat(world): layout of the Winkelackerstrasse 10 wood house (#2359)`.

### Task 2: the three materials

**Files:** `game.js`

- [ ] **Step 1: add the textures** directly after the line that starts `TEX.wood = makeTex(256, 256,`:

```js
// #2359: Winkelackerstrasse 10 -- wood-look boards, the window panel (lowered grey blinds, white sill), the solar-panel
// railing and the grey concrete east side. Own LCG, never rr(): the seeded sequence stays the same for every later building.
{
  let seed = 2359;
  const lr = (a, b) => { seed = (seed * 1103515245 + 12345) % 2147483648; return a + (b - a) * seed / 2147483648; };
  TEX.woodFacade = makeTex(256, 256, (g, w, h) => {
    for (let x = 0; x < w; x += 16) {
      g.fillStyle = `rgb(${158 + lr(-14, 14) | 0},${96 + lr(-10, 10) | 0},${54 + lr(-8, 8) | 0})`; g.fillRect(x, 0, 16, h);
      g.fillStyle = 'rgba(50,25,10,.45)'; g.fillRect(x, 0, 1, h);
    }
    for (let i = 0; i < 90; i++) { g.fillStyle = 'rgba(70,38,16,.25)'; g.fillRect(lr(0, w), lr(0, h), 1, lr(12, 50)); }
  });
  TEX.blindWindow = makeTex(128, 100, (g, w, h) => {
    g.fillStyle = '#2a2c2e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1c2126'; g.fillRect(4, 4, w - 8, h - 14);
    g.fillStyle = '#767b80'; for (let y = 4; y < 4 + (h - 14) * 0.75; y += 4) g.fillRect(4, y, w - 8, 3);
    g.fillStyle = '#f2f2ee'; g.fillRect(0, h - 6, w, 6);
  });
  TEX.solarRail = makeTex(256, 64, (g, w, h) => {
    g.fillStyle = '#1b2130'; g.fillRect(0, 0, w, h); g.fillStyle = '#3b4456';
    for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 1);
    g.fillStyle = '#c9ccd0'; g.fillRect(0, 0, w, 3);
  });
  TEX.exposedConcrete = makeTex(256, 256, (g, w, h) => {
    g.fillStyle = '#c6c7c4'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) { const v = 180 + lr(-18, 18) | 0; g.fillStyle = `rgba(${v},${v},${v - 2},.35)`; g.fillRect(lr(0, w), lr(0, h), lr(2, 8), lr(2, 8)); }
    g.fillStyle = 'rgba(120,120,118,.5)'; g.fillRect(0, h / 2, w, 1); g.fillRect(w / 2, 0, 1, h);
  });
}
```

- [ ] **Step 2: map the four roles in both styles** (three exact replacements, each anchor occurs once):
  - original style map: `wood: TEX.wood, ` → `wood: TEX.wood, woodFacade: TEX.woodFacade, exposedConcrete: TEX.exposedConcrete, solarRail: TEX.solarRail, blindWindow: TEX.blindWindow, `
  - smooth style flat colours: `wood: '#a8784c', ` → `wood: '#a8784c', woodFacade: '#a0643c', exposedConcrete: '#c6c7c4', solarRail: '#1b2130', blindWindow: '#2a2e33', `
  - smooth style no-vertex-colour list: `'hallBand', 'wood', ` → `'hallBand', 'wood', 'woodFacade', 'exposedConcrete', 'solarRail', 'blindWindow', `
- [ ] **Step 3: check** `node --check game.js` and `node --test tests/*.test.mjs` pass.
- [ ] **Step 4: commit and push** `feat(world): wood boards, solar railing and concrete for the Winkelacker house (#2359)`.

### Task 3: draw the house

**Files:** `game.js`

- [ ] **Step 1: import** — add after the line that starts `import { isBodenacker6,`:

```js
import { isWinkelacker10, winkelackerParts, winkelackerStreetPoint, winkelToWorld, WINKELACKER10 } from './winkelacker10.js';
```

Check first that none of these five names already exists at the top level of `game.js` (`grep -n "winkelacker\|WINKELACKER" game.js` prints only your import): a clash kills the module and every browser test times out.

- [ ] **Step 2: the draw function** — add directly above the line `function osmBuilding(b) {`:

```js
// #2359: Winkelackerstrasse 10 (Sisseln) from its own parts (winkelacker10.js) instead of a plaster gable house:
// wood-clad storeys, a white roof slab, a set-back top floor, a concrete east side, solar railings, a SW loggia on the road.
const WINKELACKER_TILE = { woodFacade: [4, 3], exposedConcrete: [4, 4], solarRail: [2, 1], plasterWhite: [4, 3], blindWindow: [1.8, 1.4] };
function winkelackerHouse(b) {
  const [cx, cz, w, d, rot] = b.rect, s = winkelackerStreetPoint(b.rect), street = winkelToWorld(cx, cz, rot, s.u, s.v);
  const base = terrainH(street.x, street.z);   // on the ground at the street front; the boxes reach 2.4 m below it (the back lies ~1.1 m lower)
  for (const p of winkelackerParts(b.rect)) {
    const { x, z } = winkelToWorld(cx, cz, rot, p.u, p.v);
    box(p.lu, p.h, p.lv, x, base + p.y, z, rot, col(p.c), p.role, WINKELACKER_TILE[p.role], p.dark);
  }
  pushOBB({ x: cx, z: cz, hw: w / 2, hd: d / 2, c: Math.cos(rot), s: Math.sin(rot), h: base + WINKELACKER10.top, bldg: true });
  contactStrip(b.ring);
  window.__mm.counts.winkelacker10 = (window.__mm.counts.winkelacker10 || 0) + 1;
}
```

- [ ] **Step 3: the hook** — in `osmBuildingDraw`, replace the pitched branch's line

```js
    if (landmarkReplaces(b, base)) return;   // #649: after all the branch's rr()/rnd() draws, so every later building keeps its colours
```

with the same line followed by

```js
    if (isWinkelacker10(b)) { winkelackerHouse(b); return; }   // #2359: own model, after the branch's draws
```

(the other `landmarkReplaces` call, in the flat branch, stays as it is).

- [ ] **Step 4: never defer it** — in `const stageTwoHouse = (b) => …` replace `!isBodenacker6(b) &&` with
  `!isBodenacker6(b) && !isWinkelacker10(b) &&`.
- [ ] **Step 5: check** `node --check game.js`, `node --test tests/*.test.mjs`.
- [ ] **Step 6: commit and push** `feat(world): draw Winkelackerstrasse 10 as the wood house (#2359)`.

### Task 4: browser test

**Files:** `tests/test_winkelacker_house.py`

- [ ] **Step 1: write the test** (it fails on main: no `winkelacker10` count, plaster walls):

```python
"""#2359: Winkelackerstrasse 10 (Sisseln) is drawn as its own wood house: wood-clad storeys, a concrete east side
and a set-back top floor over the northern part only.
Slow (Playwright): run in the foreground."""
import json
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
OSM_ID = 1326045746


def _rect():
    if not WORLD.exists():
        return None
    for b in json.loads(WORLD.read_text(encoding="utf-8"))["buildings"]:
        if b.get("id") == OSM_ID:
            return b["rect"]
    return None


RECT = _rect()
needs_house = pytest.mark.skipif(RECT is None, reason="building 1326045746 not in the world file")


def open_page(p, server):
    br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=180000)
    return br, page


def role(page, x, z, tx, tz, up):
    return page.evaluate(f"() => window.__mm.wallRoleAt({x}, {z}, {tx}, {tz}, {up})")


@needs_house
def test_wood_house_has_wood_storeys_concrete_east_side_and_a_southern_top_floor(server):
    """Heights are over the terrain at the ray's target (the house stands on its street front, ~0.2 m above the centre's
    ground). From the west road (20 m) north of the loggia at 1.2 m -- under the ground-floor sills -- the ray hits the
    wood boards; from 11 m east (short of the neighbour beyond) at 2.5 m the concrete skin. At 8.8 m (above the 6.95 m
    slab and its 1 m railing) a ray from the west over the northern part hits the top floor (boards or a window); over
    the southern part there is no top floor to hit."""
    cx, cz = RECT[0], RECT[1]
    with sync_playwright() as p:
        br, page = open_page(p, server)
        count = page.evaluate("() => window.__mm.counts.winkelacker10")
        west = role(page, cx - 20, cz - 3, cx, cz - 3, 1.2)
        east = role(page, cx + 11, cz, cx, cz, 2.5)
        attic_north = role(page, cx - 20, cz - 5, cx, cz - 5, 8.8)
        attic_south = role(page, cx - 20, cz + 6, cx, cz + 6, 8.8)
        br.close()
    assert count == 1, count
    assert west == "woodFacade", west
    assert east == "exposedConcrete", east
    assert attic_north in ("woodFacade", "blindWindow"), attic_north
    assert attic_south not in ("woodFacade", "blindWindow", "exposedConcrete"), attic_south
```

- [ ] **Step 2: run it** `python -m pytest tests/test_winkelacker_house.py -q` (Playwright, slow, foreground). If it
  cannot run in your environment, say so in the PR body; CI's browser job runs it.
- [ ] **Step 3: commit and push** `test(world): the Winkelacker wood house from four rays (#2359)`.

### Task 5: fingerprint and changelog

**Files:** `tests/world_fingerprint/hochrhein.json`, `tests/world_fingerprint/hochrhein-era.json`, `tests/world_fingerprint/hochrhein-future.json`, `CHANGELOG.md`

- [ ] **Step 1: re-record the world fingerprint** — the new house changes the built world, so
  `tests/test_world_fingerprint.py` fails by design until it is re-recorded (PR#2330 and PR#2368 did the same):

```bash
RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py -q
RECORD_WORLD_FINGERPRINT=2 python -m pytest tests/test_world_fingerprint.py -q
python -m pytest tests/test_world_fingerprint.py -q   # must pass now
```

  If Playwright cannot run in your environment, skip this step and say so in the PR body: the maintainer re-records.
- [ ] **Step 2: CHANGELOG** — add at the top of `## [Unreleased]` → `### Changed` (German, timestamp from
  `TZ=Europe/Zurich date '+%F %H:%M'`):

```markdown
- `YYYY-MM-DD HH:MM` Das **Holzhaus** an der Winkelackerstrasse 10 in Sisseln sieht aus wie in echt: **Holzfassade** mit grauen Storen, weit auskragendes Flachdach, zurückversetztes Attikageschoss, graue Betonseite und **Solarpanel-Geländer**.
```

- [ ] **Step 3: commit and push** `test(world): re-record the fingerprint for the Winkelacker house (#2359)` (and the changelog).
