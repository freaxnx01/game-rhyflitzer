# Road-cut deck slab (#1614) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the flat 10 m concrete boxes under road-cut decks with one swept 1.2 m slab per deck that follows the deck, clips per row at twin decks and continues onto joined decks (Murgtal).

**Architecture:** Two pure helpers in `world.js` (`deckSlabRows`, `deckSlabChain`, plus `DECK_END_JOIN`) carry all the geometry decisions and are node-tested. `game.js` swaps the box loop at `game.js:2740-2751` for a mesh built from the rows, and exposes them as `__mm.deckSlabs()` for a new Playwright test.

**Tech Stack:** vanilla JS ES modules, three.js `BufferGeometry`, `node --test`, pytest + Playwright (swiftshader).

**Spec:** `docs/superpowers/specs/2026-12-11-road-cut-deck-slab-design.md`

## Global Constraints

- Slab depth `UNDERPASS.deck` (1.2 m); top gap `0.02` m under the deck surface; half width `b.r.w / 2 + 0.6`; row step 1 m.
- `DECK_END_JOIN = 0.5` exported from `world.js` next to `DECK_END_GAP`. If it already exists (#1057 goal 3), import it; do not define it twice.
- Role `'retaining'`, colour `col('#c6c5c1')` (today's box).
- Unedited and green: `tests/test_road_underpass.py`, `tests/test_kaistenberg_decks.py`, `tests/test_deck_end_discs.py`, `tests/test_world_fingerprint.py` (its baselines are never re-recorded), `node --test tests/*.test.mjs`.
- World queries outside the `// #1802 world build` region go through `WV` (`AGENT-NOTES.md`); the slab code sits in the mesh build next to today's box loop, which already uses `bridgeSurfaceAt` / `nearestOnPolyline` directly.
- Playwright runs in the foreground; commit and push before running it.

## Review Focus

- A deck with a duplicate or zero-length segment: `deckSlabRows` must not produce a NaN normal (test in Task 1).
- A deck shorter than the step (e.g. 0.7 m): still two rows, both ends (test in Task 1).
- A chain that loops back (A–B–A via both ends): `deckSlabChain` terminates and returns each deck once (test in Task 1).
- A joined deck low over a road without a cut: the slab must not hang onto it (Playwright assertion in Task 3).
- A twin pair whose clip is Infinity on one side and finite on the other: reach on the free side stays `half` (test in Task 1).

---

### Task 1: `deckSlabRows`, `deckSlabChain`, `DECK_END_JOIN` in `world.js`

**Files:** `world.js`, `tests/deckslab.test.mjs`

**Interfaces:**
- Produces:
  - `export const DECK_END_JOIN = 0.5`
  - `export function deckSlabRows(pts, { step = 1, surfaceAt, clipAt = () => ({ l: Infinity, r: Infinity }), half, depth, gap = 0.02 })` → `Array<{ x, z, nx, nz, l, r, clipL, clipR, top, bottom, surface }>`; `surfaceAt(x, z) → number`, `clipAt(x, z, nx, nz) → { l, r }` (the `dualClip` shape). `(nx, nz)` is the unit normal `(-dz, dx) / len` of the direction of travel (the same sign convention `dualClip` callers use at `game.js:2747`), mitred (averaged, renormalised) at interior vertices. `l = min(half, clipL)`, `r = min(half, clipR)`, `top = surface - gap`, `bottom = surface - depth`.
  - `export function deckSlabChain(seeds, decks, join = DECK_END_JOIN)` → `Set` of objects from `seeds` ∪ `decks` (by identity); each has `pts`.

- [ ] **Step 1: Write the failing tests** in `tests/deckslab.test.mjs`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deckSlabRows, deckSlabChain, DECK_END_JOIN } from '../world.js';

const hump = (x) => 3 * (1 - ((x - 20) / 20) ** 2);   // 3 m rise over 40 m
const opts = { surfaceAt: (x) => 10 + hump(x), half: 4, depth: 1.2 };

test('deckSlabRows_humpedDeck_topAndBottomFollowSurfaceAtEveryRow', () => {
  const rows = deckSlabRows([[0, 0], [40, 0]], opts);
  assert.deepEqual([rows[0].x, rows.at(-1).x], [0, 40]);
  for (const r of rows) { assert.ok(Math.abs(r.top - (r.surface - 0.02)) < 1e-9); assert.ok(Math.abs(r.bottom - (r.surface - 1.2)) < 1e-9); }
  for (let i = 1; i < rows.length; i++) assert.ok(Math.hypot(rows[i].x - rows[i - 1].x, rows[i].z - rows[i - 1].z) <= 1 + 1e-9);
});

test('deckSlabRows_keepsInteriorVertices_andMitresNormals', () => {
  const rows = deckSlabRows([[0, 0], [10.5, 0], [10.5, 10.5]], opts);
  assert.ok(rows.some((r) => r.x === 10.5 && r.z === 0));
  for (const r of rows) assert.ok(Math.abs(Math.hypot(r.nx, r.nz) - 1) < 1e-9);
});

test('deckSlabRows_duplicateVertex_noNaN', () => {
  const rows = deckSlabRows([[0, 0], [5, 0], [5, 0], [10, 0]], opts);
  for (const r of rows) assert.ok(Number.isFinite(r.nx) && Number.isFinite(r.nz));
});

test('deckSlabRows_shorterThanStep_twoRowsAtTheEnds', () => {
  const rows = deckSlabRows([[0, 0], [0.7, 0]], opts);
  assert.equal(rows.length, 2); assert.equal(rows[1].x, 0.7);
});

test('deckSlabRows_twinClip_reachIsPerRowShare_freeSideStaysHalf', () => {
  const clipAt = (x) => ({ l: Infinity, r: 1 + x / 20 });   // a converging twin on the right
  const rows = deckSlabRows([[0, 0], [40, 0]], { ...opts, clipAt });
  for (const r of rows) { assert.equal(r.l, 4); assert.equal(r.r, Math.min(4, 1 + r.x / 20)); assert.equal(r.clipR, 1 + r.x / 20); }
});

test('deckSlabChain_joinsTransitively_withinJoinOnly', () => {
  const A = { pts: [[0, 0], [10, 0]] }, B = { pts: [[10.3, 0], [20, 0]] }, C = { pts: [[20, 0.2], [30, 0]] }, D = { pts: [[30.8, 0], [40, 0]] }, E = { pts: [[100, 0], [110, 0]] };
  const s = deckSlabChain([A], [A, B, C, D, E]);
  assert.deepEqual([A, B, C, D, E].map((d) => s.has(d)), [true, true, true, false, false]);
  assert.equal(DECK_END_JOIN, 0.5);
});

test('deckSlabChain_loop_terminatesEachOnce', () => {
  const A = { pts: [[0, 0], [10, 0]] }, B = { pts: [[10, 0], [0, 0.1]] };
  assert.equal(deckSlabChain([A], [A, B]).size, 2);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/deckslab.test.mjs`
Expected: FAIL, `deckSlabRows` / `deckSlabChain` not exported.

- [ ] **Step 3: Implement** the three exports in `world.js`, next to `DECK_END_GAP` (`world.js:208`). Rows: walk each segment in `ceil(L / step)` equal pieces (as `resample` in `game.js:1124` does), skip zero-length segments for the normal, and take the previous non-degenerate segment's normal (or the next one's at the start). Chain: fixed-point loop over `decks`, comparing both end points of a candidate to both end points of every deck in the set.

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/deckslab.test.mjs && node --test tests/*.test.mjs`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add world.js tests/deckslab.test.mjs
git commit -m "feat(world): deck slab rows and joined-deck chain (#1614)"
```

### Task 2: Draw the slab in `game.js`, expose `__mm.deckSlabs()`

**Files:** `game.js`, `tests/deckslab.test.mjs`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `deckSlabRows`, `deckSlabChain`, `DECK_END_JOIN` (Task 1).
- Produces: `SLAB_DECKS` (array of `{ b, joined }`, `b` an `OSM_BRIDGES` deck), `function deckSlabGeo(rows) → THREE.BufferGeometry` (not pushed), `window.__mm.deckSlabs() → [{ id, joined, half, rows }]` (rows as Task 1 returns them, without `nx`/`nz`).

- [ ] **Step 1: Write the failing source test** (append to `tests/deckslab.test.mjs`)

```js
import { readFileSync } from 'node:fs';
test('gameSource_roadCutDecks_drawSlabNotBoxes', () => {
  const src = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
  assert.match(src, /deckSlabRows\(/);
  assert.match(src, /deckSlabChain\(/);
  assert.match(src, /window\.__mm\.deckSlabs\s*=/);
  assert.doesNotMatch(src, /low = Math\.min\(hs\(x0, z0\), hs\(mx, mz\), hs\(x1, z1\)\)/);   // the old per-piece box
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/deckslab.test.mjs`
Expected: FAIL on the new test.

- [ ] **Step 3: Implement**
  - Import `deckSlabRows, deckSlabChain, DECK_END_JOIN` in the `world.js` import at `game.js:6`.
  - Next to `ROAD_CUT_DECKS` (`game.js:1069`): `const SLAB_DECKS` = the chain over `[...ROAD_CUT_DECKS]` (seeds) and `ROAD_DECKS`, compared on `b.r.pts`; `joined = !ROAD_CUT_DECKS.has(b)`.
  - Replace the loop at `game.js:2740-2751` (comment lines included, rewritten for the slab) with one mesh per `SLAB_DECKS` entry: `hs` as today, `clipAt = twins ? (x, z, nx, nz) => dualClip(b.r, twins, x, z, nx, nz) : undefined`, `half = b.r.w / 2 + 0.6`, `depth = UNDERPASS.deck`; `push('retaining', deckSlabGeo(rows))` after `colorize(g, col('#c6c5c1'))`.
  - `deckSlabGeo(rows)`: per pair of consecutive rows two quads each for the bottom (normal down), the left side (from `bottom` to `top` at `x - nx * l`) and the right side (at `x + nx * r`), outward normals; an end cap at the first and last row. Winding front-facing from outside (`'retaining'` is `FrontSide`). uv: arc length / 6 along, height or width / 6 across.
  - `window.__mm.deckSlabs` next to `__mm.deckTwins` (`game.js:6496`), returning the rows the mesh was built from (keep them on the `SLAB_DECKS` entry when drawing).
  - CHANGELOG `[Unreleased]`: one entry under `### Fixed`, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`, e.g. ``- `<ts>` The **concrete underside** of bridges over road underpasses now follows the deck: no more **gaps to the sky** under humped decks, and the **Murgtal viaduct** keeps one depth along its whole length.``

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/*.test.mjs`
Expected: all PASS (including `tests/worldaccess.test.mjs`).

- [ ] **Step 5: Commit and push**

```bash
git add game.js tests/deckslab.test.mjs CHANGELOG.md
git commit -m "fix(world): swept slab under road-cut decks, joined decks included (#1614)"
git push
```

### Task 3: Playwright check on the real world

**Files:** `tests/test_deck_slab.py`

**Interfaces:**
- Consumes: `window.__mm.deckSlabs()` (Task 2), `window.__mm.ground(x, z, from)`.

- [ ] **Step 1: Write the test** — page setup as `tests/test_kaistenberg_decks.py:28-33` (wait for `#mmhstatus.real` and `window.__mm.deckSlabs`), skip without the world file; one `page.evaluate` returns `deckSlabs()` plus, per `joined` row, `ground = __mm.ground(x, z, bottom - 0.1)`. Assertions:

```python
def test_deck_slab_follows_decks_and_joins(server):
    slabs, ids = load(server)   # ids: {deck id: slab}
    for s in slabs:
        rows = s["rows"]
        for a, b in zip(rows, rows[1:]):
            assert abs((a["top"] - a["surface"]) - (b["top"] - b["surface"])) <= 0.001, s["id"]
        for r in rows:
            assert abs(r["bottom"] - (r["surface"] - 1.2)) <= 0.001, s["id"]
            assert r["l"] <= r["clipL"] + 1e-6 and r["r"] <= r["clipR"] + 1e-6, s["id"]
        if s["joined"]:
            for r in rows:
                assert r["bottom"] - r["ground"] >= 0.5, (s["id"], r["x"], r["z"])
    # Murgtal: the viaduct continues as w374239097, its underside one depth across the join at (4371.9, -1187.9)
    assert ids[374239097]["joined"] is True
    join = (4371.9, -1187.9)
    end = lambda s: min((s["rows"][0], s["rows"][-1]), key=lambda r: math.hypot(r["x"] - join[0], r["z"] - join[1]))
    assert abs(end(ids[154394930])["bottom"] - end(ids[374239097])["bottom"]) <= 0.05
    # Kaistenberg: the twin pair is clipped per row
    for d in (4985554, 4985555):
        assert any(r["l"] < ids[d]["half"] or r["r"] < ids[d]["half"] for r in ids[d]["rows"]), d
```

- [ ] **Step 2: Run it in the foreground** (timeout ≥ 15 min)

Run: `pytest tests/test_deck_slab.py -s -v`
Expected: PASS. If the Murgtal or `joined`-ground assertion fails, report the measured numbers; do not loosen the thresholds.

- [ ] **Step 3: Run the guarded suites in the foreground**

Run: `pytest tests/test_road_underpass.py tests/test_kaistenberg_decks.py tests/test_deck_end_discs.py tests/test_world_fingerprint.py -v`
Expected: all PASS, files unedited.

- [ ] **Step 4: Commit and push**

```bash
git add tests/test_deck_slab.py
git commit -m "test(world): deck slab invariants on the real world (#1614)"
git push
```

### Task 4: Look check from the cut

**Files:** none (verification only)

- [ ] **Step 1:** In a headless browser, place the camera in the cut under a humped road-cut deck (the `SEATS` decks in `tests/test_road_underpass.py`) and under the Murgtal join, looking up; screenshot both. Expected: no sky visible between the road and the slab, no step in the underside at the Murgtal join. Attach the screenshots to the PR description.
