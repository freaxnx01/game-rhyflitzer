# Riverbed Carved Under Bridge Decks (#336) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the drawn riverbed under the Fridolinsbrücke (and every other Rhine deck) is carved like the rest of the Rhine, so no ridge runs under the deck.

**Architecture:** `groundVertex` in `game.js` stops asking the deck-aware `waterLevelAt(x, z, 1e4)`. Instead it uses a new `openWaterAt(x, z)`, which is the same lookup without the `onBridge` gate. Abutments stay uncarved. `window.__mm.bed` reports the carved bed as `carved`, so tests can compare it with the drawn mesh.

**Tech Stack:** vanilla JS, three.js, pytest + Playwright (swiftshader).

**Spec:** `docs/superpowers/specs/2026-12-06-riverbed-under-decks-design.md`

## Global Constraints

- Physics does not change: `surfaceGroundH` (`game.js:1117-1122`) already uses the carved bed under a deck. Don't touch it.
- `waterLevelAt(x, z, y)` must return exactly what it returns today for every input.
- `__mm.bed(x, z)` keeps `ground`, `water`, `depth` and `drawn` as they are. Add `carved` only.
- Abutments (`onBridge(...).b.approach`) and generic-end fill (`onBridge(...).fill`) keep the terrain height in the ground mesh, as today.
- Never edit an existing test to make it pass. The Playwright files are slow (each loads the whole world, minutes). Run them in the **foreground** with a generous timeout. Run only the three files listed in Task 3, not the full browser suite.
- Commit and push the branch before running the slow verification.

## Review Focus

- `waterLevelAt` semantics unchanged (same `LEVELS.isSurface()` gate first, then `onBridge`).
- An abutment over the river must not get a bed carved out from under it.

---

### Task 1: Failing tests for the carved bed under the decks

**Files:**
- Modify: `tests/test_fridolinsbruecke.py` (add two tests after `test_every_pier_is_sunk_into_the_riverbed`, ~line 51)
- Modify: `tests/test_holzbruecke.py` (add one test after `test_every_pier_is_sunk_into_the_riverbed`, ~line 70)

- [ ] **Step 1: Write the failing tests**

In `tests/test_fridolinsbruecke.py`, after `test_every_pier_is_sunk_into_the_riverbed`:

```python
def test_the_riverbed_is_carved_under_each_pier(page):
    """#336: the drawn bed under the deck is the carved Rhine bed (bedDepth under the water level), not the DEM. Measured
    2026-12-06 before the fix: drawn -1.68 under every pier, the bed beside the deck -7.62."""
    feet = page.evaluate("() => (window.__mm.counts.stonePiers || []).map(f => window.__mm.bed(f.x, f.z))")
    assert len(feet) == 3, feet
    for b in feet:
        assert b["carved"] is not None and b["drawn"] is not None and abs(b["drawn"] - b["carved"]) < 1.0, b


def test_no_ridge_runs_under_the_deck(page):
    """#336: across the deck at the middle pier (+-20 m, 2 m steps) the drawn bed is continuous. Before the fix it rose from
    -7.68 to -1.72 under the deck and fell back to -7.62 (a 6 m ridge)."""
    js = """() => { const p = window.__mm.counts.stonePiers || []; if (p.length < 3) return null;
      const dx = p[2].x - p[0].x, dz = p[2].z - p[0].z, l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l, out = [];
      for (let s = -20; s <= 20; s += 2) out.push(window.__mm.bed(p[1].x + nx * s, p[1].z + nz * s).drawn);
      return out; }"""
    drawn = page.evaluate(js)
    assert drawn is not None and None not in drawn, drawn
    assert max(drawn) - min(drawn) < 1.5, drawn
```

In `tests/test_holzbruecke.py`, after `test_every_pier_is_sunk_into_the_riverbed`:

```python
def test_the_riverbed_is_carved_under_each_pier(bridge):
    """#336: the drawn bed under every pier is the carved Rhine bed. Measured 2026-12-06 before the fix (measured terrain):
    piers 2-5 at -7.49, but pier 1 at -2.02 and pier 6 at -5.97, where a 16 m ground vertex fell under the 5.2 m deck."""
    feet = bridge["feet"]
    assert len(feet) == 6, feet
    for f in feet:
        b = f["bed"]
        assert b["carved"] is not None and b["drawn"] is not None and abs(b["drawn"] - b["carved"]) < 1.0, f
```

(The `bridge` fixture already collects `window.__mm.bed(f.x, f.z)` per pier foot, so the new `carved` field shows up there by itself. Don't change the fixture.)

- [ ] **Step 2: Run them to verify they fail**

Run (foreground, timeout ≥ 15 min):
```bash
python3 -m pytest tests/test_fridolinsbruecke.py -k "carved or ridge" tests/test_holzbruecke.py::test_the_riverbed_is_carved_under_each_pier -x -q
```
Expected: FAIL. `KeyError: 'carved'` (the hook has no `carved` field yet).

- [ ] **Step 3: Commit**

```bash
git add tests/test_fridolinsbruecke.py tests/test_holzbruecke.py
git commit -m "test(world): riverbed carved under the bridge decks (#336)"
```

### Task 2: Carve the bed under decks

**Files:**
- Modify: `game.js:1090-1091` (`waterLevelAt`)
- Modify: `game.js:2269-2270` (`groundVertex`)
- Modify: `game.js:5716` (`window.__mm.bed`)
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Fixed`)

**Interfaces:**
- `openWaterAt(x, z) → number | null`: the water surface at (x, z) whether or not a deck spans it. `null` on land and off the surface level.
- `waterLevelAt(x, z, y)`: unchanged contract.
- `window.__mm.bed(x, z)` → `{ ground, water, depth, drawn, carved }`. `carved` is `openWaterAt(x, z) - bedDepth(riverDist(x, z))`, or `null` where `openWaterAt` is `null`.

- [ ] **Step 1: Split `waterLevelAt`**

Replace `game.js:1090-1091`:

```js
// water surface at (x, z) for an object at height y, null on land or on a bridge; the river bed is bedDepth under it (groundH, #101)
function waterLevelAt(x, z, y) { if (!LEVELS.isSurface() || onBridge(x, z, y)) return null; const wl = waterSurface(riverDist(x, z), L && REAL ? WATER.levelAt(x, z) : 0); if (wl !== null || !L) return wl; const sh = streamH(x, z); return sh > -Infinity && roadSurfH(x, z) === -Infinity ? sh : null; }
```

with:

```js
// water surface at (x, z) for an object at height y, null on land or on a bridge; the river bed is bedDepth under it (groundH, #101)
function waterLevelAt(x, z, y) { if (!LEVELS.isSurface() || onBridge(x, z, y)) return null; return openWaterAt(x, z); }
// #336: the water at (x, z) whether or not a deck spans it -- the ground mesh carves the bed under a bridge with this
function openWaterAt(x, z) { if (!LEVELS.isSurface()) return null; const wl = waterSurface(riverDist(x, z), L && REAL ? WATER.levelAt(x, z) : 0); if (wl !== null || !L) return wl; const sh = streamH(x, z); return sh > -Infinity && roadSurfH(x, z) === -Infinity ? sh : null; }
```

- [ ] **Step 2: Carve under decks in `groundVertex`**

Replace `game.js:2269-2270`:

```js
  // #101: a terrain vertex inside the Rhine goes down to the bed, in sand (the smooth style ignores vertex colours: green there)
  const groundVertex = (x, z) => { const h = terrainH(x, z), rd = riverDist(x, z), wl = rd < 0 ? waterLevelAt(x, z, 1e4) : null; return wl === null ? { h, c: groundCol(h, x, z) } : { h: Math.min(h, wl - bedDepth(rd)), c: BED_COL }; };
```

with:

```js
  // #101: a terrain vertex inside the Rhine goes down to the bed, in sand (the smooth style ignores vertex colours: green there)
  // #336: under a deck too (the Fridolinsbrücke stood on a 6 m ridge); an abutment or a deck end's fill is solid, so it keeps the terrain
  const abutmentAt = (x, z) => { const ob = onBridge(x, z, 1e4); return !!ob && !!(ob.b.approach || ob.fill); };
  const groundVertex = (x, z) => { const h = terrainH(x, z), rd = riverDist(x, z), wl = rd < 0 && !abutmentAt(x, z) ? openWaterAt(x, z) : null; return wl === null ? { h, c: groundCol(h, x, z) } : { h: Math.min(h, wl - bedDepth(rd)), c: BED_COL }; };
```

- [ ] **Step 3: Report the carved bed in the debug hook**

Replace `game.js:5716`:

```js
window.__mm.bed = (x, z) => { const rd = riverDist(x, z), water = waterLevelAt(x, z, 1e4), ray = new THREE.Raycaster(new THREE.Vector3(x, 2000, z), new THREE.Vector3(0, -1, 0)), hit = MESH.grass ? ray.intersectObject(MESH.grass, false)[0] : null; return { ground: groundH(x, z, 1e4), water, depth: water === null ? 0 : bedDepth(rd), drawn: hit ? hit.point.y : null }; };
```

with:

```js
window.__mm.bed = (x, z) => { const rd = riverDist(x, z), water = waterLevelAt(x, z, 1e4), open = openWaterAt(x, z), ray = new THREE.Raycaster(new THREE.Vector3(x, 2000, z), new THREE.Vector3(0, -1, 0)), hit = MESH.grass ? ray.intersectObject(MESH.grass, false)[0] : null; return { ground: groundH(x, z, 1e4), water, depth: water === null ? 0 : bedDepth(rd), drawn: hit ? hit.point.y : null, carved: open === null ? null : open - bedDepth(rd) }; };   // #336: carved = the bed under the water whether or not a deck spans it
```

- [ ] **Step 4: CHANGELOG entry**

Under `## [Unreleased]`, add an entry at the top of `### Fixed` (create the `### Fixed` heading after `### Added` if it is missing). Get the timestamp with `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Under water, the **riverbed** now runs on under the **Fridolinsbrücke** instead of rising to a 6 m **ridge**, and the stone piers stand in it.
```

- [ ] **Step 5: Commit and push before verifying**

```bash
git add game.js CHANGELOG.md
git commit -m "fix(world): carve the riverbed under bridge decks (#336)"
git push -u origin HEAD
```

### Task 3: Verify

- [ ] **Step 1: Run the new tests (foreground, timeout ≥ 15 min)**

```bash
python3 -m pytest tests/test_fridolinsbruecke.py -k "carved or ridge" tests/test_holzbruecke.py::test_the_riverbed_is_carved_under_each_pier -q
```
Expected: 3 passed.

- [ ] **Step 2: Run the three affected files in full (foreground, timeout ≥ 30 min)**

```bash
python3 -m pytest tests/test_fridolinsbruecke.py tests/test_holzbruecke.py tests/test_underwater.py -q
```
Expected: all pass. The existing pier tests (`base < drawn - 1`) still hold, because `pierBase` is 1.5 m under the deepest bed.
If one fails three times, stop and report what you measured instead of iterating.

- [ ] **Step 3: Node unit tests**

```bash
node --test tests/
```
Expected: all pass (no module changed, so this is a regression guard only).
