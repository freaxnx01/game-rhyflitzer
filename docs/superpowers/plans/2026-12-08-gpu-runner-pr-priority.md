# GPU runner PR priority (#1236) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A full browser-test run (nightly, or a dispatch with `all`) on the GPU runners holds at most `GPU_RUNNERS - 1` runners at once, so a PR's browser shard always finds a free runner.

**Architecture:** A pure helper `parallel_limit` in `tests/shard_plan.py` (plus a `parallel` CLI subcommand) computes the matrix limit. The plan job's split step calls it and outputs `max_parallel`; the browser job sets `strategy.max-parallel` from it. Only full GPU runs reserve a runner; every other run gets its shard count (no limit).

**Tech Stack:** Python 3.12, pytest, GitHub Actions YAML.

**Spec:** `docs/superpowers/specs/2026-12-08-gpu-runner-pr-priority-design.md`

## Global Constraints

- Only `tests/shard_plan.py`, `tests/test_shard_plan.py` and `.github/workflows/tests.yml` change.
- No change to runner labels, the `Pick the runners` logic, shard counts, `MAX_SHARDS_GPU`, `SHARD_TARGET_MIN` or `timeout-minutes`.
- `GPU_RUNNERS: 3` is a hardcoded env value (`GITHUB_TOKEN` cannot list self-hosted runners).
- `max_parallel` is always ≥ 1, also when there are 0 shards (`max-parallel: 0` is invalid; the browser job is skipped anyway when `count` is 0).
- No CHANGELOG entry: nothing changes in the game (the changelog is written for players).
- No browser tests need to run for this change; `python -m pytest tests/test_shard_plan.py -q` is the test gate.

## Review Focus

- "Full run" is exactly the select step's condition: `inputs.all || github.event_name == 'schedule'`. Do not add `workflow_dispatch` without `all`.
- The limit applies only when `GPU=true`. A hosted (`hosted=true`) full run is not limited.
- `strategy.max-parallel` must read `fromJSON(needs.plan.outputs.max_parallel)` (a number, not the string). The `env` context is not available under `strategy`, so the value has to come from `needs`.
- The plan job's `outputs:` block must export `max_parallel`, or the browser job gets an empty string and the workflow fails to start.

---

### Task 1: `parallel_limit` helper and `parallel` CLI subcommand

**Files:**
- Modify: `tests/shard_plan.py` (module docstring CLI list; new function after `shard_count`; `main` gets a `parallel` subparser)
- Test: `tests/test_shard_plan.py` (append tests after `test_shard_count_is_zero_without_tests`)

**Interfaces:**
- Produces: `parallel_limit(shards: int, runners: int, reserved: int = 0) -> int`
- Produces: CLI `python tests/shard_plan.py parallel SHARDS --runners N [--reserve R]` → prints the int, exit 0

- [ ] **Step 1: Write the failing tests**

Append to `tests/test_shard_plan.py` after `test_shard_count_is_zero_without_tests`:

```python
def test_parallel_limit_keeps_reserved_runners_free_for_a_full_run():
    # #1236: 12 shards on 3 GPU runners, one kept free for PR shards
    assert sp.parallel_limit(12, runners=3, reserved=1) == 2


def test_parallel_limit_never_drops_below_one():
    assert sp.parallel_limit(12, runners=1, reserved=1) == 1
    assert sp.parallel_limit(0, runners=3, reserved=1) == 1
    assert sp.parallel_limit(0, runners=0) == 1


def test_parallel_limit_never_exceeds_the_shard_count():
    assert sp.parallel_limit(1, runners=3, reserved=1) == 1
    assert sp.parallel_limit(2, runners=12) == 2


def test_parallel_limit_without_reservation_runs_every_shard_at_once():
    assert sp.parallel_limit(5, runners=5) == 5


def test_cli_parallel_prints_the_limit(capsys):
    assert sp.main(["parallel", "12", "--runners", "3", "--reserve", "1"]) == 0
    assert capsys.readouterr().out.strip() == "2"
    assert sp.main(["parallel", "4", "--runners", "4"]) == 0
    assert capsys.readouterr().out.strip() == "4"
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `python -m pytest tests/test_shard_plan.py -q`
Expected: the five new tests FAIL with `AttributeError: module 'shard_plan' has no attribute 'parallel_limit'` (the CLI test fails with an argparse `SystemExit: 2`); the existing tests pass.

- [ ] **Step 3: Implement**

In `tests/shard_plan.py`, add after `shard_count`:

```python
def parallel_limit(shards, runners, reserved=0):
    """#1236: how many shards may run at once. A full run keeps `reserved` runners free for PR shards (GitHub Actions
    has no job priority); without a reservation every shard may start. Never below one (max-parallel 0 is invalid)."""
    return max(1, min(runners - reserved, shards))
```

In `main`, after the `cut` subparser lines and before `sub.add_parser("learn")…`:

```python
    limit = sub.add_parser("parallel")
    limit.add_argument("shards", type=int)
    limit.add_argument("--runners", type=int, required=True)
    limit.add_argument("--reserve", type=int, default=0)
```

and right after `args = parser.parse_args(argv)` (before the `learn` branch):

```python
    if args.command == "parallel":
        print(parallel_limit(args.shards, args.runners, args.reserve))
        return 0
```

Add to the module docstring's CLI list, after the `split` line:

```
  python tests/shard_plan.py parallel SHARDS --runners N [--reserve R]                # prints the matrix max-parallel
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `python -m pytest tests/test_shard_plan.py -q`
Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add tests/shard_plan.py tests/test_shard_plan.py
git commit -m "test(ci): add the shard planner's parallel limit (#1236)"
```

---

### Task 2: Wire the limit into `tests.yml`

**Files:**
- Modify: `.github/workflows/tests.yml:28-32` (env block)
- Modify: `.github/workflows/tests.yml:41-45` (plan job `outputs:`)
- Modify: `.github/workflows/tests.yml:104-124` (split step)
- Modify: `.github/workflows/tests.yml:137-146` (browser job comment and `strategy`)

**Interfaces:**
- Consumes: `python tests/shard_plan.py parallel SHARDS --runners N [--reserve R]` from Task 1.
- Produces: plan job output `max_parallel` (a JSON number as string).

- [ ] **Step 1: env block**

Replace the `MAX_SHARDS_GPU` line and add `GPU_RUNNERS` after it:

```yaml
  MAX_SHARDS_GPU: 12     # #746: more shards than the 3 homelab GPU runners (#369), which pick up one job at a time: the faster runner takes more
  GPU_RUNNERS: 3         # #1236: gpu-cirrus, gpu-futro, gpu-odroid; a full run holds all but one, so a PR shard never waits hours. Edit when the pool changes
```

- [ ] **Step 2: plan job outputs**

```yaml
    outputs:
      count: ${{ steps.split.outputs.count }}
      shards: ${{ steps.split.outputs.shards }}
      max_parallel: ${{ steps.split.outputs.max_parallel }}
      runner: ${{ steps.runner.outputs.labels }}
      gpu: ${{ steps.runner.outputs.gpu }}
```

- [ ] **Step 3: split step**

Add `ALL` to the split step's `env:` (same expression as the select step):

```yaml
        env:
          GPU: ${{ steps.runner.outputs.gpu }}
          ALL: ${{ inputs.all || github.event_name == 'schedule' }}   # #1236: a full run keeps one GPU runner free for PRs
```

In its `run:` script, after the `if [ "$shards" -gt 0 ]; then python tests/shard_plan.py split … fi` line, add:

```bash
          runners=$shards; reserve=0
          if [ "$GPU" = true ] && [ "$ALL" = true ]; then runners=$GPU_RUNNERS; reserve=1; fi
          parallel=$(python tests/shard_plan.py parallel "$shards" --runners "$runners" --reserve "$reserve")
          echo "max_parallel=$parallel" >> "$GITHUB_OUTPUT"
```

and extend the existing summary echo:

```bash
          echo "$count browser tests in $shards shards, at most $parallel at once"
```

- [ ] **Step 4: browser job**

Update the comment above `timeout-minutes` and add `max-parallel`:

```yaml
    # #746: a full run (nightly or dispatched with all) is ~1040 tests in 12 shards of ~20 min each (25 on the slower runner),
    # #1236: taken by all GPU runners but one (max-parallel), so a PR shard finds a free runner; ~2 1/2 h in all. The limit is per shard. A PR's selection is planned for 20 min;
```

(keep the following `#1486` comment line and `timeout-minutes` unchanged)

```yaml
    strategy:
      fail-fast: false
      max-parallel: ${{ fromJSON(needs.plan.outputs.max_parallel) }}
      matrix:
        shard: ${{ fromJSON(needs.plan.outputs.shards) }}
```

- [ ] **Step 5: Check the YAML parses and the planner tests still pass**

Run:

```bash
python -c "import yaml,sys; d=yaml.safe_load(open('.github/workflows/tests.yml')); print(d['jobs']['browser']['strategy']['max-parallel']); print(d['jobs']['plan']['outputs']['max_parallel'])"
python -m pytest tests/test_shard_plan.py -q
```

Expected: prints `${{ fromJSON(needs.plan.outputs.max_parallel) }}` and `${{ steps.split.outputs.max_parallel }}`; all tests PASS.

Simulate the split step's branch logic locally:

```bash
for case in "true true 12" "true false 2" "false true 8"; do set -- $case; GPU=$1 ALL=$2 shards=$3 GPU_RUNNERS=3
  runners=$shards; reserve=0
  if [ "$GPU" = true ] && [ "$ALL" = true ]; then runners=$GPU_RUNNERS; reserve=1; fi
  echo "GPU=$GPU ALL=$ALL shards=$shards -> $(python tests/shard_plan.py parallel "$shards" --runners "$runners" --reserve "$reserve")"; done
```

Expected: `-> 2`, `-> 2`, `-> 8`.

- [ ] **Step 6: Commit**

```bash
git add .github/workflows/tests.yml
git commit -m "ci(tests): keep one GPU runner free for PRs during a full run (#1236)"
```

The PR's own `Tests` run is the end-to-end check: its plan job summary must show `at most <shards> at once` (a PR is not limited).
