# Yield-ramp test red on main: guard the yield blend's fit read (#1290) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tests/test_road_profiles.py::test_road_stays_over_the_ground_in_yield_ramps` green on main again (covered 0).

**Architecture:** The same one-line guard #1274 plans in `yieldBaseH` (`game.js:840`): a yielding road reads the drawn 4 m fit only where `fitCutRoads` moves the ground; elsewhere it blends to the ground before the fit, as #1247 designed. Measured on agent-jobs 2026-12-10: main 427/4910 covered (worst 0.75 m at x −123.2 z 1067.3), with the guard 0/4910.

**Tech Stack:** Vanilla JS (`game.js`, buildless), pytest + Playwright (SwiftShader).

**Spec:** `docs/superpowers/specs/2026-12-10-yield-ramp-covered-design.md`

## Global Constraints

- Buildless browser game: no new packages, no bundler.
- Never modify `tests/test_road_profiles.py` to make it green.
- Run Playwright tests in the foreground; commit and push the branch before the slow verification.
- Line text identical to #1274's plan, so whichever of #1274/#1290 lands second rebases onto an identical line.
- CHANGELOG timestamp: `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.

---

### Task 1: Guard the fit read in `yieldBaseH`

**Files:**
- Modify: `game.js:833-843` (`yieldBaseH` and the comment above it)
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Fixed`)
- Test: `tests/test_road_profiles.py` (existing, red; no edits)

**Interfaces:**
- Consumes: `fitCutRoads(x, z, m) -> number` (0 where no cut-fit road or ramp reaches), `meshH`, `patchH`, `FIT_CELLS`, `FIT_N` (existing in `game.js`).
- Produces: nothing new; `yieldBaseH(x, z) -> number` keeps its signature.

- [ ] **Step 1: Confirm the failing test**

Run: `python -m pytest "tests/test_road_profiles.py::test_road_stays_over_the_ground_in_yield_ramps" -s -v`
Expected: FAIL, `covered` about 430–460 of 4910, worst ≈ 0.75 at `[-123.2, 1067.3]`.
If it PASSES: #1274 already landed the guard. Check `grep -n "q && fitCutRoads(x, z, meshH(x, z))" game.js`; if found, skip Steps 2–3, run Step 4 and report in the PR/issue that #1274 fixed it (no code change).

- [ ] **Step 2: Guard the line (`game.js:840`)**

Replace

```js
    const q = FIT_CELLS.get(key); if (q) return patchH(q, FIT_N, fx - i, fz - j);   // the drawn 4 m fit: fitCutRoads read exactly stood up to 0.3 m under its lattice in a cut (Hintere Dorfstrasse, Kaisten)
```

with

```js
    const q = FIT_CELLS.get(key); if (q && fitCutRoads(x, z, meshH(x, z))) return patchH(q, FIT_N, fx - i, fz - j);   // #1274: only where fitCutRoads reaches (a cut, a ramp) -- the drawn 4 m fit there: fitCutRoads read exactly stood up to 0.3 m under its lattice (Hintere Dorfstrasse); elsewhere the yield goes to the ground before the fit (#1247), else grass stood up to 0.56 m over 38 roads map-wide
```

Update the comment above `function yieldBaseH` (`game.js:833-834`) to say the 4 m fit is read only where `fitCutRoads` reaches (#1274, #1290).

- [ ] **Step 3: CHANGELOG entry under `[Unreleased]` → `### Fixed`** (create the subsection if missing)

Example: ``- `<timestamp>` **Grass** no longer covers the edge of the **road** where it runs into a smoothed stretch (Rohrmatt and other places).``

- [ ] **Step 4: Run the tests**

Run: `python -m pytest tests/test_road_profiles.py -v`
Expected: `test_road_stays_over_the_ground_in_yield_ramps` PASS with covered 0 (measured 0/4910); the other tests the same as on main.

Run: `python -m pytest tests/test_road_scan.py -v`
Expected: the guard removes the #1274 regressed spots; any remaining failure there is the known-list update #1274 owns — say so in the PR.

- [ ] **Step 5: Commit**

```bash
git add game.js CHANGELOG.md
git commit -m "fix(world): yielding roads read the 4 m fit only where a cut fit reaches (#1290)"
```
