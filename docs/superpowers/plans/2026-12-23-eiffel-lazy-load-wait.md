# Eiffel Lazy-Load Wait Implementation Plan (#2344)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `test_eiffel_model_loads_lazily_and_matches_the_feet` detects the model's download again and is green.

**Architecture:** The test waits for the request through Playwright instead of the browser's resource timing list, which holds only 250 entries and is full before the car reaches the Hübel.

**Tech Stack:** Python 3.12, pytest, Playwright sync API.

**Spec:** `docs/superpowers/specs/2026-12-23-eiffel-lazy-load-wait-design.md`

## Global Constraints

- Only `tests/test_hideout.py` changes. No game code, no workflow file, no new package.
- No longer timeout, no retry, no weakened or removed assertion.
- No `CHANGELOG.md` entry (nothing changes for the player).
- Pipeline agents never start a browser (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is the browser check.
- PR body: `Closes #2344`.

## Review Focus

- The request starts while `sim(...)` is still running: the wait must be armed before the call, so `sim` goes inside the `with` block.
- The model is fetched too early (at boot): the existing `room_glbs(requests) == []` assertion before the drive must stay.
- The model is fetched twice: the existing `len(rg) == 1` assertion must stay.

---

### Task 1: Wait for the model's request, not for the browser's list

**Files:** `tests/test_hideout.py`

- Modify: `tests/test_hideout.py`

**Interfaces:** none (one test body).

The failing test exists already and its failure is measured (see the spec), so there is no new test to write.

- [ ] **Step 1: Replace the wait** in `test_eiffel_model_loads_lazily_and_matches_the_feet`. These two lines:

```python
        page.evaluate(f"() => window.__mm.sim({MOUTH_ROAD[0]}, {MOUTH_ROAD[1]}, {HEADING}, 0, 0.1, [])")
        page.wait_for_function("() => performance.getEntriesByType('resource').some(r => r.name.endsWith('eiffel_tower.glb'))", timeout=60000)
```

become:

```python
        # #2344: not performance.getEntriesByType('resource') -- the browser keeps 250 entries and the boot alone loads more
        with page.expect_request(lambda r: r.url.endswith("/eiffel_tower.glb"), timeout=60000):
            page.evaluate(f"() => window.__mm.sim({MOUTH_ROAD[0]}, {MOUTH_ROAD[1]}, {HEADING}, 0, 0.1, [])")
```

The same `sim(...)` line also stands in `test_eiffel_placeholder_survives_a_blocked_model`: leave that one alone.

- [ ] **Step 2: Check without a browser**

Run: `python -m pytest tests/test_hideout.py --collect-only -q -k eiffel_model_loads`
Expected: one test collected, no error.

Run: `grep -c "getEntriesByType" tests/test_hideout.py`
Expected: `1` (the comment).

- [ ] **Step 3: Commit**

```bash
git add tests/test_hideout.py
git commit -m "test(hideout): wait for the Eiffel request, not the full resource list (#2344)"
```

- [ ] **Step 4: Open the PR.** Its `Tests` run selects `tests/test_hideout.py`, and `test_eiffel_model_loads_lazily_and_matches_the_feet` must pass there. The assertions after the wait have not run since the test turned red: if one of them fails in that run, report it in the PR and do not loosen it.
