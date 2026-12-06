# GPU browser health check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A one-line health check for the GPU browser (#304) that tells "up and on the GPU" apart from "down" and "up but rendering in software", plus a "GPU browser" section in `AGENT-NOTES.md`.

**Architecture:** A new CLI `scripts/gpu_browser_check.py` reuses `tests/gpu_browser.py` (endpoint from `PW_CDP_ENDPOINT`, reachability probe on `/json/version`), reads the browser version, connects over CDP once and reads the WebGL renderer string. All decisions live in pure functions with injectable I/O, tested in `tests/test_gpu_browser_check.py` without a browser (same shape as `scripts/patrol.py` / `tests/test_patrol.py`).

**Tech Stack:** Python 3 stdlib + the Playwright already installed (`playwright.sync_api`). pytest.

**Spec:** `docs/superpowers/specs/2026-12-06-gpu-browser-health-check-design.md`

## Global Constraints

- No new dependencies. No change to `tests/conftest.py`, `tests/gpu_browser.py`, or any other test file.
- The check never launches a local browser: with `PW_CDP_ENDPOINT` unset or blank it reports `off` and stops.
- Verdicts and exit codes, exactly: `gpu` → 0, `software` → 1, `unreachable` → 2, `off` → 3.
- Software renderer = the renderer string contains `swiftshader`, `llvmpipe`, `softpipe` or `software` (case-insensitive), or is `None` (WebGL unavailable).
- Timeouts: 3 s for `/json/version` (like `gpu_browser.reachable`), `gpu_browser.CONNECT_TIMEOUT_MS` (30 s) for the CDP connect.
- Over CDP, close the page and the context the check opened, then `browser.close()` (disconnects; does not kill the remote Chromium).
- No endpoint address, token or vault content added to the repo; the notes point to the homelab vault entry `Services/gpu-browser`.
- No `CHANGELOG.md` entry: test tooling, nothing changes in the game (as PR#325).
- The pipeline has no GPU browser: the on-path run (`PW_CDP_ENDPOINT=http://<gpu-browser>:9223 python3 scripts/gpu_browser_check.py`) is left to the maintainer and named in the PR body.

## Review Focus

1. Endpoint reachable by probe but the CDP connect raises (relay up, Chromium hung) → `unreachable`, the error text in the report, exit 2, no traceback.
2. WebGL unavailable on the remote page (`getContext("webgl")` returns null) → renderer `None` → `software`, not a crash.
3. `PW_CDP_ENDPOINT` set to whitespace → `off` (same as unset), the renderer reader is never called.
4. `--json` output is one parseable JSON object with all keys present, including on `off` / `unreachable`.
5. Renderer names that are real GPUs but contain "ANGLE" / "Mesa" (e.g. `ANGLE (AMD, AMD Radeon Vega 11 Graphics (radeonsi, raven, LLVM 15.0.6, DRM 3.49, 6.8.12), OpenGL ES 3.2 Mesa 22.3.6)`) → `gpu`; only the four software markers count.

---

### Task 1: `scripts/gpu_browser_check.py` with unit tests

**Files:**
- Create: `scripts/gpu_browser_check.py`
- Test: `tests/test_gpu_browser_check.py`

**Interfaces:**
- Consumes (existing): `gpu_browser.endpoint_from(env) -> str | None`, `gpu_browser.reachable(endpoint, timeout=3) -> bool`, `gpu_browser.CONNECT_TIMEOUT_MS` from `tests/gpu_browser.py`. Import the way `scripts/patrol.py:22` does: `sys.path.insert(0, str(ROOT / "tests"))`.
- Produces:
  - `EXIT_CODES: dict[str, int] = {"gpu": 0, "software": 1, "unreachable": 2, "off": 3}`
  - `classify_renderer(renderer: str | None) -> str` → `"gpu"` or `"software"`
  - `read_version(endpoint: str, timeout: float = 3) -> str | None` — `Browser` field of `<endpoint>/json/version` (trailing `/` on the endpoint tolerated), `None` on any `OSError`/`ValueError`
  - `read_renderer(endpoint: str) -> str | None` — CDP connect, `about:blank` in a new context, WebGL `WEBGL_debug_renderer_info` / `UNMASKED_RENDERER_WEBGL` (as `tests/test_hideout.py:732-734`), `None` without WebGL; raises the Playwright error on connect failure
  - `check(env: dict, probe=gpu_browser.reachable, version=read_version, renderer=read_renderer) -> dict` with keys `endpoint`, `reachable`, `browser`, `renderer`, `error`, `verdict` (all always present; unknown values `None`, `reachable` a bool)
  - `report_lines(result: dict) -> list[str]` — human-readable lines, first line `GPU browser: <verdict>`
  - `main(argv: list[str]) -> int` — `--json` prints `json.dumps(result)`, else the report lines; returns `EXIT_CODES[result["verdict"]]`; `if __name__ == "__main__": sys.exit(main(sys.argv[1:]))`

- [ ] **Step 1: Write the failing tests**

```python
"""#304: the pure parts of scripts/gpu_browser_check.py (no browser: the pipeline has no GPU browser)."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import gpu_browser_check as gc  # noqa: E402

VEGA = "ANGLE (AMD, AMD Radeon Vega 11 Graphics (radeonsi, raven, LLVM 15.0.6, DRM 3.49, 6.8.12), OpenGL ES 3.2 Mesa 22.3.6)"
SWIFT = "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)"
ENV = {"PW_CDP_ENDPOINT": "http://gpu.example:9223"}


def _never(*args, **kwargs):
    raise AssertionError("must not be called")


def test_classify_renderer_real_gpu_is_gpu():
    assert gc.classify_renderer(VEGA) == "gpu"
    assert gc.classify_renderer("ANGLE (Intel, Mesa Intel(R) UHD Graphics (JSL), OpenGL ES 3.2)") == "gpu"


def test_classify_renderer_software_markers_and_missing_webgl_are_software():
    assert gc.classify_renderer(SWIFT) == "software"
    assert gc.classify_renderer("llvmpipe (LLVM 15.0.6, 256 bits)") == "software"
    assert gc.classify_renderer("softpipe") == "software"
    assert gc.classify_renderer("Google SwiftShader") == "software"
    assert gc.classify_renderer("Microsoft Basic Render Driver (Software)") == "software"
    assert gc.classify_renderer(None) == "software"


def test_check_is_off_without_endpoint_and_never_touches_a_browser():
    for env in ({}, {"PW_CDP_ENDPOINT": "   "}):
        result = gc.check(env, probe=_never, version=_never, renderer=_never)
        assert result == {"endpoint": None, "reachable": False, "browser": None,
                          "renderer": None, "error": None, "verdict": "off"}


def test_check_unreachable_when_the_probe_fails():
    result = gc.check(ENV, probe=lambda e: False, version=_never, renderer=_never)
    assert result["verdict"] == "unreachable" and result["endpoint"] == "http://gpu.example:9223"
    assert result["reachable"] is False


def test_check_unreachable_with_error_when_the_cdp_connect_fails():
    def boom(endpoint):
        raise RuntimeError("connect_over_cdp: Timeout 30000ms exceeded")
    result = gc.check(ENV, probe=lambda e: True, version=lambda e: "Chrome/141.0", renderer=boom)
    assert result["verdict"] == "unreachable"
    assert result["reachable"] is True and result["browser"] == "Chrome/141.0"
    assert "Timeout 30000ms" in result["error"]


def test_check_gpu_and_software_verdicts():
    gpu = gc.check(ENV, probe=lambda e: True, version=lambda e: "Chrome/141.0", renderer=lambda e: VEGA)
    assert gpu["verdict"] == "gpu" and gpu["renderer"] == VEGA and gpu["error"] is None
    soft = gc.check(ENV, probe=lambda e: True, version=lambda e: "Chrome/141.0", renderer=lambda e: SWIFT)
    assert soft["verdict"] == "software"
    no_webgl = gc.check(ENV, probe=lambda e: True, version=lambda e: None, renderer=lambda e: None)
    assert no_webgl["verdict"] == "software" and no_webgl["browser"] is None


def test_exit_codes():
    assert gc.EXIT_CODES == {"gpu": 0, "software": 1, "unreachable": 2, "off": 3}


def test_report_lines_name_verdict_endpoint_renderer_and_error():
    result = {"endpoint": "http://gpu.example:9223", "reachable": True, "browser": "Chrome/141.0",
              "renderer": None, "error": "boom", "verdict": "unreachable"}
    lines = gc.report_lines(result)
    assert lines[0] == "GPU browser: unreachable"
    text = "\n".join(lines)
    assert "http://gpu.example:9223" in text and "Chrome/141.0" in text and "boom" in text


def test_main_json_off_prints_one_object_and_returns_3(monkeypatch, capsys):
    monkeypatch.delenv("PW_CDP_ENDPOINT", raising=False)
    assert gc.main(["--json"]) == 3
    data = json.loads(capsys.readouterr().out)
    assert data["verdict"] == "off"
    assert set(data) == {"endpoint", "reachable", "browser", "renderer", "error", "verdict"}


def test_read_version_tolerates_a_trailing_slash_and_a_dead_endpoint():
    assert gc.read_version("http://127.0.0.1:9/", timeout=0.5) is None
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `python -m pytest tests/test_gpu_browser_check.py -q`
Expected: collection error `ModuleNotFoundError: No module named 'gpu_browser_check'`

- [ ] **Step 3: Implement `scripts/gpu_browser_check.py`**

Module docstring in the style of `scripts/patrol.py` (issue number, one-line purpose, the usage lines `python3 scripts/gpu_browser_check.py` / `--json`, and "exit 0 gpu, 1 software, 2 unreachable, 3 off"). Functions as in the Interfaces block. `check` order: `endpoint_from(env)` → `None` gives `off`; `probe(endpoint)` false gives `unreachable`; then `version(endpoint)`; then `renderer(endpoint)` inside `try/except Exception as error` → `unreachable` with `str(error)`; else `classify_renderer`. Use `argparse` in `main`. `read_renderer` imports `sync_playwright` inside the function (the pure tests must not need a browser) and closes page, context and browser in `finally`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `python -m pytest tests/test_gpu_browser_check.py tests/test_gpu_browser.py -q`
Expected: all pass.

- [ ] **Step 5: Smoke-run the CLI without an endpoint**

Run: `env -u PW_CDP_ENDPOINT python3 scripts/gpu_browser_check.py; echo "exit=$?"`
Expected: first line `GPU browser: off`, `exit=3`, no browser started.

Run: `PW_CDP_ENDPOINT=http://127.0.0.1:9 python3 scripts/gpu_browser_check.py --json; echo "exit=$?"`
Expected: one JSON object with `"verdict": "unreachable"`, `exit=2`.

- [ ] **Step 6: Commit**

```bash
git add scripts/gpu_browser_check.py tests/test_gpu_browser_check.py
git commit -m "test(gpu-browser): health check that tells GPU from software rendering (#304)"
```

---

### Task 2: "GPU browser" section in `AGENT-NOTES.md`

**Files:**
- Modify: `AGENT-NOTES.md` (append a new `## GPU browser (#304)` section after the existing "Game code lives in game.js (#631)" section)

**Interfaces:**
- Consumes: the CLI and exit codes from Task 1; `PW_CDP_ENDPOINT` / `PW_CDP_RESTART` from `tests/gpu_browser.py:11-12`.

- [ ] **Step 1: Write the section**

Short, same tone as the existing sections (bullets, no tutorial). It must say:
- What it is: an always-on Chromium on a real GPU (AMD Vega 11, an LXC on cirrus-pve) that the Python tests and `scripts/shots.py`, `scripts/patrol.py`, `scripts/campath_video.py` connect to over CDP; agent-dev and GitHub-hosted runners otherwise render WebGL in software (SwiftShader), about 10× slower (`test_hideout.py -k "lift or room"`: 949 s vs 88 s).
- Opt-in: `PW_CDP_ENDPOINT=http://<gpu-browser>:9223`; the address and runbook are in the homelab vault (`Services/gpu-browser`). The relay only accepts agent-dev. Test servers then listen on the LAN.
- Health check: `python3 scripts/gpu_browser_check.py` (exit 0 gpu, 1 software, 2 unreachable, 3 off; `--json` for scripts). Run it before a long visual run; `software` means the host lost its GPU and the run would be slow again.
- Fallback: unset or unreachable → a warning and the local browser; nothing to do.
- `PW_CDP_RESTART`: shell command the hook runs to restart a hung browser (CI sets it, #746); the homelab browser's systemd restarts itself.
- Run heavy local browser runs under a memory cap (`systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 …`, as `.claude/commands/patrol.md` does).
- Not measured yet (maintainer, homelab only): the full suite on the GPU browser, and two sessions sharing it.

- [ ] **Step 2: Verify**

Run: `grep -n "## GPU browser" AGENT-NOTES.md && grep -c "gpu_browser_check.py" AGENT-NOTES.md`
Expected: the heading is found, count ≥ 1. `git diff --stat` shows only `AGENT-NOTES.md`.

- [ ] **Step 3: Commit**

```bash
git add AGENT-NOTES.md
git commit -m "docs(agent-notes): GPU browser opt-in, health check and fallback (#304)"
```
