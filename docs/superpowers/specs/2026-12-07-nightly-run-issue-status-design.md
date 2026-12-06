# Nightly run issue reports its own recovery (#492)

## Intent

#492 was filed by the nightly test run (#389) on 2026-10-27: shards were cancelled and left no junit
report, so `tests/nightly_report.py` flagged the night as broken. That condition stopped on
2026-11-13, after #877 (`4cf346f`, full runs on the GPU runners, 150 min per shard) and #919
(`db17988`, shards balanced by measured runtime). Every scheduled run since (2026-11-13 to
2026-12-06, 23 runs) has a successful `nightly` job, i.e. `is_broken()` returned `False`: every
shard reported. The browser shards are still red, but those are per-test failures, each filed as
its own `test: <id> is red on main` issue.

Nobody could tell, because `plan_actions()` (`tests/nightly_report.py:96-114`) only ever *creates*
the `__run__` issue. Per-test issues get a "Passed on main" / "Red again" note (`note()`,
`last_state()`); the run issue gets nothing, so it stays open and silent after the run recovers,
and a later re-break is equally silent while it is open.

## Goal

The `__run__` issue gets the same green/red notes as a per-test issue:

- a night that is **not** broken, with an open `__run__` issue whose last state is not green →
  comment `Every shard reported on main in <run>.` + `<!-- nightly-state: green -->`
- a **broken** night, with an open `__run__` issue whose last state is green →
  comment `Broken again on main in <run>.` + `<!-- nightly-state: red -->`
- otherwise unchanged: broken with no open `__run__` issue → file it; broken and not yet green → quiet.

The PR closes #492 (the broken state is already gone; the next broken night files a fresh issue).

## Non-goals

- No auto-close of issues: the per-test issues are not auto-closed either.
- No change to the workflow, sharding, timeouts or the red browser tests.
- No CHANGELOG entry (player-facing log; the `ci(tests)` commits #877/#919 added none).

## Approaches

1. **Green/red notes on the run issue** (picked) — reuses `last_state()`, `GREEN`/`RED`, mirrors
   the per-test behaviour, ~15 lines plus tests.
2. Close #492 by hand as no-repro, no code — fixes today, but the next broken-run issue goes stale
   the same way.
3. Auto-close the run issue on a green night — diverges from how per-test issues are handled and
   hides a flapping run.

## Design

In `tests/nightly_report.py`, replace the inline broken-issue check in `plan_actions()` with a helper
`run_actions(issues, run_url, broken)` returning a list of actions; `plan_actions()` starts from it.
The run-issue note body comes from a small `run_note(issue, state, run_url)` mirroring `note()`.
Tests in `tests/test_nightly_report.py`, pure (no network).
