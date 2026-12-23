# Scripts Use the GPU Browser, Never SwiftShader: Design (#2381)

## Intent

The tests cannot start a software Chromium any more (PR #2380, no opt-out since PR #2498). The scripts that start
Chromium themselves bypass that hook: without a GPU browser they quietly render in SwiftShader. They must connect to
the GPU browser, or stop with a clear error.

## Today

| Script | Without `PW_CDP_ENDPOINT` | With it |
|---|---|---|
| `shots.py`, `patrol.py`, `campath_video.py`, `attract_video.py` | launches SwiftShader (`patrol.py` then refuses the renderer) | connects, but without the hook's restart and fallbacks |
| `attract_stills.py` | launches SwiftShader | connects, but serves on `127.0.0.1`, which a remote browser cannot open |
| `tlm_compare.py`, `perfprobe.py` | launches SwiftShader | launches SwiftShader anyway |

`attract_video.py` is not in the issue's list: it was added later (#2460) with the same launch line.

## Approaches

1. **Two helpers in `tests/gpu_browser.py`** (chosen): `require_endpoint(env)` and `connect(chromium, endpoint, env)`.
   Two steps, because the static server must know the endpoint (LAN or loopback) before the browser connects. Every
   script but two already imports the module.
2. A new `scripts/` module: one more file that only wraps `gpu_browser`.
3. Patch `BrowserType.launch` in the scripts as `conftest.py` does: keeps the misleading `launch(args=…)` calls, and a
   script that forgets the patch is back in SwiftShader.

## Design

- `gpu_browser.gpu_launch(env, endpoint, original=None)` holds the wiring that `conftest.py` has inline today: the
  restart command belongs to the primary only, the fallbacks exclude the chosen endpoint. `conftest.py` uses it too.
- `gpu_browser.require_endpoint(env, probe=reachable)` returns the endpoint or raises `SystemExit` with a message that
  names the cause (unset, unreachable, no fallback answered) and `PW_CDP_ENDPOINT`. A switch to a fallback is printed
  to stderr, as before.
- `gpu_browser.connect(chromium, endpoint, env)` connects through `remote_launch`.
- All seven scripts call `require_endpoint` before anything slow or with side effects: before the server, the output
  directory, and (`tlm_compare.py`) before the 3.6 GB zip is read. `shots.py --list` and `--readme` need no browser and
  keep working without one.
- `attract_stills.py`, `tlm_compare.py` and `perfprobe.py` serve through `shots.serve(endpoint)`; the first two lose their
  own loopback server.
- `shots.ARGS` and the two other SwiftShader argument lists in `scripts/` are deleted.
- `perfprobe.py`: a CDP connection takes no launch flags, so the WebGL-off run uses a context whose init script makes
  `getContext` return `null` for every WebGL type. That is what the page sees with `--disable-webgl` too. The fps columns
  are labelled `fps (GPU browser)`, and the docstring says they are not a weak device's fps.

## Non-goals

- `tools/` and `poc/` already refuse to run without a GPU browser.
- The tests' own `launch(args=…)` calls go through the hook. Only the one using `shots.ARGS` changes.
- A renderer check in every script. `patrol.py` keeps its own; `scripts/gpu_browser_check.py` is the check for the rest.
- `docs/ai-notes/2026-12-11-weak-hardware-perf.md` records a past measurement and stays as it is.

## Tests

- Helper: unit tests with an injected environment and probe.
- Refusal: every script, called without an endpoint, exits with the message before it serves or writes anything.
- Guard: no file in `scripts/` contains `chromium.launch(` or a SwiftShader flag.
- WebGL-off script: one browser test, run by the PR's GPU shards.
