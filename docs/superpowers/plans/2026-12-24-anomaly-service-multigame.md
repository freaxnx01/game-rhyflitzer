# Multi-game anomaly service (#2631) - implementation plan

Spec: `docs/superpowers/specs/2026-12-24-anomaly-service-multigame-design.md`. TDD: failing test first, then code, run
`python3 -m pytest tests/test_anomaly_receiver.py tests/test_patrol_shots_report.py -q` and
`node --test tests/anomalyreporter.test.mjs tests/poc-zuerich-patrol-report.test.mjs tests/poc-zuerich-anomaly.test.mjs`.

**Scope for the implementing agent: Part A only (Tasks 1-7).** Parts B and C below are not yours: skip them.

## Global constraints

- Python 3.12 stdlib only, no new dependency, no `package.json`, no bundler. Buildless ES modules.
- Existing receiver behaviour (limits, CORS, atomic writes, token check, the old `{stem,png,report}` envelope) keeps working; its tests stay green.
- Never regenerate or touch `data/world_hochrhein.json`. No Playwright run is needed; the runner is tested on its pure parts.

## Part A (pipeline)

### Task 1: Receiver - games config and fingerprint envelope
**Files:** `tools/anomaly-receiver/server.py`, `tests/test_anomaly_receiver.py`

- Test first: new envelope `{game,kind,id,value,text,pose,repro,version,run,source,png?}` with game `zuerich` gives 201 `{fingerprint:"zuerich:floating:42", new:true, status:"open"}`; unknown game 400; missing kind/id 400; non-finite `pose.x/z` 400; old `{stem,png,report}` still 201 and maps to `zuerich:manual:<stem>`.
- Add `games()` (reads the JSON file named by `ANOMALY_GAMES`, default `zuerich` + `hochrhein` for `freaxnx01/game-rhyflitzer` with labels `game:zuerich`/`game:hochrhein`), `fingerprint(game,kind,id)`, `validate_envelope`, and the per-game record store `<storage>/<game>/<game>--<sha1(fp)[:16]>.json` (+ `.png`) written through `write_atomic`.
- Known fingerprint: 200 `{new:false,status}`, bump `seen`, `last_seen`, `runs` (keep last 20), ignore a PNG unless none is stored.

### Task 2: Receiver - status machine, resolution, GET endpoints
**Files:** `tools/anomaly-receiver/server.py`, `tests/test_anomaly_receiver.py`

- Test first: `GET /reports?status=open&game=zuerich` lists records without PNG bytes; `GET /reports/<fp>` one record (404 unknown); `GET /reports/<fp>/png` returns the PNG bytes; `POST /reports/<fp>/resolution {cause,fix,link,status}` stores it with a timestamp and sets the status (one of open, in-progress, fixed, wontfix, duplicate; else 400); a report for a `fixed` fingerprint makes it `regressed`; `wontfix`/`duplicate` only count `seen`; token guards all but `/health` (401); percent-encoded fingerprints work; CORS preflight allows GET and POST.
- Implement in `AnomalyHandler` (`do_GET` routing on the path, `do_POST` for `/report` and `/reports/<fp>/resolution`), reuse `_json`, `check_token`, `origin_allowed`.

### Task 3: Receiver - docs and config examples
**Files:** `tools/anomaly-receiver/README.md`, `tools/anomaly-receiver/.env.example`, `tools/anomaly-receiver/games.example.json`, `tools/anomaly-receiver/compose.yaml`

- README: the new envelope, fingerprint, status machine, endpoints, `ANOMALY_GAMES`, storage layout, "adding another game = one config entry". `.env.example` gets `ANOMALY_GAMES=/config/games.json`; compose mounts the games file read-only. Do not start the container (Part B).

### Task 4: Shared reporter module
**Files:** `anomalyreporter.js`, `tests/anomalyreporter.test.mjs`

- Test first (`node --test`, injected `fetch` and `storage` fakes): envelope shape from a finding + pose; `png` only for a fingerprint not in storage, never twice in one run; the same fingerprint is sent once per run; the 41st new fingerprint is skipped and counted in `reporter.skipped`; a rejected fetch, a 5xx and a 401 resolve without throwing and leave the fingerprint unmarked as known; bearer header only with a token.
- `createReporter({game,service,token,version,run,fetch=globalThis.fetch,storage,maxNew=40})` with `report(finding,{pose,repro,source='patrol',snapshot})` returning `'sent'|'known'|'skipped'|'failed'`. Pure ES module, no DOM, no game-specific code.

### Task 5: Zürich patrol reports through the reporter
**Files:** `poc/webgpu-zuerich/js/zuerich-patrol.js`, `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/js/zuerich-anomaly.js`, `tests/poc-zuerich-patrol-report.test.mjs`

- Test first: a pure helper in `zuerich-anomaly.js` builds the reporter's `pose` and `repro` (via `reproLink`) from a finding's `view`; add cases to the existing test files.
- `zuerich-patrol.js`: accept `onFinding(finding, view)`, call it where `findings.add(...)` returns true (line ~150). `main.js`: create the reporter (`game: 'zuerich'`, service from `reportService()`, token from `storedValue(TOKEN_STORAGE_KEY)`, `version: window.GAME_VERSION`, run id = start time), queue the finding and snapshot the canvas on the next rendered frame (same pending-flag pattern as `anomalyPending`). Reporting is off unless the service URL is explicitly set (stored or `?reportservice=`), so a normal visitor never posts. The localStorage list and "Funde kopieren" stay.

### Task 6: Unattended patrol runner
**Files:** `poc/webgpu-zuerich/tools/patrol_shots.py`, `tests/test_patrol_shots_report.py`

- Test first (pure functions, no browser): `envelope_from_finding(game, finding, run, version)` shape; `fingerprint(...)` equals the service's; `diff_known(findings, listed)` splits new vs known; `summary_line(...)` has counts per kind, new/known, `reached_m` of `route_m`, and says "incomplete" for a loop cut by the budget.
- Extend `patrol_shots.py` (no second script): `--report-service URL` appends `reportservice=<url>` (and the token from env `ANOMALY_TOKEN` is passed to the page only via localStorage init script, never the URL); `--loops N` repeats the patrol with a fresh page; fallback after each loop: read `window.__poc.patrol.findings`, GET `/reports?game=zuerich`, POST the missing ones itself without PNG (`urllib`, bearer from `ANOMALY_TOKEN`). Loop end is `running == false` (arrival), budget is wall time (dt clamp makes the route slower than wall time); keep `PW_CDP_ENDPOINT` required, never SwiftShader. Foreground, exits 0 with the summary, non-zero on `Refused`.

### Task 7: PoC README
**Files:** `poc/webgpu-zuerich/README.md`

- Document `?patrol=1&reportservice=...` auto-reporting, the reporter, and the runner flags (`--report-service`, `--loops`, `--budget`) with an example for the GPU browser.

## Part B (in session, NOT for the pipeline agent - skip)

Container on agent-dev (MemoryMax 2G), token in `.env`, `games.json` mounted; Traefik route and DNS `anomaly.home.freaxnx01.ch` (`homelab-service-routing`); pre-release `evidence`; extend `processing-test-feedback` (open and regressed reports, dedup, issues per games config, `ai-implement`, resolution after merge, patrol-check proposal); end-to-end check from the browser PC and from the GPU browser (Private Network Access, certificate, `ANOMALY_ORIGINS`).

## Part C (after the school visit, follow-up issue - skip)

Hochrhein key X, Hochrhein patrol reporting, `roadGap` check, #2620 as test case, runner support for Hochrhein.
