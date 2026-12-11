# Playwright suite against the WebGL and WebGPU entries (#1379) — implementation plan

**Goal:** `RHY_ENTRY=webgpu python -m pytest …` runs the existing Playwright tests against `/webgpu/index.html` with a
WebGPU-capable Chromium, without editing the test files; `RHY_ENTRY` unset keeps today's WebGL run byte for byte.

**Architecture:** a pure module `tests/entry.py` (URL rewrite, launch flags, adapter guard, marker skip, labels) and a few
hooks in `tests/conftest.py` that patch `Page.goto` and `BrowserType.launch` the way the existing hooks patch
`Browser.new_context` and `BrowserType.launch`. Markers `entry(name)` and `webgpu_smoke` select renderer-specific tests
and the WebGPU smoke subset.

**Spec:** [`docs/superpowers/specs/2026-12-11-playwright-both-entries-design.md`](../specs/2026-12-11-playwright-both-entries-design.md)

## Global constraints

- **Depends on #1376** for the browser checks (Task 4, 6): `webgpu/index.html` and `window.__mm.renderBackend()` come
  from there. Tasks 1–3 and 5 do not need it. If #1376 is not on `main` yet, Task 4's test skips (reason `#1376`) and
  Task 6 runs the WebGL half only; say so in the PR.
- Do **not** edit `.github/workflows/` — the pipeline's App token cannot push it (AGENT-NOTES, CI runners). The CI job is
  written as a snippet in Task 5 for a person's PR.
- Do not edit the 230 test files' `goto` calls or `ARGS` lists; the rewrite is the hook's job.
- With `RHY_ENTRY` unset nothing changes: no URL rewritten, no flag added, no test skipped.
- Pure tests run without a browser: `python -m pytest tests/test_entry.py -q`.
- Every Playwright run in the foreground, never `run_in_background` (stack overlay).
- No `CHANGELOG.md` entry: nothing changes in the game.

---

### Task 1: `tests/entry.py` — pure helpers

**Files:** `tests/entry.py`, `tests/test_entry.py`

- [ ] **Step 1: Write the failing test** — `tests/test_entry.py`:

```python
"""#1379: the session switch between the WebGL and WebGPU entries (tests/entry.py). Pure, no browser."""
import pytest

import entry


def test_entry_from_defaults_to_webgl():
    assert entry.entry_from({}) == "webgl"
    assert entry.entry_from({"RHY_ENTRY": ""}) == "webgl"
    assert entry.entry_from({"RHY_ENTRY": "webgpu"}) == "webgpu"


def test_entry_from_rejects_an_unknown_entry():
    with pytest.raises(ValueError, match="webgl, webgpu"):
        entry.entry_from({"RHY_ENTRY": "vulkan"})


@pytest.mark.parametrize("url, expected", [
    ("http://127.0.0.1:8000/index.html", "http://127.0.0.1:8000/webgpu/index.html"),
    ("http://127.0.0.1:8000/index.html?debug", "http://127.0.0.1:8000/webgpu/index.html?debug"),
    ("http://127.0.0.1:8000/index.html#x", "http://127.0.0.1:8000/webgpu/index.html#x"),
    ("http://192.168.1.5:41000/index.html?world=zuerich&x=1", "http://192.168.1.5:41000/webgpu/index.html?world=zuerich&x=1"),
    ("http://127.0.0.1:8000/prototype/?reddit", "http://127.0.0.1:8000/prototype/?reddit"),
    ("http://127.0.0.1:8000/nfz/", "http://127.0.0.1:8000/nfz/"),
    ("http://127.0.0.1:8000/poc/webgpu-zuerich/index.html", "http://127.0.0.1:8000/poc/webgpu-zuerich/index.html"),
    ("http://127.0.0.1:8000/index.htmlx", "http://127.0.0.1:8000/index.htmlx"),
    ("http://127.0.0.1:8000/webgpu/index.html", "http://127.0.0.1:8000/webgpu/index.html"),
])
def test_entry_url_rewrites_only_the_game_page_on_webgpu(url, expected):
    assert entry.entry_url(url, "webgpu") == expected


def test_entry_url_leaves_everything_alone_on_webgl():
    assert entry.entry_url("http://127.0.0.1:8000/index.html?debug", "webgl") == "http://127.0.0.1:8000/index.html?debug"


def test_with_entry_flags_adds_the_webgpu_set_once_and_copies():
    args = ["--use-angle=swiftshader", "--enable-unsafe-webgpu"]
    merged = entry.with_entry_flags(args, "webgpu")
    assert merged[:2] == args and args == ["--use-angle=swiftshader", "--enable-unsafe-webgpu"]
    for flag in entry.WEBGPU_ARGS:
        assert merged.count(flag) == 1
    assert "--enable-features=Vulkan" in merged and "--use-vulkan=swiftshader" in merged


def test_with_entry_flags_is_a_plain_copy_on_webgl():
    assert entry.with_entry_flags(None, "webgl") == []
    assert entry.with_entry_flags(["--a"], "webgl") == ["--a"]


def test_adapter_problem_names_the_entry_url_and_flags():
    assert entry.adapter_problem(True, "http://x/webgpu/index.html") is None
    msg = entry.adapter_problem(False, "http://x/webgpu/index.html")
    assert "entry webgpu" in msg and "http://x/webgpu/index.html" in msg and "--enable-unsafe-webgpu" in msg


def test_skip_reason_for_renderer_specific_tests():
    assert entry.skip_reason([], "webgpu") is None
    assert entry.skip_reason(["webgpu"], "webgpu") is None
    assert entry.skip_reason(["webgl"], "webgpu") == "renderer-specific: runs only on the webgl entry"


def test_describe_names_entry_and_path():
    assert entry.describe("webgpu") == "entry: webgpu (/webgpu/index.html)"
    assert entry.describe("webgl") == "entry: webgl (/index.html)"


class FakePage:
    def __init__(self, present=True, fail=False):
        self.visited, self.present, self.fail = [], present, fail
        self.url = ""

    def goto_original(self, url, *args, **kwargs):
        self.visited.append((url, args, kwargs))
        self.url = url
        return "response"

    def evaluate(self, script):
        if self.fail:
            raise RuntimeError("Execution context was destroyed")
        return self.present


def _goto(entry_name):
    return entry.entry_goto(FakePage.goto_original, entry_name)


def test_entry_goto_rewrites_and_passes_arguments_through():
    page = FakePage()
    assert _goto("webgpu")(page, "http://h:1/index.html?x", wait_until="domcontentloaded") == "response"
    assert page.visited == [("http://h:1/webgpu/index.html?x", (), {"wait_until": "domcontentloaded"})]


def test_entry_goto_raises_without_an_adapter():
    with pytest.raises(entry.EntryError, match="no WebGPU adapter"):
        _goto("webgpu")(FakePage(present=False), "http://h:1/index.html")
    with pytest.raises(entry.EntryError, match="no WebGPU adapter"):
        _goto("webgpu")(FakePage(fail=True), "http://h:1/index.html")


def test_entry_goto_skips_the_adapter_check_for_other_pages_and_webgl():
    page = FakePage(present=False)
    _goto("webgpu")(page, "http://h:1/nfz/")
    _goto("webgl")(page, "http://h:1/index.html")
    assert [v[0] for v in page.visited] == ["http://h:1/nfz/", "http://h:1/index.html"]


def test_entry_launch_merges_the_flags():
    seen = {}

    def original(self, *args, **kwargs):
        seen.update(kwargs)
        return "browser"

    assert entry.entry_launch(original, "webgpu")(object(), args=["--a"]) == "browser"
    assert seen["args"][0] == "--a" and "--enable-unsafe-webgpu" in seen["args"]
```

- [ ] **Step 2: Run it, see it fail** — `python -m pytest tests/test_entry.py -q` → `ModuleNotFoundError: entry`.

- [ ] **Step 3: Implement** — `tests/entry.py`:

```python
"""#1379: one pytest session runs against one entry page, RHY_ENTRY=webgl (default, /index.html) or webgpu
(/webgpu/index.html, #1376). The tests keep navigating to {server}/index.html; on webgpu entry_goto rewrites that URL,
entry_launch gives every local Chromium the flags for a WebGPU adapter (SwiftShader without a GPU; measured 2026-12-11,
docs/ci/webgpu-entry.md), and a page without an adapter fails at once instead of being redirected to the WebGL entry.
conftest.py wires it. Pure functions plus two wrappers."""
import re

ENV = "RHY_ENTRY"
ENTRIES = {"webgl": "/index.html", "webgpu": "/webgpu/index.html"}
WEBGPU_ARGS = ("--enable-unsafe-webgpu", "--enable-features=Vulkan", "--use-vulkan=swiftshader",
               "--use-webgpu-adapter=swiftshader")
GAME_PAGE = re.compile(r"^(https?://[^/]+)/index\.html(?=$|[?#])")
# the same test the game's gate makes (#1376 renderbackend.hasWebGPUAdapter)
ADAPTER_PRESENT = "async () => !!(navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null))"


class EntryError(AssertionError):
    """The page cannot run on the session's entry (no WebGPU adapter)."""


def entry_from(env):
    value = env.get(ENV) or "webgl"
    if value not in ENTRIES:
        raise ValueError(f"{ENV}={value!r}: use one of {', '.join(ENTRIES)}")
    return value


def entry_url(url, entry):
    if entry != "webgpu":
        return url
    return GAME_PAGE.sub(r"\1" + ENTRIES["webgpu"], url)


def with_entry_flags(args, entry):
    merged = list(args or [])
    if entry != "webgpu":
        return merged
    merged.extend(flag for flag in WEBGPU_ARGS if flag not in merged)
    return merged


def adapter_problem(present, url):
    if present:
        return None
    return (f"entry webgpu: no WebGPU adapter on {url} (not a secure context, or Chromium lacks "
            f"{' '.join(WEBGPU_ARGS)}); the game would redirect to the WebGL entry")


def skip_reason(marker_entries, entry):
    if not marker_entries or entry in marker_entries:
        return None
    return f"renderer-specific: runs only on the {' / '.join(marker_entries)} entry"


def describe(entry):
    return f"entry: {entry} ({ENTRIES[entry]})"


def _adapter_present(page):
    try:
        return bool(page.evaluate(ADAPTER_PRESENT))
    except Exception:   # the page navigated away mid-check (the #1376 redirect): no adapter
        return False


def entry_goto(original, entry):
    def goto(self, url, *args, **kwargs):
        target = entry_url(url, entry)
        response = original(self, target, *args, **kwargs)
        if target != url:
            problem = adapter_problem(_adapter_present(self), target)
            if problem:
                raise EntryError(problem)
        return response
    return goto


def entry_launch(original, entry):
    def launch(self, *args, **kwargs):
        kwargs["args"] = with_entry_flags(kwargs.get("args"), entry)
        return original(self, *args, **kwargs)
    return launch
```

- [ ] **Step 4: Run it, see it pass** — `python -m pytest tests/test_entry.py -q`.
- [ ] **Step 5: Commit** — `test(entry): add the WebGL/WebGPU entry switch helpers (#1379)`.

### Task 2: wire the switch in `conftest.py`

**Files:** `tests/conftest.py`, `tests/test_entry.py`

- [ ] **Step 1: Write the failing test** — append to `tests/test_entry.py` (the conftest wiring stays thin; its logic
  lives in two pure helpers tested here):

```python
def test_configure_entry_refuses_webgpu_without_the_page(tmp_path):
    with pytest.raises(pytest.UsageError, match="#1376"):
        entry.configure_entry({"RHY_ENTRY": "webgpu"}, tmp_path)
    (tmp_path / "webgpu").mkdir()
    (tmp_path / "webgpu" / "index.html").write_text("<!doctype html>")
    assert entry.configure_entry({"RHY_ENTRY": "webgpu"}, tmp_path) == "webgpu"
    assert entry.configure_entry({}, tmp_path) == "webgl"


def test_configure_entry_turns_a_bad_value_into_a_usage_error(tmp_path):
    with pytest.raises(pytest.UsageError, match="RHY_ENTRY"):
        entry.configure_entry({"RHY_ENTRY": "dx12"}, tmp_path)


def test_marker_entries_reads_every_entry_marker():
    class Mark:
        def __init__(self, *args):
            self.args = args

    class Item:
        def iter_markers(self, name):
            assert name == "entry"
            return [Mark("webgl")]

    assert entry.marker_entries(Item()) == ["webgl"]
```

- [ ] **Step 2: Run it, see it fail** — `python -m pytest tests/test_entry.py -q` → `AttributeError: configure_entry`.

- [ ] **Step 3: Implement** — in `tests/entry.py` add (and `import pytest` at the top):

```python
def configure_entry(env, root):
    """The session's entry; a pytest.UsageError for a bad RHY_ENTRY or a webgpu run without the #1376 page."""
    try:
        entry = entry_from(env)
    except ValueError as error:
        raise pytest.UsageError(str(error)) from None
    if entry == "webgpu" and not (root / "webgpu" / "index.html").is_file():
        raise pytest.UsageError(f"{ENV}=webgpu needs webgpu/index.html (#1376)")
    return entry


def marker_entries(item):
    return [name for mark in item.iter_markers("entry") for name in mark.args]
```

  In `tests/conftest.py`:

  - `import entry`; `from playwright.sync_api import Browser, BrowserType, Page`.
  - Module state `ENTRY = {"name": "webgl", "launch": None, "goto": None}`.
  - In `pytest_configure`, first: `ENTRY["name"] = entry.configure_entry(os.environ, ROOT)`;
    `config.addinivalue_line("markers", "entry(name): renderer-specific test, runs only on that entry (#1379)")`;
    `config.addinivalue_line("markers", "webgpu_smoke: the subset CI runs on the WebGPU entry (#1379)")`.
    Install the launch hook **right after** the mute hook (so it, too, only touches local launches):
    `ENTRY["launch"] = BrowserType.launch; BrowserType.launch = entry.entry_launch(BrowserType.launch, ENTRY["name"])`,
    and `ENTRY["goto"] = Page.goto; Page.goto = entry.entry_goto(Page.goto, ENTRY["name"])`.
  - In `pytest_unconfigure`, restore in reverse order: the launch hook just before the mute hook is restored,
    `Page.goto` alongside it; set the saved slots back to `None`.
  - `pytest_report_header`: return `[f"GPU browser: …", entry.describe(ENTRY["name"])]`.
  - New hooks:

```python
def pytest_runtest_setup(item):
    reason = entry.skip_reason(entry.marker_entries(item), ENTRY["name"])
    if reason:
        pytest.skip(reason)


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    report = outcome.get_result()
    if report.when == "call":
        item.user_properties.append(("entry", ENTRY["name"]))
    if report.failed:
        report.sections.append(("entry", entry.describe(ENTRY["name"])))
```

- [ ] **Step 4: Run** — `python -m pytest tests/test_entry.py tests/test_hermetic_api.py tests/test_gpu_browser.py -q`
  (pure); then `python -m pytest --collect-only -q tests/test_smoke.py | tail -3` prints the header lines without error.
- [ ] **Step 5: Commit** — `test(entry): run the suite on the entry RHY_ENTRY names (#1379)`.

### Task 3: mark the WebGPU smoke subset

**Files:** `tests/test_smoke.py`

- [ ] **Step 1:** add `@pytest.mark.webgpu_smoke` above `test_camera_cycles_with_c`, `test_bundled_terrain_loads_without_upload`
  and `test_nitro_and_jump_menu` (the three `select_tests.SMOKE` ids, `tests/select_tests.py:16`). No other change.
- [ ] **Step 2: Verify** — `python -m pytest --collect-only -q -m webgpu_smoke tests/test_smoke.py` lists exactly those three.
- [ ] **Step 3: Commit** — `test(smoke): mark the WebGPU smoke subset (#1379)`.

### Task 4: a test that each entry renders with its own backend

**Files:** `tests/test_webgpu_entry.py`

- [ ] **Step 1: Write the test** — `tests/test_webgpu_entry.py`:

```python
"""#1379: whichever entry the session runs on (RHY_ENTRY), the page renders with that entry's backend and the WebGPU
entry is not redirected to the WebGL one. Needs #1376 (webgpu/index.html, window.__mm.renderBackend)."""
import os
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

import entry

ROOT = Path(__file__).parents[1]
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"


@pytest.mark.webgpu_smoke
@pytest.mark.skipif(not (ROOT / "webgpu" / "index.html").is_file(), reason="#1376: no WebGPU entry page yet")
def test_entry_renders_with_its_own_backend(server):
    name = entry.entry_from(os.environ)
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => typeof window.__mm?.renderBackend === 'function'", timeout=180000)
        backend, url = page.evaluate("() => [window.__mm.renderBackend(), location.pathname]"), page.url
        b.close()
    assert backend == name, f"{name} entry rendered with {backend!r}"
    if name == "webgpu":
        assert "/webgpu/" in url, f"webgpu entry ended on {url}"
```

- [ ] **Step 2: Run on WebGL** — `python -m pytest tests/test_webgpu_entry.py -v` → passes (or skips with `#1376` when
  that page is not on `main`).
- [ ] **Step 3: Run on WebGPU** (only with #1376 merged) — `RHY_ENTRY=webgpu python -m pytest tests/test_webgpu_entry.py -v`
  → passes; the header shows `entry: webgpu (/webgpu/index.html)`.
- [ ] **Step 4: Commit** — `test(render): each entry renders with its own backend (#1379)`.

### Task 5: document the switch, the flags and the CI job

**Files:** `docs/ci/webgpu-entry.md`, `AGENT-NOTES.md`

- [ ] **Step 1:** write `docs/ci/webgpu-entry.md` with:
  - the switch: `RHY_ENTRY=webgl` (default) / `webgpu`, what it rewrites (`<origin>/index.html` only), what it adds to
    every local Chromium (`tests/entry.py` `WEBGPU_ARGS`), and the measured table from the spec (why all four flags);
  - the markers: `@pytest.mark.entry("webgl")` for a renderer-specific test, `@pytest.mark.webgpu_smoke` for the subset;
  - local commands: `python -m pytest -m webgpu_smoke tests/` and `RHY_ENTRY=webgpu python -m pytest -m webgpu_smoke tests/`;
  - the limitation: a GPU browser on another machine (`PW_CDP_ENDPOINT` on a LAN address) opens a plain-http LAN origin,
    which is not a secure context, so a WebGPU run there stops with `entry webgpu: no WebGPU adapter`;
  - a failure names the entry (session header, `entry` section in each failure, `entry` property in the JUnit XML);
  - the ready-to-paste job for `.github/workflows/tests.yml`, to be added by a person (the pipeline's App token cannot
    push workflow files):

```yaml
  browser-webgpu:
    # #1379: the WebGPU entry, smoke subset only (SwiftShader WebGPU adapter, so any runner works); the WebGL entry
    # keeps the full suite in the browser job
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - name: Install
        run: pip install -r pipeline/requirements.txt pytest pillow "playwright==${PLAYWRIGHT_VERSION}"
      - name: Chromium
        run: python -m playwright install --with-deps chromium
      - name: WebGPU smoke
        env:
          RHY_ENTRY: webgpu
        run: python -m pytest -m webgpu_smoke tests/ -v
```

  Copy the install and checkout steps from the existing `browser` job when they differ from the snippet (data files,
  LFS, caches); the snippet's job only adds `RHY_ENTRY` and `-m webgpu_smoke`.
- [ ] **Step 2:** in `AGENT-NOTES.md`, under the CI runners section, add three lines: the suite runs on one entry per
  session (`RHY_ENTRY`), the WebGPU CI job is still to be added from `docs/ci/webgpu-entry.md` by a person, and a test red
  only on `RHY_ENTRY=webgpu` is a WebGPU-renderer finding (#1377/#1378 first), not a test bug.
- [ ] **Step 3: Commit** — `docs(ci): document the WebGPU entry switch and its CI job (#1379)`.

### Task 6: verification

**Files:** none (verification only)

- [ ] `python -m pytest tests/test_entry.py tests/test_hermetic_api.py tests/test_gpu_browser.py tests/test_select_tests.py -q` green.
- [ ] `python -m pytest -m webgpu_smoke tests/ -v` (WebGL, foreground) green; the header shows `entry: webgl (/index.html)`.
- [ ] With #1376 on `main`: `RHY_ENTRY=webgpu python -m pytest -m webgpu_smoke tests/ -v` (foreground). Record per test
  pass/fail in the PR. A smoke test red only on WebGPU stays red and is reported with the entry in its output, not
  "fixed" by marking it `entry("webgl")` — except a failure that the spec of #1376 names as expected (objects not drawn
  until #1377); then mark it `@pytest.mark.entry("webgl")` with a comment naming #1377 and say so in the PR.
- [ ] `RHY_ENTRY=dx12 python -m pytest tests/test_entry.py` stops with a usage error naming `RHY_ENTRY`.
