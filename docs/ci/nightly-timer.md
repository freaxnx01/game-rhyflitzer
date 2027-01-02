# Nightly full suite on time (#1565)

GitHub starts the `schedule` cron of `tests.yml` hours late. A homelab systemd timer dispatches the same run at 02:30
Europe/Zurich; the cron stays as the fallback.

- **Workflow side (this repo):** the `guard` job ends a scheduled run at once (green, note in the step summary) when it starts
  after 06:00 Europe/Zurich or when a dispatched full run ("Tests (full run)", `all=true`) already ran since 00:00 that day.
  A dispatched full run on `main` files the red tests like the cron run did.
- **Timer side (not in this repo):** `mydocker-compose`, `services/gh-runner-gpu/` (`dispatch-nightly.sh`,
  `gh-runner-gpu-dispatch.{service,timer}`, README section "Nightly dispatch"). It runs on the cirrus runner CT (142), host side,
  with a separate fine-grained token: `game-rhyflitzer` only, Actions: Read and write. The runner PAT (Administration RW)
  cannot dispatch workflows and is not reused.

Deploy:

1. Create the token in GitHub (Settings, Developer settings, Fine-grained tokens): only `freaxnx01/game-rhyflitzer`, permission Actions: Read and write, expiry 1 year; store it in Passbolt.
2. On CT 142: `install -m 600 /dev/null /etc/gh-runner/dispatch-pat`, then put the token in it.
3. `install -m 755 dispatch-nightly.sh /usr/local/lib/gh-runner/`; copy the `.service` and `.timer` to `/etc/systemd/system/`.
4. `systemctl daemon-reload && systemctl enable --now gh-runner-gpu-dispatch.timer`; check `systemctl list-timers gh-runner-gpu-dispatch.timer`.

## Nightly patrol (#2645)

`patrol.yml` patrols the Zürich PoC and Rhyflitzer (Hochrhein) once per night and reports to the anomaly service. It is
dispatched the same way, **after** the test run: the guard waits up to 150 min for an active "Tests (full run)", so the
two never fight over the GPU runners, and the cron (`30 4 * * *` UTC) is only the fallback (ended after 09:00 Zurich time
or after the timer's run). Only a dispatch with `nightly=true` counts as the night's run; a manual one does not.

- **Timer side:** `tools/nightly-patrol/` in this repo, installed on agent-dev as a systemd user timer at 05:30 Europe/Zurich
  (the CT 142 timer planned first was never set up). `nightly_patrol.py` dispatches `patrol.yml` with `nightly=true` for both
  games, waits for the end and sends one push to the ntfy topic `pipeline-alerts`: new findings per game (against the anomaly
  service's state before the run), "nichts Neues", or a warning when a run failed, hung or did not start. It uses the direnv
  GitHub PAT and the Passbolt login of the ntfy user `pipeline`, both read at runtime.
  Install: `install -m 755 tools/nightly-patrol/nightly_patrol.py tools/nightly-patrol/anomaly_automation.py tools/nightly-patrol/patrol_coverage.py tools/nightly-patrol/patrol_explain.py tools/nightly-patrol/patrol_page.py tools/nightly-patrol/roads-zuerich.json tools/nightly-patrol/roads-hochrhein.json tools/nightly-patrol/ground-zuerich.json tools/nightly-patrol/ground-hochrhein.json ~/bin/`
  (the script imports its modules and reads the road and ground files from its own folder; reinstall when one of them changes, after the
  road data or the land use changed too), copy the two units to `~/.config/systemd/user/`,
  `systemctl --user daemon-reload && systemctl --user enable --now rhyflitzer-patrol.timer`.
  Log: `journalctl --user -u rhyflitzer-patrol`. If agent-dev is down, no patrol and no push happens. The page preview needs
  Pillow for `/usr/bin/python3`, the explanations the `claude` CLI logged in on the subscription.
- **Pool:** the Windows desktop (`gpu-windows`) by default; `pool=linux|any` per dispatch. The runner must reach
  `https://anomaly.home.freaxnx01.ch`; `tests.yml` and `tools/windows-runner/README.md` say the Linux homelab runners
  cannot reach the LAN and the Windows runners may have a firewall rule that blocks it. Open the service's address only
  on the pool that runs the patrol, otherwise the patrol runs green but reports nothing (the job summary then says
  "could not be read").
- **Receiver origin:** the page is served from `http://127.0.0.1:<port>` (the browser is local to the runner), which the
  receiver always allows. A runner with a remote `PW_CDP_ENDPOINT` would serve from its LAN address: then add
  `http://<that address>:*` to `ANOMALY_ORIGINS` on the receiver.

### Area rotation (different streets every night)

One fixed centre would drive the same streets every night. The nightly patrol therefore works through the whole map:

- **Area lists:** `tools/nightly-patrol/areas-zuerich.json` (600 m cells, patrol radius 400) and `areas-hochrhein.json` (400 m cells,
  radius 200), made by `tools/nightly-patrol/make_areas.py <game>` from the shipped road data (Zürich tiles, `data/world_hochrhein.json`).
  A cell is an area when it has at least 1000 m (Hochrhein 400 m) of drivable road; the centre is the point of a drivable road nearest
  the cell's middle, so the car stands on a road. Sorted by distance from the usual start, so the first nights are the best known streets.
  Regenerate after the road data changes; `tests/test_make_areas.py` fails while a list is out of date.
- **Choice:** `nightly_patrol.py` reads the lists from `main` (no reinstall needed when a list changes), takes the areas never patrolled
  (in list order), then the longest ago: 9 for Zürich, 4 for Hochrhein per night. It passes them to `patrol.yml` as `zuerich_centres` and
  `hochrhein_centres` ("x,z;x,z"). A game whose list cannot be read falls back to the workflow's fixed centre. Zürich drives one facade
  mode per night (`modes`, rotated by date; the three modes gave identical results over one route), so mode-only defects still show up now and then.
- **Jobs:** `guard` validates the inputs strictly (`scripts/patrol_matrix.py`; the centres only travel through env, never a shell
  command) and builds the matrix. Zürich areas are spread round-robin over at most 3 jobs `patrol (zuerich #1..3)`, Hochrhein is one job
  `patrol (hochrhein #1)`; each job patrols its areas one after the other (one `patrol_shots.py` process each, budget divided evenly) and
  uploads the artifact `patrol-<game>-<job number>` with `areas.json` (centre and exit code per area). Without the inputs a dispatch
  behaves as before (one job per game, page start / Sisseln).
- **State:** `~/.local/state/rhyflitzer-patrol/areas.json` on agent-dev (`{game: {"x,z": ["YYYY-MM-DD", ...]}}`: the last 10 clean nights per area, newest last; an old file with one date per area is read as a one-entry list), written atomically after the
  run and only for areas whose process exited 0 and drove at least 80 % of the route, so a failed night is repeated. A missing or
  corrupt file starts the rotation over (logged in the journal). Delete it to restart on purpose.
- **Exit codes per area (#2794):** `areas.json` holds each area's `patrol_shots.py` exit code: 0 done, 3 refused (software renderer, page
  never ready), **4 no route** (the page found no road to drive from the centre), **5 black** (most pictures of a mode are black, see
  "Black pictures"). 4 keeps the job green; 3 and 5 fail it, and the push says which area and why. An area without a route is
  remembered in the state file under `_no_route` (`{game: {"list": <digest of the area list>, "areas": {"x,z": day}}}`): it is not picked
  again and is left out of the coverage count until the area list changes (any change of the list, so a regenerated list tries it again).
  Why such an area exists: `make_areas.py` puts the centre on the road nearest the cell's middle without asking whether that road
  belongs to the connected network. `314,-891` (Zürich) lies on a closed pedestrian plaza of 7 points that no other road touches (component
  of 6 nodes), so the router has nothing to drive. The same check offline over the shipped tiles (the route planner on the roads within r + 200 m) gives
  no route for 29 of the 189 Zürich areas and under 2 km for 28 more (the cell's nearest road is a small island: a plaza, a service stub).
  That is a fault of the list generator, not of the router, and is not fixed here: such an area costs one fast refusal, then it is remembered.
- **Push:** one line per game, e.g. `Zürich: 3 neue Funde (118 insgesamt auf der Strecke) · heute 8 von 9 Gebieten geschafft, bisher 27 von 190 · nicht geschafft: 314,-891`.
  A failed area is named but keeps the other areas' findings; only a game without any result reads `fehlgeschlagen, kein Ergebnis`. "New" is
  `nightly_patrol.py`'s own before/after count of the anomaly service per game. The job summaries of parallel Zürich jobs do not
  count new fingerprints themselves (they would overlap), they say so.
- **Failed areas never hide the night:** the push names the new findings (title `Patrouille: N neue Funde, Problem`, priority 4) and
  still links the overview; a line per area says which and why (no route, black pictures, exit code).
- **Overview (spec `docs/superpowers/specs/2026-12-30-patrol-overview-design.md`):** after the run the script adds the driven trace
  (`findings.json` of the artifacts) to the drive history, has the findings explained (at most 30 groups a night), and writes the
  night's page. Each game's line in the push ends with its progress (km driven, areas). Tapping the push opens
  `https://anomaly.home.freaxnx01.ch/overview/<day>/index.html` (LAN only); with new findings it carries `preview.jpg` of them as
  ntfy attachment, loaded from the same place. The anomaly receiver must be deployed with its `/overview/` route.
  Every finding on the page shows an 8-character reference (copy button) and a "Geprüft wird" line naming what its check measures; the page's
  `#f-<key>` address opens a finding directly.
  A failed step never stops the text push: the last line says `Übersicht fehlt: <reason>` (the push then links the GitHub run) or
  `In der Übersicht fehlt: ...`.
- **What lands where:**
  - `~/anomaly-reports/overview/`: `<day>/index.html`, screenshots and `preview.jpg`, `latest.html`, `nights.js`; nights older than
    30 days are removed.
  - `~/.local/state/rhyflitzer-patrol/drives/<game>/<day>.json`: the drive history, kept for good.
  - `~/.local/state/rhyflitzer-patrol/explanations.json`: the explanations, so a finding is explained once.
  - `~/.local/state/rhyflitzer-patrol/night.json`: what the later run needs to rebuild the last night's page.
- **Later explanations (#2866):** at 06:00 the subscription's usage limit is often used up, so the page then has no
  explanations. `rhyflitzer-patrol-explain.timer` (11:00, and 15:00 as second try) runs `nightly_patrol.py --explain-only`:
  it explains only the groups the night queued and that still have no text, rebuilds that night's page in place and sends no
  push. It drives no patrol and does not run the anomaly automation. With nothing missing it only reads two files.
  The log names the CLI's whole reason (with the reset time) when a call fails; exit 1 means something is still missing.
  Install (after the nightly's install line above): copy `rhyflitzer-patrol-explain.service` and `.timer` to
  `~/.config/systemd/user/`, `systemctl --user daemon-reload && systemctl --user enable --now rhyflitzer-patrol-explain.timer`.
  Log: `journalctl --user -u rhyflitzer-patrol-explain`.
- **Trial of a branch:** `python3 tools/nightly-patrol/nightly_patrol.py --ref <branch> --state <scratch>/areas.json --title-prefix 'Probelauf · ' --zuerich-areas 2 --hochrhein-areas 1 -f nightly=false -f budget=5`
  reads the lists and the workflow from that branch. With its own `--state` (in a folder of its own) the history and explanations
  go beside that file and the page to `<scratch>/overview`, which is not served: the push then links the GitHub run and names the
  local folder. To see page and preview on the phone add `--overview ~/anomaly-reports/overview`; this overwrites that day's real
  night page. `--no-push` prints instead of pushing and never writes the real history, explanations or overview folder (without an
  own `--state` it writes no overview at all). The explanations of a trial still call the model.

### Anomaly automation, stage A (no AI)

Spec: `docs/superpowers/specs/2026-12-29-anomaly-automation-design.md`. `tools/nightly-patrol/anomaly_automation.py` runs at the end of
`nightly_patrol.py` (after the state is saved, before the push) for the games of the night; it can also run by hand:
`python3 tools/nightly-patrol/anomaly_automation.py [--dry-run] [--game zuerich|hochrhein|both]` (`--dry-run` prints the planned actions and posts nothing).
Constants at the top of the file: `LINK_RADIUS = 40` m, `CONFIRM_NIGHTS = 2`.

1. **Link repeats:** an `open` patrol finding within 40 m of a finding of the same game and kind that has a link takes that link
   (`in-progress`, cause `same place and kind as <fp>`); next to a `fixed` one it stays `open` with cause `again near <fp>, fixed by <link>`.
   Manual X reports are never touched.
2. **Notice fixes:** the links of the `in-progress` findings are read with `gh` (PR merged, issue closed as completed or as not planned).
   Merged or completed: status `verifying` (`fix` = the link); not planned: `wontfix`.
3. **Confirm fixes:** a `verifying` finding whose area had 2 clean nights after the day it went verifying (the state history) and that was
   not seen since becomes `fixed`. A sighting of a `verifying` finding makes the receiver set `regressed`, as for `fixed`.
4. **Push:** one extra line per game, e.g. `Zürich: 5 zugeordnet · 10 in Prüfung · 3 behoben bestätigt · 2 wieder da · 4 neu`
   ("neu" = open patrol findings without a link, first seen in the 24 h before the run, left after linking). A failure of the automation adds `Automatik fehlgeschlagen: <reason>`
   to the push and never stops it. A trial with `--no-push` runs the automation as a dry run.

Needs: the receiver with the status `verifying` (redeploy `tools/anomaly-receiver/` first, otherwise the service answers 400 to step 2),
the service at `http://127.0.0.1:8788` (`$ANOMALY_SERVICE`), the token from `$ANOMALY_TOKEN` or `~/services/anomaly-receiver/.env`, and the
direnv GitHub PAT for `gh` (a 401 stops the step and shows in the push; there is no fallback login). By hand, `PATROL_GH="direnv exec <dir> gh"`
chooses the `gh` command (default `gh`); `PATROL_AREAS_DIR` reads the area lists from a folder instead of `main`.
