# Zürich anomaly report key — Implementation Plan (#2419)

**Goal:** Key `X` in `poc/webgpu-zuerich/` POSTs a canvas PNG and a JSON fact sheet to a small receiver (download fallback); `?at=` restores the pose; the receiver lives in `tools/anomaly-receiver/`.

**Architecture:** A pure module builds stem, report, link, service URL and parses `?at=`; a DOM module POSTs or downloads; `main.js` raises a flag on `X`, read right after `renderPipeline.render()` (the canvas is only readable in that task, `game.js:8880`). The receiver is Python stdlib only. **#2418 edits `poc/webgpu-zuerich/js/main.js` too: rebase on `main` after it merges before Tasks 2 and 3.**

**Spec:** [`docs/superpowers/specs/2026-12-21-zuerich-anomaly-report-design.md`](../specs/2026-12-21-zuerich-anomaly-report-design.md)

## Part A — pipeline tasks

### Task 1: Pure anomaly module with node tests

**Files:** `poc/webgpu-zuerich/js/zuerich-anomaly.js`, `tests/poc-zuerich-anomaly.test.mjs`

- [ ] **Step 1: Write the failing tests** (`node:test`, `assert/strict`):
  - `reportStem_localDate_isSortableStamp`: `reportStem(new Date(2026, 11, 21, 19, 30, 5))` is `anomalie-zuerich-20261221-193005`.
  - `poseFromSearch_validAt_returnsPoseAndLook`: `?at=120.4,-88.1,1.57&time=midday&wet=1` gives `{ x: 120.4, z: -88.1, th: 1.57, time: 'midday', wet: true }`.
  - `poseFromSearch_brokenAt_isNull`: `?at=1,2`, `?at=a,b,c`, `?at=1,2,Infinity`, no `at` give `null`; `time=nope` gives `time: null`, pose kept.
  - `reproLink_roundTrips` through `poseFromSearch` (x, z 1 decimal, th 2).
  - `buildReport_fillsFacts`: origin `{E:2683375, N:1247375}`, pose `{x:10, z:-5, y:400, th:0}`: `position.E === 2683385`, `N === 1247380`, `heading.bearingDeg === 90`, `schema === 1`, `kind === 'zuerich-anomaly'`, `repro` contains `at=10,-5,0`.
  - `serviceUrl_queryStoredDefault`: query wins over stored over the default `https://anomaly.home.freaxnx01.ch`; `javascript:`, `http://evil.example`, garbage ignored; `http://localhost:8788` accepted.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-anomaly.test.mjs`, expect FAIL.
- [ ] **Step 3: Implement** `zuerich-anomaly.js`. Imports: `debugPosition` from `../../../debug.js`, `bearingDeg` from `./zuerich-map-math.js`, `TIME_ORDER` from `./poc-look.js`. Exports `reportStem(d)`, `reproLink(base, {x,z,th}, look)` (`?at=x,z,th&time=..[&wet=1]`, 1/1/2 decimals), `serviceUrl(search, stored, fallback)`, `buildReport({ date, origin, pose, camera, look, tile, build, base })` (the spec's JSON; `position` from `debugPosition(origin, x, z)` plus `y`; `heading.bearingDeg = Math.round(bearingDeg(th))`; no `origin` gives `null` E/N/lat/lon). `poseFromSearch(search)` splits `at` into exactly three parts, treats empty parts as NaN, returns `null` unless all are finite, keeps `time` only when it is in `TIME_ORDER`, and `wet` is `wet=1`.


- [ ] **Step 4: Run** the file, then `node --test tests/poc-zuerich-*.test.mjs`, expect PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich anomaly report builds facts and repro link (#2419)`.

### Task 2: Restore the pose from the URL

**Files:** `poc/webgpu-zuerich/js/main.js`, `tests/test_poc_webgpu_zuerich.py`

- [ ] **Step 1: Write the failing page test** `test_at_link_restores_pose_and_look`: open `poc_url + "?webgl=1&at=100,200,1.5&time=midnight&wet=1"`, wait for `READY`, read `window.__poc.state()`: `position.x` within 2 m of 100, `position.z` within 2 m of 200, `time == "midnight"`, `wet is True`.
- [ ] **Step 2: Run** `pytest tests/test_poc_webgpu_zuerich.py -k at_link`, expect FAIL.
- [ ] **Step 3: Implement** in `main.js`, after `car` exists and `applyLook` is defined (near `main.js:206`): `const linked = poseFromSearch(location.search); if (linked) { car.setPose(linked); if (linked.time) look.time = linked.time; look.wet = linked.wet; applyLook(); }`.
- [ ] **Step 4: Run** the test and `-k "look_keys or spot_keys"`, expect PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich restores the pose from ?at= (#2419)`.

### Task 3: Key X reports to the service, download as fallback

**Files:** `poc/webgpu-zuerich/js/zuerich-anomaly-save.js`, `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/index.html`, `poc/webgpu-zuerich/README.md`, `tests/test_poc_webgpu_zuerich.py`

- [ ] **Step 1: Write the failing page tests** (the service is mocked with `page.route`, nothing real is called):
  - `test_anomaly_key_posts_to_service`: route `**/report` to 201 and capture; press `KeyX`; POST `application/json`, `stem` matches `anomalie-zuerich-\d{8}-\d{6}`, `png` is a PNG over 2 KB with more than one colour (PIL `getcolors(maxcolors=2)` is `None`), `report.kind == "zuerich-anomaly"`, `repro` contains `?at=`, `build.backend` in `("webgpu", "webgl2")`; `#spot-label` contains `Anomalie gemeldet`; no download. Point `localStorage['zuerich-report-service']` at the mocked origin.
  - `test_anomaly_key_unreachable_falls_back_to_download`: route aborted; two downloads `<stem>.png` and `.json`, label contains `nicht erreichbar`.
  - `test_anomaly_key_401_asks_token_once`: 401 first, answer the `prompt` with `secret`, retry carries `Authorization: Bearer secret` and gets 201; token kept in `localStorage['zuerich-report-token']`.
- [ ] **Step 2: Run** `-k anomaly_key`, expect FAIL.
- [ ] **Step 3: Implement** `zuerich-anomaly-save.js` exporting `async sendAnomaly(canvas, stem, report, { url, token, ask })` returning `'sent'` or `'downloaded'`: `canvas.toBlob` started synchronously in the render task, base64 PNG, `fetch(url + '/report', { method: 'POST', ... JSON { stem, png, report }, Bearer header when a token exists, signal: AbortSignal.timeout(5000) })`. 201 and 409 give `'sent'`; 401 calls `ask()` once and retries once; network error, timeout, 5xx and a second 401 download `<stem>.png` and `<stem>.json` (anchor, object URL revoked after 10 s) and give `'downloaded'`. `main.js`: import the modules; `let anomalyPending = false;`; in the look-key handler add `else if (event.code === 'KeyX') { anomalyPending = true; return; }`; `fileAnomaly()` builds the report (pose from `car.root.position` and `car.heading`; `camera { label: car.cameraLabel, position, direction }`; `tile` from `meta.id/pipelineVersion/built`; `build { gameVersion: window.GAME_VERSION ?? null, poc: 'webgpu-zuerich', backend: renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl2', userAgent }`; `base = location.origin + location.pathname`), starts `sendAnomaly` with the URL from `serviceUrl(location.search, localStorage ...)` (remember a `?reportservice` value in `localStorage`), and toasts through `showSpotLabel`: `Anomalie gemeldet: <stem>` or `Meldedienst nicht erreichbar, als Download gespeichert: <stem>`. Right after `renderPipeline.render();` in the loop: `if (anomalyPending) { anomalyPending = false; fileAnomaly(); }`. `index.html`: `<script src="../../version.js"></script>` before the module script and the hint `<kbd>X</kbd> Anomalie melden` after the `H` hint. `README.md`: key, service URL and token, fallback files, `?at=` link.
- [ ] **Step 4: Run** `-k anomaly`, expect PASS. Single-colour PNG (blank canvas): render once more right before `sendAnomaly`. Then `-k "look_keys or hud_key or debug_key"`. Page tests use the GPU browser via `PW_CDP_ENDPOINT` when set, SwiftShader only as fallback.
- [ ] **Step 5: Commit** `feat(poc): Zürich key X reports an anomaly to the service (#2419)`.

### Task 4: Receiver service (code only, not started)

**Files:** `tools/anomaly-receiver/server.py`, `tools/anomaly-receiver/Dockerfile`, `tools/anomaly-receiver/compose.yaml`, `tools/anomaly-receiver/.env.example`, `tools/anomaly-receiver/README.md`, `.gitignore`, `tests/test_anomaly_receiver.py`

- [ ] **Step 1: Write the failing tests** `tests/test_anomaly_receiver.py` (pytest, importing `server` from `tools/anomaly-receiver` via `sys.path`; pure functions, no sockets except two requests against `ThreadingHTTPServer` on port 0 with a `tmp_path` storage): `validate_stem` (rejects `../x`, empty, wrong prefix); `validate_png` (non-base64, wrong magic, over 6 MiB); `validate_report` (rejects wrong `kind`/`schema`, NaN `position.x`, missing `repro`, over 64 KiB); `origin_allowed` (accepts `https://rhyflitzer.ch`, `http://localhost:8000`; rejects `https://evil.example`, `http://localhost.evil.example`); `check_token` (open when unset); over HTTP: 201 stores both files, repeat 409, wrong content type 415, bad token 401, oversized 413, `OPTIONS` sets CORS and `Access-Control-Allow-Private-Network` only for an allowed origin, `GET /health` 200.
- [ ] **Step 2: Run** `pytest tests/test_anomaly_receiver.py`, expect FAIL.
- [ ] **Step 3: Implement** `server.py` per the spec contract: stdlib only; config from `ANOMALY_STORAGE` (default `/data`), `ANOMALY_TOKEN`, `ANOMALY_ORIGINS`, `ANOMALY_PORT`; read the body by `Content-Length` with the 8 MiB cap before parsing; write via temp file and `os.replace`; log one line per request to stdout without bodies. `Dockerfile`: `python:3.12-alpine`, non-root 1000. `compose.yaml`: `read_only`, `cap_drop: [ALL]`, `mem_limit: 64m`, `restart: unless-stopped`, `${ANOMALY_PORT:-8788}:8788`, volume `${HOME}/anomaly-reports:/data`, `env_file: .env`. `.env.example` with empty `ANOMALY_TOKEN=`; `.gitignore` gets `tools/anomaly-receiver/.env`. `README.md`: contract, run, dev-only.
- [ ] **Step 4: Run** `pytest tests/test_anomaly_receiver.py`, expect PASS. Do not run `docker`; deployment is Part B.
- [ ] **Step 5: Commit** `feat(tools): anomaly receiver service for the Zürich report key (#2419)`.

## Part B — in-session (NOT for the pipeline)

Not `### Task` headings; the implementing agent skips Part B.

- **B1** Extend `~/.claude/skills/processing-test-feedback/SKILL.md` with "Anomaly reports (game-rhyflitzer)" per the spec, reading `~/anomaly-reports`; keep its approval gate, update description and self-improvement line.
- **B2** After Task 4 merged: `mkdir -p ~/anomaly-reports/done`, `.env` with a generated `ANOMALY_TOKEN` (shown once), `docker compose up -d --build` in `tools/anomaly-receiver` (Docker/Compose on agent-dev); `docker stats` stays near 64 MB.
- **B3** Route `anomaly.home.freaxnx01.ch` (Traefik, Pi-hole DNS) with the `homelab-service-routing` skill; `curl` its `/health`.
- **B4** First processing run creates the pre-release: `gh release view evidence || gh release create evidence --prerelease --latest=false --title "Evidence" --notes "Screenshots and videos attached to issues"` (`direnv exec`).
- **B5** End-to-end after Part A merged: `X` on `rhyflitzer.ch`, set lands in `~/anomaly-reports`, skill makes issue or comment with inline image and working repro link; watch for the Chrome local-network prompt (A5d).
