# Nightly unattended patrol in CI (#2645)

## Intent

Every night the Zürich PoC and Rhyflitzer (Hochrhein) are patrolled on a GPU runner without anybody present and without
AI tokens. The findings land in the anomaly service, so a later session can pick them up ("Anomalien abholen").

## What exists

- `poc/webgpu-zuerich/tools/patrol_shots.py` drives the patrol and reports (#2631). PR#2646 (#2633, open) adds
  `--game hochrhein` and the `roadGap` check. **This work starts from `main` after #2633 has landed.**
- `tests.yml` starts Chromium on the GPU runners (one Linux and one Windows step) and checks the renderer.
- The page is served by the runner itself on `127.0.0.1`, an origin the receiver already allows.

Four facts that the issue does not mention, all read from the repo or the run list on 2026-12-25:

1. **The runners cannot reach the LAN.** `tests.yml` says the Linux runners "can't reach the LAN";
   `tools/windows-runner/README.md` (Security model) names their `lan-block.sh` and documents a Windows firewall rule, "as set
   up on ENTERPRISE", that blocks the user `ghrunner` from every private range. The service is on a private address.
   Not probed from CI: that the rules are active is taken from these documents.
2. **ffmpeg is missing on Windows.** `patrol_shots.py` exits 2 without it and `install-runner.ps1` does not install it.
3. **The nightly full test run does not happen.** `gh` lists no "Tests (full run)" dispatched on `main` in its last 400
   dispatches, and every scheduled run from 2026-12-12 to 2026-12-25 ended in about a minute, so at the late guard. GitHub starts the
   02:30 UTC cron at 08:00 UTC or later. The homelab timer of `docs/ci/nightly-timer.md` seems not to be deployed.
4. **"New" is counted too late.** The runner asks the service after the page has reported, so findings the page sent count as known.

## Design

- **`.github/workflows/patrol.yml`**: `workflow_dispatch` (game, radius, loops, budget, pool, nightly) plus a cron fallback.
  A hosted `guard` job decides, then one job per game runs on a GPU runner, `fail-fast: false`, so one game failing does not stop the other.
- **`scripts/patrol_guard.py`** (hosted, stdlib): a cron run starting at or after 06:00 Europe/Zurich is skipped; a
  nightly run is skipped when another nightly already ran since 00:00 Zurich; a nightly waits while a full test run is active, at most
  150 minutes, then is skipped. A manual dispatch without `nightly` always runs at once.
- **`scripts/patrol_ci.py`** (GPU runner): turns the workflow inputs into `patrol_shots.py` arguments, runs it, writes the job
  summary and refuses to leave a file containing the token for upload.
- **Composite action `.github/actions/gpu-browser`**: the browser start and renderer check, moved out of `tests.yml` and used by both.
- **`patrol_shots.py`**: contact sheets with Pillow instead of ffmpeg; the known fingerprints are read before the patrol; `summary.json`
  carries the new fingerprints and what the service took.

### Numbers

| Value | Zürich | Hochrhein |
|---|---|---|
| Centre | page start (Limmatquai) | 1722, -442 (Sisseln) |
| Radius | 400 m | 200 m |
| Modes | 3 (derived, procedural, photo) | 1 (drive, real time) |

- Budget: **25 minutes per game**, the total over all modes and loops. `patrol_shots.py --budget` is seconds per mode and loop, so it gets
  `budget * 60 / (modes * loops)`: 500 s for Zürich, 1500 s for Hochrhein. Allowed range 1 to 30.
- Job timeout 40 minutes. The games run in parallel on two runners, so the night stays under 60 minutes. The guard's wait is not counted.
- Artifact retention 7 days.

### Results

| Situation | Job |
|---|---|
| Service down, 401, or only some findings taken | green, warning in the job summary, findings in the artifact |
| Patrol cut by the budget | green, marked incomplete |
| Page never ready, software renderer, browser crash, no route | red |
| Token found in an output file | that file is deleted, red |

## Approaches

1. **Runner posts directly to the service** (the issue's design, planned here). Needs one opening from one runner pool to the service.
2. **A LAN machine fetches the artifact and posts it.** No opening and no token in CI, but a second timer and script outside this repo.
3. **Expose the service to the internet.** Dropped: its README says never past the LAN.

The network choice between 1 and 2 is the maintainer's. The workflow, guard, artifact and summary are the same for both.

## Not in scope

Changing firewall rules or runner images; deploying the timers; new checks; filing issues from findings.

## Left to the builder

Wording of log lines and of the job summary, as long as the tested strings are there.
