# GPU runners: keep one free for PRs during a full run (#1236)

Size: a small change. Written in quick mode (`/enrich --quick --headless --accept-low`), so every call below is
the agent's, not the maintainer's.

## Intent

#1236 (2026-11-26) asked two things:

1. **Why the second cirrus runner no longer registers.** A probe of
   `GET /repos/freaxnx01/game-rhyflitzer/actions/runners` on 2026-12-08 lists **three** online runners:
   `gpu-cirrus-…`, `gpu-futro-…`, `gpu-odroid-…`, all labelled `self-hosted,gpu-browser`. The pool is back to
   three; the third one now lives on a futro host (it already shows up in #1486). Nothing is left to do in this
   repo for this part. Runner registration lives in the homelab (`mydocker-compose`, `services/gh-runner-gpu`), not
   here.
2. **Whether PR jobs should get priority over a full main run.** Still open. A full run (nightly, or a dispatch
   with `all`) plans 12 shards (`MAX_SHARDS_GPU`, `.github/workflows/tests.yml:30`) and its matrix has no
   `max-parallel` (`tests.yml:143-146`), so it takes **every** GPU runner for ~2½ h. A PR's browser shard queues
   behind all of it. On 2026-11-26 that would have been 2–3 h.

GitHub Actions has no job priority. The lever this repo owns is how many runners a full run may hold at once.

## Goals

- A full run on the GPU runners holds at most `GPU_RUNNERS - 1` runners at a time. One runner is always free
  for a PR shard (or the next queued job).
- PR runs, hosted runs and dispatched non-`all` runs are not limited.
- The limit is computed by a pure, unit-tested helper in `tests/shard_plan.py`, like the shard count.
- The workflow comments that still say "2 homelab GPU runners" say 3.

## Non-goals

- No change to the runners, their labels or their hosts (homelab).
- #1042 (PR jobs waiting while runners are *idle*) is a different cause and stays open.
- #1486 (PR shards hitting the job time limit) stays open.
- No re-measure of `tests/shard_durations.json`.

## Approaches

1. **`max-parallel` on the browser matrix for full GPU runs (picked).** The plan job outputs `max_parallel`; the
   browser job reads it with `fromJSON(needs.plan.outputs.max_parallel)` (the `strategy` key accepts the `needs`
   context). No homelab change, reversible in one commit.
2. **A runner label reserved for `pull_request`.** Rejected: needs re-registering runners in the homelab (outside
   this repo, outside what a CI agent can reach), and the reserved runner idles through every nightly.
3. **Cap full runs at one runner.** Rejected: with three runners it wastes one for ~5 h per full run.

## Design

- `tests.yml` env gets `GPU_RUNNERS: 3` next to `MAX_SHARDS_GPU`. Hardcoded because `GITHUB_TOKEN` cannot list
  self-hosted runners (that needs repo admin).
- `tests/shard_plan.py` gets `parallel_limit(shards, runners, reserved)`: returns `max(1, runners - reserved)` capped
  at `max(1, shards)`. A full GPU run calls it with `reserved=1`; every other run calls it with `runners=shards,
  reserved=0`, i.e. no limit. CLI: `python tests/shard_plan.py parallel SHARDS --runners N [--reserve R]`, prints
  the number.
- The plan job's split step (`id: split`) decides "full GPU run" as `GPU=true` and `ALL=true` (the same
  `inputs.all || github.event_name == 'schedule'` the select step already uses) and writes
  `max_parallel=<n>` to `$GITHUB_OUTPUT`. The plan job exports it as `outputs.max_parallel`.
- The browser job: `strategy.max-parallel: ${{ fromJSON(needs.plan.outputs.max_parallel) }}`.

## Acceptance criteria

- `tests/test_shard_plan.py` covers `parallel_limit` (reserve one of three, never below one, never above the
  shard count, no reservation) and the `parallel` CLI subcommand; the plan job's existing "Shard planner tests"
  step runs them.
- A nightly or `all` dispatch on the GPU runners runs at most 2 browser shards at once (with `GPU_RUNNERS: 3`).
- A PR run's browser shards are not limited (`max_parallel` equals its shard count).
- A hosted run (`hosted=true`) is not limited.
- `tests.yml` comments name three GPU runners (cirrus, futro, odroid).

## Consequences

- A full run takes ~2½ h on two runners instead of ~1.7 h on three. The nightly (02:30 UTC) finishes around
  05:00 UTC.
- Only one runner is reserved: two PRs at once still queue behind each other on it while a full run is active.
- If a runner drops out again, a full run is left with one runner and takes ~5 h; the per-shard `timeout-minutes`
  is unaffected (queued time does not count).
- `GPU_RUNNERS` must be edited by hand when the pool changes.
