# Windows GPU Runners Lose a Module Request, the Page Never Starts: Design (#2388)

## Intent

Browser tests time out after 120-240 s on the Windows GPU runners and pass elsewhere in seconds. Make the game boot
reliably there, and make the next lost request name itself in the log.

## What the CI logs show (measured 2026-12-23)

All `Tests` runs from 2026-12-20 on: 331 jobs on the GPU runners, 107 failed logs read. The test server logs every
request to stderr, so each failed test shows what its page asked for.

- **The hung page is a dead page.** In 19 timed-out tests (15 jobs, Windows only) the requests stop shortly after
  `goto` (mostly within 1 s, at most 13 s), and no world data or model is ever asked for. Comparing the requests with
  the import graph of the tested commit: in most of them **one arbitrary module** never reached the server (`tyres.js`,
  `lights.js`, `shadow.js`, `pony.js`, `mixer.js`, `gltfvehicle.js`, ...), plus its late neighbours (the `hochrhein-*` files).
  A browser does not retry a failed module, so `game.js` never runs and the test waits out its timeout.
- **It is not desktop-3.** Dead pages occurred on all four instances. Since the backlog fix, desktop-3 is 16 green / 9 red, the best of the four.
- **Not GPU starvation, as far as the data shows.** Many timeouts happened with no other desktop job running (13 of
  the 42 jobs without overlap before 2026-12-22 10:07 UTC), and more overlap did not mean more of them.
- **Not a stale Chromium.** `gpu-chrome.ps1` starts a fresh process and profile for every job.
- **#2406 changed the error, not the outcome.** Commits without the deeper listen backlog: 9 dead pages in 8 jobs, and
  the console errors other tests saw are only `ERR_CONNECTION_REFUSED`. Commits with it: 10 dead pages in 7 jobs, and
  only `ERR_NO_BUFFER_SPACE` (#2466).

**Cause (inferred):** the test server speaks HTTP/1.0, so every file is a new TCP connection, about 240 per page load.
Windows runs out of socket buffers or ports and one connect fails. No log ties a dead page to its network error yet,
because the tests do not print failed requests. Design part 2 closes that gap.

## Approaches

1. **HTTP/1.1 keep-alive in the test server** (chosen, already suggested in #2466): the browser reuses a handful of
   connections. Removes the churn itself.
2. Retry the page load, or longer timeouts: hides the signal, and a dead page never recovers.
3. Fewer runner instances or registry changes on the desktop (port range, TIME_WAIT): host state outside the repo,
   and the failures also happen with one job running.

## Design

1. `tests/fixture_server.py` gets `KeepAliveHandler(SimpleHTTPRequestHandler)` with `protocol_version = "HTTP/1.1"` and
   `disable_nagle_algorithm = True`. Without the second flag each small answer waits for a delayed ACK (measured on
   loopback, 50 requests: 1.33 s with Nagle, 0.02 s without, 0.12 s for HTTP/1.0). `conftest.py` uses it for `server` and as
   the base of `_CorsHandler`. It belongs on the handler, not on `FixtureHTTPServer`: `test_gpu_browser.py` has a handler
   that sends no `Content-Length` and would hang under HTTP/1.1.
2. `tests/failed_requests.py`, built like `context_loss.py`: every new browser context prints
   `INFRA: request failed <url> <error>` on stderr when a request fails. `net::ERR_ABORTED` is left out (pages closing or
   navigating). pytest shows it only for failing tests. Nothing is filtered or swallowed.
3. `AGENT-NOTES.md`: the Windows entry says three instances and "no pull_request job runs there". Both are out of date;
   correct them and note how to read a dead page.

## Out of scope

- Timeouts with another cause: the stills probe (#2346, fixed), pages that loaded every module, slow Linux shards, PR regressions.
- #2511 (WebGPU page on desktop-4): same symptom, may be the same cause; not claimed.
- The servers in `scripts/` and `tools/`, runner labels, workflow files, the desktop itself.

## Proof

Python tests pin connection reuse and the log line. The PR's `Tests` run shows that the browser tests still pass. Whether
the dead pages are gone shows only over repeated Windows runs: the maintainer dispatches `pool=windows` after the merge.
