# Stable cost gate load check (#1189) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `test_cost_within_budget`'s load check measures the road-profile work inside the page and compares it with the same page's load, so runner noise no longer fails it.

**Architecture:** `game.js` times the three load-time profile steps (`fitRoads`, `buildFit`, `sealFitEdges`) into a new `FIT_STATS.loadMs`, exposed through the existing `window.__mm.roadFit()`. The test replaces the two-load A/B load assert with `loadMs ≤ 0.15 × (load_ms − loadMs)` on the profile page.

**Tech Stack:** Buildless vanilla JS (`game.js`, ES module), pytest + Playwright (`tests/test_road_profiles.py`).

**Spec:** `docs/superpowers/specs/2026-12-08-cost-gate-fit-time-design.md`

## Global Constraints

- No new dependency, no build step; `game.js` stays long single-line style — use exact-string edits.
- `FIT_STATS.ms` keeps its meaning (buildFit only). `loadMs` is the new field; with `?noprofile=1` it stays `0`.
- Budget stays 15 % (#1152 A10): `loadMs <= 0.15 * (load_ms - loadMs)`.
- Triangle (`≤ 2_000_000`) and frame-time (`≤ 1.15 ×`) asserts stay unchanged; the A/B pair of loads stays.
- Browser tests are slow (each load ~2 min under throttle): run only the named tests, in the foreground, never the full suite.
- Changelog: test-only/internal change, no player-visible effect — no `CHANGELOG.md` entry.

## Review Focus

- `noprofile` page: `loadMs` must be exactly `0` (the profile steps are skipped) — pinned in Task 1 Step 1.
- Profile page: `loadMs` must include `buildFit` (so `loadMs >= ms`) — pinned in Task 1 Step 1.
- Double counting: `buildFit` must not add to `loadMs` itself as well as through the wrapper (would show as `loadMs ≈ 2 × ms`) — reviewer checks only one timing site per step.
- Assert message must carry both numbers so a future red run is diagnosable from the log.

---

### Task 1: time the profile work and gate on it

**Files:**
- Modify: `game.js:725` (`FIT_STATS`), `game.js:1045`, `game.js:1072`, `game.js:1083` (the three `if (L && !NO_PROFILE) …()` calls)
- Test: `tests/test_road_profiles.py` (`test_roads_on_profile_smooth_uncovered_and_no_cracks`, `test_noprofile_is_the_old_drape`, `test_cost_within_budget`)

**Interfaces:**
- Produces: `window.__mm.roadFit().loadMs: number` — ms spent in `fitRoads` + `buildFit` + `sealFitEdges` during load; `0` with `?noprofile=1`.

- [ ] **Step 1: Write the failing tests**

```python
# test_roads_on_profile_smooth_uncovered_and_no_cracks, next to the existing fit assert:
    assert r["fit"]["loadMs"] >= r["fit"]["ms"] > 0, r["fit"]       # #1189: loadMs holds buildFit and the other profile steps

# test_noprofile_is_the_old_drape, extend the assert:
    assert errors == [] and fit["cells"] == 0 and fit["noProfile"] and fit["loadMs"] == 0     # AC 11; #1189

# test_cost_within_budget: replace `assert new["load_ms"] <= 1.15 * base["load_ms"]` (and its comment) with
    # load (#1189): the profile work timed inside the page against the same page's load -- two separate loads on a shared
    # CI runner differed by +8 % .. +41 % for the same code, the fit itself stayed ~11 % (spec 2026-12-08-cost-gate-fit-time)
    rest = new["load_ms"] - new["loadMs"]
    assert new["loadMs"] <= 0.15 * rest, f"profile work {round(new['loadMs'])} ms > 15 % of the rest of the load {rest} ms"
```

- [ ] **Step 2: Run to verify they fail**

Run: `python -m pytest tests/test_road_profiles.py::test_noprofile_is_the_old_drape -x -s`
Expected: FAIL with `KeyError: 'loadMs'`.

- [ ] **Step 3: Implement**

In `game.js`: add `loadMs: 0` to `FIT_STATS` (line 725). Add a one-line helper next to `fitRoads`, e.g. `function timedProfileStep(step) { const t0 = performance.now(); step(); FIT_STATS.loadMs += performance.now() - t0; }` with a `// #1189` comment, and route the three guarded calls through it: `if (L && !NO_PROFILE) timedProfileStep(fitRoads);`, same for `buildFit` and `sealFitEdges`. `buildFit`'s own `Object.assign(FIT_STATS, {…, ms})` stays as is (it does not touch `loadMs`).

- [ ] **Step 4: Run the tests and verify they pass**

Run (foreground, generous timeout, ~10 min):
`python -m pytest tests/test_road_profiles.py::test_noprofile_is_the_old_drape tests/test_road_profiles.py::test_roads_on_profile_smooth_uncovered_and_no_cracks tests/test_road_profiles.py::test_cost_within_budget -s`
Expected: 3 passed. In the printed `#1152 cost` line, `profile.loadMs` ≥ `profile.ms` and roughly 10-13 % of `profile.load_ms`. Put the printed numbers in the PR description.

- [ ] **Step 5: Commit**

```bash
git add game.js tests/test_road_profiles.py
git commit -m "test(profiles): gate the fit's load cost inside the page, not across two loads (#1189)"
```
