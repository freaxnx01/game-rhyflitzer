# Dispatched named tests: own concurrency group, spread over shards, 150-minute limit (#2222)

## Problem

In `.github/workflows/tests.yml` a `workflow_dispatch` with the `tests` input (#1566):

1. shares the concurrency group `tests-<ref>[-<pool>]` with every other dispatch on the same ref and pool, so a second dispatch cancels the first (`cancel-in-progress: true`);
2. gets the PR limit `timeout-minutes: 45` in the `browser` job (the 150 applies only to `schedule` or `inputs.all`), so slow tests such as the two OSM smoke tests are cancelled at 45 min;
3. is split with `--min-tests $TESTS_PER_SHARD` (3), so 4 named tests go into at most 2 shards, and a named set of slow tests lands in few long shards.

## Design

- **Concurrency.** For a dispatch with a non-empty `tests` input the group gets a `-run<run_id>` suffix, so it never collides with another dispatch. Dispatches without `tests`, PRs, and the nightly keep today's group: a second full run still replaces the first, a new push to a PR still cancels the old run.
- **Time limit.** The `browser` job's limit is 150 for `schedule`, for `inputs.all`, and for a dispatch with `inputs.tests != ''`. PR runs stay at 45.
- **Sharding.** In the split step, a dispatch with named tests uses `--min-tests 1`, so the time target (`SHARD_TARGET_MIN`, from `tests/shard_durations.json`) alone decides the count, capped at `MAX_SHARDS_GPU`. Full runs, nightly and PRs keep `TESTS_PER_SHARD`.
- A named dispatch is not a full run: `run-name` and the late-cron guard already key on `inputs.tests == ''`, unchanged.

## Out of scope

Dispatch serialisation on the GPU runners, the shard planner itself, `nightly`/`report` jobs.

## Acceptance criteria

- [ ] Dispatching the four tests of the issue finishes with a result instead of a cancel.
- [ ] Two back-to-back dispatches on `main` with different `tests` inputs both finish.
- [ ] PR runs keep their 45-minute limit and their concurrency group; a dispatch without `tests` keeps its group.

## Assumptions

- **A1** [high] Fix is in `.github/workflows/tests.yml` only. Rejected: a new workflow or script. `tests.yml:36-39` (group), `:206` (timeout), `:178-186` (split) hold all three causes.
- **A2** [med] The group suffix uses `github.run_id` for every named dispatch, not a hash of the `tests` input. Rejected: hashing (Actions has no string hash function; `hashFiles` reads files). Consequence: dispatching the identical set twice runs both.
- **A3** [med] The named dispatch gets the 150-minute limit (the issue offers sharding or the limit; both are done, belt and braces). Rejected: sharding only, because one slow test (53 min locally for two) can exceed 45 min alone.
- **A4** [med] Named dispatches use `--min-tests 1`. Rejected: leaving `TESTS_PER_SHARD`; with 4 tests it gives 2 shards, each holding a 25+ min test. Cost: more Chromium starts for small named sets, bounded by the 20-minute time target.
- **A5** [low] Verification is by dispatching on the branch after merge (the AC are runs, not unit tests); no YAML unit test exists for the workflow, none is added. A `python -c yaml.safe_load` parse plus a grep check of the three expressions is the in-session gate.

## Consequences

- Several named dispatches can now queue on the six GPU runners at once; they wait for a runner instead of cancelling each other.
- A named dispatch that hangs holds a runner for up to 150 minutes instead of 45.
