# Anomaly automation: from patrol finding to confirmed fix

Date: 2026-12-29. Status: proposed. Scope: the anomaly service (`tools/anomaly-receiver/`), the nightly patrol
(`tools/nightly-patrol/nightly_patrol.py`, installed as `~/bin/nightly_patrol.py`, timer `rhyflitzer-patrol.timer` at
05:30 on agent-dev) and the project skill `anomaly-service`.

## Why

The patrol finds defects every night, but processing them is manual. On 2026-12-29 Zürich had 359 open findings, and
most had never been looked at. Hochrhein's 81 took one session to sort by hand: grouping, picture review, four
issues, status back. Two things keep the backlog growing:

- **Repeats are not linked.** A finding that sits next to one that already has an issue stays `open`.
- **Fixed findings never close.** The service sees a finding come back (`regressed`), but not that it stopped
  appearing. On 2026-12-29 there were 84 candidates.

## Goals

- New findings at a known place get their issue link without anyone looking.
- A merged fix closes its findings once the patrol has stopped seeing them.
- Only genuinely new defect groups need judgement, capped per day, and never for Hochrhein before the school visit.
- The morning push says what the automation did.

## Non-goals and anti-goals

- No automatic fix and no automatic dispatch. Enrichment and dispatch stay as they are: the pipeline, with dispatch
  done by hand or by a session.
- No change to the games. Everything runs on agent-dev against the service and GitHub.
- **Anti-goal:** closing a finding that is still visible. A wrong `fixed` hides a defect. When in doubt, a finding
  stays open.
- **Anti-goal:** a flood of issues. Stage B is capped; doubtful groups go into the push as a list, not into issues.

## Stage A: nightly, no AI (built first)

A new step at the end of `nightly_patrol.py`, after the run has been recorded. It is pure Python, uses the service
API and `gh`, and has a `--dry-run` that only prints.

1. **Link repeats.**
   - Trigger: an `open` patrol finding lies within **LINK_RADIUS = 40 m** of a finding of the **same game and
     kind**, and that finding has a `resolution.link`.
   - If the linked finding is `in-progress`, the new one gets `in-progress` with the same link and
     `cause = "same place and kind as <fingerprint>"`.
   - If the linked finding is `fixed`, the new one stays `open` with `cause = "again near <fp>, fixed by <link>"`
     (a regression, for a human).
   - Manual X reports (`source: manual`) are never linked automatically.
2. **Notice fixes.**
   - The step collects the linked issue and PR URLs of every `in-progress` finding and reads them with `gh`.
   - An issue closed as completed, or a merged PR, moves its findings to the new status **`verifying`**, with
     `fix = <PR or issue URL>` and `at = today`.
   - An issue closed as not planned moves them to `wontfix`.
3. **Confirm fixes.**
   - A `verifying` finding becomes `fixed` (`cause = "not seen in N clean nights after <date>"`) once its area has
     had **CONFIRM_NIGHTS = 2** clean patrols after the `verifying` date and the finding was not seen in them.
   - A `verifying` finding that is seen again becomes `regressed`. The receiver treats `verifying` like `fixed` on a
     new sighting.
4. **Push.** The push gets one extra line per game, for example
   `Zürich: 5 zugeordnet · 3 behoben bestätigt · 2 wieder da · 4 neu`.

Needed changes:

- **Receiver:** add the status `verifying`, which a sighting turns into `regressed` just like `fixed`. Test it in
  `tests/test_anomaly_receiver.py`.
- **Patrol state:** today the state file `{game: {"x,z": "YYYY-MM-DD"}}` keeps only the last clean night per area.
  It becomes a list of the last **10** clean nights per area. Old files are read as a one-entry list.
- **Area of a finding:** the nearest area centre within the list's `radius_m`. This is already `area_of` in the
  skill helper; move it to a shared module or copy it with a test.

## Stage B: daily triage of new groups (Claude, capped)

- **When:** a user timer at 06:30, after the patrol. It runs `claude -p` on agent-dev with Sonnet on the
  subscription (never the API key) and loads the skill `anomaly-service`.
- **Input:** the `open` Zürich patrol findings that Stage A could not link.
- **Steps:** group by place and kind, build a contact sheet and look at it, decide per group:
  - new issue: `game:zuerich`, `needs-enrichment`, picture in the `evidence` release, `?at=` link, then status
    `in-progress` with the link
  - false alarm: `wontfix` with the reason
  - doubtful: listed in the push
- **Cap:** **3 new issues per day.** More groups wait for the next day, largest first.
- **Hochrhein:** not part of Stage B until after the school visit (January 2027).
- **Safety:** a lock file, so only one run at a time. A failed run pushes "Triage fehlgeschlagen" and changes nothing.
- **Approval:** the timer only gets enabled after the maintainer agrees, because autopilot timers have been off since
  2026-12-16.

## Stage C: implementation (exists)

Issues from Stage B enter the normal flow: enrichment, then dispatch to the pipeline. No change here.

## Stage D: feedback (covered by Stage A)

A merged PR moves its findings to `verifying` (Stage A step 2), and the patrol confirms them (step 3). There is no
GitHub webhook, because GitHub cannot reach the LAN-only service.

## One-off: the existing backlog

The 359 open Zürich findings are fetched once with the skill, as was done for Hochrhein on 2026-12-29. After that,
Stages A and B keep up.

## Later, not part of this spec

- **After pictures with the finding's camera:** the before/after pairs in the push need this.
- **Patrolling the light profile.**
- **Real version in patrol reports:** the checkout's `version.js` says `0.2.0`.
- **Backup of `~/anomaly-reports`.**

## Builder's choices

Left to the builder: the names of the new functions and how the step is split into files. The values LINK_RADIUS,
CONFIRM_NIGHTS, the cap of 3 and the 10-night history are starting points and live as constants at the top of the
file.
