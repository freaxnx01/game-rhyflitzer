# Zürich anomaly report receiver (#2419)

Dev-only receiver for the Zürich PoC's `X` key ("Anomalie melden"): one JSON envelope per press — the stem,
the base64 canvas PNG and the fact sheet — stored as a pair `<stem>.png` + `<stem>.json` (one set per second,
`anomalie-zuerich-<YYYYMMDD-HHMMSS>`). The processing skill (Part B, in-session) reads the storage dir and
turns the sets into issue comments. **Never part of the shipped game, never exposed past the LAN.**

Python 3.12 standard library only; no dependency, no framework (`server.py`).

## Contract

- `POST /report`, `Content-Type: application/json`, body `{"stem": ..., "png": "<base64>", "report": {...}}`.
  Checks in order: bearer token (401), content type (415), body at most 8 MiB (413), the stem's shape, the PNG
  (base64, magic bytes, at most 6 MiB), the report sheet (400 with the reason: kind `zuerich-anomaly`, schema 1,
  finite `position.x/z`, the `heading`/`camera`/`look`/`tile`/`build` objects, `repro` and `savedAt` strings,
  at most 64 KiB), a stem already stored (409 — a double press within one second). Success answers 201 `{"stem": ...}`
  and writes both files through a temp file and a rename, so a set is stored whole or not at all.
- `GET /health` answers 200 `{"ok": true}`.
- `OPTIONS` answers the CORS preflight. `Access-Control-Allow-Origin` echoes the request origin only for
  `https://rhyflitzer.ch`, `https://github.freaxnx01.ch`, `http://localhost:<port>` / `http://127.0.0.1:<port>`
  and the entries of `ANOMALY_ORIGINS` (comma list); the preflight also sets
  `Access-Control-Allow-Private-Network: true` (a public HTTPS page calling a LAN address needs it in Chrome).
  Allowed headers: `Authorization, Content-Type`.
- One log line per request on stdout, never a body.

## Configuration (env)

| Variable | Default | Meaning |
|---|---|---|
| `ANOMALY_STORAGE` | `/data` | where the pairs are written |
| `ANOMALY_TOKEN` | unset = open | the bearer token the PoC asks for once on a 401 |
| `ANOMALY_ORIGINS` | empty | extra allowed CORS origins, comma separated |
| `ANOMALY_PORT` | `8788` | the container port (and the published one in compose.yaml) |

## Run (in-session, Part B of the plan — the pipeline never starts it)

```bash
cp .env.example .env      # fill in ANOMALY_TOKEN (openssl rand -hex 24); .env is git-ignored
mkdir -p ~/anomaly-reports/done
docker compose up -d --build
curl http://localhost:8788/health
```

The compose file publishes the port on the LAN (`${ANOMALY_PORT:-8788}`), bind-mounts `~/anomaly-reports` as
`/data`, runs read-only with all capabilities dropped, a 64 MB memory limit, as user 1000. Traefik terminates
HTTPS in front of it (`anomaly.home.freaxnx01.ch`) — the PoC's default service URL; a `?reportservice=<url>`
query overrides it per browser.

## Tests

`tests/test_anomaly_receiver.py` (pytest, no browser): the pure validators, the CORS and token rules, and the
HTTP contract against a real `ThreadingHTTPServer` on port 0 with a temporary storage dir.
