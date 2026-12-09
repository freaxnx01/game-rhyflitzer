# Re-baseline Untouched Crossings Implementation Plan (#1296)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `test_untouched_crossings_unchanged` is green again, with the six entries that #1328 and #1257 intentionally moved re-baselined.

**Architecture:** Fixture data plus a test comment. No game code.

**Tech Stack:** JSON fixture, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-untouched-crossings-rebaseline-design.md`

## Global Constraints

- Change only `tests/fixtures/tlm_hochrhein_crossings.json` (6 `before` blocks) and the comment in `tests/test_tlm_heights.py:131-132`.
- Keep the 0.01 m tolerance. Do not touch any other fixture entry.
- Match entries by `road` + `x`/`z` (rounded), not by line number.

## Review Focus

- **A seventh mismatch:** if the run shows any entry other than these six, stop and report it. Do not re-baseline it.

---

### Task 1: Re-baseline six `before` blocks

**Files:**
- Modify: `tests/fixtures/tlm_hochrhein_crossings.json`
- Modify: `tests/test_tlm_heights.py:131-132` (comment only)

- [ ] **Step 1: Run RED**

Run: `python3 -m pytest -q tests/test_tlm_heights.py::test_untouched_crossings_unchanged`
Expected: FAIL listing exactly these 6 crossings: Kaistenbergstrasse (4304, 4478) and (4297, 4487), unnamed (-873, 1091) and (-875, 1103), Fabrikstraße (4352, -1190), Murgtalstraße (4523, -1182). Take the "now" values from the assertion output. They must match the table below within 0.002 m; if any differs more, stop and report.

- [ ] **Step 2: Set the `before` blocks** (deck / road / clearance / depth):

| road, x, z | deck | road | clearance | depth |
|---|---|---|---|---|
| Kaistenbergstrasse, 4304, 4478 | 68.995 | 63.354 | 4.441 | 2.418 |
| Kaistenbergstrasse, 4297, 4487 | 69.055 | 63.424 | 4.431 | 1.627 |
| (unnamed), -873, 1091 | 22.131 | 15.925 | 5.006 | 5.561 |
| (unnamed), -875, 1103 | 22.135 | 15.703 | 5.232 | 5.382 |
| Fabrikstraße, 4352, -1190 | 46.105 | 39.738 | 5.167 | 2.485 |
| Murgtalstraße, 4523, -1182 | 53.601 | 44.964 | 7.436 | 0 |

Use the exact values from the Step 1 output where they carry more digits.

- [ ] **Step 3: Extend the comment** above the loop: `# #1296 re-baselined six more: #1328 seats the A3 one-way twin decks (Kaistenbergstrasse x2, -873/1091 pair) on one shared line; #1257's DGM1 moved the German-side roads (Fabrikstraße 4352, Murgtalstraße 4523)`.

- [ ] **Step 4: Run GREEN**

Run: `python3 -m pytest -q tests/test_tlm_heights.py::test_untouched_crossings_unchanged`
Expected: PASS.

- [ ] **Step 5: Commit + push**

```bash
git add tests/fixtures/tlm_hochrhein_crossings.json tests/test_tlm_heights.py
git commit -m "test(tlm): re-baseline six crossings moved by #1328 and #1257 (#1296)"
git push
```
