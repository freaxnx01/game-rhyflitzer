# Hallenbad, radar and Straussenfarm hidden in 1952 (#1240): implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** In the 1952 layer (Ctrl+Y) the Hallenbad Sissila, the speed radar and the Straussenfarm (fence, flock, J entry, hint) are gone; Ctrl+Y back restores them.

**Architecture:** Reuse #530: `ERA_COLLECT` at the call sites sends meshes to `ERA.group` and OBBs to `ERA.solids`; `modern: true` in `landmarks.js` hides J entries; the paddock is built once and switched in `toggleEra`.

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-05-era-special-objects-design.md` (line anchors, assumptions A1-A7).

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- index.html is one module: `grep -n "<name>" index.html` before adding a top-level name.
- Keep to these three objects; bus stops are #1242 (same `toggleEra`, expect a merge conflict).
- Tests: `node --test tests/landmarks.test.mjs`, then ONE Playwright file `tests/test_era_toggle.py` in the foreground, never `run_in_background`; push before the browser test. Never the full suite.
- CHANGELOG by hand; never `git cliff -o`.

## Review Focus

- Fence solids are NOT in `ERA.solids` (minimap test `modern - 28`, spec A2).
- Today's path unchanged: nothing hidden, `ostriches().steps` still advances near the farm.
- `ERA_COLLECT` is reset to `false` after both wrapped calls.

### Task 1: J entries are modern

**Files:** Modify `landmarks.js:46,54`; Test `tests/landmarks.test.mjs`

**Interfaces:** `landmarkEntries(LANDMARK_INFO, anchors, [])` entries carry `modern: true`.

- [ ] Step 1: failing test (append):
```js
test('Hallenbad Sissila and Straussenfarm are modern (#1240)', () => {
  const e = landmarkEntries(LANDMARK_INFO, { hallenbad: { x: 1, z: 2 } }, []);
  for (const n of ['Hallenbad Sissila', 'Straussenfarm Sisseln']) assert.equal(e.find(x => x.n === n).modern, true, n);
});
```
- [ ] Step 2: `node --test tests/landmarks.test.mjs`, expect FAIL `undefined !== true`.
- [ ] Step 3: add `, modern: true` to both items (as `Fahrzeug-Depot`, `landmarks.js:43`).
- [ ] Step 4: rerun, expect all PASS.
- [ ] Step 5: `git commit -m "feat(era): Hallenbad and Straussenfarm J entries are modern (#1240)"`

### Task 2: Hallenbad and radar in the time layer, hook

**Files:** Modify `index.html` (`hallenbad()` label `signs.add`, calls `:3521,:3559`, `speedDisplayBuild :3073`, `stepSpeedDisplay :3088`, hook near `:8727`); Test `tests/test_era_toggle.py`

**Interfaces:** `window.__mm.eraSpecials() -> { hallenbad: { solidOff, shown }, radar: { shown }, ostriches: { fenceOff, fenceTotal, visible, steps } }`; `SPEEDSIGN.group`.

- [ ] Step 1: failing test (append, `@needs_world`, helper `specials(page)` = `page.evaluate("() => window.__mm.eraSpecials()")`):
```python
@needs_world
def test_1952_hides_special_objects(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        today = specials(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = specials(page)
        b.close()
    assert today["hallenbad"] == {"solidOff": False, "shown": True} and today["radar"]["shown"]
    assert past["hallenbad"] == {"solidOff": True, "shown": False} and not past["radar"]["shown"]
    assert page.errors == []
```
- [ ] Step 2: `python -m pytest tests/test_era_toggle.py -k special -x`, expect FAIL (`eraSpecials is not a function`).
- [ ] Step 3: wrap both `hallenbad(...)` calls in `ERA_COLLECT = true; ...; ERA_COLLECT = false;`; label to `(ERA_COLLECT ? ERA.group : signs).add(label)`; in `speedDisplayBuild` use `(ERA_COLLECT ? ERA.group : signs).add(g)` and set `SPEEDSIGN.group = g`; wrap the call at `:3558`; `if (!SPEEDSIGN || ERA.on) return;`. Add the hook: `shown(o)` = o and every parent `.visible`; Hallenbad solid = `ERA.solids` entry within 1 m of `L.anchors.landmarks.hallenbad`; the ostriches part returns zeros until Task 3.
- [ ] Step 4: rerun, expect PASS.
- [ ] Step 5: `git commit -m "feat(era): Hallenbad and speed radar join the 1952 time layer (#1240)"`

### Task 3: Straussenfarm switched in 1952

**Files:** Modify `index.html` (`OST :3738` add `fence: [], steps: 0`; `buildPaddock` pushes the `addSolid` object into `OST.fence`; `stepOstriches :3829`; `toggleEra :9298`; hint `:5945`; hook `:8727`); Test `tests/test_era_toggle.py`

**Interfaces:** `ostrichesEra()` sets `o.off = ERA.on` for `OST.fence`, called in `toggleEra` after the solids loops; `stepOstriches` uses `show = !ERA.on && dist < OSTRICH.show` and increments `OST.steps` after the early return.

- [ ] Step 1: failing test (append; `jnames(page)` = open J with `j`, wait for `jumpList().length > 0`, return names, press Escape, as in `test_suedspange_and_its_signs_are_gone_in_1952`):
```python
@needs_world
def test_1952_hides_the_straussenfarm(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.evaluate("() => window.__mm.place(2345, -318)")
        page.wait_for_function("() => window.__mm.eraSpecials().ostriches.steps > 0", timeout=60000)
        today = (specials(page)["ostriches"], jnames(page))
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on && !window.__mm.eraSpecials().ostriches.visible", timeout=60000)
        s1 = specials(page)["ostriches"]; page.wait_for_timeout(3000); s2 = specials(page)["ostriches"]
        past = jnames(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.eraSpecials().ostriches.fenceOff === 0", timeout=60000)
        b.close()
    assert today[0]["fenceTotal"] > 0 and today[0]["fenceOff"] == 0 and "Straussenfarm Sisseln" in today[1]
    assert s1["fenceOff"] == s1["fenceTotal"] and s2["steps"] == s1["steps"]
    assert "Straussenfarm Sisseln" not in past
    assert page.errors == []
```
- [ ] Step 2: `-k straussenfarm`, expect FAIL (`fenceTotal` is 0).
- [ ] Step 3: implement per Interfaces; hint `ostriches: () => OSTRICHES_ON && !ERA.on && inPaddock(P.x, P.z, 30)`; extend the hook with `fenceOff, fenceTotal, visible, steps`.
- [ ] Step 4: `python -m pytest tests/test_era_toggle.py -k "special or straussenfarm or minimap or dsm" -x`, then `tests/test_ostriches.py`, expect PASS.
- [ ] Step 5: `git commit -m "feat(era): Straussenfarm is hidden and not simulated in 1952 (#1240)"`

### Task 4: Changelog

**Files:** Modify `CHANGELOG.md`

- [ ] Step 1: `TZ=Europe/Zurich date '+%F %H:%M'`; add under `### Added` in `[Unreleased]`, newest first: "- `<ts>` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) stehen **Hallenbad Sissila**, **Radaranzeige** und **Straussenfarm** nicht mehr; ihre Sprungziele und Zäune sind weg."
- [ ] Step 2: `git commit -m "docs(changelog): 1952 hides Hallenbad, radar and Straussenfarm (#1240)"`
