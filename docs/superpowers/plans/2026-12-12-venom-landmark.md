# The Venom J-1648 as a landmark Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One `LANDMARK_INFO` entry puts the Venom J-1648 into the J list, the sights and the random checkpoint pool, and hides it in the 1952 layer.

**Architecture:** `landmarkEntries` turns each `LANDMARK_INFO` item into a `JUMP_ENTRIES` entry; the J dialog, the minimap marks and `randomPool()` all read those. The era layer hides `modern` entries. So the whole feature is data plus tests; `game.js` is not touched.

**Tech Stack:** vanilla ES modules, `node --test`, Playwright (one targeted test).

**Spec:** `docs/superpowers/specs/2026-12-12-venom-landmark-design.md`

## Global Constraints

- Touch only `landmarks.js`, `tests/landmarks.test.mjs`, `tests/randomtargets.test.mjs`, `tests/test_venom.py`, `tests/test_jump.py`, `CHANGELOG.md`. Not `game.js`, `venom.js`, `venommesh.js` (#1942 is editing the lettering there) and not the plane code (#1945 and #1946).
- The entry name is `Venom J-1648`, never translated. No new strings, no new keys.
- TDD: the failing test first, then the data. Never edit a test to make it green.
- Headless verification runs in the foreground; commit and push before starting it. Run exactly one Playwright test (Task 3), `tests/test_venom.py::test_venom_is_a_landmark_and_gone_in_1952`, not the full suite.
- CHANGELOG: German first, an indented `  - en:` line, time from `TZ=Europe/Zurich date '+%F %H:%M'`.

## Review Focus

- The entry sits right after `Flugplatz Schupfart` and its `at` equals `VENOM.at` → pin test in Task 1.
- The entry is gone in 1952 → `modern: true` and the era assertions in Tasks 1 and 3.
- The random pool still holds the airfield and now the Venom, both snapping to the road graph → Task 2.

### Task 1: The landmark entry

**Files:** `landmarks.js`, `tests/landmarks.test.mjs`

- [ ] **Step 1: Write the failing tests.** In `tests/landmarks.test.mjs` add the import `import { VENOM } from '../venom.js';` and `import { eraShown } from '../timelayer.js';` next to the others, change `assert.equal(LANDMARK_INFO.length, 51);` (line 72) to `52`, and add after the `#47` test:

```js
test('#1966: the Venom J-1648 is a Schupfart landmark right after the airfield, pinned to the jet and gone in 1952', () => {
  const info = LANDMARK_INFO.find(l => l.name === 'Venom J-1648');
  assert.deepEqual(info, { name: 'Venom J-1648', gemeinde: 'Schupfart', at: [-1020, 4700], jump: [-1014.6, 4716.9], look: [-1020, 4700], modern: true });
  assert.deepEqual(info.at, [...VENOM.at]);   // the entry cannot drift from the jet
  assert.deepEqual(info.look, [...VENOM.at]);
  const e = landmarkEntries(LANDMARK_INFO, { flugplatzSchupfart: { x: -1219.4, z: 4633.6 } }, []);
  const names = e.filter(x => x.g === 'Schupfart').map(x => x.n);
  assert.deepEqual(names, ['Flugplatz Schupfart', 'Venom J-1648']);
  const v = e.find(x => x.n === 'Venom J-1648');
  assert.deepEqual(v, { n: 'Venom J-1648', g: 'Schupfart', x: -1020, z: 4700, modern: true, j: [-1014.6, 4716.9], look: [-1020, 4700] });
  assert.equal(eraShown(v, true), false);
  assert.equal(eraShown(v, false), true);
  assert.deepEqual(filterLandmarks(e, 'venom', null).map(x => x.n), ['Venom J-1648']);
});
```

Also change the `#47` test's `filterLandmarks(e, 'flugplatz', null)` expectation only if it now matches two rows: it does not (the Venom's name has no "flugplatz"), so leave it.

- [ ] **Step 2: Run, expect failure.** `node --test tests/landmarks.test.mjs` fails on the count and the missing entry.

- [ ] **Step 3: Add the data.** In `landmarks.js` insert directly after the `Flugplatz Schupfart` line (line 37):

```js
  { name: 'Venom J-1648', gemeinde: 'Schupfart', at: [-1020, 4700], jump: [-1014.6, 4716.9], look: [-1020, 4700], modern: true },   // #1966: the jet on its mount (#1419, venom.js VENOM.at); J lands at the Staffelweg's lane end 17.7 m north, a 1952 road, facing it; modern: not there in 1952
```

- [ ] **Step 4: Run, expect pass.** `node --test tests/landmarks.test.mjs` and then `node --test tests/*.test.mjs` (the full node suite is fast); fix only what this change broke, other counts included.

- [ ] **Step 5: Commit.** `feat(landmarks): list the Venom J-1648 under Schupfart (#1966)`.

### Task 2: The random pool

**Files:** `tests/randomtargets.test.mjs`

- [ ] **Step 1: Write the test.** Add `'Venom J-1648'` to the name list in the `for` loop at line 16 of `tests/randomtargets.test.mjs`, and below the loop:

```js
test('randomPool_realWorld_venomDrawsAtItsLaneEnd', () => {
  const q = pool.find(e => e.n === 'Venom J-1648');
  assert.deepEqual([q.x, q.z], [-1014.6, 4716.9]);   // no draw: the pool falls back to jump
});
```

- [ ] **Step 2: Run.** `node --test tests/randomtargets.test.mjs` passes after Task 1 (the pool is built from `LANDMARK_INFO` the way `game.js:6794` builds it). If `data/world_hochrhein.json` is missing the file's existing guard applies; do not weaken it.

- [ ] **Step 3: Commit.** `test(landmarks): the Venom is in the random checkpoint pool (#1966)`.

### Task 3: One browser test and the Schupfart row

**Files:** `tests/test_venom.py`, `tests/test_jump.py`

- [ ] **Step 1: Edit `tests/test_jump.py:552`.** The Schupfart chip now lists two landmarks:

```python
        assert rows(page) == [{"n": "Flugplatz Schupfart", "g": "Schupfart"}, {"n": "Venom J-1648", "g": "Schupfart", "modern": True}, {"n": "Random spot", "g": None}]
```

(`jumpList()` adds `modern: true`, `game.js:9301`.) Edit only; do not run this test.

- [ ] **Step 2: Add to `tests/test_venom.py`:**

```python
@needs_world
def test_venom_is_a_landmark_and_gone_in_1952(server):
    """#1966: J lists the Venom, Enter parks the car by the jet; in 1952 the row is gone."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        page.keyboard.press("KeyJ")
        page.keyboard.type("venom")
        listed = page.evaluate("() => window.__mm.jumpList()")
        page.keyboard.press("Enter")
        c = page.evaluate("() => window.__mm.car()")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.keyboard.press("KeyJ")
        page.keyboard.type("venom")
        past = page.evaluate("() => window.__mm.jumpList()")
        b.close()
    assert [r["n"] for r in listed] == ["Venom J-1648"], listed
    assert math.hypot(c["x"] + 1020, c["z"] - 4700) < 25, c
    assert [r["n"] for r in past if r["n"].startswith("Venom")] == [], past
    assert not errors, errors
```

If `Control+y` does not toggle the era while the J dialog is closed, close the dialog first with `Escape` before the toggle (the first test in the file toggles with the dialog closed).

- [ ] **Step 3: Commit and push, then run that one test in the foreground** with a generous timeout: `python3 -m pytest tests/test_venom.py -k landmark_and_gone -x`. Expected: pass. If the car lands off by more than 25 m, print `c` and fix the `jump` point in Task 1, not the test.

- [ ] **Step 4: Commit.** `test(landmarks): J lists the Venom and 1952 hides it (#1966)`.

### Task 4: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` / `### Added` add, newest first, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<date time>` Die **Venom J-1648** steht jetzt in der **Sprungliste** (<kbd>J</kbd>) unter Schupfart, bei den **Sehenswürdigkeiten** und kommt ab und zu als **Checkpoint** in einer zufälligen Strecke vor. In der 1952-Ansicht fehlt sie, wie der Jet selbst.
  - en: The **Venom J-1648** is now in the **jump list** (<kbd>J</kbd>) under Schupfart, among the **sights**, and now and then turns up as a **checkpoint** on a random course. It is not there in the 1952 view, just like the jet itself.
```

- [ ] **Step 2: Commit.** `docs(changelog): the Venom J-1648 as a landmark (#1966)`.
