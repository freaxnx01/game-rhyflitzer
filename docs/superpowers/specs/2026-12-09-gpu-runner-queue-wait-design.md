# GPU runners: why PR browser jobs waited 18–26 min (#1042)

Size: a small change. Written in quick mode (`/enrich --quick --headless --accept-low`), so every call below is
the agent's, not the maintainer's.

## Intent

#1042 reported that PR#1039's browser shards (run 44089013363, 2026-11-17) waited ~17.5 and ~25.5 min while the GPU
runners looked idle. "Done when" allows two outcomes: shards start within ~1 min on idle runners, **or the reason
they can't is known and documented**. The reason is now known (measured below); this change records it in the repo
so the next "why did my PR queue?" is answered in minutes.

## Finding (measured 2026-12-09 via the Actions API)

**The runners were not idle.** The nightly `schedule` run **44068977299** was created at 10:53:31 UTC (GitHub fired
the 02:30 cron ~8 h late) and ran its 12 browser shards on the two GPU runners from 10:54 to 13:29:47. The issue's
check ("no other workflow run between 12:30 and 13:30") filtered on *creation* time and missed a run created earlier
that was still running.

| PR shard | queued | started | the nightly shard that ended right before, on the same host |
|---|---|---|---|
| browser (0) | 13:04:41 | 13:22:07 on gpu-odroid | browser (10), gpu-odroid, ended 13:21:54 |
| browser (1) | 13:04:41 | 13:30:08 on gpu-cirrus | browser (8), gpu-cirrus, ended 13:29:47 |

GitHub hands queued jobs to free runners oldest first, so the nightly's remaining shards (queued 10:53) went before the
PR's (queued 13:04): cirrus took nightly browser (8) at 13:09:49 while the PR waited.

**Recent waits follow the same pattern.** All 21 PR browser shards between 2026-12-06 and 2026-12-08 that waited more
than 5 min on a GPU runner did so while all three Linux GPU runners (cirrus, futro, odroid) were busy with other
browser jobs (nightly, `all` dispatches, other PRs). The longest gap with fewer than three busy was 2 min, which is
the ~10 s plus backoff handover between two ephemeral job containers (`run-runner.sh` in `mydocker-compose`). No
measured wait happened on idle runners.

**The second-cirrus question** is answered in #1236's spec
(`docs/superpowers/specs/2026-12-08-gpu-runner-pr-priority-design.md`): the pool is three again (cirrus, futro, odroid).

## What already addresses the cause

- **#1565 (closed):** a homelab timer dispatches the full run at 02:30 Zurich; a late cron run ends at once after
  06:00 Zurich (`guard` job, `docs/ci/nightly-timer.md`). The 2026-11-17 case (a full run at lunchtime) no longer
  occurs from the cron.
- **#1236 (parked):** caps a full GPU run at `GPU_RUNNERS - 1` runners so one stays free for a PR. Still needed for
  manual `all` dispatches and for a full run that overruns into the day. Unparking it is the maintainer's call.

## Goals

- `docs/ci/gpu-runner-queueing.md` records the cause, the evidence above, what fixes it (#1565, #1236), and the
  steps to check a future wait (which runs held the runners during the wait).
- `docs/ci/nightly-timer.md` links to it in one line.

## Non-goals

- No change to `tests.yml`, the shard planner or the runners. #1236 owns the priority change.
- No queued-job alarm (see Approaches).
- No CHANGELOG entry: nothing changes in the game, and the changelog is written for players.

## Approaches

1. **Document the cause and the check (picked).** The issue's "done when" accepts "known and documented"; the cause
   is outside what a code change in this repo removes beyond #1236.
2. **A diagnostic script (`tools/ci/…`) that computes runner occupancy during a wait.** Rejected for now: one
   paragraph of `gh api` commands does the same, and a script needs tests and upkeep for an occasional question.
3. **A queued-job alarm (queued > 5 min with idle runners).** Rejected: every measured wait was contention, so
   "queued > 5 min" alone would fire on normal load, and telling *idle* apart needs the runner list, which
   `GITHUB_TOKEN` cannot read (Administration permission). The homelab health check (`health-check.sh`, Kuma) already
   alarms on offline runners, the case that cost 40+ min on PR#676.

## Acceptance criteria

- `docs/ci/gpu-runner-queueing.md` exists with: the cause (oldest-first hand-out while a full run holds the runners),
  the 2026-11-17 evidence table, the 2026-12-06..08 summary, the fixes (#1565, #1236), the check-a-wait steps, and why
  there is no alarm.
- `docs/ci/nightly-timer.md` links to it.
- Only those two files change.
