# Anomaly report receiver (#2419 / #2631)

Dev-only receiver for anomaly reports from the games — today the Zürich PoC's `X` key ("Anomalie melden") and the
Zürich patrol (`?patrol=1`); any other `game-*` repo joins by config. One record per fingerprint `game:kind:id`,
deduplicated across runs and reporters; the fix agent (Part B, in-session) reads the open and regressed ones, files
its issues and posts cause and fix back. **Never part of the shipped game, never exposed past the LAN.**

Python 3.12 standard library only; no dependency, no framework (`server.py`).

## Contract

- `POST /report`, `Content-Type: application/json`. Two envelopes:
  - **#2631, multi-game:** `{game, kind, id, value, text, pose: {x, z, y, heading, lv95, wgs84}, repro, version, run,
    source, png?}` — the patrol findings as the shared reporter (`anomalyreporter.js`) posts them. `game` must be a
    key of the games config (else 400), `kind` a non-empty string, `id` a string or finite number, `pose.x/z` finite
    numbers, `png` (sent only for a fingerprint the page has not sent before) base64 with the PNG magic bytes at most
    6 MiB, the rest of the envelope at most 64 KiB, the whole body at most 8 MiB. The fingerprint is `game:kind:id`:
    a new one is answered `201 {fingerprint, new: true, status: "open"}` and its PNG stored; a known one `200
    {fingerprint, new: false, status}` with `seen`, `last_seen` and `runs` (the last 20) bumped, and its `value`,
    `text`, `pose`, `repro`, `version` and PNG (when sent) replace the stored ones: the newest run's evidence wins.
  - **#2419, the X key:** `{stem, png, report}` — unchanged (the stem's shape `anomalie-zuerich-<YYYYMMDD-HHMMSS>`,
    the PNG, the fact sheet with kind `zuerich-anomaly`/schema 1, a 409 for a stored stem, 201 `{"stem": ...}`) and
    additionally recorded as the fingerprint `zuerich:manual:<stem>`, so the fix agent sees manual reports like any
    other finding.
- `GET /reports?status=&game=` — the records (never a PNG byte), sorted by fingerprint. Both filters are optional
  and exact; `status=regressed` is its own status (it counts as open for the fix agent).
- `GET /reports/<fingerprint>` — one record, 404 unknown. The fingerprint is percent-encoded:
  `/reports/zuerich%3Afloating%3A42`.
- `GET /reports/<fingerprint>/png` — the screenshot, `image/png`; 404 when none was stored.
- `POST /reports/<fingerprint>/resolution` — `{cause, fix, link, status}` (status one of `open`, `in-progress`,
  `verifying`, `fixed`, `wontfix`, `duplicate`, the three others strings), stored as the record's `resolution` with a timestamp,
  and the status set. 400 otherwise, 404 unknown.
- `GET /health` answers 200 `{"ok": true}`, without the bearer token.
- `GET /overview/<day>/index.html`, `GET /overview/<day>/<name>.jpg` (`<name>`: `a-z`, `0-9`, `-`),
  `GET /overview/latest.html` and `GET /overview/nights.js` — the nightly patrol's overview, static files read from
  `ANOMALY_STORAGE/overview/`. **Open to everyone inside the LAN: no token**, so nothing secret goes into that folder.
  Every other path below `/overview/` is a 404, as is a symlink that leads out of the folder; no CORS headers.
- Status machine: `open → in-progress → verifying → fixed | wontfix | duplicate`. `verifying` = the fix is merged, the
  nightly patrol has not yet confirmed it (the anomaly automation, `tools/nightly-patrol/anomaly_automation.py`, sets it and
  later `fixed`). A report for a `fixed` or `verifying` fingerprint flips it to `regressed`; `wontfix` and `duplicate` only count the sighting.
- `OPTIONS` answers the CORS preflight. `Access-Control-Allow-Origin` echoes the request origin only for
  `https://rhyflitzer.ch`, `https://github.freaxnx01.ch`, `https://freax.games`, `http://localhost:<port>` / `http://127.0.0.1:<port>` and
  the entries of `ANOMALY_ORIGINS` (comma list; an entry ending in `:*`, e.g. `http://192.168.1.108:*`, allows that scheme and host on any port, for the patrol runner's random port; `*` alone or a wildcard host is never accepted); the preflight also sets
  `Access-Control-Allow-Private-Network: true` (a public HTTPS page calling a LAN address needs it in Chrome).
  Allowed methods: `POST, GET, OPTIONS`; allowed headers: `Authorization, Content-Type`.
- One log line per request on stdout, never a body.

## Storage layout

`ANOMALY_STORAGE/<game>/<game>--<sha1(fingerprint)[:16]>.json` plus `.png`, one record per fingerprint: `fingerprint,
game, kind, id, status, source, value, text, pose, repro, version, first_seen, last_seen, seen, runs` (the last 20),
`png` (file name or null), `resolution`. The ids may hold characters unsafe in a file name, so the name is a hash.
The old X-key pair `<stem>.png` / `<stem>.json` stays in the storage root beside the game directories.

## Games config

`ANOMALY_GAMES` names a JSON file `{"<name>": {"repo": "<owner>/<repo>", "label": "<label>"}}` — the repo the fix
agent files its issues in and the label it puts on them. Default (no env): Zürich and Hochrhein, both
`freaxnx01/game-rhyflitzer`, labels `game:zuerich` / `game:hochrhein`. **Adding another `game-*` repo is one config
entry, never a code change.** See `games.example.json` (mounted into the container read-only by compose.yaml).

## Configuration (env)

| Variable | Default | Meaning |
|---|---|---|
| `ANOMALY_STORAGE` | `/data` | where the records and the X-key pairs are written |
| `ANOMALY_TOKEN` | unset = open | the bearer token; guards everything but `/health` and `/overview/` |
| `ANOMALY_ORIGINS` | empty | extra allowed CORS origins, comma separated; `scheme://host:*` = any port on that host |
| `ANOMALY_GAMES` | built-in | path to the games config JSON |
| `ANOMALY_PORT` | `8788` | the container port (and the published one in compose.yaml) |

## Run (in-session, Part B of the plan — the pipeline never starts it)

```bash
cp .env.example .env      # fill in ANOMALY_TOKEN (openssl rand -hex 24); .env is git-ignored
mkdir -p ~/anomaly-reports/done
docker compose up -d --build
curl http://localhost:8788/health
```

The compose file publishes the port on the LAN (`${ANOMALY_PORT:-8788}`), bind-mounts `~/anomaly-reports` as
`/data` and `games.example.json` as `/config/games.json` (read-only), runs read-only with all capabilities dropped,
a 64 MB memory limit, as user 1000. Traefik terminates HTTPS in front of it (`anomaly.home.freaxnx01.ch`) — the
PoC's default service URL for the X key; the patrol only reports when a `?reportservice=` URL (or the stored one)
is set explicitly.

## Tests

`tests/test_anomaly_receiver.py` (pytest, no browser): the pure validators, the games config, the CORS and token
rules, and the HTTP contract — both envelopes, the status machine and the resolution — against a real
`ThreadingHTTPServer` on port 0 with a temporary storage dir.