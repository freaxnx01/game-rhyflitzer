# Scripts Use the GPU Browser Implementation Plan (#2381)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every script in `scripts/` that needs Chromium connects to the GPU browser, or exits with a clear error; none can start a software Chromium.

**Architecture:** Two helpers in `tests/gpu_browser.py` (`require_endpoint`, `connect`) wrap the existing `resolve_endpoint` and `remote_launch`. The seven scripts call them instead of launching. A guard test keeps `chromium.launch(` out of `scripts/`.

**Tech Stack:** Python 3, Playwright sync API over CDP, pytest.

**Spec:** `docs/superpowers/specs/2026-12-23-scripts-gpu-browser-design.md`

## Global Constraints

- No opt-out: no variable or flag may allow a software renderer.
- Pipeline agents never start a local Chromium and do not run browser tests (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is the evidence for those.
- Never write a real GPU browser address into the repo. Tests use `http://gpu:9223`.
- No product code changes, and no `CHANGELOG.md` entry (nothing changes for the player).
- `docs/ai-notes/2026-12-11-weak-hardware-perf.md` is a dated record: do not edit it.
- No new package.

## Review Focus

- `PW_CDP_ENDPOINT` set but the browser is down: exit with "not reachable", and never say "using the local browser". Pinned in Task 1.
- `PW_CDP_FALLBACKS` set and nothing answers: the same clean exit, no traceback. Pinned in Task 1.
- The refusal comes before side effects (server, output directory, the 3.6 GB zip). Pinned in Tasks 2 and 3.
- `shots.py --list` without a GPU browser still works. Pinned in Task 2.
- `perfprobe.py`: the WebGL-off run must not close the shared browser, and 2D canvases must keep working in it. Pinned in Task 3.

---

### Task 1: The shared helpers

**Files:** `tests/gpu_browser.py`, `tests/conftest.py`, `tests/test_gpu_browser.py`
- Modify: `tests/gpu_browser.py`, `tests/conftest.py`
- Test: `tests/test_gpu_browser.py`

**Interfaces:**
- Consumes (existing): `resolve_endpoint(env, probe)`, `remote_launch(endpoint, original, restart=, fallbacks=)`, `restart_from(env)`, `fallbacks_from(env)`, `NoGpuBrowser`.
- Produces: `gpu_launch(env, endpoint, original=None)` returning a `launch(self, *args, **kwargs)` replacement; `require_endpoint(env, probe=reachable) -> str`, raising `SystemExit`; `connect(chromium, endpoint, env)` returning a `Browser`.

- [ ] **Step 1: Write the failing tests** at the end of `tests/test_gpu_browser.py`

```python
def _launch_options(monkeypatch, env, endpoint):
    """What gpu_launch hands to remote_launch."""
    seen = {}
    monkeypatch.setattr(gpu_browser, "remote_launch", lambda target, original, **options: seen.update(target=target, **options))
    gpu_browser.gpu_launch(env, endpoint)
    return seen


def test_gpu_launch_restarts_the_primary_and_keeps_the_fallbacks(monkeypatch):
    env = {"PW_CDP_ENDPOINT": "http://a:1", "PW_CDP_FALLBACKS": "http://b:2", "PW_CDP_RESTART": "restart-it"}
    assert _launch_options(monkeypatch, env, "http://a:1") == {
        "target": "http://a:1", "restart": "restart-it", "fallbacks": ["http://b:2"]}


def test_gpu_launch_never_restarts_a_fallback(monkeypatch):
    env = {"PW_CDP_ENDPOINT": "http://a:1", "PW_CDP_FALLBACKS": "http://b:2", "PW_CDP_RESTART": "restart-it"}
    assert _launch_options(monkeypatch, env, "http://b:2") == {
        "target": "http://b:2", "restart": None, "fallbacks": ["http://a:1"]}


def test_require_endpoint_returns_the_reachable_browser():
    assert gpu_browser.require_endpoint({"PW_CDP_ENDPOINT": "http://gpu:9223"}, probe=lambda e: True) == "http://gpu:9223"


@pytest.mark.parametrize("env, reason", [
    ({}, "PW_CDP_ENDPOINT is not set"),
    ({"PW_CDP_ENDPOINT": "http://gpu:9223"}, "PW_CDP_ENDPOINT=http://gpu:9223 is not reachable"),
    ({"PW_CDP_ENDPOINT": "http://gpu:9223", "PW_CDP_FALLBACKS": "http://b:2"}, "every endpoint in PW_CDP_FALLBACKS are unreachable"),
])
def test_require_endpoint_exits_without_a_gpu_browser(env, reason):
    with pytest.raises(SystemExit) as stop:
        gpu_browser.require_endpoint(env, probe=lambda e: False)
    message = str(stop.value)
    assert message.startswith("no GPU browser") and reason in message
    assert "using the local browser" not in message


def test_require_endpoint_reports_the_switch_to_a_fallback(capsys):
    env = {"PW_CDP_ENDPOINT": "http://a:1", "PW_CDP_FALLBACKS": "http://b:2"}
    assert gpu_browser.require_endpoint(env, probe=lambda e: e == "http://b:2") == "http://b:2"
    assert "using the fallback GPU browser http://b:2" in capsys.readouterr().err


def test_connect_goes_over_cdp_and_never_launches(monkeypatch):
    monkeypatch.setattr(gpu_browser, "gpu_launch", lambda env, endpoint: lambda chromium: (chromium, endpoint, env))
    assert gpu_browser.connect("chromium", "http://gpu:9223", {"X": "1"}) == ("chromium", "http://gpu:9223", {"X": "1"})
```

- [ ] **Step 2: Run them, expect FAIL** with `has no attribute 'gpu_launch'` / `'require_endpoint'` / `'connect'`

Run: `python -m pytest tests/test_gpu_browser.py -q`

- [ ] **Step 3: Implement in `tests/gpu_browser.py`** (add `import sys`; append at the end of the file)

```python
def gpu_launch(env, endpoint, original=None):
    """remote_launch wired from the environment. The restart command belongs to the primary browser: a fallback that was
    chosen at start-up is not restarted, and the primary then becomes one of its fallbacks."""
    primary = endpoint_from(env)
    restart = restart_from(env) if endpoint == primary else None
    fallbacks = [e for e in [primary, *fallbacks_from(env)] if e != endpoint]
    return remote_launch(endpoint, original, restart=restart, fallbacks=fallbacks)


def require_endpoint(env, probe=reachable):
    """#2381, for scripts: the GPU browser to use, or exit. A script never starts a local Chromium (it would be SwiftShader)."""
    try:
        endpoint, warning = resolve_endpoint(env, probe)
    except NoGpuBrowser as error:
        raise SystemExit(_no_gpu_message(error)) from error
    if endpoint is None:
        primary = endpoint_from(env)
        raise SystemExit(_no_gpu_message(f"{ENV}={primary} is not reachable" if primary else f"{ENV} is not set"))
    if warning:
        print(warning, file=sys.stderr)
    return endpoint


def _no_gpu_message(reason):
    return (f"no GPU browser ({reason}). This script never starts a local Chromium: it would render in SwiftShader. "
            f"Set {ENV} to a running GPU browser and check it with scripts/gpu_browser_check.py.")


def connect(chromium, endpoint, env):
    """#2381, for scripts: Playwright's chromium connected to the GPU browser, with the tests' restart and fallbacks."""
    return gpu_launch(env, endpoint)(chromium)
```

- [ ] **Step 4: Use `gpu_launch` in `tests/conftest.py`.** In `_install_gpu_hook`, replace everything after the line `GPU["endpoint"], GPU["launch"] = endpoint, BrowserType.launch` (the comment, `primary`, `restart`, `fallbacks` and the assignment) with:

```python
    BrowserType.launch = gpu_browser.gpu_launch(os.environ, endpoint, BrowserType.launch)
```

- [ ] **Step 5: Run, expect PASS**

Run: `python -m pytest tests/test_gpu_browser.py tests/test_gpu_browser_check.py -q`

- [ ] **Step 6: Commit** `test(gpu): shared GPU browser helpers for scripts (#2381)`

---

### Task 2: Six scripts connect or refuse

**Files:** `scripts/shots.py`, `scripts/patrol.py`, `scripts/campath_video.py`, `scripts/attract_video.py`, `scripts/attract_stills.py`, `scripts/tlm_compare.py`, `tests/test_scripts_gpu_browser.py`
- Create: `tests/test_scripts_gpu_browser.py`
- Modify: `scripts/shots.py`, `scripts/patrol.py`, `scripts/campath_video.py`, `scripts/attract_video.py`, `scripts/attract_stills.py`, `scripts/tlm_compare.py`

**Interfaces:**
- Consumes: `gpu_browser.require_endpoint(env)`, `gpu_browser.connect(chromium, endpoint, env)` from Task 1; `shots.serve(endpoint)` returning `(httpd, url)`.
- Produces: `attract_stills.main(argv=None)`; `tlm_compare.read_game(url, endpoint)`. `shots.ARGS` still exists after this task, because `perfprobe.py` uses it until Task 3.

- [ ] **Step 1: Write the failing test** `tests/test_scripts_gpu_browser.py`

```python
"""#2381: the scripts that need Chromium use the GPU browser or stop. No browser is started here."""
import importlib
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import shots  # noqa: E402

# the entry point of each script behind its argument checks (run() where main() first looks for ffmpeg)
STARTS = {
    "shots": lambda script, out: script.run([], None),
    "patrol": lambda script, out: script.run(None, {}),
    "campath_video": lambda script, out: script.run(None),
    "attract_video": lambda script, out: script.run(None),
    "attract_stills": lambda script, out: script.main([]),
    "tlm_compare": lambda script, out: script.main(["--zip", str(out / "missing.zip"), "--out", str(out / "x.json")]),
}


@pytest.mark.parametrize("name", STARTS)
def test_script_without_a_gpu_browser_exits_before_it_serves(name, monkeypatch, tmp_path):
    if name == "tlm_compare":
        pytest.importorskip("shapely")
    monkeypatch.delenv("PW_CDP_ENDPOINT", raising=False)
    monkeypatch.delenv("PW_CDP_FALLBACKS", raising=False)
    monkeypatch.setattr(shots, "serve", lambda endpoint: pytest.fail("served without a GPU browser"))
    script = importlib.import_module(name)
    with pytest.raises(SystemExit) as stop:
        STARTS[name](script, tmp_path)
    assert "no GPU browser (PW_CDP_ENDPOINT is not set)" in str(stop.value)
    assert list(tmp_path.iterdir()) == []


def test_shots_list_needs_no_gpu_browser(monkeypatch, capsys):
    monkeypatch.delenv("PW_CDP_ENDPOINT", raising=False)
    assert shots.main(["--list"]) == 0
    assert "dsm-sisseln" in capsys.readouterr().out
```

- [ ] **Step 2: Run it, expect FAIL** for the six scripts (`served without a GPU browser`, or `TypeError` / a missing zip); `test_shots_list_needs_no_gpu_browser` passes already

Run: `python -m pytest tests/test_scripts_gpu_browser.py -q`

- [ ] **Step 3: `shots.py`, `patrol.py`, `campath_video.py`, `attract_video.py`.** In each `run()`:
  - Replace the `resolve_endpoint` line and the two `if warning:` lines after it with `endpoint = gpu_browser.require_endpoint(os.environ)`. It stays before the `serve` call.
  - Replace the `browser = p.chromium.connect_over_cdp(endpoint) if endpoint else p.chromium.launch(…)` line with `browser = gpu_browser.connect(p.chromium, endpoint, os.environ)`.
  - Keep `patrol.py`'s `software_refusal` check: it catches a GPU browser that lost its GPU.
  - Module docstrings of `shots.py`, `campath_video.py`: replace "without it a local SwiftShader Chromium is used" with "without it the script exits (#2381)". `patrol.py`: replace "A software renderer (the local SwiftShader fallback, llvmpipe) is refused at once (#1708)" with "Without it the script exits (#2381); a software renderer is refused at once (#1708)". `attract_video.py`: "PW_CDP_ENDPOINT picks the GPU browser" becomes "PW_CDP_ENDPOINT picks the GPU browser (required, #2381)".

- [ ] **Step 4: `attract_stills.py`**
  - Delete `ARGS`, its own `serve()`, and the imports only they used (`http.server`, `socket`, `threading`, `partial`).
  - After `ROOT`, insert `scripts` and `tests` into `sys.path` as `campath_video.py` does, then `import gpu_browser` and `import shots` (both with `# noqa: E402`).
  - `def main(argv=None)`, with `ap.parse_args(argv)`. Rename the local list `shots` to `stills` everywhere in `main`, because it would shadow the module.
  - `endpoint = gpu_browser.require_endpoint(os.environ)` comes right after `parse_args`, before `OUT.mkdir`. Then `httpd, server = shots.serve(endpoint)`, and `browser = gpu_browser.connect(p.chromium, endpoint, os.environ)`.
  - The progress line becomes `print("Opening the game on the GPU browser …")`.
  - Docstring: the first usage comment becomes `# needs the GPU browser (PW_CDP_ENDPOINT)`; delete the paragraph that starts "A SwiftShader capture is flat and dark".

- [ ] **Step 5: `tlm_compare.py`**
  - Delete `ARGS`, its own `serve()`, and the imports only they used (`http.server`, `socket`, `threading`, `partial`). Add `import os`.
  - Insert `scripts` and `tests` into `sys.path` next to `pipeline`, then `import gpu_browser` and `import shots`.
  - `read_game(url: str, endpoint: str) -> dict` connects with `gpu_browser.connect(p.chromium, endpoint, os.environ)`.
  - In `main`, `endpoint = gpu_browser.require_endpoint(os.environ)` comes right after `parse_args`, before `tlm_axes` reads the zip. Serve with `httpd, url = shots.serve(endpoint)`, and stop with `httpd.shutdown()` in the existing `finally`.
  - Add to the docstring: `Needs the GPU browser (PW_CDP_ENDPOINT, tests/gpu_browser.py); without it the script exits (#2381).`

- [ ] **Step 6: Run, expect PASS** (`tlm_compare` is skipped where shapely is not installed)

Run: `python -m pytest tests/test_scripts_gpu_browser.py tests/test_campath_video.py tests/test_attract_video.py -q`

- [ ] **Step 7: Commit** `fix(scripts): shots, patrol, videos, stills and tlm_compare need the GPU browser (#2381)`

---

### Task 3: perfprobe on the GPU browser, and the guard

**Files:** `scripts/perfprobe.py`, `scripts/shots.py`, `tests/test_perfprobe.py`, `tests/test_perfprobe_browser.py`, `tests/test_scene_paths.py`, `tests/test_scripts_gpu_browser.py`
- Create: `tests/test_perfprobe_browser.py`
- Modify: `scripts/perfprobe.py`, `scripts/shots.py`
- Test: `tests/test_perfprobe.py`, `tests/test_scene_paths.py`, `tests/test_scripts_gpu_browser.py`

**Interfaces:**
- Consumes: `require_endpoint`, `connect` (Task 1); `STARTS` in `tests/test_scripts_gpu_browser.py` (Task 2).
- Produces: `perfprobe.WEBGL_OFF: str` (an init script); `perfprobe.measure_webgl_off(browser, base_url) -> dict` (it used to take `playwright`).

- [ ] **Step 1: Write the failing tests**

In `tests/test_scripts_gpu_browser.py`, add to `STARTS`:

```python
    "perfprobe": lambda script, out: script.main(["--out", str(out / "perf")]),
```

and at the end of the file (add `import re`):

```python
def test_no_script_can_start_a_software_chromium():
    banned = re.compile(r"chromium\.launch\(|use-angle=swiftshader|enable-unsafe-swiftshader")
    guilty = [str(path.relative_to(ROOT)) for path in sorted((ROOT / "scripts").rglob("*.py"))
              if banned.search(path.read_text(encoding="utf-8"))]
    assert guilty == [], "use gpu_browser.require_endpoint and gpu_browser.connect (tests/gpu_browser.py)"
```

In `tests/test_perfprobe.py`, rename `test_summary_table_labels_the_fps_floor_and_renders_skipped_scenes` to `test_summary_table_labels_the_fps_and_renders_skipped_scenes` and change its label assertion. This is a changed requirement (#2381: the numbers no longer come from SwiftShader), not a test bent to pass:

```python
    assert "fps (GPU browser)" in table and "SwiftShader" not in table
```

and add:

```python
def test_measure_webgl_off_closes_its_context_and_not_the_shared_browser(monkeypatch):
    import hermetic_api
    calls = []

    class Page:
        def on(self, *args): pass
        def goto(self, *args, **kwargs): raise RuntimeError("stop here")

    class Context:
        def add_init_script(self, script): calls.append(script)
        def new_page(self): return Page()
        def close(self): calls.append("context closed")

    class Browser:
        def new_context(self, **kwargs): return Context()
        def close(self): calls.append("browser closed")

    monkeypatch.setattr(hermetic_api, "route_gallery", lambda context: None)
    with pytest.raises(RuntimeError, match="stop here"):
        perfprobe.measure_webgl_off(Browser(), "http://x")
    assert calls == [perfprobe.WEBGL_OFF, "context closed"]
```

(move that file's inner `import pytest` to the top). Create `tests/test_perfprobe_browser.py`:

```python
"""#2381: perfprobe's WebGL-off init script in a real browser (over CDP there is no --disable-webgl)."""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import perfprobe  # noqa: E402

CONTEXTS = """() => Object.fromEntries(['webgl', 'webgl2', 'experimental-webgl', '2d'].map(type =>
  [type, !!document.createElement('canvas').getContext(type)]))"""


def test_webgl_off_script_blocks_webgl_and_keeps_2d():
    with sync_playwright() as p:
        browser = p.chromium.launch()   # tests/conftest.py's hook connects this to the GPU browser
        try:
            context = browser.new_context()
            context.add_init_script(perfprobe.WEBGL_OFF)
            page = context.new_page()
            page.goto("data:text/html,<p>probe</p>")
            assert page.evaluate(CONTEXTS) == {"webgl": False, "webgl2": False, "experimental-webgl": False, "2d": True}
            assert page.evaluate("() => new OffscreenCanvas(1, 1).getContext('webgl2')") is None
        finally:
            browser.close()
```

- [ ] **Step 2: Run the browser-free ones, expect FAIL** (the guard names `scripts/perfprobe.py` and `scripts/shots.py`)

Run: `python -m pytest tests/test_scripts_gpu_browser.py tests/test_perfprobe.py -q`

- [ ] **Step 3: Change `scripts/perfprobe.py`**
  - In `main`, `import gpu_browser` and `import os`; `endpoint = gpu_browser.require_endpoint(os.environ)` comes right after `parse_args`, before `args.out.mkdir`. Then `shots.serve(endpoint)` (drop the old comment) and `browser = gpu_browser.connect(p.chromium, endpoint, os.environ)`. Pass `browser` to `measure_webgl_off`.
  - Add next to the other page scripts:

```python
# a CDP connection takes no launch flags, so WebGL goes missing inside the page: getContext answers null, as with --disable-webgl
WEBGL_OFF = """(() => { for (const Canvas of [window.HTMLCanvasElement, window.OffscreenCanvas]) { if (!Canvas) continue;
  const original = Canvas.prototype.getContext;
  Canvas.prototype.getContext = function (type, ...rest) { return /webgl/i.test(type) ? null : original.call(this, type, ...rest); }; } })()"""
```

  - `measure_webgl_off(browser, base_url)`: no launch. Create the context, call `context.add_init_script(WEBGL_OFF)`, keep the rest of the body, and in `finally` call `context.close()` instead of `browser.close()`.
  - `summary_table`: the header text becomes `f"{s}: fps (GPU browser) / calls / tris / sim ms"`; its docstring says the columns name the GPU browser so nobody reads them as a weak device's fps.
  - `measure_scene` docstring: "The fps floor" becomes "The fps".
  - Module docstring: "headless in Chromium (SwiftShader)" becomes "in the GPU browser"; "a 10 s fps floor" becomes "the fps over 10 s". Replace the paragraph from "The fps numbers are SwiftShader's floor" up to "files nothing.", and the two sentences about the GPU browser being ignored, with:

```text
Needs the GPU browser (PW_CDP_ENDPOINT, tests/gpu_browser.py); without it the script exits (#2381). The CPU and the
network are throttled, the GPU is not: the fps is the GPU browser's, never a weak device's. Real-device numbers come
from the checklist in the report (open the game with ?debug). Raw <profile>.json, webgl-off.json and summary.md go to
--out; profiles already measured in --out are kept, so a rerun can refresh a single one. Use a new --out directory
when older results in it were measured before #2381 (SwiftShader). No tokens, no CI, files nothing.
```

- [ ] **Step 4: Remove the last SwiftShader arguments.** Delete `ARGS` from `scripts/shots.py`. In `tests/test_scene_paths.py`, `p.chromium.launch(args=shots.ARGS)` becomes `p.chromium.launch()` (the hook ignores the arguments).

Run: `grep -rn "shots\.ARGS" scripts tests tools poc`
Expected: no output.

- [ ] **Step 5: Run, expect PASS**

Run: `python -m pytest tests/test_scripts_gpu_browser.py tests/test_perfprobe.py tests/test_gpu_browser.py -q`

Do not run `tests/test_perfprobe_browser.py` in the pipeline: the PR's GPU shards run it.

- [ ] **Step 6: Commit** `fix(scripts): perfprobe measures on the GPU browser, guard against software Chromium (#2381)`

---

### Task 4: The docs say the same

**Files:** `AGENT-NOTES.md`, `README.md`, `marketing/youtube/README.md`
- Modify: `AGENT-NOTES.md`, `README.md`, `marketing/youtube/README.md`

- [ ] **Step 1: `AGENT-NOTES.md`, section "GPU browser (#304)"**
  - The first sentence lists the scripts: replace "`scripts/shots.py`, `scripts/patrol.py`, `scripts/campath_video.py`" with "every script in `scripts/` that needs Chromium", and "connect to over CDP. Without it, agent-dev and GitHub-hosted runners render WebGL in software (SwiftShader), about 10× slower" with "connect to over CDP. Software rendering (SwiftShader) is about 10× slower" (keep the measurement in brackets).
  - The bullet "Opt-in:" becomes "Required for browser tests and scripts:".
  - Replace the bullet "Fallback: unset or unreachable → …" with: "Unset or unreachable: browser tests fail and scripts exit with an error, nothing starts a local browser (see "No SwiftShader")."
  - Section "No SwiftShader (2026-12-20)": add after its first paragraph: "Scripts follow the same rule (#2381): call `gpu_browser.require_endpoint(os.environ)` first, serve with `shots.serve(endpoint)`, then `gpu_browser.connect(p.chromium, endpoint, os.environ)`. `tests/test_scripts_gpu_browser.py` fails when a file in `scripts/` launches Chromium itself."

- [ ] **Step 2: `README.md`**, the paragraph starting "Retake single motifs": replace "Set `PW_CDP_ENDPOINT` to use the GPU browser, otherwise a local SwiftShader Chromium is used (slow)." with "`PW_CDP_ENDPOINT` must point to a GPU browser; without one the script exits." and "(`pip install playwright && playwright install chromium`)" with "(`pip install playwright`)".

- [ ] **Step 3: `marketing/youtube/README.md`**, section "Voraussetzungen": replace the GPU browser item with:

```markdown
- Der **GPU-Browser**: `PW_CDP_ENDPOINT` setzen (siehe `tests/gpu_browser.py`, lokal via
  direnv). Ohne ihn bricht das Skript mit einer Fehlermeldung ab.
```

- [ ] **Step 4: Check that no text still promises a local browser**

Run: `grep -rniE "local (SwiftShader )?(Chromium|browser) is used|lokales SwiftShader|else SwiftShader|using the local browser" README.md AGENT-NOTES.md marketing scripts`
Expected: no output.

- [ ] **Step 5: Run the browser-free Python tests once more, expect PASS**

Run: `python -m pytest tests/test_scripts_gpu_browser.py tests/test_gpu_browser.py tests/test_gpu_browser_check.py tests/test_perfprobe.py tests/test_campath_video.py tests/test_attract_video.py -q`

- [ ] **Step 6: Commit** `docs: scripts need the GPU browser (#2381)`. Say in the PR body that no automated test runs `attract_stills.py`, `tlm_compare.py`, `attract_video.py`, `campath_video.py` or a full `perfprobe.py` end to end, so one manual run of each on the GPU browser is still open.
