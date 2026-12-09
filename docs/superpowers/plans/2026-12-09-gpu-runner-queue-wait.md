# GPU runner queue wait (#1042) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record in the repo why PR browser shards wait for the GPU runners and how to check a future wait, so #1042's "reason known and documented" holds.

**Architecture:** Docs only. A new page `docs/ci/gpu-runner-queueing.md` next to the existing `docs/ci/nightly-timer.md`, plus one link line in that page.

**Tech Stack:** Markdown, `gh` CLI (in the documented check commands).

**Spec:** `docs/superpowers/specs/2026-12-09-gpu-runner-queue-wait-design.md`

## Global Constraints

- Only `docs/ci/gpu-runner-queueing.md` (new) and `docs/ci/nightly-timer.md` change.
- No change to `.github/workflows/tests.yml`, `tests/shard_plan.py` or anything under `tools/`.
- No CHANGELOG entry: nothing changes in the game (the changelog is written for players).
- Times are UTC, as in the Actions API; run ids and numbers are copied verbatim from the spec.
- No browser tests need to run; the gate is the `grep` checks in Task 1.

## Review Focus

- The check-a-wait steps must look at runs that were **running** during the wait, not runs **created** during it. That mistake is how #1042 came to read "idle".
- The doc must not claim #1236 is merged: it is parked. Say "parked", and that unparking is the maintainer's call.
- The `gh` commands must work with plain `gh api` (`gh api --jq` does not accept `--arg`).
- The doc must not tell anyone to change the runners from this repo: they live in `mydocker-compose`, `services/gh-runner-gpu`.

---

### Task 1: `docs/ci/gpu-runner-queueing.md` and the link from `nightly-timer.md`

**Files:**
- Create: `docs/ci/gpu-runner-queueing.md`
- Modify: `docs/ci/nightly-timer.md` (append one line at the end)

**Interfaces:**
- Consumes: nothing
- Produces: the page path `docs/ci/gpu-runner-queueing.md`

- [ ] **Step 1: Write the page**

Title `# PR browser jobs waiting for the GPU runners (#1042)`. Sections, in order:

1. **Cause:** GitHub hands queued jobs to free self-hosted runners oldest first and has no job priority. While a full run (nightly, or a dispatch with `all`) has GPU shards queued, a PR's shards wait behind all of them. The runners are busy then, not idle.
2. **2026-11-17 (PR#1039, run 44089013363):** copy the spec's "Finding" paragraph and table verbatim (nightly run 44068977299, created 10:53:31 UTC, cron ~8 h late, shards 10:54 to 13:29:47; PR browser (0) started 13:22:07 after nightly browser (10) ended on gpu-odroid at 13:21:54; browser (1) started 13:30:08 after nightly browser (8) ended on gpu-cirrus at 13:29:47). Add: the original check filtered on creation time and so missed the nightly run.
3. **2026-12-06 to 2026-12-08:** all 21 PR shards that waited more than 5 min had all three Linux GPU runners (cirrus, futro, odroid) busy; gaps of at most 2 min are the handover between ephemeral job containers.
4. **What fixes it:** #1565 (closed, link `nightly-timer.md`): the full run starts at 02:30 Zurich, and a late cron ends at once after 06:00 Zurich. #1236 (parked): reserve one runner for PRs during a full run (spec `../superpowers/specs/2026-12-08-gpu-runner-pr-priority-design.md`); still needed for manual `all` dispatches.
5. **Check a wait yourself:** two commands, then what to look for:

   ```bash
   # 1. When the PR's shards queued and started, and on which runner
   gh api "repos/freaxnx01/game-rhyflitzer/actions/runs/<RUN_ID>/jobs?per_page=100" \
     --jq '.jobs[] | select(.name|startswith("browser")) | [.name,.created_at,.started_at,.runner_name] | @tsv'
   # 2. Every Tests run from that day. Filter on start/end around the wait, NOT on created_at:
   #    a run created hours earlier can still hold the runners.
   gh api "repos/freaxnx01/game-rhyflitzer/actions/runs?per_page=100&created=<YYYY-MM-DD>" \
     --jq '.workflow_runs[] | select(.name=="Tests") | [.id,.event,.created_at,.run_started_at,.updated_at] | @tsv'
   ```

   Then run command 1 for every run that overlaps the wait. If, every minute of the wait, as many `gpu-*` browser jobs were running as there are GPU runners, the wait was contention. If a runner had no job for more than ~2 min while the PR's shard was queued, the runner itself is the suspect: see `systemctl status gh-runner-gpu` and `journalctl -u gh-runner-gpu` on its CT (README in `mydocker-compose`, `services/gh-runner-gpu`).
6. **Why there is no queued-job alarm:** copy the reasons from the spec's Approaches item 3 (normal load would trip "queued > 5 min"; telling idle runners apart needs the runner list, which `GITHUB_TOKEN` cannot read; the homelab Kuma health check already alarms on offline runners).

- [ ] **Step 2: Append the link to `docs/ci/nightly-timer.md`**

Add a blank line and then, at the end of the file:

```markdown
Why PR browser jobs can still wait for the GPU runners, and how to check one wait: [gpu-runner-queueing.md](gpu-runner-queueing.md) (#1042).
```

- [ ] **Step 3: Verify**

Run:

```bash
test -f docs/ci/gpu-runner-queueing.md && grep -c -E '44068977299|44089013363|#1236|#1565|parked' docs/ci/gpu-runner-queueing.md
grep -c 'gpu-runner-queueing.md' docs/ci/nightly-timer.md
git diff --name-only origin/main
```

Expected: the first count is at least 5, the second is 1, and the diff lists exactly the two files.

- [ ] **Step 4: Commit**

```bash
git add docs/ci/gpu-runner-queueing.md docs/ci/nightly-timer.md
git commit -m "docs(ci): document why PR browser jobs wait for GPU runners (#1042)"
```
