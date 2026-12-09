# Talblick Obermumpf Viewpoint Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a fifth Hochrhein viewpoint, "Talblick Obermumpf", on the open meadow at world `(-2080, 3140)`, facing Obermumpf, with no trees within 35 m and an entry on the J list.

**Architecture:** One new def in `VIEWPOINT_DEFS.hochrhein` with a `clear` radius; two pure helpers in `viewpoints.js` turn those radii into a tree-free circle that `free()` in `game.js` honours (it filters the scatter trees, the OSM forest trees, props and houses). One fixed-point entry in `LANDMARK_INFO` puts the spot on the J list.

**Tech Stack:** Vanilla ES modules, `node --test` unit tests, Playwright (Python, `pytest`) e2e tests.

**Spec:** `docs/superpowers/specs/2026-12-08-talblick-obermumpf-design.md`

## Global Constraints

- Viewpoint: `{ id: 'talblick', n: 'Talblick Obermumpf', at: { x: -2080, z: 3140 }, r: 25, subject: { x: -2160.9, z: 2378.8 }, subjectN: 'Obermumpf', clear: 35 }`, appended **last** (existing ids keep indices 0–3).
- Names are proper names: never translated (no `strings.js` change).
- Not `modern`: it is offered in the 1952 layer too.
- J list entry: `{ name: 'Talblick Obermumpf', gemeinde: 'Obermumpf', at: [-2080, 3140], look: [-2160.9, 2378.8] }`, directly after `Dorfzentrum Obermumpf` in `LANDMARK_INFO`.
- No new files besides tests' edits; no dependencies; no version bump.
- Game code lives in `game.js`, not `index.html` (AGENT-NOTES.md).
- Commit and push the branch before running the Playwright verification; run it in the foreground.

## Review Focus

- A def whose `at` is a landmark key (string) and has `clear` → `viewClearings` skips it, no crash (Task 1 test).
- A def without `clear` (the four existing ones) → contributes no clearing (Task 1 test).
- A tree whose own radius overlaps the clearing edge (centre at 35 + rad − 0.1 m) → rejected; one at 35 + rad + 0.1 m → allowed (Task 1 test).
- Generated / other regions (`viewpointsFor` → `[]`) → `VIEW_CLEAR` empty, `free()` unchanged (Task 1 test on `viewClearings([])`).
- The 1952 layer: Talblick stays offered, so the 1952 run needs two shots, not one (Task 3 test).

---

### Task 1: Viewpoint def and clearing helpers (`viewpoints.js`)

**Files:**
- Modify: `viewpoints.js` (`VIEWPOINT_DEFS.hochrhein`, new exports after `resolveViewpoints`)
- Test: `tests/viewpoints.test.mjs`

**Interfaces:**
- Produces: `viewClearings(defs: Def[]) -> Array<{x: number, z: number, r: number}>`; `inViewClearing(clearings: Array<{x,z,r}>, x: number, z: number, rad: number) -> boolean`.

- [ ] **Step 1: Write the failing tests**

Update the first test and add three new ones in `tests/viewpoints.test.mjs` (import `viewClearings, inViewClearing`):

```js
test('VIEWPOINT_DEFS: Hochrhein has the five hand-picked viewpoints, Rheinblick at the issue coordinates', () => {
  assert.deepEqual(VIEWPOINT_DEFS.hochrhein.map(d => d.id), ['rheinblick', 'plattform', 'fridolinsbruecke', 'muensterplatz', 'talblick']);
  assert.deepEqual(VIEWPOINT_DEFS.hochrhein[0].at, { x: -1515.1, z: 870.4 });
  assert.equal(VIEWPOINT_DEFS.hochrhein[1].at, 'plattform');
});

test('VIEWPOINT_DEFS: Talblick Obermumpf stands on the meadow above Stein, faces Obermumpf, keeps 35 m tree-free (#804)', () => {
  const t = VIEWPOINT_DEFS.hochrhein.find(d => d.id === 'talblick');
  assert.deepEqual(t, { id: 'talblick', n: 'Talblick Obermumpf', at: { x: -2080, z: 3140 }, r: 25, subject: { x: -2160.9, z: 2378.8 }, subjectN: 'Obermumpf', clear: 35 });
});

test('viewClearings: one circle per def with a clear radius and a fixed spot', () => {
  const defs = [
    { id: 'a', at: { x: 1, z: 2 }, clear: 35 },
    { id: 'b', at: { x: 5, z: 6 } },
    { id: 'c', at: 'plattform', clear: 10 },
  ];
  assert.deepEqual(viewClearings(defs), [{ x: 1, z: 2, r: 35 }]);
  assert.deepEqual(viewClearings([]), []);
  assert.deepEqual(viewClearings(VIEWPOINT_DEFS.hochrhein), [{ x: -2080, z: 3140, r: 35 }]);
});

test('inViewClearing: a circle of radius rad overlapping a clearing is not free', () => {
  const c = [{ x: 0, z: 0, r: 35 }];
  assert.equal(inViewClearing(c, 36.9, 0, 2), true);
  assert.equal(inViewClearing(c, 37.1, 0, 2), false);
  assert.equal(inViewClearing([], 0, 0, 2), false);
});
```

Also change `viewpointsFor` test: `assert.equal(viewpointsFor({ id: 'hochrhein', generated: false }).length, 5);`

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/viewpoints.test.mjs`
Expected: FAIL (`viewClearings` not exported, ids list has 4 entries).

- [ ] **Step 3: Implement**

Append the Talblick def (Global Constraints) to `VIEWPOINT_DEFS.hochrhein` with a comment `// #804: the meadow above Stein, LV95 ≈ 2637701 / 1263647; clear = metres kept free of trees`. Add `viewClearings` (filter defs with `typeof d.clear === 'number'` and an object `at`) and `inViewClearing` (`Math.hypot(x - c.x, z - c.z) < c.r + rad` for any clearing). Extend the file's def comment to mention `clear`.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/viewpoints.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add viewpoints.js tests/viewpoints.test.mjs
git commit -m "feat(view): add the Talblick Obermumpf viewpoint (#804)"
```

### Task 2: Keep trees off the clearing (`game.js`) and list it on J (`landmarks.js`)

**Files:**
- Modify: `game.js` (import line 86; the `ADVENT_ON` block ~line 1331; `free()` ~line 1339)
- Modify: `landmarks.js` (after line 19, `Dorfzentrum Obermumpf`)
- Test: `tests/landmarks.test.mjs`

**Interfaces:**
- Consumes: `viewpointsFor`, `viewClearings`, `inViewClearing` from Task 1.

- [ ] **Step 1: Write the failing landmark tests**

In `tests/landmarks.test.mjs`:
- `assert.equal(LANDMARK_INFO.length, 49);` (was 48; add "the Talblick of #804" to the test title).
- In the `expected.splice(0, 0, …)` village-centre line, append `['Talblick Obermumpf', 'Obermumpf']` right after `['Dorfzentrum Obermumpf', 'Obermumpf']`.
- In both ordered name lists (the `e.map(x => x.n)` assertion and the "anchor missing: skipped" one), insert `'Talblick Obermumpf'` right after `'Dorfzentrum Obermumpf'`.
- New test:

```js
test('LANDMARK_INFO lists Talblick Obermumpf on the meadow, looking at Obermumpf (#804)', () => {
  const e = landmarkEntries(LANDMARK_INFO, {}, []).find(x => x.n === 'Talblick Obermumpf');
  assert.deepEqual(e, { n: 'Talblick Obermumpf', g: 'Obermumpf', x: -2080, z: 3140, look: [-2160.9, 2378.8] });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/landmarks.test.mjs`
Expected: FAIL (length 48, entry missing).

- [ ] **Step 3: Implement**

- `landmarks.js`: insert the J list entry (Global Constraints) after `Dorfzentrum Obermumpf`, comment `// #804: the viewpoint hunt's Talblick; J lands on the meadow facing Obermumpf`.
- `game.js`: add `viewClearings, inViewClearing` to the `./viewpoints.js` import; after `ADVENT_ON` add `const VIEW_CLEAR = L ? viewClearings(viewpointsFor(REGION)) : [];   // #804: viewpoints that keep their view free of trees -- early, so free() sees it`; in `free()` add `if (inViewClearing(VIEW_CLEAR, x, z, rad)) return false;` next to the other site guards.

- [ ] **Step 4: Run the full unit suite**

Run: `node --test tests/*.test.mjs`
Expected: PASS, no failures.

- [ ] **Step 5: Commit**

```bash
git add game.js landmarks.js tests/landmarks.test.mjs
git commit -m "feat(view): keep trees off the Talblick and list it on J (#804)"
```

### Task 3: E2E tests, tree check, changelog

**Files:**
- Modify: `tests/test_viewpoints.py`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: Update the Playwright tests**

In `tests/test_viewpoints.py`:
- HUD test: `total == 5`, ids `["rheinblick", "plattform", "fridolinsbruecke", "muensterplatz", "talblick"]`, `hud["total"] == "5" and hud["pips"] == 5`.
- `test_all_viewpoints_end_…`: score `i < 5`; expect `"600 / 750 points"` and `pts == 600`.
- Album test: score `i < 5`; `len(got) == 5`.
- `test_1952_plattform_viewpoint_not_offered`: offered `2`, `cpt == "2"`, `pips == 2`; score `[3, 4]`; `last["max"] == 300 and last["pts"] == 240`; hidden ids unchanged.
- `test_1952_toggled_back_…`: rename to `…_offers_all_five_viewpoints_again`; wait for `offered === 2` then `offered === 5`; assert `offered == 5`.
- New test:

```python
def test_talblick_meadow_has_no_tree_within_35_m(server):   # #804
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        near = page.evaluate("""() => [...(window.__TREES || []), ...(window.__FOREST || [])]
            .filter(t => Math.hypot(t[0] + 2080, t[1] - 3140) < 35).length""")
        b.close()
    assert near == 0, near
    assert errors == []
```

- [ ] **Step 2: Changelog**

Under `## [Unreleased]` → `### Added`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` New viewpoint **Talblick Obermumpf** on the meadow above Stein: look down the valley to **Obermumpf**, Mumpf and the Rhine. It is on the <kbd>J</kbd> list.
```

- [ ] **Step 3: Commit and push before verifying**

```bash
git add tests/test_viewpoints.py CHANGELOG.md
git commit -m "test(view): cover the fifth viewpoint and its clearing (#804)"
git push -u origin HEAD
```

- [ ] **Step 4: Run the Playwright tests (foreground)**

Run: `python3 -m pytest tests/test_viewpoints.py -v` (generous timeout)
Expected: all PASS.

- [ ] **Step 5: Look check**

J → "Talblick Obermumpf", take a screenshot facing Obermumpf; confirm no trunks in the foreground and the valley visible. If J leaves the car sliding on the slope, add a `jump` a few metres onto flatter meadow in `LANDMARK_INFO` and note it in the PR.
