# One Client per GPU Browser, Spill Over to the Fallbacks: Design (#2458)

## Intent

On 2026-12-22 four enrichment runs each loaded the full Hochrhein world (about 2 GB per page) on the same GPU browser.
Chrome's memory cap is 4608 MB, so it was OOM-killed 34 times in two hours, and every open page died each time. Two
clients must not land on one GPU browser while another one is free, and a client must wait when none is.

## Today

- `tests/gpu_browser.py` picks the browser. `remote_launch` replaces `BrowserType.launch` for the tests; `connect` gives
  the scripts the same path. A fallback (`PW_CDP_FALLBACKS`) is used only when the primary is **down**, never when it is busy.
- A page cannot move: once `connect_over_cdp` returned, its browser is fixed. So the choice has to be made at connect.
- CI is not affected. Every runner job starts its own Chromium on `127.0.0.1` (`.github/workflows/tests.yml:244`, `:268`).
  The shared browsers accept only agent-dev (`AGENT-NOTES.md:46`), so all their clients run on one machine.
- Two tools connect past the hook: `poc/webgpu-zuerich/tools/patrol_shots.py` (`cutting_ends_shots.py` imports its
  `open_browser`) and `tools/load_peak.py`, which uses Playwright's async API.

## Approaches

1. **A file lock per endpoint, taken at connect** (chosen). `flock` on a file in the user's cache directory. The kernel
   drops it when the process dies, so a killed session leaves no stale lease. No new service.
2. A lease service next to `cdp-relay` in each container. Only needed for clients on several machines, and there are
   none. It would need its own expiry, deployment and a repo outside this one.
3. Lease only full-world pages, detected when the page asks for `world_hochrhein.json`. At that point the browser is
   fixed, so the client could only wait, not spill, and Playwright's own page timeouts run out meanwhile.
4. Lease only tests that do not stub the world file with a 404. Several modules do both (`tests/test_attract.py:45`),
   so a guess from the source is unsafe, and a wrong guess is an OOM kill.

## Design

**`tests/gpu_lease.py`** (new): `Leases(directory)` with

- `take(endpoint)`: a `release()` callable, or `None` when another process holds the endpoint. Never blocks.
- Within one process the lease is shared and counted: a test that opens two browsers does not block itself. The endpoint
  is free again when the last share is released. `release()` may be called more than once.
- `holder(endpoint)`: one line for messages: pid, start time, working directory and command, written into the lock file.
- `holds(endpoint)`: whether this process has it.
- `release_with(browser, release)`: releases when the browser disconnects **or** when Playwright stops. Both are needed:
  Playwright 1.63 fires `disconnected` on `browser.close()` and on a crash, but not when a failing test leaves
  `with sync_playwright()` without closing the browser. Then only the connection's own `close` event fires.

`SHARED` is the instance everybody uses, in `~/.cache/rhyflitzer/gpu-leases`. Not the temp directory: `TMPDIR` differs
between agent sessions, and two directories mean no lease at all. `fcntl` is imported when a lease is taken, because the
Windows CI runners import the module but never lease.

**`remote_launch`** gets `leases=None`. With leases, each target in the order is leased before the connect:

| Target | What happens |
|---|---|
| free and up | lease, connect, release when the browser closes |
| held by another process | skipped and noted as **busy**: no probe, no restart, no comeback wait, and the order stays |
| down (connect fails) | the lease is released; the existing restart, wait and fallback rules apply |
| none usable, at least one busy | try all again every 2 s, one status line a minute, up to 540 s, then `GpuBrowserBusy` naming the holders |
| all down | fails as today |

An endpoint this process already holds is tried first, so two browsers of one test end up on the same machine.
The primary's restart and 60 s comeback wait run at most once per launch.
The limit is 540 s because an agent's foreground command is killed after 600 s: the run must say why it stopped.
It never connects without a lease.

`gpu_launch` passes `SHARED` for a browser on another machine and `None` for one on `127.0.0.1`. So `conftest.py` and all
scripts get the lease without a change of their own.

**`leased_endpoint(env)`**: a context manager for async tools. It yields the first endpoint that is up and free, under
the same waiting rules, and holds the lease until the block ends. `tools/load_peak.py` uses it.
`patrol_shots.open_browser` calls `gpu_browser.connect`.

**Guard:** no file in `scripts/`, `tools/` or `poc/` calls `connect_over_cdp` itself, except `scripts/gpu_browser_check.py`
(a health check must work on a busy browser) and `tools/load_peak.py` (inside `leased_endpoint`).

**`AGENT-NOTES.md`**: the lease, a snippet for throwaway scout harnesses, and `PW_CDP_FALLBACKS=` for runs that must
stay on the primary browser's hardware (`test_r1_look.py`, the fps checks).

## Non-goals

- Counting pages. One process may still open two full-world pages; its author controls that.
- Changes to CI, the containers or the Chrome memory cap.
- Fair queueing. Waiting clients poll; whoever polls first after a release gets the browser.
- A switch to turn the lease off.

## Tests

- `Leases`: exclusive between two instances, shared within one, `release()` idempotent, holder text (Linux only).
- `remote_launch` and `leased_endpoint` with a fake `leases`: spill, wait, give up, release after a failed connect, and
  busy never restarts anything nor changes the order.
- One browser test on the CI GPU shards with a lock directory of its own: free after `browser.close()`, and free after
  leaving `sync_playwright()` without a close. CI never leases by itself, so this is the only proof there of the release.
- By hand on agent-dev after the merge: two full-world runs at once use two different GPU browsers.
