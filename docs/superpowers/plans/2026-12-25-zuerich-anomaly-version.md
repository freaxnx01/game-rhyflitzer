# Zürich anomaly reports carry the real build version (#2660) Implementation Plan

> **For agentic workers:** implement task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the patrol runner serves the PoC's `version.js` with the latest `zuerich-v*` tag, so every report carries the real version.

**Architecture:** two pure helpers in `patrol_shots.py` (tag lookup, script text) and a one-path override in its http handler.

**Tech Stack:** Python 3.12 stdlib, pytest. No browser needed.

**Spec:** `docs/superpowers/specs/2026-12-25-zuerich-anomaly-version-design.md`

## Global Constraints

- Do not edit `.github/workflows/`, `anomalyreporter.js`, `main.js` or `poc/webgpu-zuerich/version.js`.
- Never start a local Chromium; the new tests are pure.
- Existing helper style: `tests/test_patrol_shots_report.py` loads the module via `load_module("patrol_shots", ...)` as `patrol_shots`.

---

### Task 1: tag lookup and script text

**Files:** `poc/webgpu-zuerich/tools/patrol_shots.py`, `tests/test_patrol_shots_report.py`

- [ ] **Step 1: write the failing tests** (append to `tests/test_patrol_shots_report.py`):

```python
import subprocess


def _git_runner(listings):
    """A fake subprocess.run: answers `git tag --list` from `listings` in order, records every call."""
    calls = []

    def run(cmd, **kwargs):
        calls.append(cmd)
        if cmd[:3] == ["git", "tag", "--list"]:
            out = listings.pop(0)
            return subprocess.CompletedProcess(cmd, 0, stdout=out, stderr="")
        return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

    run.calls = calls
    return run


def test_latest_zuerich_version_picksHighestByVersionOrder():
    run = _git_runner(["zuerich-v0.8.1\nzuerich-v0.10.0\nzuerich-v0.9.0\n"])
    assert patrol_shots.latest_zuerich_version(run=run) == "0.10.0"


def test_latest_zuerich_version_noTags_fetchesOnceThenGivesNone():
    run = _git_runner(["", ""])
    assert patrol_shots.latest_zuerich_version(run=run) is None
    assert sum(1 for c in run.calls if c[:2] == ["git", "fetch"]) == 1


def test_latest_zuerich_version_gitFails_isNone():
    def run(cmd, **kwargs):
        raise OSError("no git")
    assert patrol_shots.latest_zuerich_version(run=run) is None


def test_version_js_validVersion_setsGlobal():
    assert patrol_shots.version_js("0.9.0") == 'window.GAME_VERSION = "0.9.0";\n'


def test_version_js_notSemver_isNone():
    assert patrol_shots.version_js('0.9.0"; alert(1); "') is None
    assert patrol_shots.version_js(None) is None
```

- [ ] **Step 2: run, expect failure** `python -m pytest tests/test_patrol_shots_report.py -q`
- [ ] **Step 3: implement** in `patrol_shots.py` above `QuietHandler`: `SEMVER = re.compile(r"^\d+\.\d+\.\d+$")` (add `import re`);
  `latest_zuerich_version(run=subprocess.run)` runs `git tag --list "zuerich-v*"` with `cwd=ROOT, capture_output=True, text=True, timeout=30`;
  strips the `zuerich-v` prefix, keeps tags matching `SEMVER`, returns the max by integer tuple; on empty it runs
  `git fetch --tags --quiet origin` once and lists again; any `OSError`/`SubprocessError` returns `None`.
  `version_js(version)` returns the script text for a `SEMVER` match, else `None`.
- [ ] **Step 4: run, expect pass** (whole file).
- [ ] **Step 5: commit** `fix(poc): patrol runner can resolve the PoC version from the release tag (#2660)`

### Task 2: serve the real version and document it

**Files:** `poc/webgpu-zuerich/tools/patrol_shots.py`, `tests/test_patrol_shots_report.py`, `poc/webgpu-zuerich/README.md`

- [ ] **Step 1: write the failing test** (append): start `http.server.ThreadingHTTPServer` on `127.0.0.1:0` with
  `patrol_shots.make_handler(directory=ROOT, version="0.9.0")` (to be added), GET `/poc/webgpu-zuerich/version.js` and assert the body is
  `window.GAME_VERSION = "0.9.0";\n` with `Content-Type` `text/javascript`; GET `/poc/webgpu-zuerich/index.html` still equals the file on disk;
  with `version=None` the version.js body equals the checkout file (`0.0.0` placeholder).
- [ ] **Step 2: run, expect failure.**
- [ ] **Step 3: implement:** `make_handler(directory, version)` returns a `QuietHandler` subclass (via `partial`) whose `do_GET`
  answers `VERSION_PATH = "/poc/webgpu-zuerich/version.js"` (query string ignored) with `version_js(version)` when it is not `None`,
  else defers to `super().do_GET()`. `serve()` calls `latest_zuerich_version()` once, prints `PoC version for reports: <v or "checkout placeholder">`
  and builds the server with `make_handler(ROOT, version)`.
- [ ] **Step 4: README:** in `poc/webgpu-zuerich/README.md` under the *Auto-reporting* bullet add one sentence: the patrol runner serves `version.js` with the latest `zuerich-v*` tag, so patrol reports carry the release version; a plain local dev server keeps the `0.0.0` placeholder.
- [ ] **Step 5: run** `python -m pytest tests/test_patrol_shots_report.py -q` and `node --test tests/anomalyreporter.test.mjs tests/poc-zuerich-anomaly.test.mjs`; both green.
- [ ] **Step 6: commit** `fix(poc): Zürich anomaly reports carry the real build version (#2660)`
