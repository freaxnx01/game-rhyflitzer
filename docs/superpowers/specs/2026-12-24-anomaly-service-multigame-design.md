# Multi-game anomaly service with patrol reporting and a fix agent (#2631)

Builds on #2419 (PR#2473, `tools/anomaly-receiver/`), #1535 (Zürich patrol) and #1698 (Hochrhein patrol).

## Principle

Detection stays in each game (it depends on the world format). The service is dumb: it knows fingerprints, statuses
and resolutions, never kinds. The interface is the finding object both patrols already produce,
`{kind, id, x, z, value, text}`, wrapped by one shared, game-agnostic reporter module.

## Envelope (`POST /report`)

```
{ game, kind, id, value, text,
  pose: {x, z, y, heading, lv95, wgs84}, repro: "?at=...",
  version, run, source: "patrol" | "manual",
  png?: base64 }          // only for a fingerprint the page has not sent before
```

- **Fingerprint** = `game:kind:id`. Manual reports (key X) use `kind: "manual"`, `id` = stem
  `anomalie-<game>-<YYYYMMDD-HHMMSS>`, so each is new.
- The old #2419 envelope `{stem, png, report}` stays accepted (the Zürich X key keeps working unchanged) and is
  mapped to `game: "zuerich"`, `kind: "manual"`, `id: stem`.
- `game` must be a key of the games config; unknown game = 400.

## Service

- Python stdlib only, as before. Games config: `ANOMALY_GAMES` env = path to a JSON file
  `{"zuerich": {"repo": "freaxnx01/game-rhyflitzer", "label": "game:zuerich"}, "hochrhein": {...}}`; default has both.
  Other `game-*` repos are added by config only.
- Storage `ANOMALY_STORAGE/<game>/<game>--<sha1(fingerprint)[:16]>.json` plus `.png`. One record per fingerprint:
  `fingerprint, game, kind, id, status, value, text, pose, repro, version, first_seen, last_seen, seen, runs (last 20),
  png (file name or null), resolution`.
- New fingerprint: 201 `{fingerprint, new: true, status: "open"}`, PNG stored. Known: 200 `{new: false, status}`,
  `seen`/`last_seen`/`runs` updated, a PNG in the body is ignored (kept from the first sighting, unless none was stored).
- Status machine: `open -> in-progress -> fixed | wontfix | duplicate`. A report for a `fixed` fingerprint sets
  `regressed`. `wontfix`/`duplicate` only count `seen`. `regressed` behaves like `open`.
- `GET /reports?status=&game=` lists records (no PNG bytes), `GET /reports/<fp>` one record,
  `GET /reports/<fp>/png` the screenshot (`<fp>` percent-encoded),
  `POST /reports/<fp>/resolution {cause, fix, link, status}` (status one of the five, `cause`/`fix`/`link` strings,
  stored with a timestamp). `GET /health` unchanged. Token (bearer) guards everything except `/health`.
- Limits as in #2419 (8 MiB body, 6 MiB PNG, 64 KiB sheet). Same CORS rules plus `GET` and `POST` on the new paths.

## Shared reporter (`anomalyreporter.js`, repo root, ES module, pure apart from injected `fetch`/`storage`)

`createReporter({game, service, token, version, run, fetch, storage, maxNew = 40})` with
`report(finding, {pose, repro, source, snapshot})`:

- Remembers sent fingerprints in `storage` (`anomaly-known-<game>`); attaches `png` (from the lazy `snapshot()`)
  only for fingerprints not yet known. Never sends the same fingerprint twice in one run.
- Throttle: at most `maxNew` (default 40) new fingerprints per run; the rest are counted (`reporter.skipped`)
  and stay in the localStorage list. Decision: throttle client-side, the service does not rate-limit.
- Failure (network, 5xx, 401) never throws into the patrol; the finding stays in the existing localStorage list and
  `copy` fallback, which are kept as the offline path.

## Zürich patrol

`zuerich-patrol.js` takes an `onFinding(finding, view)` option, called when `findings.add` accepted a finding.
`main.js` builds the reporter (service URL via the existing `reportservice` logic) and, for a new finding, snapshots the
canvas on the next rendered frame (same pending-flag pattern as the X key; the canvas is only readable in the task that
drew it). The screenshot shows the car's view when the finding was detected, which is close to, not exactly at, the spot;
the `repro` link beams to the exact spot.

## Unattended patrol runner (`poc/webgpu-zuerich/tools/patrol_shots.py`, extended, no new script)

The script already opens `?patrol=1` on the GPU browser (`PW_CDP_ENDPOINT`, never SwiftShader), polls
`window.__poc.patrol` and writes `findings.json`. Additions:

- `--report-service URL` appends `reportservice=<url>` to the page URL, so the page's own reporter sends the findings.
  The GPU browser is on the LAN; the service must allow its origin (`ANOMALY_ORIGINS`).
- `--loops N` runs the patrol N times (fresh page each time, centre/radius as today via `--cx --cz --r`); `--budget`
  stays the wall-time cap per loop.
- Fallback: after a loop, the script reads the page's findings (`window.__poc.patrol.findings`) and POSTs those the
  service does not list yet (`GET /reports?game=zuerich`) itself, in the same envelope, without PNG.
- Foreground only, exits with a summary: counts per kind, new vs known fingerprints, reached metres, seconds.
- Arrival, not stillness: loop end is `running == false` (poll the route progress), never "the car stopped". Headless
  frames are slow and the simulation clamps `dt` (0.05 s), so the route advances slower than wall time: the budget is wall
  time and the summary states `reached_m` of `route_m`; a loop cut by the budget is reported as incomplete, not as clean.

## Fix agent

On-demand extension of the existing `processing-test-feedback` skill (no second skill): fetch `GET /reports?status=open`
(and `regressed`), group by fingerprint, dedup against issues, create or extend issues (repo and label from the games
config), dispatch via `ai-implement`, and after the PR is merged `POST .../resolution` with cause, fix and the PR link
(`fixed`). Each confirmed cause proposes a patrol check kind ("Root cause -> patrol check"). Part B, in session.

## Parts

- **A (pipeline):** service, reporter, Zürich wiring, runner script.
- **B (in session, not pipeline):** container on agent-dev (MemoryMax), Traefik/DNS `anomaly.home.freaxnx01.ch`
  (`homelab-service-routing`), `evidence` pre-release, skill extension, end-to-end check from the browser PC and the
  GPU browser.
- **C (after the school visit, separate issue):** Hochrhein key X, Hochrhein patrol reporting, first check `roadGap`
  (same measurement as the debug ground grid: `groundgap.js` `edgeGaps`/`gapStats`/`gapColor`, `GAP_OK` 0.1,
  `GAP_WARN` 0.3, yellow warning, red error, one finding per `PATROL_CELL`), test case #2620 (Schulhausstrasse near
  Gemeindehaus Sisseln, LV95 2641500/1267227: must fire before PR#2628, not after), runner support for Hochrhein.

## Assumptions

- **A1** [high] Extend `server.py` in place. Rejected: a second service. `tools/anomaly-receiver/server.py:1` is already the
  stdlib receiver with auth, CORS and atomic writes.
- **A2** [high] Fix agent runs on demand, no timer, may set `ai-implement` (maintainer decision on the issue).
- **A3** [med] Screenshot is taken on the next frame after detection, not at the finding's viewpoint. Rejected: beaming
  the car per finding (`show(key)`), which disturbs the running patrol; `tools/patrol_shots.py:115` does it only in the
  offline runner.
- **A4** [med] Throttle 40 new fingerprints per run on the client. Rejected: service-side rate limit (more state).
- **A5** [med] Old X-key envelope stays; migrating it to the reporter is not needed for the loop.
- **A6** [high] Fingerprint file names are a hash because ids may contain characters unsafe in file names.

## Consequences

- Each patrol run that finds the same defect only bumps `seen`; no duplicate issues.
- A fixed defect that comes back flips to `regressed`, which the fix agent treats as open.
- Storage grows by one record and one PNG per distinct fingerprint.
