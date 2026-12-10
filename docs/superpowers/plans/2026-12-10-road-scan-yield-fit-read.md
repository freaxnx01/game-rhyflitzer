# Road scan red on main: guard the yield blend's fit read (#1274) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tests/test_road_scan.py::test_no_new_grass_over_road_spots` green on main by removing the 38 grass-over-road spots #1277 introduced, and bringing the known list up to date.

**Architecture:** One-line guard in `yieldBaseH` (`game.js:840`): a yielding road reads the drawn 4 m fit only where `fitCutRoads` moves the ground (the cut/ramp case #1277 meant); everywhere else it blends to the unfitted ground again, as #1247 designed. Then the known list drops the 2 spots #1275 fixed and lists the 1 it introduced.

**Tech Stack:** Vanilla JS (`game.js`, buildless), pytest + Playwright (SwiftShader) tests.

**Spec:** `docs/superpowers/specs/2026-12-10-road-scan-yield-fit-read-design.md`

## Global Constraints

- Buildless browser game: no new packages, no bundler.
- Do not re-baseline regressions: only the 3 known-list edits below are allowed.
- Never modify `tests/test_road_scan.py` assertions to make it green.
- Run Playwright tests in the foreground; commit and push the branch before starting the slow verification.
- CHANGELOG entry timestamp: `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.

## Review Focus

- Hintere Dorfstrasse beside the A3's west pair (x −3415.3 z 675.9): must stay free of grass (#1277's original fix). Covered by the full road scan in Task 1 (dropping line 840 instead of guarding it brings this spot back at 0.069 m).
- The A3 decks at Stein / Zürcherstrasse junction (#1275, #1277): no cracks or buried roads. Covered by the existing A3 tests in Task 1 Step 4.
- Kaistenberg decks and TLM heights (other `fitCutRoads` users): covered by the existing tests in Task 1 Step 4.

---

### Task 1: Guard the fit read and update the known list

**Files:**
- Modify: `game.js:833-843` (`yieldBaseH` and its comment)
- Modify: `tests/road_scan_known.json`
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Fixed`)
- Test: `tests/test_road_scan.py` (existing, currently red; no edits)

**Interfaces:**
- Consumes: `fitCutRoads(x, z, m) -> number` (0 where no cut-fit road or ramp reaches), `meshH(x, z) -> number`, `patchH`, `FIT_CELLS`, `FIT_N` (all existing in `game.js`).
- Produces: nothing new; `yieldBaseH(x, z) -> number` keeps its signature.

- [ ] **Step 1: Confirm the failing test**

Run: `python -m pytest "tests/test_road_scan.py::test_no_new_grass_over_road_spots" -v`
Expected: FAIL, about 40 new spots (e.g. `x -123.2 z 1067.3 … Rohrmatt`) and 2 known spots gone (`x -674.6 z 1073.2`, `x -582.5 z 1051.2`).

- [ ] **Step 2: Guard the fit read in `yieldBaseH` (`game.js:840`)**

Change the line to read the fit only where `fitCutRoads` reaches:

```js
const q = FIT_CELLS.get(key); if (q && fitCutRoads(x, z, meshH(x, z))) return patchH(q, FIT_N, fx - i, fz - j);   // #1274: only where fitCutRoads reaches (a cut, a ramp) -- the drawn 4 m fit there: fitCutRoads read exactly stood up to 0.3 m under its lattice (Hintere Dorfstrasse); elsewhere the yield goes to the ground before the fit (#1247), else grass stood up to 0.56 m over 38 roads map-wide
```

Update the comment above `function yieldBaseH` to say the 4 m fit is read only where `fitCutRoads` reaches.

- [ ] **Step 3: Update `tests/road_scan_known.json`**

Remove the two entries #1275 fixed: `{"x": -674.6, "z": 1073.2, "n": "(unnamed)", …}` and `{"x": -582.5, "z": 1051.2, "n": "(unnamed)", …}`.
Add, in descending-`d` order with the file's existing format:

```json
 {
  "x": -3385.6,
  "z": 794.6,
  "n": "Ankengasse",
  "d": 0.339,
  "issue": null
 }
```

(The list goes from 20 to 19 entries.)

- [ ] **Step 4: Run the tests**

Run: `python -m pytest tests/test_road_scan.py -v`
Expected: all PASS; the scan reports 19 spots, none new, none gone (measured 2026-12-10 with this exact change on main d8034b7).

Run: `python -m pytest tests/test_a3_bridge_stein.py tests/test_zuercherstrasse_junction.py tests/test_road_underpass.py tests/test_kaistenberg_decks.py tests/test_tlm_heights.py -v` and `node --test tests/*.test.mjs`
Expected: same results as on main (any failure must also fail on main unchanged; say so in the PR).

- [ ] **Step 5: CHANGELOG entry under `[Unreleased]` → `### Fixed`**

Example: ``- `<timestamp>` **Grass** no longer pokes through the edge of **roads** across the map (Rohrmatt, Basler Straße, Laufenburgerstrasse and about 35 more spots).``

- [ ] **Step 6: Commit**

```bash
git add game.js tests/road_scan_known.json CHANGELOG.md
git commit -m "fix(world): yielding roads read the 4 m fit only where a cut fit reaches (#1274)"
```
