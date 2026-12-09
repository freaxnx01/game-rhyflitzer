# Stale start-bar expectations in test_carselect: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `tests/test_carselect.py::test_choose_car_opens_the_screen_with_the_hatchback` green on `main` again by updating its two stale button-order expectations.

**Architecture:** Test-only change. The game's start bar is correct as shipped (#582 added `#futurebtn`, `fc44677` added `#ytbtn`). Only the hard-coded lists on lines 72–73 of the test are out of date.

**Tech Stack:** pytest + Playwright (Python), buildless static game.

**Spec:** `docs/superpowers/specs/2026-12-09-carselect-stale-bar-design.md`

## Global Constraints

- Do not touch `index.html`, `game.js` or any other test file.
- Keep exact-order equality assertions; do not loosen them to membership checks.
- No CHANGELOG entry (test-only, nothing changes for players).

## Review Focus

- Line 73 is hidden behind line 72 today. After fixing 72, the test must get past 73 too. Run the whole test, not one assertion.
- The primary-row list must match `BAR` in `tests/test_start_screen.py:10` exactly.

---

### Task 1: Update the two stale expectations

**Files:**
- Modify: `tests/test_carselect.py:72-73`

**Interfaces:** none (no production code).

- [ ] **Step 1: Confirm the failure (it is a stale test, so the red test already exists)**

Run: `python -m pytest "tests/test_carselect.py::test_choose_car_opens_the_screen_with_the_hatchback" -q`
Expected: FAIL with `At index 6 diff: 'futurebtn' != 'deliverybtn'`

- [ ] **Step 2: Update line 72 (primary row)**

```python
        assert page.evaluate("() => [...document.querySelector('#overlay .bar .row').children].map(b => b.id)") == ["cruisebtn", "startbtn", "blitzbtn", "huntbtn", "viewbtn", "tutorialbtn", "futurebtn", "deliverybtn", "carbtn", "mpbtn"]   # #107 Delivery, #582 Sisslerfeld morgen
```

- [ ] **Step 3: Update line 73 (secondary row, YouTube link sits between world and style)**

```python
        assert page.evaluate("() => [...document.querySelector('#overlay .row.secondary').children].map(b => b.id).slice(0, 3)") == ["worldbtn", "ytbtn", "stylebtn2"]
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `python -m pytest "tests/test_carselect.py::test_choose_car_opens_the_screen_with_the_hatchback" -q`
Expected: `1 passed` (verified locally during enrichment)

- [ ] **Step 5: Run the rest of the file and the start-screen tests**

Run: `python -m pytest tests/test_carselect.py tests/test_start_screen.py -q`
Expected: no new failures compared with `main`

- [ ] **Step 6: Commit**

```bash
git add tests/test_carselect.py
git commit -m "test(carselect): update stale start-bar expectations (#993)"
```
