# Road Profiles Only on the Real Heightmap Implementation Plan (#1579)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the heightmap `.mmh` is missing, the game stops fitting the fallback ground to road profiles that were measured on the real terrain. This turns the two row-house tests green again.

**Architecture:** `NO_PROFILE` (`game.js:727`) already gates every profile step: `deckTwins` and `dualPartners` (765/775), `liftBankProfiles`/`matchTwinDecks` (875), `fitRoads` (1049), `buildFit` (1076) and `sealFitEdges` (1087). Make it also true when `REAL` is null (`game.js:544`, defined earlier in the module).

**Tech Stack:** vanilla JS (`game.js`), pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-road-fit-needs-heightmap-design.md`

## Global Constraints

- Do not edit `tests/test_row_houses.py`'s two existing tests: they must pass unchanged.
- Do not touch the fallback terrain (`baseH`) or the world JSON.
- CHANGELOG entry under `[Unreleased]`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.
- Run Playwright tests in the foreground. Commit and push before verifying.

## Review Focus

- **Real heightmap loaded:** `__mm.roadFit().noProfile` must stay `false`, so profiles still run. Pinned in Task 1.
- **Other mmh-blocked browser tests:** they now run without profiles. If one goes red in CI, investigate it; never loosen its assertion.

---

### Task 1: Gate road profiles on the real heightmap

**Files:**
- Modify: `game.js:727`
- Test: `tests/test_row_houses.py` (append one test; leave the existing tests untouched)
- Modify: `CHANGELOG.md`

**Interfaces:**
- Consumes: `window.__mm.roadFit()` → `{ ..., noProfile: boolean }` (`game.js:5932`), `window.__mm.probe(x, z).terrain`, the existing helpers `open_page` and `outside_long_face` in `tests/test_row_houses.py`.

- [ ] **Step 1: Write the failing test** (append to `tests/test_row_houses.py`)

```python
@needs_world
def test_without_heightmap_no_road_profiles_and_flat_ground_at_the_row_houses(server):
    """#1579: profiles carry real-terrain heights; without the .mmh they must not lift the fallback ground (#1152 fit)."""
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    b = {x["id"]: x for x in w["buildings"]}[171822664]
    x, z, cx, cz = outside_long_face(b)
    with sync_playwright() as p:
        br, page = open_page(p, server)          # blocks the .mmh
        fit = page.evaluate("() => window.__mm.roadFit()")
        out = page.evaluate(f"() => window.__mm.probe({x}, {z}).terrain")
        mid = page.evaluate(f"() => window.__mm.probe({(x + cx) / 2}, {(z + cz) / 2}).terrain")
        ctr = page.evaluate(f"() => window.__mm.probe({cx}, {cz}).terrain")
        br.close()
    assert fit["noProfile"] is True, fit
    assert abs(out - ctr) < 1.0 and abs(mid - ctr) < 1.0, (out, mid, ctr)   # main before the fix: mid − ctr ≈ +3.3 m
```

- [ ] **Step 2: Run it and confirm that it fails**

Run: `python3 -m pytest tests/test_row_houses.py -q -k without_heightmap`
Expected: FAIL on `noProfile` being `False`.

- [ ] **Step 3: Implement.** In `game.js:727`, change the line to `const NO_PROFILE = !REAL || new URLSearchParams(location.search).get('noprofile') === '1';`. Extend the trailing comment: `#1579: the profiles are measured on the real heightmap; without it they would lift the fallback ground into houses`.

- [ ] **Step 4: Run the whole file**

Run: `python3 -m pytest tests/test_row_houses.py -q`
Expected: 4 passed. The two formerly red tests are green, unchanged.

- [ ] **Step 5: Check that profiles still run with the real heightmap.** Run one test that loads the `.mmh` and exercises the fit: `python3 -m pytest tests/test_road_underpass.py -q -x`. Expected: the same result as on `main` (if it is red on `main` too, note that in the PR).

- [ ] **Step 6: CHANGELOG + commit + push**

```markdown
- `<timestamp>` Without the height data, the ground beside the roads no longer rises into the **Bodenackerstrasse row houses**: **road profiles** run only on the real terrain.
```

```bash
git add game.js tests/test_row_houses.py CHANGELOG.md
git commit -m "fix(world): road profiles only on the real heightmap (#1579)"
git push
```
