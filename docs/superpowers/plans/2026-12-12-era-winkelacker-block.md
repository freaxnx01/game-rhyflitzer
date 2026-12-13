# Sisseln 1952: Winkelackerstrasse block and floating debug labels — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the 1952 view, hide the Winkelackerstrasse 2–8 block (OSM 171822637) and the debug height labels of every `modern` building.

**Architecture:** The block stands in 1952 because its four GWR entrances carry period 8011 (before 1919), so `pipeline/era_1952.py` keeps it as old. A per-building override in `era_1952.py` flags it `modern`, and the same flag goes into `data/world_hochrhein.json`, so `game.js` builds it into the time layer (`game.js:2921`). The label layer filters `modern` ids out while `ERA.on`, through a pure `eraLabels` in `debug.js`.

**Tech Stack:** Vanilla JS (ES modules, `node --test`), Python pipeline (shapely, pytest), Playwright for the in-browser check.

**Spec:** [`docs/superpowers/specs/2026-12-12-era-winkelacker-block-design.md`](../specs/2026-12-12-era-winkelacker-block-design.md)

## Global Constraints

- No new dependencies, no `package.json` scripts, no bundler.
- `data/world_hochrhein.json` is one compact line. Change it only by `json.loads` → set the flag → `json.dumps(world, ensure_ascii=False, separators=(",", ":"))`; this round-trips byte-identically today. Never hand-edit it. Exactly one building changes.
- Do not re-run `era_traced.py`, `era_roads.py`, `era_fields.py` or the OSM build.
- `heightLabels` in `debug.js` keeps its current output shape; its existing test stays untouched.
- Playwright checks run in the foreground; commit and push before starting them.
- CHANGELOG entry under `[Unreleased]`, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player.

## Review Focus

- A building outside Switzerland (`"de"`) listed in the override must stay `"de"`: covered in Task 1's test.
- An override id that is not in the world at all must not raise: covered in Task 1's test.
- Toggling back to today must bring every label back: covered in Task 2's unit test (`eraOn` false) and Task 3's browser check.
- The 40 label slots must go to visible buildings in 1952, not be eaten by hidden ones: the filter runs before `pickLabels` (Task 2).
- The block's colliders must be off in 1952 too: its OBB goes through `pushOBB` under `ERA_COLLECT` (`game.js:1248`), so the existing `test_ctrl_y_hides_newer_buildings_and_back` (`off == solids`) covers it; Task 3 re-runs that test.

---

### Task 1: Flag the Winkelackerstrasse block `modern` in the pipeline and the world file

**Files:** `pipeline/era_1952.py`, `pipeline/tests/test_era_1952.py`, `data/world_hochrhein.json`

**Interfaces:**
- Produces: `era_1952.MODERN_OVERRIDES: dict[int, str]` (id → reason); `classify(...)` returns `"modern"` for every Swiss building whose id is a key. `data/world_hochrhein.json` building 171822637 ends with `"modern":true`.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_era_1952.py` (reuse its `house`, `pt`, `classify`, `SWISS` helpers):

```python
def test_override_makes_an_old_building_modern(monkeypatch):
    monkeypatch.setattr(E, "MODERN_OVERRIDES", {1: "test"})
    assert classify([house(1, 0, 0), house(2, 20, 0)], [pt(5, 5, None, 8011), pt(25, 5, None, 8011)]) == {1: "modern", 2: "old"}


def test_override_leaves_a_german_building_alone(monkeypatch):
    monkeypatch.setattr(E, "MODERN_OVERRIDES", {1: "test"})
    assert classify([house(1, 5000, 5000)], []) == {1: "de"}


def test_override_of_an_unknown_id_is_ignored(monkeypatch):
    monkeypatch.setattr(E, "MODERN_OVERRIDES", {999: "test"})
    assert classify([house(1, 0, 0)], [pt(5, 5, 1900)]) == {1: "old"}


def test_winkelackerstrasse_block_is_overridden():
    assert 171822637 in E.MODERN_OVERRIDES
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd pipeline && python -m pytest tests/test_era_1952.py -q`
Expected: the four new tests FAIL (`AttributeError: ... MODERN_OVERRIDES`), the old ones pass.

- [ ] **Step 3: Implement** in `pipeline/era_1952.py`: a module constant `MODERN_OVERRIDES = {171822637: "#1961: Winkelackerstrasse 2-8, GWR period 8011 on all four entrances, but a 12 m flat-roofed block is post-war"}` next to the other constants, a sentence about it in the module docstring, and in `classify` set `result[b["id"]] = "modern"` for every Swiss building (`swiss_idx`) whose id is in the map, after the decided verdicts are written.

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd pipeline && python -m pytest tests/test_era_1952.py -q`
Expected: all PASS.

- [ ] **Step 5: Write the flag into the world file** with a one-off (not committed) Python snippet: load `data/world_hochrhein.json`, set `b["modern"] = True` on the building with `id == 171822637` (it has no `modern` key today, so it lands last, as `apply` writes it), dump with `ensure_ascii=False, separators=(",", ":")`, `encoding="utf-8"`.

- [ ] **Step 6: Check only that building changed**

Run: `python3 -c "import json,subprocess;a=json.loads(subprocess.check_output(['git','show','HEAD:data/world_hochrhein.json']));b=json.load(open('data/world_hochrhein.json'));d=[x['id'] for x,y in zip(a['buildings'],b['buildings']) if x!=y];print(d, {k for k in a if a[k]!=b[k]})"`
Expected: `[171822637] {'buildings'}`

- [ ] **Step 7: Commit**

```bash
git add pipeline/era_1952.py pipeline/tests/test_era_1952.py data/world_hochrhein.json
git commit -m "fix(era): hide the Winkelackerstrasse block in 1952 (#1961)"
```

### Task 2: Hide debug height labels of `modern` buildings in 1952

**Files:** `debug.js`, `tests/debug.test.mjs`, `game.js`

**Interfaces:**
- Produces: `export function eraLabels(items, modernIds, eraOn)` in `debug.js` — `items`: label objects with `id`; `modernIds`: `Set` of building ids; returns `items` itself when `eraOn` is false, else a new array without the items whose `id` is in `modernIds`.

- [ ] **Step 1: Write the failing test** in `tests/debug.test.mjs` (add `eraLabels` to the import from `../debug.js`):

```js
test('eraLabels: in 1952 the labels of modern buildings drop out, today all stay', () => {
  const items = [{ id: 1, t: 'a' }, { id: 2, t: 'b' }, { id: 3, t: 'c' }];
  const modern = new Set([2, 3]);
  assert.deepEqual(eraLabels(items, modern, true), [{ id: 1, t: 'a' }]);
  assert.equal(eraLabels(items, modern, false), items);
  assert.deepEqual(eraLabels(items, new Set(), true), items);
  assert.deepEqual(eraLabels([], modern, true), []);
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/debug.test.mjs`
Expected: FAIL, `eraLabels` is not exported.

- [ ] **Step 3: Implement `eraLabels`** in `debug.js` next to `heightLabels`, with a `// #1961` comment.

- [ ] **Step 4: Wire it into the label layer in `game.js`**: import `eraLabels` in the `./debug.js` import (`game.js:7`); after the grid fill at `game.js:9916` add `DEBUG_H.modern = new Set(L ? L.buildings.filter(b => b.modern).map(b => b.id) : [])` (or put `modern` into the `DEBUG_H` literal); in `tick` (`game.js:9921`) pass `eraLabels(gridQuery(DEBUG_H.grid, x, z, 60), DEBUG_H.modern, ERA.on)` to `pickLabels` instead of the bare `gridQuery(...)`.

- [ ] **Step 5: Run the unit tests**

Run: `node --test tests/*.test.mjs`
Expected: all PASS (includes `tests/worldaccess.test.mjs` and the untouched `heightLabels` test).

- [ ] **Step 6: Commit**

```bash
git add debug.js tests/debug.test.mjs game.js
git commit -m "fix(debug): hide height labels of buildings gone in 1952 (#1961)"
```

### Task 3: Browser check, changelog, push

**Files:** `tests/test_era_toggle.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: Task 1's flag, Task 2's filter; game hooks `window.__mm.place(x, z, th)`, `window.__mm.wallRoleAt(x, z, tx, tz, up)`, `window.__mm.debug().heights` (items carry `id`), `window.__mm.era().on`.

- [ ] **Step 1: Add the end-to-end test** `test_1952_hides_the_winkelacker_block_and_the_labels_of_gone_buildings` to `tests/test_era_toggle.py` (`@needs_world`, `open_game(p, server, "?debug")`). It reads the modern ids from `WORLD`, places the car at `(1872.7, -289.6)`, waits for the labels to settle (`wait_for_function` on `window.__mm.debug().heights.length > 0`), and asserts:
  - today: `wallRoleAt` on a ray from a point south-west of the block towards `(1899.7, -365.5)` returns `'hall'` (pick endpoints that hit it; confirm the value before asserting);
  - today: at least one `heights` id is in the modern set (199700570 / 1386043161 are within 60 m);
  - after `Control+y` and `window.__mm.era().on`: the same ray does not return `'hall'`, and no `heights` id is in the modern set;
  - after `Control+y` again: the modern ids are back in `heights`;
  - `page.errors == []`.

- [ ] **Step 2: Add the CHANGELOG entry** under `[Unreleased]`, newest first, e.g. `` - `<TZ=Europe/Zurich date '+%F %H:%M'>` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) the **block at the Winkelackerstrasse** in Sisseln is gone, and the debug height labels of gone houses no longer float in the air. ``

- [ ] **Step 3: Commit and push before running the browser test**

```bash
git add tests/test_era_toggle.py CHANGELOG.md
git commit -m "test(era): 1952 hides the Winkelacker block and gone buildings' labels (#1961)"
git push
```

- [ ] **Step 4: Run the browser test in the foreground**

Run: `python -m pytest tests/test_era_toggle.py -k "winkelacker or ctrl_y_hides" -v` (generous timeout, foreground)
Expected: both PASS.
