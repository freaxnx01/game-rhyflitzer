# Playwright suite against the WebGL and WebGPU entries (#1379) — design

Status: approved in headless quick mode (`/enrich 1379 --quick --headless --accept-low`).

## Intent

Once the game has a WebGPU entry page (`/webgpu/`, #1376), the existing pytest + Playwright suite must be able to run
against **either** entry, so a change that breaks one renderer is caught even when the other still works. The WebGL
entry stays the default and keeps the full suite; the WebGPU entry starts with a small smoke subset.

## Goals

- One switch, `RHY_ENTRY=webgl|webgpu` (default `webgl`), selects the entry for a whole pytest session.
- No test file has to change its `goto`: on the WebGPU entry, every navigation to the game page
  (`<origin>/index.html`, with or without `?…`/`#…`) is rewritten to `<origin>/webgpu/index.html`.
- On the WebGPU entry, every locally launched Chromium gets the flags that give headless Chromium a WebGPU adapter
  (SwiftShader when there is no GPU).
- A WebGPU run never silently tests the WebGL page: if the page has no WebGPU adapter (and #1376 would redirect it to
  `/`), the navigation fails at once with a message naming the entry and the flags.
- A renderer-specific test says so: `@pytest.mark.entry("webgl")` / `@pytest.mark.entry("webgpu")` skips it on the
  other entry with a reason.
- A failing test names the entry: the session header and every failure report carry `entry: webgpu (/webgpu/index.html)`.
- CI time stays in check: the smoke subset is a marker, `@pytest.mark.webgpu_smoke`; the WebGPU CI job runs
  `RHY_ENTRY=webgpu pytest -m webgpu_smoke`.

## Non-goals

- The WebGPU entry page itself, `renderbackend.js`, `window.__mm.renderBackend()` — #1376.
- Making more tests pass on WebGPU (shader port #1377, look style #1378). The smoke subset grows later, test by test.
- The `.github/workflows/tests.yml` edit: the pipeline's App token cannot push workflow files (AGENT-NOTES, CI runners).
  The job is written down as a ready-to-paste snippet for a person's PR.
- The WebGPU entry through a GPU browser on **another machine** (`PW_CDP_ENDPOINT` on a LAN address): its page origin is
  plain http on a LAN IP, not a secure context, so `navigator.gpu` is absent there. Such a run fails fast with that
  reason. The Zürich PoC's https routing (`tests/poc_backends.py`) is not carried over.

## Measured

Headless Chromium (Playwright's chromium-1140, this box, 2026-12-11), page on `http://localhost/`:

| flags added to the suite's `ARGS` | `navigator.gpu.requestAdapter()` |
|---|---|
| none | `null` |
| `--enable-unsafe-webgpu` | `null` |
| `+ --use-webgpu-adapter=swiftshader` | `null` |
| `+ --enable-features=Vulkan --use-vulkan=swiftshader` | adapter, vendor `google`, architecture `swiftshader` |

So the WebGPU flag set is `--enable-unsafe-webgpu --enable-features=Vulkan --use-vulkan=swiftshader
--use-webgpu-adapter=swiftshader`. On a GPU runner the same flags still yield an adapter (SwiftShader), so the WebGPU
smoke job does not depend on the runner's GPU.

## Constraints (found in the repo)

- 134+ tests navigate with `page.goto(f"{server}/index.html…")`; no test uses a shared page fixture, each launches its own
  Chromium with a module-level `ARGS` list (`tests/test_smoke.py:12`).
- `conftest.py` already patches Playwright classes in `pytest_configure` and restores them in `pytest_unconfigure`
  (`tests/conftest.py:84-106`): `Browser.new_context`/`new_page` (hermetic API, context loss) and `BrowserType.launch`
  (mute, GPU browser, run counting). `mute_audio.with_mute` (`tests/mute_audio.py:6`) is the pattern for appending a flag.
- The `server` fixture serves the repo root on `127.0.0.1` when no GPU browser is configured (`tests/gpu_browser.py:83`),
  which is a secure context, so WebGPU is available there.
- #1376's page gate redirects to `/` when `navigator.gpu.requestAdapter()` gives no adapter
  (`docs/superpowers/specs/2026-12-11-webgpu-entry-page-design.md`, Design). The redirect happens after a top-level
  `await`, i.e. possibly after `goto` returned, so checking `page.url` after `goto` is racy.
- `tests/select_tests.py:16` lists the three quick whole-game checks (`SMOKE`) the WebGL PR selection already uses.

## Approaches

1. **Session switch + `Page.goto` rewrite hook (chosen).** A new pure module `tests/entry.py` (URL rewrite, flag merge,
   adapter guard, marker logic), wired in `conftest.py` the way the other hooks are. Zero edits to the 230 test files.
2. A `game_url` fixture every test uses — rejected: touches every test file, and every future test must remember it.
3. Parametrise every test over both entries — rejected: doubles CI time, exactly what the issue warns against.

## Design

`tests/entry.py`:

- `ENTRIES = {"webgl": "/index.html", "webgpu": "/webgpu/index.html"}`, `ENV = "RHY_ENTRY"`.
- `entry_from(env)` → `"webgl"` when unset or empty; the value when in `ENTRIES`; else `ValueError` naming the allowed values.
- `entry_url(url, entry)` → on `webgpu`, `re.sub(r"^(https?://[^/]+)/index\.html(?=$|[?#])", r"\1/webgpu/index.html", url)`;
  every other URL (prototype, nfz, poc, `/tests/`, world host) and every URL on `webgl` unchanged.
- `WEBGPU_ARGS` (the measured set) and `with_entry_flags(args, entry)` → the args plus `WEBGPU_ARGS` (once each) on
  `webgpu`; a copy, the caller's list unchanged.
- `ADAPTER_PRESENT` JS (`async () => !!(navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null))`, the same
  test the game's gate does) and `adapter_problem(present, url)` → `None` when present, else the message
  `"entry webgpu: no WebGPU adapter on <url> (not a secure context, or Chromium lacks <WEBGPU_ARGS>); the game would redirect to the WebGL entry"`.
- `entry_goto(original, entry)` → a `Page.goto` replacement: rewrites the URL; on `webgpu` and a rewritten URL, evaluates
  `ADAPTER_PRESENT` right after the navigation (an evaluation error such as a destroyed context counts as no adapter)
  and raises `EntryError(adapter_problem(...))`.
- `entry_launch(original, entry)` → a `BrowserType.launch` replacement merging the flags (local launches only, installed
  innermost like `muted_launch`).
- `skip_reason(marker_entries, entry)` → `None` or `"renderer-specific: runs only on the <x> entry"`.
- `describe(entry)` → `"entry: webgpu (/webgpu/index.html)"`.

`tests/conftest.py`:

- `pytest_configure`: resolve the entry once (`ValueError` → `pytest.UsageError`); on `webgpu` with no
  `webgpu/index.html` in the repo, `pytest.UsageError("RHY_ENTRY=webgpu needs webgpu/index.html (#1376)")`; register the
  markers `entry(name)` and `webgpu_smoke`; install the launch hook next to the mute hook and the `Page.goto` hook.
  `pytest_unconfigure` restores both.
- `pytest_report_header`: adds `describe(entry)`.
- `pytest_runtest_setup`: skips by `skip_reason`.
- `pytest_runtest_makereport` (hookwrapper): on a failed report, appends a section `("entry", describe(entry))`, so the
  failure output names the entry; `item.user_properties` gets `("entry", entry)` for the JUnit XML.

Tests:

- `tests/test_entry.py`: pure tests of every `entry.py` function with fakes (no browser), plus the conftest marker skip.
- `tests/test_webgpu_entry.py`: browser tests, marked `webgpu_smoke`:
  `test_entry_renders_with_its_own_backend` — opens `{server}/index.html`, waits for `window.__mm.renderBackend`,
  asserts it equals the session's entry name (`webgl` → `'webgl'`, `webgpu` → `'webgpu'`) and, on `webgpu`, that
  `page.url` still contains `/webgpu/`. Skips with reason `#1376` while `webgpu/index.html` does not exist.
- The three `select_tests.SMOKE` tests in `tests/test_smoke.py` get `@pytest.mark.webgpu_smoke`.

Docs: `docs/ci/webgpu-entry.md` — the switch, the flags and why (the measured table), the local commands, the
remote-GPU-browser limitation, and the ready-to-paste `browser-webgpu` job for `tests.yml`. `AGENT-NOTES.md` gets a
three-line pointer to it.

## Left to the builder

- Exact wording of messages and docs.
- Whether `entry_goto` also accepts `goto(url, "domcontentloaded")`-style positional calls — it must, they exist
  (`tests/test_smoke.py` and others pass `wait_until` positionally); pass `*args, **kwargs` through.
