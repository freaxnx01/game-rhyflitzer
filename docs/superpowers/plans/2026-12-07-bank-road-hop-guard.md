# Bank road hop guard (#922) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `test_the_bank_road_west_of_the_bridge_is_no_worse_than_before` guard today's bank road (hop limit 0.3 m instead of 1.1 m) and replace its stale docstring and comment.

**Architecture:** Test-only change in `tests/test_bridge_ends.py`. No game code changes: the bank bump the car hopped on was removed by dccf61c (#1196/#1197, swissTLM3D deck heights), and the test has been green since 2026-11-25.

**Tech Stack:** Python, pytest, Playwright (headless Chromium with swiftshader).

**Spec:** [docs/superpowers/specs/2026-12-07-bank-road-hop-guard-design.md](../specs/2026-12-07-bank-road-hop-guard-design.md)

## Global Constraints

- New limit: `max(air) <= 0.3` (the same limit as `test_drive_over_the_saegeweg_bridge_without_a_jump`).
- Measured on main 2026-12-07: 0.107 m (22 m/s), 0.150 m (32 m/s); 1.263 m before dccf61c.
- Ground at x = 1819.00 / 1820.46 / 1821.43 / 1822.89 on 2026-12-07: 26.393 / 26.296 / 26.230 / 26.013.
- Keep the test name and its `[22]`/`[32]` parametrisation unchanged: the nightly-test issue marker keys on the node id.
- Do not pin a car and do not touch other tests or any game file. No CHANGELOG entry (test-only, nothing changes in the game).
- Playwright tests run in the foreground, never in the background. Commit and push before running them.

## Review Focus

- CI renderer noise: the GPU or swiftshader browser in CI may read a few cm higher than the local probe. 0.3 m leaves 2x margin over 0.150 m. If CI reads above 0.3, report the number on the issue rather than raising the limit.
- Assertion is live: a limit below the measured hop must fail (Task 1, Step 3).

---

### Task 1: Tighten the bank road hop guard

**Files:**
- Modify: `tests/test_bridge_ends.py:101-108` (`test_the_bank_road_west_of_the_bridge_is_no_worse_than_before`)

**Interfaces:**
- Consumes: the existing helpers in the same file, `drive`, `on_road`, `STRAIGHT` (unchanged).
- Produces: nothing new.

- [ ] **Step 1: Edit the test**

Replace the docstring, the limit and the trailing comment; the two body lines that compute `th` and `air` stay as they are:

```python
@pytest.mark.parametrize("v", [22, 32])
def test_the_bank_road_west_of_the_bridge_is_no_worse_than_before(page, v):
    """The bank road 4.4 m west of the deck used to carry a 0.15 m ribbon bump that launched a car about a metre (1.263 m at
    22 m/s, #922). Since the deck heights come from swissTLM3D (dccf61c, #1196) the bump is gone: the ground at
    x = 1819.00 / 1820.46 / 1821.43 / 1822.89 is 26.393 / 26.296 / 26.230 / 26.013 (2026-12-07), falling smoothly to the deck.
    Keep the hop on it under 0.3 m, the deck test's limit."""
    th = math.atan2(STRAIGHT[0][1] - STRAIGHT[1][1], STRAIGHT[0][0] - STRAIGHT[1][0])
    air = [r["y"] - r["ground"] for r in on_road(drive(page, STRAIGHT[1][0], STRAIGHT[1][1], th, 4.0, v))]
    assert max(air) <= 0.3, max(air)                                        # main 2026-12-07: 0.107 m (22 m/s), 0.150 m (32 m/s)
```

- [ ] **Step 2: Commit and push**

```bash
git add tests/test_bridge_ends.py
git commit -m "test(bridge): tighten the bank road hop guard to today's ground (#922)"
git push -u origin HEAD
```

- [ ] **Step 3: Prove the assertion is live**

Temporarily change `0.3` to `0.05` and run, in the foreground:
`python -m pytest "tests/test_bridge_ends.py::test_the_bank_road_west_of_the_bridge_is_no_worse_than_before" -v`
Expected: both `[22]` and `[32]` FAIL with a hop near 0.11 / 0.15. Revert to `0.3` (`git diff` must show no change against the Step 2 commit).

- [ ] **Step 4: Run the test at the real limit**

Run: `python -m pytest "tests/test_bridge_ends.py::test_the_bank_road_west_of_the_bridge_is_no_worse_than_before" -v`
Expected: `[22]` and `[32]` PASS.

- [ ] **Step 5: Run the whole file**

Run: `python -m pytest tests/test_bridge_ends.py -v`
Expected: all PASS (no other test in the file was touched). Open the PR with `Closes #922`.
