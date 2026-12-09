# Underpass Headroom TLM Rule Implementation Plan (#996)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `test_every_underpass_has_headroom` judges TLM crossings by the TLM minimum of 3.0 m, so only the real defects stay red: Königsweg (#388) and Ankengasse.

**Architecture:** This is a test-only change in `tests/test_underpass.py`.

**Tech Stack:** pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-underpass-headroom-tlm-rule-design.md`

## Global Constraints

- Change only `tests/test_underpass.py`. Do not touch game.js or world.js.
- The test is **expected to stay red** after this change, failing only on Königsweg (4609, 5561)/(4609, 5565) and Ankengasse (-3379, 736). Do not exempt those.
- Run Playwright in the foreground. Commit and push before verifying.

## Review Focus

- **A TLM crossing below 3.0 m** must still fail. The Königsweg ones (2.94 / 2.56 m) prove it in the run output.

---

### Task 1: TLM-aware headroom threshold

**Files:**
- Modify: `tests/test_underpass.py:85-86`

**Interfaces:**
- Consumes: `window.__mm.crossings()` items `{ x, z, road, clearance, depth, railGap, capped, unsettled, tlm, ... }` (`game.js:5993`).

- [ ] **Step 1: Change the `bad` filter** in `test_every_underpass_has_headroom`:

```python
    # #120: side roads descend with the cut, so nothing caps it any more and every underpass has the full headroom;
    # #996: a swissTLM3D deck sits at its measured height with at least TLM_CLEAR_MIN (world.js) under it
    TLM_CLEAR_MIN = 3.0
    need = lambda c: TLM_CLEAR_MIN if c.get("tlm") else 4.45
    bad = [c for c in xs if (c["clearance"] < need(c) and c["depth"] < 5.99) or c["railGap"] >= 0.3]
```

- [ ] **Step 2: Run the test**

Run: `python3 -m pytest -q tests/test_underpass.py::test_every_underpass_has_headroom`
Expected: FAIL, and the `bad` list holds exactly 3 crossings: Königsweg ×2 and Ankengasse. None of the nine TLM sites at 3.28–4.44 m (unnamed 2861/3243 and 2858/3245, Laufenburgerstrasse, Landstrasse ×3, Schützenweg, unnamed -885/1200) is in it. Paste the list into the PR description.

- [ ] **Step 3: Commit + push**

```bash
git add tests/test_underpass.py
git commit -m "test(underpass): TLM crossings need the TLM minimum headroom (#996)"
git push
```
