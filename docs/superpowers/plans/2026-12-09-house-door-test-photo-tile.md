# House door test: photo-tile walls count as walls (#1211) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `tests/test_house_facades.py::test_each_gable_house_has_one_door_on_the_ground` green on `main` by
accepting #1399 photo-tile wall roles (`fac_<type>_<n>`) one storey up, while a door role there still fails.

**Architecture:** Test-only change. One pure helper `is_wall_role(role)` in the test module, used by the
upper-storey assertion, plus a browser-free unit test for the helper. No game code, no data.

**Tech Stack:** Python 3, pytest, Playwright (existing browser test).

**Spec:** [`docs/superpowers/specs/2026-12-09-house-door-test-photo-tile-design.md`](../specs/2026-12-09-house-door-test-photo-tile-design.md)

## Global Constraints

- Touch only `tests/test_house_facades.py`. No change to `game.js`, `world.js`, `facadetiles.js`, data, or `CHANGELOG.md`.
- Wall roles accepted one storey up: `"wall"`, `"plaster"`, and `re.fullmatch(r"fac_[a-z]+_\d+", role)`.
- Door roles (`"wallDoor"`, `fac_<type>_<n>Door`) one storey up must still fail.
- The ground assertion stays `ground_hit == "wallDoor"`.
- Browser tests are slow: run in the foreground, never in the background. Commit and push before running them.

## Review Focus

- `None` from `wallRoleAt` (ray hit nothing) one storey up → must count as not-a-wall (fail). Covered in Task 1's unit test.
- `fac_farm_1Door` one storey up → must fail. Covered in Task 1's unit test.
- `wallDoor` one storey up → must fail. Covered in Task 1's unit test.
- A non-facade role such as `"roof"` or `"grass"` → must fail. Covered in Task 1's unit test.

---

### Task 1: `is_wall_role` and the upper-storey assertion

**Files:**
- Modify: `tests/test_house_facades.py` (imports at the top; new helper after `gable_path_houses`; assertion at line 82)

**Interfaces:**
- Produces: `is_wall_role(role: str | None) -> bool` in `tests/test_house_facades.py`.

- [ ] **Step 1: Write the failing unit test** (no browser, no `server` fixture, no `@needs_world`), after the helper's planned location:

```python
def test_is_wall_role_accepts_photo_tile_walls_not_doors():
    """#1211: a #1399 photo-tile wall (fac_<type>_<n>) is a wall; any door role, or nothing, is not."""
    for role in ("wall", "plaster", "fac_farm_1", "fac_house_2", "fac_industrial_1"):
        assert is_wall_role(role), role
    for role in ("wallDoor", "fac_farm_1Door", "fac_house_1Door", "roof", "grass", "", None):
        assert not is_wall_role(role), role
```

- [ ] **Step 2: Run it to verify it fails**

Run: `python -m pytest "tests/test_house_facades.py::test_is_wall_role_accepts_photo_tile_walls_not_doors" -v`
Expected: FAIL with `NameError: name 'is_wall_role' is not defined`.

- [ ] **Step 3: Implement `is_wall_role(role) -> bool`** in `tests/test_house_facades.py`, after `gable_path_houses`; add `import re`.
  True when `role in ("wall", "plaster")` or `role` is a string and `re.fullmatch(r"fac_[a-z]+_\d+", role)` matches.
  Docstring: "a wall role one storey up: the canvas wall, the gable plaster, or a #1399 photo-tile wall (fac_<type>_<n>), never a door".

- [ ] **Step 4: Use it in the upper-storey assertion** (currently line 82):

```python
            assert is_wall_role(upper_hit), f"{i}: {upper_hit} one storey up -- a door must never repeat"
```

- [ ] **Step 5: Run the unit test**

Run: `python -m pytest "tests/test_house_facades.py::test_is_wall_role_accepts_photo_tile_walls_not_doors" -v`
Expected: PASS.

- [ ] **Step 6: Commit and push the branch** (before the slow browser run)

```bash
git add tests/test_house_facades.py
git commit -m "test(facades): photo-tile walls count as walls one storey up (#1211)"
git push -u origin HEAD
```

- [ ] **Step 7: Run the whole module in the foreground** (Playwright, ~1–5 min per test)

Run: `python -m pytest tests/test_house_facades.py -v`
Expected: 4 passed (`test_is_wall_role_…`, `test_each_gable_house_has_one_door_on_the_ground`,
`test_gable_end_is_plaster`, `test_roof_overhang_hits_from_below`). Measured before this change on `main`
(SwiftShader): 171822842 ground `wallDoor` / upper `fac_farm_1`; 171822922 `wallDoor` / `plaster`;
199700571 `wallDoor` / `plaster`.
