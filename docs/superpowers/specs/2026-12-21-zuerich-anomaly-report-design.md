# Zürich anomaly report key and evidence-to-issue flow — Design (#2419)

## Goal

While developing, the maintainer presses one key in the Zürich PoC and a screenshot plus a JSON fact sheet land in a small receiving service in the homelab; no file is moved by hand. A session command turns the stored sets (plus optional video) into a GitHub issue or a comment on an existing one, with the evidence attached.

Three parts, separated on purpose:

- **Game part** (`poc/webgpu-zuerich/`): key, POST to the service, download fallback, repro link. Pipeline.
- **Receiver** (`tools/anomaly-receiver/`): dev-only service code, Dockerfile, compose file, unit tests. Pipeline writes it; starting and routing it is in-session.
- **Tooling part** (outside the repo's code): deployment, Traefik/DNS route, processing skill, evidence release. In-session, because it touches `~/.claude` and the homelab.

Supersedes the drop folder of the first version (maintainer decision 2026-12-21: no file handling).

## Findings in the repo

- **Free key:** the PoC binds `W A S D N B Space` and arrows and Ctrl (drive), `T R F M P H V Tab`, `1-4` (spots), `F3` and `Ctrl+D` (debug). `grep` over all `js/*.js` and `index.html` finds nothing on `X`; the game uses `X` for its photo, so the key means the same in both. Hint bar is German only (`index.html:82-86`); the PoC has no i18n.
- **No pose from the URL today.** The query knows `?debug=1`, `?webgl=1`, `?patrol=1&cx&cz&r&warp` (`zuerich-patrol-route.js:29`), no pose. `window.__poc.setPose` (`main.js:340`) and the debug window's Street View button only go outward. The repro link needs a small parser: `?at=<x>,<z>,<th>&time=<id>&wet=1`.
- **Facts available:** LV95 and WGS84 from `debugPosition(origin, x, z)` (`../../../debug.js:22`), compass bearing from `bearingDeg` (`zuerich-map-math.js`), `look.time`, `look.wet`, `look.facade` (`main.js:194`), `car.cameraLabel`, tile id and build date from `data/meta.json` (`id`, `pipelineVersion`, `built`), the backend from `renderer.backend`.
- **Screenshots:** the renderer has no `preserveDrawingBuffer`, so the canvas is only readable in the task that drew it. The game solves it with a flag read right after `render()` (`game.js:8880`). The PoC does the same.
- **No PoC version:** the root `version.js` (`window.GAME_VERSION`) is the display mirror; the PoC loads it as a classic script.
- **Recorder:** videos come from the game's recorder (`record.js`, key left of `1`); the PoC does not load it. Out of scope here; a video is a follow-up through the same service (`<stem>.mp4`/`.webm` next to the pair).

## Game part

**Key `X` ("Anomalie melden").** On press, a flag is raised; the render loop reads it right after `renderPipeline.render()` and:

1. snapshots the canvas to a PNG (`canvas.toBlob` in the same task),
2. builds the JSON (stem `anomalie-zuerich-<YYYYMMDD-HHMMSS>`, local time),
3. POSTs both to the receiver (contract below), 5 s timeout,
4. toast through the existing `showSpotLabel`: `Anomalie gemeldet: <stem>` on success.

**Fallback.** If the service cannot be reached (network error, timeout, 5xx; typically outside the LAN) the key downloads `<stem>.png` and `<stem>.json` instead and the toast says `Meldedienst nicht erreichbar, als Download gespeichert: <stem>`. On 401 the page asks once with `prompt()` for the token, stores it in `localStorage` (`zuerich-report-token`) and retries once; a second 401 falls back to the download as well. A 409 (stem exists, double press in one second) counts as sent.

**Service URL.** `?reportservice=<url>` (https, or http on localhost) is stored in `localStorage` (`zuerich-report-service`); default `https://anomaly.home.freaxnx01.ch`. The token is never in the URL, the repo or the page source.

The PNG is the canvas only (no HUD). The key ignores Ctrl/Meta/Alt and key repeat, like the other look keys.

**JSON fields:**

```json
{
  "kind": "zuerich-anomaly", "schema": 1, "savedAt": "2026-12-21T19:30:05+01:00",
  "position": { "x": 120.4, "z": -88.1, "y": 401.2, "E": 2683495, "N": 1247463, "lat": 47.37, "lon": 8.54 },
  "heading": { "th": 1.57, "bearingDeg": 90 },
  "camera": { "label": "Verfolgung", "position": [0, 0, 0], "direction": [0, 0, -1] },
  "look": { "time": "golden", "wet": false, "facade": "derived" },
  "tile": { "id": "0690504ff306", "pipelineVersion": "1", "built": "2026-12-07T10:18:24+00:00" },
  "build": { "gameVersion": "0.2.0", "poc": "webgpu-zuerich", "backend": "webgpu", "userAgent": "..." },
  "repro": "https://github.freaxnx01.ch/game-rhyflitzer/poc/webgpu-zuerich/?at=120.4,-88.1,1.57&time=golden"
}
```

**Repro link.** `?at=<x>,<z>,<th>` (game frame, `th` in the game's convention), optional `time=<preset>` and `wet=1`. `poseFromSearch` is pure and validates (finite numbers, known time preset); at start, `main.js` applies it with `car.setPose` and the look, after `applyLook` exists. Unknown or broken values are ignored. `at` does not collide with the patrol's `cx/cz`.

## Receiver (`tools/anomaly-receiver/`, dev only)

Python 3.12 **standard library only** (`http.server.ThreadingHTTPServer`, `json`, `base64`): no dependency, no framework, image `python:3.12-alpine` (about 50 MB, a few MB of RAM idle). Not part of the shipped game; lives under `tools/`, next to `windows-runner`.

**Contract.**

- `POST /report`, `Content-Type: application/json`, body `{"stem": "anomalie-zuerich-20261221-193005", "png": "<base64>", "report": { ...JSON above... }}`. One request, so a set is stored whole or not at all.
- Checks, in this order: bearer token (when `ANOMALY_TOKEN` is set) 401; content type exactly `application/json` 415; body at most 8 MiB 413; stem matches `^anomalie-zuerich-\d{8}-\d{6}$`; PNG decodes, starts with the PNG magic bytes, at most 6 MiB, hand-written check of the report (`kind == "zuerich-anomaly"`, `schema == 1`, `position.x/z` finite numbers, `heading`, `camera`, `look`, `tile`, `build` objects, `repro` and `savedAt` strings, report at most 64 KiB) 400 with the reason; stem already stored 409.
- Success: writes `<stem>.png` and `<stem>.json` into `ANOMALY_STORAGE` (default `/data`) via temp file and rename, answers 201 `{"stem": ...}`, logs one line to stdout.
- `GET /health` answers 200 `{"ok": true}`. `OPTIONS` answers the preflight.
- **CORS:** `Access-Control-Allow-Origin` echoes the request origin only when it is `https://rhyflitzer.ch`, `https://github.freaxnx01.ch`, or `http://localhost:<port>` / `http://127.0.0.1:<port>`; `ANOMALY_ORIGINS` (comma list) adds more. Allowed headers `Authorization, Content-Type`. The preflight also sets `Access-Control-Allow-Private-Network: true`, because Chrome asks for it when a public HTTPS page calls a LAN address.
- Logs to stdout only (12-factor); no request bodies in the log.

**Deployment (in-session).** `tools/anomaly-receiver/compose.yaml`: one service, `read_only`, `cap_drop: [ALL]`, `mem_limit: 64m`, `restart: unless-stopped`, non-root user, port published on the LAN, bind mount of `~/anomaly-reports` as `/data`, token from an untracked `.env` (`.env.example` is committed). **Runtime on agent-dev:** Docker 29.3.1 with Compose v5.1.1, daemon active, the maintainer's user is in the `docker` group; no `podman`. The box has a 12 GB cap and little free RAM, hence the 64 MB limit.

**Route (in-session).** Traefik and Pi-hole DNS entry `anomaly.home.freaxnx01.ch` to the container's port, through the `homelab-service-routing` skill. Traefik terminates HTTPS (needed against mixed content).

## Tooling part (in-session)

**Extension of the `processing-test-feedback` skill** (no second skill): a section "Anomaly reports (game-rhyflitzer)" that:

1. lists the storage dir `~/anomaly-reports` (`find -maxdepth 1`), pairs `<stem>.png` + `<stem>.json`, plus a `<stem>.txt` note and any video (`mp4/webm/mkv`) whose name or mtime is within 5 minutes of the stem,
2. looks at every image/video first (the skill's attachment rules),
3. dedups against open issues labelled `game:zuerich` (title/body text and, for position, the `<!-- anomaly E=… N=… -->` marker earlier runs leave in the body: within 50 m counts as the same place),
4. shows the triage table and waits for approval (the skill's existing gate),
5. on approval uploads the evidence with `gh release upload evidence <files> --clobber`; the `evidence` pre-release is created on the first run if missing (`gh release create evidence --prerelease --latest=false`),
6. comments on the matching issue or creates a new one (`needs-enrichment`, `game:zuerich`, Conventional Commits title) with images inline (`![](https://github.com/<repo>/releases/download/evidence/<file>)`), videos as links, the JSON facts as a short table, the repro link and the `## Source` section,
7. moves the processed files to `~/anomaly-reports/done/` and records the entry in the worklog.

The skill reads the directory directly: the container writes it, the host user reads it. Nothing on the NAS is involved.

## Assumptions

- **A1** [high] The key is `X`. Rejected: `K`, `G`. `grep` finds no binding in `poc/webgpu-zuerich/js/*.js` or `index.html`; the game's photo key is `X`.
- **A2** [high] Repro link is a new `?at=` parser. Rejected: reusing `?cx&cz` (patrol centre, no heading) or `__poc.setPose` (not URL-reachable). Evidence: `zuerich-patrol-route.js:29-38`, `main.js:340`.
- **A3** [med] The PNG is the canvas only, no HUD. Rejected: DOM screenshot (needs a library, forbidden by the stack). The game's `photoDataUrl` is canvas-only too.
- **A4** [med] The PoC version in the JSON is `GAME_VERSION` from `../../version.js` plus the tile `id`/`built`; the PoC has no version of its own. Rejected: adding one (a second version source is forbidden).
- **A5** [med] Superseded: the receiver, not a NAS drop folder, collects the sets (maintainer, 2026-12-21). Storage is `~/anomaly-reports` on agent-dev, bind-mounted. Rejected: `/mnt/v/_ToNAS` (CIFS, no rename guarantees, slower), `~/nas-freax` (private documents).
- **A5a** [med] The receiver is Python stdlib only. Rejected: FastAPI/Flask (a dependency and image bloat for three routes); the repo's own `service/` is the production API and stays untouched.
- **A5b** [med] One JSON envelope with base64 PNG, not multipart. Rejected: multipart (stdlib `cgi` is gone in 3.13, hand parsing is error-prone); two requests (a set could be half stored). Cost: about 33 % larger body, irrelevant at a few hundred KB.
- **A5c** [med] Hostname `anomaly.home.freaxnx01.ch` and the host port are chosen at routing time by the skill; the name is a default the PoC can override. The host port is not yet picked (the box has many listeners); the compose file reads it from `.env` (`ANOMALY_PORT`, default 8788).
- **A5d** [low] The homelab certificate is trusted by the maintainer's browser, and Chrome allows a public HTTPS page to call a LAN address (Private Network Access: the preflight header is set, but a permission prompt may still appear once). Not tested; verified in-session at the end-to-end check.
- **A5e** [med] A token is optional on the service but recommended: the `.env` holds `ANOMALY_TOKEN`, generated in-session and shown to the maintainer once; the PoC asks once via `prompt()`. Rejected: token in the URL (ends up in history and referrers).
- **A6** [med] The fallback is two downloads from one key press; Chrome asks once to allow multiple downloads. Rejected: one ZIP (needs a library or hand-rolled zip).
- **A7** [med] The optional note prompt is out of scope; a `<stem>.txt` next to the files is picked up by the tooling instead.
- **A8** [med] The tooling extension lives in `~/.claude/skills/processing-test-feedback/SKILL.md`; the pipeline cannot edit it, so those steps are in-session. So are starting the container and the Traefik/DNS route: the pipeline has no access to agent-dev or the homelab.
- **A9** [med] If the PNG snapshot of the WebGPU canvas comes out blank, the fallback is to render once more inside the same task before `toBlob`. The page test checks that the PNG is not a single colour.

## Consequences

- Every key press stores a set on agent-dev; there is no throttling beyond the one-second stem, so a double press in a different second makes two sets.
- Any page on an allowed origin can POST when no token is set; with a token only a holder can. The service is LAN only and never exposed through Cloudflare.
- Outside the LAN the key falls back to downloads, so the report is never lost.
- Evidence on the public `evidence` pre-release is public; screenshots show only the game.
- `?at=` links are also useful for patrol and review shots.
- #2418 (metre grid) is in the pipeline and edits `poc/webgpu-zuerich/js/main.js`; #2419 must rebase after it.

## Out of scope

Free-text note prompt, video capture and video upload from the PoC, auto-processing on a timer, retention or cleanup of stored sets, Forgejo.
