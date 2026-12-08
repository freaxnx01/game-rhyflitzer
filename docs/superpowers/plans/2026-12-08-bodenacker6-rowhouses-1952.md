# Bodenackerstrasse 6 and the Rhyblick row houses gone in 1952 — Implementation Plan (#1241)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the 1952 layer (Ctrl+Y), Bodenackerstrasse 6a–6d (with the 6c stair-hall interior) and the 16 Rhyblick row houses are gone; today's layer is unchanged.

**Architecture:** Drop `isRowHouse` / `isBodenacker6` from the load-time `clearExempt` predicate so their existing `modern: true` flag sends meshes, colliders, plates, J row, E prompt and map door into the existing time-layer paths. Add one gate `hallGone()` (pure helper `hallGoneIn` in `timelayer.js`) for the parts of the 6c interior that live outside the time layer: the permanent housing/panel/door-leaf meshes, the lazily built interior group, the hall walkways merged into `WALKS`, and the indoor walker on the switch.

**Tech Stack:** vanilla JS ES modules, three.js, `node --test` for pure helpers, Playwright (pytest) for in-browser checks.

**Spec:** `docs/superpowers/specs/2026-12-08-bodenacker6-rowhouses-1952-design.md`

## Global Constraints

- Buildless game: no new dependencies, no `package.json` changes, no bundler.
- swissBUILDINGS3D landmarks stay exempt: the predicate keeps `CH_LM_BY_OSM.has(b.id)`.
- Today's layer must be byte-for-byte the same behaviour: all existing `tests/test_enter_6c*.py`, `tests/test_bodenacker6.py`, `tests/test_row_houses.py` stay green unchanged.
- Never modify an existing test to make it green.
- Playwright runs in the foreground, never backgrounded; commit and push before running the slow checks.
- Comment style in `game.js`: trailing `// #1241: …` on changed lines, like the surrounding `#530` / `#1240` comments.
- CHANGELOG: one hand-written entry under `[Unreleased]`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, keys in `<kbd>`.

## Review Focus

- Walker in the 6c **lift cabin** or on the **roof** when Ctrl+Y goes to 1952 → must land on a road outdoors, not hang in the air or fall through (Task 3 test covers an upper landing; the roof case is added there too).
- Walker standing **just outside the porch** (not indoors) when switching → must not be teleported (Task 3 test).
- Switching **back** to today while standing where the hall was → the existing "reappearing building" rule moves the walker out; the interior is rebuilt when near again, housing visible again (Task 2 test switches back).
- Approaching the 6c site **in 1952 by car** → no interior group gets built, no invisible walls (Task 2 test: `built` stays false near the porch).
- **Style switch** (T) in 1952 must not re-show the housing (applyStyle sets materials only; Task 2 test presses T in 1952).

---

### Task 1: Drop the exemption — shells, colliders and entries follow the flag

**Files:**
- Modify: `game.js:2811` (the `clearExempt` line)
- Modify: `game.js:8108-8117` (`window.__mm.eraSpecials`)
- Test: `tests/test_era_toggle.py` (append)

**Interfaces:**
- Produces: `window.__mm.eraSpecials()` gains
  `bodenacker6: { solidOff: bool }` (the `OBB` entry with `o.bodenacker6`) and
  `rowHouses: { total: int, off: int }` (the `ERA.solids` whose centre lies within 1 m of the rect centre `b.rect[0], b.rect[1]` of an `L.buildings` entry with `isRowHouse(b)`, the same lookup style as `hbSolid` above it).

- [ ] **Step 1: Write the failing test**

```python
@needs_world
def test_1952_hides_bodenacker6_and_the_row_houses(server):
    """#1241: 6a-6d and the Rhyblick row houses were built after 1952 -- colliders off, J row and Enterable entry gone; back today."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        today = (specials(page), jnames(page))
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = (specials(page), jnames(page))
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        back = specials(page)
        b.close()
    assert today[0]["bodenacker6"] == {"solidOff": False} and "Bodenackerstrasse 6" in today[1]
    assert today[0]["rowHouses"]["total"] == 16 and today[0]["rowHouses"]["off"] == 0, today[0]
    assert past[0]["bodenacker6"] == {"solidOff": True} and "Bodenackerstrasse 6" not in past[1]
    assert past[0]["rowHouses"]["off"] == 16, past[0]
    assert back["bodenacker6"] == {"solidOff": False} and back["rowHouses"]["off"] == 0
    assert page.errors == []
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pytest tests/test_era_toggle.py::test_1952_hides_bodenacker6_and_the_row_houses -v`
Expected: FAIL (`KeyError: 'bodenacker6'`, then after the hook exists: `solidOff` stays `False` in 1952).

- [ ] **Step 3: Implement**

`game.js:2811`: predicate becomes `b => CH_LM_BY_OSM.has(b.id)` with comment `// #530: swissBUILDINGS3D landmarks stay standing in 1952; #1241: 6a–6d and the row houses follow the register`. Remove `isRowHouse` / `isBodenacker6` from imports only if they become unused (they do not: `game.js:1516,1538,1556`). Add the two `eraSpecials` fields per Interfaces.

- [ ] **Step 4: Run the test and the existing era + 6c + row-house tests**

Run: `pytest tests/test_era_toggle.py tests/test_row_houses.py tests/test_bodenacker6.py -v`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add game.js tests/test_era_toggle.py
git commit -m "feat(era): hide Bodenackerstrasse 6 and the row houses in 1952 (#1241)"
```

---

### Task 2: `hallGone()` — the 6c interior is gone in 1952

**Files:**
- Modify: `timelayer.js` (new export)
- Modify: `game.js` — `INT` declaration (`game.js:2383`), `bodenackerBuilding` (`game.js:1710-1750`), housing/panel/door-leaf creation (`game.js:3173-3185`), `WALKS` (`game.js:5149-5150`) and its readers (`game.js:5413,5415,5601`), `updateInterior` / `interiorFoot` / `stepInterior` (`game.js:5417-5450`), `disposeInterior` (`game.js:5583`), `window.__mm.interior` (`game.js:5783`)
- Test: `tests/timelayer.test.mjs` (append), `tests/test_era_toggle.py` (append)

**Interfaces:**
- Produces: `export function hallGoneIn(on: boolean, building: { modern?: boolean } | null): boolean` in `timelayer.js` — `!!(on && building && building.modern)`.
- Produces in `game.js`: `INT.modern: boolean` (set in `bodenackerBuilding` from `b.modern`), `const hallGone = () => hallGoneIn(ERA.on, { modern: INT.modern })`, `const WALKS_NO_HALL` (Plattform pieces only, same piece objects), `const walks = () => hallGone() ? WALKS_NO_HALL : WALKS`.
- Produces: `window.__mm.interior()` gains `gone: hallGone()` and `housingShown: bool` (the visibility chain of `INT.housing`, via the existing `chainVisible`).

- [ ] **Step 1: Write the failing unit test** (`tests/timelayer.test.mjs`, add `hallGoneIn` to the import)

```js
test('hallGoneIn: only a modern building in 1952', () => {
  assert.equal(hallGoneIn(true, { modern: true }), true);
  assert.equal(hallGoneIn(false, { modern: true }), false);
  assert.equal(hallGoneIn(true, {}), false);
  assert.equal(hallGoneIn(true, null), false);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test tests/timelayer.test.mjs`
Expected: FAIL — `hallGoneIn` is not exported.

- [ ] **Step 3: Implement `hallGoneIn` in `timelayer.js`**

- [ ] **Step 4: Run it to verify it passes**

Run: `node --test tests/timelayer.test.mjs`
Expected: PASS.

- [ ] **Step 5: Write the failing browser test** (`tests/test_era_toggle.py`)

```python
@needs_world
def test_1952_has_no_6c_interior(server):
    """#1241: in 1952 no housing, no interior built near the porch, no hall floor under the walker, no E prompt; back today it all returns."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => window.__mm.bodenacker6", timeout=240000)
        e = page.evaluate("() => window.__mm.bodenacker6().porches.find(p => p.house === '6c').entrance")
        out = [e["x"] - math.cos(e["th"]) * 6, e["z"] - math.sin(e["th"]) * 6, e["th"]]
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", out)
        page.keyboard.press("t"); page.wait_for_timeout(300)   # a style switch must not re-show the housing
        page.keyboard.press("z"); page.wait_for_timeout(300)   # on foot at the porch
        page.evaluate("() => window.__mm.footSim(0.5, [])")
        past = page.evaluate("() => ({ ...window.__mm.interior(), prompt: window.__mm.enterables.prompt() })")
        page.keyboard.press("z"); page.wait_for_timeout(300)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", out)
        page.evaluate("() => window.__mm.footSim(0.2, [])")
        today = page.evaluate("() => window.__mm.interior()")
        b.close()
    assert past["gone"] is True and past["built"] is False and past["housingShown"] is False, past
    assert past["indoors"] is False and past["prompt"] is None, past
    assert today["gone"] is False and today["built"] is True and today["housingShown"] is True, today
    assert page.errors == []
```

- [ ] **Step 6: Run it to verify it fails**

Run: `pytest tests/test_era_toggle.py::test_1952_has_no_6c_interior -v`
Expected: FAIL — `KeyError: 'gone'`, then `built` is `True` in 1952.

- [ ] **Step 7: Implement the gate in `game.js`**

- `INT` gets `modern: false`; `bodenackerBuilding(b, …)` sets `INT.modern = !!b.modern`.
- Housing, housing panel and the permanent door leaf (and the door plug if it is permanent) are added to `ERA.group` instead of `scene` when `INT.modern`; `ERA.group.visible` then hides them. `disposeInterior`'s `INT.housing.visible = true` stays — the parent's visibility wins.
- `WALKS_NO_HALL`: built like `WALKS` at `game.js:5150` but from `[PLAT && PLAT.walk]` only. Replace `WALKS` by `walks()` in `collideWalkways`, `footFloorAt` and the jump ceiling (`game.js:5413,5415,5601`); `__mm.walkways` keeps writing `WALKS`.
- `updateInterior` and `interiorFoot`: `if (!INT.hall || hallGone()) return;` — `updateInterior` first resets `INT.indoors/bodyOff/onRoof/area/prompt` to outdoors and hides `#mapfloor` when gone (same reset as its `!FOOT.on` branch).
- `stepInterior`: when `hallGone()`, `INT.door.target = INT.door.open = 0`, call `disposeInterior()` if `INT.on`, call `updateInterior()` (for the reset) and return before the build check.
- `__mm.interior()` gains `gone` and `housingShown`.

- [ ] **Step 8: Run the unit + browser tests and all 6c tests**

Run: `node --test tests/timelayer.test.mjs && pytest tests/test_era_toggle.py tests/test_enter_6c.py tests/test_enter_6c_ground.py tests/test_bodenacker6.py -v`
Expected: all PASS.

- [ ] **Step 9: Commit**

```bash
git add timelayer.js game.js tests/timelayer.test.mjs tests/test_era_toggle.py
git commit -m "feat(era): no 6c interior in 1952 (#1241)"
```

---

### Task 3: A walker inside 6c goes out to the road on Ctrl+Y

**Files:**
- Modify: `game.js:8685-8698` (`toggleEra`)
- Modify: `CHANGELOG.md` (`[Unreleased]`)
- Test: `tests/test_era_toggle.py` (append)

**Interfaces:**
- Consumes: `hallGone()`, `INT.indoors` (Task 2), `nearestJumpable`, `placeOnRoad` (existing).

- [ ] **Step 1: Write the failing tests**

```python
def _into_6c(page, level, a=0.7, b=-0.7):
    e = page.evaluate("() => window.__mm.bodenacker6().porches.find(p => p.house === '6c').entrance")
    page.evaluate("([x, z, th]) => window.__mm.place(x - Math.cos(th) * 12, z - Math.sin(th) * 12, th)", [e["x"], e["z"], e["th"]])
    page.keyboard.press("z"); page.wait_for_timeout(300)
    i = page.evaluate("() => window.__mm.interior()"); en, d = i["entrance"], i["porch"]["d"]
    c, s = math.cos(en["th"]), math.sin(en["th"]); ox, oz = en["x"] + c * d, en["z"] + s * d
    page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", [ox + c * a - s * b, oz + s * a + c * b, en["th"]])
    page.evaluate("(k) => { const lv = window.__mm.interior().levels; window.__mm.setFootY(lv[k < 0 ? lv.length + k : k]); }", level)
    page.evaluate("() => window.__mm.footSim(0.3, [])")
    return e


@needs_world
@pytest.mark.parametrize("level", [5, -1])   # -1: the roof (the last level)
def test_ctrl_y_puts_a_walker_inside_6c_on_a_road(server, level):
    """#1241: the building is not there in 1952 -- whoever stands in it (a landing or the roof) goes out to the nearest 1952 road."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => window.__mm.bodenacker6", timeout=240000)
        e = _into_6c(page, level)
        inside = page.evaluate("() => window.__mm.interior()")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.evaluate("() => window.__mm.footSim(0.5, [])")
        after = page.evaluate("() => ({ ...window.__mm.interior(), car: window.__mm.car(), era: window.__mm.era() })")
        b.close()
    assert inside["indoors"] is True, inside
    assert after["indoors"] is False and after["gone"] is True, after
    assert math.hypot(after["car"]["x"] - e["x"], after["car"]["z"] - e["z"]) > 5, after["car"]
    assert after["era"]["jumpableRoads"] > 0 and not after["era"]["goneHere"], after["era"]
    assert page.errors == []


@needs_world
def test_ctrl_y_leaves_a_walker_outside_the_porch_alone(server):
    """#1241: only someone inside is moved; 6 m in front of the porch stays put."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => window.__mm.bodenacker6", timeout=240000)
        e = page.evaluate("() => window.__mm.bodenacker6().porches.find(p => p.house === '6c').entrance")
        x, z = e["x"] - math.cos(e["th"]) * 6, e["z"] - math.sin(e["th"]) * 6
        page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", [x, z, e["th"]])
        page.keyboard.press("z"); page.wait_for_timeout(300)
        before = page.evaluate("() => window.__mm.foot()")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        after = page.evaluate("() => window.__mm.foot()")
        b.close()
    assert math.hypot(after["x"] - before["x"], after["z"] - before["z"]) < 0.5, (before, after)
    assert page.errors == []
```

(If the front of the porch is itself on a road gone in 1952, `goneHere` would legitimately move a *car* — the walker test is on foot, which the gone-road rule skips: `game.js:8692` requires `!FOOT.on`.)

- [ ] **Step 2: Run them to verify they fail**

Run: `pytest tests/test_era_toggle.py -k "walker" -v`
Expected: the inside cases FAIL (`indoors` stays `True` / not moved); the outside case PASSES already.

- [ ] **Step 3: Implement in `toggleEra`**

Read `const wasIndoors = !ERA.on && INT.indoors;` next to `wasGone`, before the flip. After the flip and the solid toggles, before the existing `placed` rule: `if (wasIndoors && hallGone() && !FLY.on) { const best = nearestJumpable(P.x, P.z); if (best) { placeOnRoad(best.x, best.z, P.th, 'era'); placed = true; } }` with comment `// #1241: 6c is not there in 1952 -- out of the hall (any storey, the cabin or the roof) to the nearest road`. If the walker is riding `INT.lift`, stop the ride the same way `disposeInterior` leaves it (no extra state unless the test shows the walker stuck).

- [ ] **Step 4: Run the era tests, the 6c tests and the unit tests**

Run: `node --test tests/timelayer.test.mjs && pytest tests/test_era_toggle.py tests/test_enter_6c.py tests/test_enter_6c_ground.py -v`
Expected: all PASS.

- [ ] **Step 5: CHANGELOG entry** under `[Unreleased]`, newest first:

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) **Bodenackerstrasse 6** and the **Rhyblick row houses** in Sisseln are gone, stair hall and lift included; whoever is inside steps out onto the road.
```

- [ ] **Step 6: Commit**

```bash
git add game.js tests/test_era_toggle.py CHANGELOG.md
git commit -m "feat(era): Ctrl+Y puts a walker inside 6c out on the road (#1241)"
```
