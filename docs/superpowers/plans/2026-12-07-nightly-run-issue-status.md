# Nightly run issue status notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The open `__run__` issue (the "nightly test run on main is broken" issue) gets a green note when a night reports every shard again, and a red note when it breaks after a green note — like per-test issues already do.

**Architecture:** One pure helper `run_actions()` in `tests/nightly_report.py` decides file / note-green / note-red / nothing for the run issue; `plan_actions()` starts its action list from it. `apply()` already handles `comment` actions, so nothing that talks to GitHub changes.

**Tech Stack:** Python 3.12, pytest (`tests/test_nightly_report.py`, no network).

**Spec:** `docs/superpowers/specs/2026-12-07-nightly-run-issue-status-design.md`

## Global Constraints

- Green note body, exact: `f"Every shard reported on main in {run_url}.\n\n{GREEN}"`
- Red note body, exact: `f"Broken again on main in {run_url}.\n\n{RED}"`
- State is read with the existing `last_state(issue)`; markers stay `GREEN` / `RED`.
- No auto-close, no workflow change, no CHANGELOG entry.
- The PR body says `Closes #492` (the broken state stopped on 2026-11-13 after #877/#919).

## Review Focus

- A broken night with an open run issue that has no state comments yet → no action (stays quiet, no duplicate issue). Test: `test_run_actions_stays_quiet_while_broken`.
- A good night with no open run issue → no action. Test: `test_run_actions_quiet_without_run_issue_on_a_good_night`.
- Two good nights in a row → only one green note. Test: `test_run_actions_notes_green_once`.
- The run issue marker must not be treated as a per-test owner: `__run__` never appears in junit results, so no extra handling.
- Existing `test_plan_actions_reports_a_broken_night` must stay green unchanged.

---

### Task 1: Green/red notes on the run issue

**Files:**
- Modify: `tests/nightly_report.py:96-99` (`plan_actions` head), add `run_note()` next to `note()` and `run_actions()` above `plan_actions()`
- Test: `tests/test_nightly_report.py` (append after `test_plan_actions_reports_a_broken_night`)

**Interfaces:**
- Produces: `run_note(issue: dict, state: str, run_url: str) -> dict` — `{"kind": "comment", "number": issue["number"], "body": ...}` with the exact bodies from Global Constraints; `state` is `"green"` or `"red"`.
- Produces: `run_actions(issues: list[dict], run_url: str, broken: bool) -> list[dict]` — the open issue whose body contains `marker(RUN_KEY)` is the owner; no owner → `[broken_issue(run_url)]` if broken else `[]`; owner and not broken and `last_state(owner) != "green"` → `[run_note(owner, "green", run_url)]`; owner and broken and `last_state(owner) == "green"` → `[run_note(owner, "red", run_url)]`; else `[]`.
- `plan_actions(results, issues, run_url, broken)` keeps its signature; `actions = run_actions(issues, run_url, broken)` replaces its first three lines.

- [ ] **Step 1: Write the failing tests**

```python
def test_run_actions_notes_green_once():
    broken = [issue(9, body=nr.marker(nr.RUN_KEY))]
    actions = nr.run_actions(broken, RUN, broken=False)
    assert actions == [{"kind": "comment", "number": 9, "body": f"Every shard reported on main in {RUN}.\n\n{nr.GREEN}"}]
    noted = [issue(9, body=nr.marker(nr.RUN_KEY), comments=[actions[0]["body"]])]
    assert nr.run_actions(noted, RUN, broken=False) == []


def test_run_actions_notes_broken_again_after_green():
    noted = [issue(9, body=nr.marker(nr.RUN_KEY), comments=[f"Every shard reported.\n\n{nr.GREEN}"])]
    actions = nr.run_actions(noted, RUN, broken=True)
    assert actions == [{"kind": "comment", "number": 9, "body": f"Broken again on main in {RUN}.\n\n{nr.RED}"}]


def test_run_actions_stays_quiet_while_broken():
    assert nr.run_actions([issue(9, body=nr.marker(nr.RUN_KEY))], RUN, broken=True) == []


def test_run_actions_quiet_without_run_issue_on_a_good_night():
    assert nr.run_actions([], RUN, broken=False) == []


def test_plan_actions_includes_the_run_note():
    broken = [issue(9, body=nr.marker(nr.RUN_KEY))]
    actions = nr.plan_actions({"test_a.py::test_b": ("passed", "")}, broken, RUN, broken=False)
    assert [a.get("number") for a in actions] == [9]
```

- [ ] **Step 2: Run the tests to verify they fail**

Run (repo root): `python -m pytest tests/test_nightly_report.py -q`
Expected: the five new tests FAIL with `AttributeError: module 'nightly_report' has no attribute 'run_actions'` (or the `plan_actions` one with `[] == [9]`); the existing tests pass.

- [ ] **Step 3: Implement `run_note()` and `run_actions()`, and start `plan_actions()` from `run_actions()`** in `tests/nightly_report.py`, per the Interfaces block.

- [ ] **Step 4: Run the tests to verify they pass**

Run (repo root): `python -m pytest tests/test_nightly_report.py -q`
Expected: all tests pass, including the unchanged `test_plan_actions_reports_a_broken_night`.

Then the planner suite the CI plan job runs: `python -m pytest tests/test_shard_plan.py -q` → pass.

- [ ] **Step 5: Commit**

```bash
git add tests/nightly_report.py tests/test_nightly_report.py
git commit -m "fix(test): note recovery and re-breaks on the nightly run issue

Closes #492"
```
