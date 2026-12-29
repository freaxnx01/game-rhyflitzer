# Agent notes

Project-specific context that does not belong in the regenerated `CLAUDE.md`.

## Multiplayer uses an own signaling relay (exception to the stack rule)

The browser-game stack overlay says "no signaling server". **This repo is the
exception**: multiplayer room codes (`RHY-4827`) go through our own small WebSocket
relay on VPS-DE, see [`docs/adr/0001-own-signaling-relay.md`](docs/adr/0001-own-signaling-relay.md)
and the wire contract [`docs/relay-protocol.md`](docs/relay-protocol.md) (#1198).

- Do not remove the relay or `relayclient.js` to "fix" the stack rule.
- Do not replace it with PeerJS, Firebase or any third-party signaling.
- Keep the manual code exchange ("Ohne Server verbinden") visible and working.
- Treat everything the relay delivers as untrusted: it goes through `decodeCode`.
- The relay's code lives in its own repo, not here.

## Game code lives in game.js (#631)

`index.html` is markup, the importmap and one `<script type="module" src="./game.js">`. The game code that used to
be the inline module is in `game.js`, byte for byte (phase 1 of #631). Edit game code there, not in `index.html`.

- A vehicle PR sets `since: 'YYYY-MM-DD'` (its merge date) next to `type:` in its own module; a new start mode adds its date to `NEW_MODES` in `newlabel.js`; the NEW label shows for 30 days (#2051).

- An `index.html:N` reference in a comment, spec or plan written before the split, with `N` > K, means
  `game.js:(N - K)`, K = 1102 (index.html as of de447cdd). Old references are not rewritten.
- `git blame -C game.js` follows the lines back into `index.html`.
- Tests that grep the game's text read `tests/source.mjs` (`PAGE_SOURCE`) or both files, never `index.html` alone.

## Sayings (#2139)

The DE/EN list of sayings shown as a toast on take-off/departure (and the Rhine water homage) lives in `sayings.js`
(`SAYINGS`, pure, no DOM) — adding a saying is one line. `SAYING_RULES` sets each occasion's cooldown (`coolS`) and
whether it is suppressed in multiplayer/the video studio (`solo`). `game.js`'s `say(occasion)` picks one with
`pickSaying`, enforces the cooldown with `sayingDue`, and shows it with the existing `toast()`. A new occasion needs
an entry in both `SAYINGS` and `SAYING_RULES`, plus a `say('<occasion>')` call at its trigger — fall back to the old
toast with `say(x) || toast(tr(oldKey))` where one existed before.

## GPU browser (#304)

An always-on Chromium on a real GPU (AMD Vega 11, an LXC on cirrus-pve) that the Python tests and every
script in `scripts/` that needs Chromium connect to over CDP. Software rendering (SwiftShader) is about
10× slower (`test_hideout.py -k "lift or room"`: 949 s vs 88 s).

- Required for browser tests and scripts: `PW_CDP_ENDPOINT=http://<gpu-browser>:9223` (direnv on the local machines). The address and the runbook
  are in the homelab vault (`Services/gpu-browser`); the relay only accepts agent-dev. Test servers then listen on
  the LAN, never on 127.0.0.1 (#879).
- Health check: `python3 scripts/gpu_browser_check.py` (exit 0 gpu, 1 software, 2 unreachable, 3 off; `--json` for
  scripts). Run it before a long visual run; `software` means the host lost its GPU and the run is slow again even
  though everything connects.
- Unset or unreachable: browser tests fail and scripts exit with an error, nothing starts a local browser (see "No SwiftShader").
- `PW_CDP_RESTART` (#746): a shell command the hook runs to restart a hung browser before connecting again; CI sets
  it, the homelab browser's systemd restarts itself.
- Run heavy local browser runs under a memory cap (`systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 …`,
  as `.claude/commands/patrol.md` does), so a runaway render cannot take the machine down.
- Not measured yet (maintainer, homelab only): the full suite on the GPU browser.
- **One client per GPU browser (#2458).** A full-world page takes about 2 GB and Chrome is capped at 4608 MB, so two of them
  get it OOM-killed. `tests/gpu_browser.py` leases the browser per process (a file lock in `~/.cache/rhyflitzer/gpu-leases`,
  freed when the browser closes or the process dies). When it is busy, the next client takes a free `PW_CDP_FALLBACKS`
  browser, or waits up to 9 minutes and then fails with `GpuBrowserBusy`, which names the holder. That is a queue, not a
  defect: wait for that run or stop it, never connect past it. CI is not leased (each job has its own Chromium).
- **Throwaway harnesses (scouts, probes) use the same helper**, never a raw `connect_over_cdp`, and open one full-world page at a time:
  `endpoint = gpu_browser.require_endpoint(os.environ)`, then `browser = gpu_browser.connect(p.chromium, endpoint, os.environ)`,
  and `browser.close()` as soon as the page work is done. With the async API:
  `with gpu_browser.leased_endpoint(os.environ) as endpoint:` around the whole run.
- A run that must stay on the primary's hardware (`tests/test_r1_look.py`, the fps checks) sets `PW_CDP_FALLBACKS=` (empty):
  it then waits for the primary instead of moving to another GPU.

## World access goes through WV (#1802)

Every world query a game system makes goes through the injected `WorldView`, the `const WV` created once near the top
of `game.js`: `WV.heightAt`, `WV.groundAt`, `WV.waterLevelAt`, `WV.bridgeAt`, `WV.levels`, `WV.grid`,
`WV.roadSegmentsNear`, `WV.collidersNear` and the rest of `WORLD_VIEW_MEMBERS` in `worldview.js`. Only the code between
`// #1802 world build: begin` and `// #1802 world build: end` — the code that builds the Hochrhein — may name the
world's own internals (`terrainH`, `groundH`, `onBridge`, `LEVELS`, `TGRID`, `ROAD_GRID`, `OBB_GRID` …); a root module
that needs a query takes it as a dependency and gets a `WV` member passed in. `tests/worldaccess.test.mjs` guards this
line by line (comments are blanked out first, so prose may still name a query), and `tests/test_world_fingerprint.py`
is the identity gate: its baselines are **never** re-recorded to make a refactor green — a diff there is a bug in the
refactor.

### Who owns what (`hochrhein-*.js`)

| Module | Owns |
|---|---|
| `worldview.js` | the contract: `WORLD_VIEW_MEMBERS`, `missingMembers`, `assertWorldView` |
| `hochrhein-load.js` | the load chain: region, world file (OSM / generated / hand-traced fallback), measured terrain, layout |
| `hochrhein-world.js` | `createHochrheinWorld(data, hooks)` — the **only** place the six parts below are wired to each other |
| `hochrhein-terrain.js` | height model, 16 m mesh, cut/fit patch registries |
| `hochrhein-surfaces.js` | road/stream/disc ribbon registries and their heights, roundabouts |
| `hochrhein-water.js` | distance field and water polygons, `riverDist`, `openWaterAt` |
| `hochrhein-bridges.js` | hand + OSM deck and rail registry, the pontoon/future decks, `onBridge` |
| `hochrhein-ground.js` | `groundH` and its relatives, the levels (#277), cave and heli ground |
| `hochrhein-roads.js` | road segment grid, surface collider grid, `nearestRoadPoint` |
| `hochrhein-view.js` | `hochrheinView(q)` — maps those query names to the `WorldView` names |

The world is created **once per page load** (`const HW = createHochrheinWorld(…); const WV = HW.view;`), never
reassigned, directly after the loaded data and above every query. `tests/worldaccess.test.mjs` checks that order; a
query above the creation is a TDZ error that stops the page at the loading screen. The `HT`/`HS`/`HWA`/`HB`/`HR`/`HG`
aliases right below it are for the world build region only — new code asks `WV`.

### Game state the world reads: hooks, not imports

`createHochrheinWorld`'s second argument. Each is a **getter called at query time**, so the world can be created
before `ERA`/`FUTURE`/`HIDE` exist — snapshotting a value instead would keep 1952 bridges in 2026.

| hook | game.js | read by |
|---|---|---|
| `eraOn` | `ERA.on` | `onBridge`, `surfH`, `discSurfH` |
| `futureOn`, `futureDecks` | `FUTURE.on`, `FUTURE.decks` | `onBridge` |
| `pontoonDecks` | `PONTOON.decks` | `onBridge` |
| `hideout` | `HIDE` | `roofedAt`, `lidH`, `ceilingH`, `underHill`, `surfaceGroundH` |
| `ramp` | `RAMP` | `surfaceGroundH` |
| `handRiver`, `handBridges` | `RIVER`, `BRIDGES` | the water and the decks where there is no layout |
| `scale` | `S` | the hand-traced plan's m/px, for the made-up hills |

## No SwiftShader (2026-12-20)

Browser tests run only on a GPU browser. Without one, `tests/conftest.py` blocks every local `chromium.launch()` with
`SoftwareGlBlocked`: a local Chromium would render WebGL in SwiftShader, about 10x slower and not what players see.
There is **no opt-out**: no environment variable lets a software renderer start, locally or in CI. For fork PRs (no GPU runner)
`tests.yml` skips the browser job instead of running it in SwiftShader.
CI's GPU shards also check the renderer at start (`scripts/gpu_browser_check.py`) and fail on software rendering.

Scripts follow the same rule (#2381): call `gpu_browser.require_endpoint(os.environ)` first, serve with
`shots.serve(endpoint)`, then `gpu_browser.connect(p.chromium, endpoint, os.environ)`.
`tests/test_scripts_gpu_browser.py` fails when a file in `scripts/` launches Chromium itself.

**Pipeline agents (ai-implement, self-fix) run on GitHub-hosted runners without a GPU browser.** There:

- Write the browser tests the plan asks for, but do **not** run Playwright tests (`tests/test_*.py` that open a page). They
  fail with `SoftwareGlBlocked` by design, and there is no variable to get around it.
- An agent's own ad-hoc Playwright or probe scripts count too (a `sync_playwright()` snippet, a screenshot helper, a one-off
  check): never launch a local Chromium in the pipeline, for tests or for anything else.
- Run the node tests (`node --test tests/*.test.mjs`) and the pure-Python tests that open no browser.
- Push and open the draft PR: the PR's `Tests` workflow runs the browser tests on the GPU runners. That run is the RED/GREEN
  evidence for browser tests; say so in the PR body. A red shard there is fixed in the PR (self-fix).


Browser tests (`tests.yml`, job `browser`) run on self-hosted GPU runners only. PRs from forks have no GPU runner, so their browser job is skipped (never run in SwiftShader).

- **GPU pool**, label `self-hosted, gpu-browser`. Same-repo `pull_request` jobs, `workflow_dispatch` and the nightly (`schedule`) ask for no OS, so they use Linux and Windows and get the faster Windows shards (PRs since 2026-12-19; before that PRs asked for `Linux` too). Fork PRs never reach the GPU pool. Linux members (`X64, Linux`): gpu-cirrus, gpu-odroid, gpu-futro. gpu-futro is the slowest: a PR shard there can hit the 45 min job limit and ends `cancelled`, which is a runner limit, not a test failure.
- **Windows members** (labels `self-hosted, X64, Windows, gpu-windows, gpu-browser`): gpu-desktop-1..4, four instances on one desktop (AMD Radeon RX 7700 XT, ANGLE D3D11), each with its own Chromium over CDP (ports 9223..9226, `tools/windows-runner/`). They are faster than gpu-cirrus but share one GPU. They are persistent (nothing is cleaned between jobs) and sit on a personal PC in the LAN, so only same-repo runs reach them (nightly and manual since 2026-12-10, same-repo PRs since 2026-12-19), never a fork PR. They were pulled out of the pool on 2026-12-09 (PR#1618) while their bash step failed; #1598 fixed that and a smoke run on 2026-12-10 passed on all three. A run on 2026-12-08 (run 48160441836) had 22 tests red only on Windows, listed in #1566.
- **A browser test that times out at page load:** look for "INFRA: request failed" in its captured stderr. One lost module request means the page never starts, and the test waits out its whole timeout (#2388). The request list in the same output shows it too: it ends about a second after the first request, without world data or models.
- **Local GPU browsers (`tests/gpu_browser.py`):** a local session sets `PW_CDP_ENDPOINT` (direnv). `PW_CDP_FALLBACKS` is an optional comma-separated list of further CDP endpoints (a second GPU browser). The hook tries `PW_CDP_ENDPOINT` first (restart/wait as before), then each fallback once; the first that answers is used and stays first for the session. A browser that is only busy is skipped for that one launch (#2458). When nothing answers, or the variable is unset, browser tests fail (`NoGpuBrowser` / `SoftwareGlBlocked`); they never fall back to a local SwiftShader launch (see "No SwiftShader"). Keep the endpoints out of the repo.
- A test red only on one runner or OS is a runner/GPU finding for #1566, not a game bug. Compare with a Linux run before fixing game code.
- The Pipeline's App token cannot push `.github/workflows/` changes; such edits go through a PR from a person.
- Time zone: Git Bash `date` on the Windows runners reports WEST, not Europe/Zurich. The browser tests set `timezone_id` themselves or use UTC, so none depends on it; the `plan` job runs on hosted Linux. The browsers differ too: the Windows Chromium reports `Europe/Zurich`, the Linux one `UTC` (measured 2026-12-10).
- **Reproduce on one pool:** `gh workflow run tests.yml --ref <branch> -f pool=windows -f tests="tests/test_x.py::test_y tests/test_z.py"` runs exactly those tests (`pool`: `any`, `linux`, `windows`). A failing shard uploads `failed-<shard>` with `pytest.log` (the captured output) and the tests' `tmp_path` files. Dispatches on different pools do not cancel each other; two on the same branch and pool do.
- Before calling a failure Windows-only, run it on `pool=linux` with the same commit: on 2026-12-10 all 8 tests that were red on Windows in two full runs were red on Linux too (their shards had simply landed on Windows both times).
- When the pool changes, update the `GPU_RUNNERS` / `MAX_SHARDS_GPU` reasoning in `tests.yml` (#1236) and this section.

## Hardware-bound Zürich PoC checks are local only (#1551)

The Zürich PoC's fps checks (`test_fps_limmatquai_holds`, `test_fallback_buildings_distance_1km_keeps_fps`) and every WebGPU-backend test in `tests/test_poc_webgpu_zuerich*.py` depend on the GPU browser's hardware (a real WebGPU adapter, the Vega 11 the fps baseline was measured on), not on the code. They run only with **`PW_GPU_LOCAL_CHECKS=1`**, which is exported by the local direnv (`public/.envrc`) and not set on the CI runners, so the CI GPU pool skips them with a reason naming the variable. Run them by hand on the GPU browser before a change to the Zürich renderer or streamer lands.

The R1 look gate `tests/test_r1_look.py` (#1803) is hardware-bound the same way: its baselines `tests/r1_look/*.png` are the local GPU browser's frames, so it runs only with `PW_GPU_LOCAL_CHECKS=1` and the CI pool skips it. Run it by hand on the GPU browser for every Rhyflitzer 2 phase 1/2 PR; if `PW_CDP_FALLBACKS` switched to another GPU browser, a red result is a GPU difference first.

`test_teleport_zoo_then_altstetten` is `xfail(strict=False)` until #1748 (GC pauses after a teleport): XFAIL or XPASS are both fine, its assertions are unchanged.

## Anomaly reports from Hochrhein (#2633)

The patrol (`?patrol=1`) and the maintainer's <kbd>X</kbd> report world defects to the anomaly service
(`https://anomaly.home.freaxnx01.ch`), through the shared `anomalyreporter.js` (#2631) with the game name
`hochrhein`. **Off unless a service is configured**: `?reportservice=<url>` or `localStorage['anomaly-service']`,
both only on the receiver's host (`anomalypose.js` `serviceUrl`, http allowed on localhost for a dev receiver).
Without one the page sends nothing, and <kbd>X</kbd> keeps saving just the photo.

- The F3 panel's **Meldedienst** block (`#debugreport`) sets both keys without a console and rebuilds the reporter at once; its status line is `anomalypose.js` `serviceState` (`/health`, then `GET /reports/check%3Atoken%3A0` with the bearer token).
- The token sits in `localStorage['anomaly-token']` (the Zürich PoC uses `zuerich-report-token`; each game its own
  key) and never travels in a URL. A dead service or a 401 answers 'failed' and never stops the patrol.
- <kbd>X</kbd> does both: the photo downloads **and** the same frame is posted as a `manual` report
  (`anomalie-hochrhein-<YYYYMMDD-HHMMSS>`) — also from the pause menu. The Testhub's captures are not reported.
- `?at=x,z,th` starts the first free drive at that pose and makes it the reset spot; with `?patrol=1` and no
  `pcx`/`pcz` the patrol starts there. A malformed value is ignored. The repro link (`anomalypose.js` `atLink`)
  carries `&debug=1`.
- The patrol's `roadGap` check (a floating carriageway, measured with the debug ground grid's own
  `edgeGaps`/`GAP_OK`/`GAP_WARN`) is a **warning** up to 0.3 m and an **error** beyond. Only errors are posted;
  warnings stay in the panel, the stored list and the copied report.
- The unattended run (GPU browser, real time — no warp):

  ```bash
  python3 poc/webgpu-zuerich/tools/patrol_shots.py --game hochrhein --cx 1722 --cz -442 --r 200 --out <dir> --report-service https://anomaly.home.freaxnx01.ch
  ```

  The Zürich default of that script is unchanged (`--game` defaults to `zuerich`); its fallback reads
  `window.__mm.patrol.reportable`, so it never posts a `roadGap` warning either.

- **Nightly (#2645):** `.github/workflows/patrol.yml` runs this command every night with `--game hochrhein` (centre Sisseln,
  r 200, real time) next to the Zürich PoC patrol, on the Windows GPU runners; findings land in the service
  (`GET /reports?game=hochrhein`), the run's job summary and its `patrol-hochrhein` artifact (7 days) show the counts.
  See `docs/ci/nightly-timer.md` for the timer line, the pool and the network requirement.
