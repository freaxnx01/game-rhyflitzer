# Plan: the hideout hall floor stops z-fighting (#454)

**Goal:** the gravel strip down T1 and the concrete disc of the lift hall no longer lie in one plane (both at `terrainH + 0.04`).
**Architecture:** two numbers in `game.js` (the disc's lift, one role added to a test hook), one Playwright test, one CHANGELOG line.
Spec: `docs/superpowers/specs/2026-12-07-hideout-floor-flicker-design.md`.

## Global constraints

- Playwright in the foreground, one test at a time, `python3 -m pytest`. Never the full suite (about 2 h). No `run_in_background`.
- Never edit an assertion to make a test green. Do not touch collision or floor height: the disc is drawing only.
- No new files; do not add a package or framework. Temporary files only in your own `mktemp -d`, deleted at the end.
- Edit `game.js` (game code lives there, not in `index.html`).

## Task 1: the failing test (the test is the spec)

**Files:** modify `tests/test_hideout.py` (add one test after `test_floor_lid_hall_and_lift`, which ends at line 110).

**Interface:** `window.__mm.rayHits(x, z, from)` (`game.js:5852`) returns `{ role: highest hit y | null }` over the named roles; `from` is the ray's start height.
`t1_point(h, before_door)` (`tests/test_hideout.py:43`) returns `((x, z), heading)`, a point on T1's axis `before_door` m before door A.

- [ ] **Step 1: Add the test.**

```python
@needs_world
def test_hall_floor_stone_disc_lies_above_the_gravel_strip(server):
    """#454: the gravel strip down T1 and the hall's stone disc were both at terrainH + 0.04 (0 mm apart) in front of the lift door;
    only gravel's polygon offset separated them, and the floor flickered. The disc now lies at least 15 mm above the strip."""
    with sync_playwright() as p:
        br, page, errors = open_page(p, server)
        h = page.evaluate("() => window.__mm.hideout()")
        gaps = []
        for before_door in (2, 6, 10):
            (x, z), _ = t1_point(h, before_door)
            hits = page.evaluate(f"() => window.__mm.rayHits({x}, {z}, {h['floor'] + 3})")   # 3 m over the floor: under the lid, over the disc
            gaps.append((before_door, hits["stone"], hits["gravel"]))
        br.close()
    assert errors == []
    for before_door, stone, gravel in gaps:
        assert stone is not None and gravel is not None, gaps
        assert stone - gravel >= 0.015, (before_door, gaps)
```

- [ ] **Step 2: Add the `gravel` role to the hook so the test can run.** In `game.js:5852` change the role list
  `['grass', 'field', 'meadow', 'road', 'roadOsm', 'stone', 'retaining', 'rail', 'motorway']` to
  `['grass', 'field', 'meadow', 'road', 'roadOsm', 'gravel', 'stone', 'retaining', 'rail', 'motorway']`.
  Run `python3 -m pytest "tests/test_hideout.py::test_hall_floor_stone_disc_lies_above_the_gravel_strip"` in the foreground (generous timeout, heavy:
  real world under SwiftShader; `ssh agent-jobs` is an option if the box is short of RAM, clean up what you create there).
  Expected: FAIL, `stone - gravel` is `0.0` (stone 72.3758 and gravel 72.3758 on this checkout, floor 72.3358).

## Task 2: separate the disc from the strip

**Files:** modify `game.js` (line 1987, the `disc(...)` call in `hideoutBuild`).

- [ ] **Step 1:** change the lift argument of the hall disc from `0.04` to `0.06`:

```javascript
  disc(cx, cz, nodeR(CAVE.nodes.hall, u) - u.wall, 0.06, 'stone', col('#9aa0a6'));
```

  `disc` computes `Math.max(terrainH + y, roadSurfH + 0.01)` per vertex (`game.js:1308`); in the hall `terrainH` is the flat floor, so the disc is 20 mm over the
  strip (`ribbon(..., 0.04, 'gravel', ...)`, `game.js:1986`, unchanged). Add to the comment above (line 1984) one clause:
  `// the disc 2 cm over the strip, never coplanar with it (#454)`.

- [ ] **Step 2:** re-run the Task 1 test, foreground. Expected: PASS (`stone - gravel` is about 0.02).

- [ ] **Step 3:** run the existing hideout floor test, foreground, one test:
  `python3 -m pytest "tests/test_hideout.py::test_floor_lid_hall_and_lift"`. Expected: PASS (its `abs(t - floor) < 0.3` reads `terrainH`, unchanged).

## Task 3: CHANGELOG and commit

**Files:** modify `CHANGELOG.md` (under `## [Unreleased]`, a `### Fixed` list if one exists there, otherwise create it; newest first).

- [ ] **Step 1:** take the timestamp with `TZ=Europe/Zurich date '+%F %H:%M'` and add, in the hand-written player style:

```markdown
- `<timestamp>` In the **hideout** hall the **floor** in front of the **lift** no longer **flickers**.
```

- [ ] **Step 2:** `git diff --stat` must show `game.js` (2 lines), `tests/test_hideout.py`, `CHANGELOG.md` only. Commit
  `fix(hideout): lift the hall's stone disc 2 cm over the gravel strip (#454)` with `Closes #454`. Open a PR to `main`; do not push to `main`.

## Verification summary

- New test: red before Task 2, green after. `test_floor_lid_hall_and_lift` stays green.
- Manual check is optional: drive into the cave, stop in front of the lift; the floor holds still. Do not run the full suite.
