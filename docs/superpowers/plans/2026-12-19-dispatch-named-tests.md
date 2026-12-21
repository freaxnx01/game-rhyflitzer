# Dispatched named tests Implementation Plan (#2222)

Spec: `docs/superpowers/specs/2026-12-19-dispatch-named-tests-design.md`. Buildless CI change in one workflow file. The acceptance criteria are workflow runs, so the in-session gate is a YAML parse plus exact-expression checks; the runs happen after merge. No new dependency.

### Task 1: Own concurrency group for named dispatches
**Files:** `.github/workflows/tests.yml`
- In the top-level `concurrency.group` (line ~39), append a second suffix expression after the pool one: `${{ github.event_name == 'workflow_dispatch' && inputs.tests != '' && format('-run{0}', github.run_id) || '' }}`. Keep the existing prefix and pool suffix untouched. Update the comment above it: "#2222: a dispatch that names tests gets its own group, so two batches do not cancel each other".
- Check: `python3 -c "import yaml,sys;d=yaml.safe_load(open('.github/workflows/tests.yml'));print(d['concurrency'])"` prints the group with both suffixes; `cancel-in-progress` stays `true`.

### Task 2: 150-minute limit for named dispatches
**Files:** `.github/workflows/tests.yml`
- In job `browser`, change `timeout-minutes` to `${{ (github.event_name == 'schedule' || inputs.all || inputs.tests != '') && 150 || 45 }}`. On a `pull_request` event `inputs.*` is empty, so `inputs.tests != ''` is false and PRs keep 45. Extend the comment above it with: "#2222: a dispatch with named tests gets the full-run limit, its slow tests do not fit 45 min".

### Task 3: Spread named tests over shards
**Files:** `.github/workflows/tests.yml`
- In job `plan`, step "Split the tests into shards": add `TESTS: ${{ inputs.tests }}` to its `env`. In the script, before the `count` call, set `min_tests=$TESTS_PER_SHARD; [ -n "$TESTS" ] && min_tests=1   # #2222: named tests are few and slow, the time target decides` and pass `--min-tests "$min_tests"` in place of `--min-tests "$TESTS_PER_SHARD"` in the `shard_plan.py count` line. Leave the `split` line as is.
- Check: with a throwaway ids file of 4 ids (own `mktemp -d`), `python tests/shard_plan.py count ids.txt --max 12 --target-min 20 --min-tests 1` prints a number >= the value with `--min-tests 3`. Run `python -m pytest tests/test_shard_plan.py -q` to confirm the planner is untouched.

### Task 4: Verify the file and add the changelog entry
**Files:** `.github/workflows/tests.yml`, `CHANGELOG.md`
- Parse the workflow with `python3 -c "import yaml;yaml.safe_load(open('.github/workflows/tests.yml'))"`; `git diff` shows only the three edits above (no change to `run-name`, `guard`, `nightly` or `report` conditions; those key on `inputs.tests == ''` and stay correct).
- `CHANGELOG.md` under `[Unreleased]`: one entry for the tester, newest first, timestamp via `TZ=Europe/Zurich date '+%F %H:%M'`, bold keywords: **named test runs** no longer cancel each other and get the long time limit. Follow the style of the neighbouring entries. If the changelog is game-facing only and the neighbours contain no CI entries, skip this bullet and say so in the PR.

### Task 5: After merge, prove the acceptance criteria
**Files:** none (verification only)
- After the PR is merged to `main`: dispatch `tests.yml` on `main` twice back to back with `gh workflow run tests.yml --ref main -f tests="<node ids>"`, once with the four tests of the issue (`test_smoke.py::test_grass_and_fields_stay_below_the_road[osm]`, `test_smoke.py::test_wheels_do_not_sink_into_the_road[osm]`, `test_tlm_heights.py::test_rail_deck_ends_meet_the_ground`, `test_hideout.py::test_t1_fades_between_day_and_cave_without_a_cut_both_ways`) and once with a different single test. Both runs must end with success or a test failure, never `cancelled`; the first shows more than one shard in its summary.
- Open any pull request and confirm its `browser` job still shows a 45-minute limit.
