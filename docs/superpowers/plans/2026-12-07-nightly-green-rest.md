# #579 Nightly green — rest: shard estimate refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refresh the browser-shard runtime estimates from the latest nightly so the split balances on today's runtimes; the 35 red tests stay with their own issues.

**Architecture:** `tests/shard_plan.py learn` gains `--onto FILE`, which merges fresh per-file averages over an existing durations table instead of replacing it. Run it on the gpu-cirrus shards' junits of the latest scheduled run and commit the new `tests/shard_durations.json`.

**Tech Stack:** Python 3 stdlib, pytest, `gh` CLI.

**Spec:** `docs/superpowers/specs/2026-12-07-nightly-green-rest-design.md`

## Global Constraints

- Do not fix, skip, or weaken any of the 35 red tests: each has its own issue (table in the spec).
- Do not change `MAX_SHARDS_GPU`, `SHARD_TARGET_MIN`, the 150-min nightly limit, or the runner pool in `.github/workflows/tests.yml`.
- The durations file stays "measured on gpu-cirrus": learn only from shards whose `runner_name` starts with `gpu-cirrus`.
- The PR body says `Refs #579`, never `Closes #579`: #579 closes on the first fully green nightly.
- No new dependencies.

## Review Focus

- A test file that ran only on odroid/futro shards keeps its old value, not a slower-runner value (covered: Task 1 test).
- A test file new since 2026-11-12 that ran on cirrus gets an entry (covered: Task 1 test).
- `learn` without `--onto` behaves exactly as before (existing `test_learn_averages_seconds_per_test_and_file` must stay green unchanged).
- The `default` is the median of the merged table, not of the junit subset (covered: Task 1 test).
- `test_committed_durations_are_positive_and_mostly_current` still passes on the refreshed file (Task 2 Step 4).

---

### Task 1: `learn --onto` merges over an existing table

**Files:**
- Modify: `tests/shard_plan.py` (`learn`, `main`, module docstring)
- Test: `tests/test_shard_plan.py`

**Interfaces:**
- Produces: `learn(junit_files, onto=None) -> dict` — `onto` is a durations dict (`{"default": float, "seconds_per_test": {file: float}}`) or `None`. CLI: `python tests/shard_plan.py learn [--onto FILE] JUNIT_XML...`

- [ ] **Step 1: Write the failing test**

```python
def test_learn_onto_keeps_files_the_junits_do_not_cover(tmp_path):
    junit = tmp_path / "j.xml"
    junit.write_text('<testsuites><testsuite>'
                     '<testcase classname="tests.test_a" name="x" time="8"/>'
                     '<testcase classname="tests.test_new" name="y" time="5"/></testsuite></testsuites>', encoding="utf-8")
    old = {"default": 1.0, "seconds_per_test": {"test_a.py": 3.0, "test_b.py": 20.0}}
    assert sp.learn([str(junit)], onto=old) == {
        "default": 8.0,
        "seconds_per_test": {"test_a.py": 8.0, "test_b.py": 20.0, "test_new.py": 5.0},
    }
```

(`default` = median of `[5.0, 8.0, 20.0]` with the existing `ordered[len // 2]` rule = 8.0.)

- [ ] **Step 2: Run it to verify it fails**

Run: `python -m pytest tests/test_shard_plan.py -q`
Expected: FAIL with `TypeError: learn() got an unexpected keyword argument 'onto'`

- [ ] **Step 3: Implement `learn(junit_files, onto=None)`**

Start `per_test` from a copy of `onto["seconds_per_test"]` when given, overwrite with the fresh averages, sort keys, recompute `default` from the merged values. Add `--onto` to the `learn` subparser; when set, load it with `load_durations(path)` and pass it. In the module docstring, add `--onto FILE` to the `learn` CLI line.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `python -m pytest tests/test_shard_plan.py -q`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add tests/shard_plan.py tests/test_shard_plan.py
git commit -m "feat(test): learn --onto merges fresh shard durations over the old ones (#579)"
```

### Task 2: Refresh `tests/shard_durations.json` from the latest nightly

**Files:**
- Modify: `tests/shard_durations.json`, `tests/shard_plan.py` (docstring lines 3-4 and 12-13), `CHANGELOG.md` only if the repo logs CI changes there (check `[Unreleased]` for existing `test`/`ci` entries; skip otherwise)

**Interfaces:**
- Consumes: `learn --onto` from Task 1.

- [ ] **Step 1: Pick the run and its cirrus shards**

```bash
RUN=$(gh run list --workflow Tests --branch main --event schedule -L 1 --json databaseId -q '.[0].databaseId')
gh api "repos/{owner}/{repo}/actions/runs/$RUN/jobs" --paginate \
  -q '.jobs[] | select(.name|startswith("browser")) | [.name, .runner_name] | @tsv'
```

Expected: 12 `browser (k)` rows with runner names. Note the `k` of every `gpu-cirrus-*` row. If the artifacts of the latest run are gone (7-day retention), take the newest scheduled run that still has them.

- [ ] **Step 2: Download those junits and learn**

```bash
D=$(mktemp -d)
for k in <cirrus shard numbers>; do gh run download "$RUN" -n "junit-$k" -D "$D/$k"; done
python tests/shard_plan.py learn --onto tests/shard_durations.json "$D"/*/junit.xml > "$D/new.json"
mv "$D/new.json" tests/shard_durations.json && rm -rf "$D"
```

- [ ] **Step 3: Update the docstring**

Line 12-13: the run id and date of `$RUN`, and that files not seen on cirrus keep their 2026-11-12 values (run 43184764450). Lines 3-4: name `gpu-futro` as a third runner in the pool (slower than cirrus; in run 47639497630 its shards took 57-119 min against 30-38 on cirrus).

- [ ] **Step 4: Verify**

Run: `python -m pytest tests/test_shard_plan.py -q`
Expected: all pass, including `test_committed_durations_are_positive_and_mostly_current`.

Run: `git diff --stat tests/shard_durations.json`
Expected: values changed for many files; no file removed.

- [ ] **Step 5: Commit and open the PR**

```bash
git add tests/shard_durations.json tests/shard_plan.py
git commit -m "chore(test): refresh shard durations from nightly run <RUN> (#579)"
```

PR body: `Refs #579` (not `Closes`), plus the list of child issues from the spec so the reviewer sees #579 stays open as their tracker.
