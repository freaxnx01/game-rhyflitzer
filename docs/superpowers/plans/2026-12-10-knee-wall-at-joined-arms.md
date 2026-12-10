# Knee Wall at Joined Arms Implementation Plan (#1681)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The outer side of the Königsweg → trail bend gets a retaining wall piece, so `test_no_open_cut_faces` is green again and #388's gains hold.

**Architecture:** About 14 lines in the trough-wall builder in `game.js`. Remember each side's run ends near a polyline end; after the `byRoad` loop, pair run ends of different roads whose polyline ends coincide; place one guarded `troughPiece` along the chord.

**Tech Stack:** vanilla JS (`game.js`), pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-knee-wall-at-joined-arms-design.md`

## Global Constraints

- Change only `game.js`, `tests/test_underpass.py` and `CHANGELOG.md`. No `world.js` change.
- World-wide, the change adds **exactly one** wall piece (749 → 750). Check this with the wall count before and after; if it adds more, the guards are wrong.
- CHANGELOG under `[Unreleased]`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.
- Run Playwright in the foreground. Commit and push before verifying. `test_trough_walls` can flake on the `#startbtn` click on the GPU browser; rerun it once before treating it as red.

## Review Focus

- **A straight way-split** (one road split into two OSM ways with a shared end) must get no knee. The midpoint-covered guard handles it.
- **The inner side of a bend** must get no knee. Same guard.

---

### Task 1: Knee piece across the outer side of a joined bend

**Files:**
- Modify: `game.js` (trough-wall builder, the `byRoad` loop at ~2741–2756)
- Test: `tests/test_underpass.py`
- Modify: `CHANGELOG.md`

**Interfaces:**
- Consumes: `wallSpans`, `wallStations`, `troughPiece(road, w, x, z, roadArms, low?)`, `UNDERPASS.{margin, wall}`, `WALL_SLACK`, `ROAD_GRID`, `segDist`; the wall list behind `__mm.openCutFaces` (`game.js:6137`) and whatever hook lists wall pieces (use it for the count and the coverage test).

- [ ] **Step 1: Write the failing test** (append to `tests/test_underpass.py`, using the module's existing page/run helpers):

```python
@needs_world
def test_koenigsweg_trail_bend_has_a_knee_wall(server):
    """#1681: the outer side of the 46° Königsweg -> trail bend (#388) is retained by one wall piece."""
    # a wall piece must cover (4613.5, 5584.2): use the hook openCutFaces reads its walls from
    ...
```

Fill the body with the module's existing pattern: load the page and assert that some wall piece lies within `len/2 + 0.3` along and `wall/2 + 0.3` across of (4613.5, 5584.2), the same coverage rule `openCutFaces` uses.

- [ ] **Step 2: Run RED:** `python3 -m pytest -q tests/test_underpass.py -k "knee_wall or no_open_cut_faces"`. Expected: both FAIL (`unique: 29`).

- [ ] **Step 3: Implement.**
  - Inside the `for (const side of [-1, 1])` loop, record every run end that lies within `2 * off` of the road polyline's first or last point. Record `{ road, side, end: 0|1, x, z }` at the wall line (offset `off` on `side`), using the run's first or last station.
  - After the `byRoad` loop, for each pair of records from **different** roads whose polyline end points coincide within 0.1 m, build a chord from one record's point to the other's. Use `len` = chord length, `rot` from the chord direction, and the normal pointing away from the shared joint.
  - **Skip** when any of these holds: the chord centre is less than `UNDERPASS.margin` from any road edge; either chord end is less than `UNDERPASS.margin + WALL_SLACK - 0.02` from one; an existing wall piece already covers the chord midpoint.
  - Otherwise call `troughPiece` once for it, with the same arguments the other pieces use.
  - Comment: `// #1681: the outer side of a bend where two cut arms join (Königsweg -> trail, #388) -- no run reaches it`.

- [ ] **Step 4: Run GREEN:**

  Run: `python3 -m pytest -q tests/test_underpass.py tests/test_tlm_heights.py`

  Expected:
  - `test_no_open_cut_faces` and the new test pass.
  - `test_every_underpass_has_headroom` and `test_walls_follow_skewed_decks_and_leave_side_roads_open` pass.
  - All of `test_tlm_heights.py` passes, including `test_koenigsweg_and_ankengasse`.
  - The wall count is 750 (was 749).

  Put the before/after wall count in the PR description.

- [ ] **Step 5: CHANGELOG + commit + push**

```markdown
- `<timestamp>` Where the **Königsweg** bends into the **farm track** under the railway, a **retaining wall** now holds the bank; no more open earth face.
```

```bash
git add game.js tests/test_underpass.py CHANGELOG.md
git commit -m "fix(world): a knee wall where the Königsweg cut bends into the trail (#1681)"
git push
```
