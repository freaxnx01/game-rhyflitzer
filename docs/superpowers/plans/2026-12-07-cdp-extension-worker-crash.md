# #977 CI GPU Chromium without component extensions — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the Playwright driver from crashing on `connect_over_cdp` when Chromium's built-in extension service worker (`nkeimhogjdpnpccoofpliimaahmaaome/thunk.js`) attaches, by starting the CI GPU Chromium with the two extension-disabling switches Playwright's own `launch()` uses.

**Architecture:** One flag change in the `gpu-chrome.sh` heredoc of `.github/workflows/tests.yml`, guarded by a pure text test in `tests/test_gpu_browser.py`.

**Tech Stack:** GitHub Actions YAML, Python 3 stdlib, pytest.

**Spec:** `docs/superpowers/specs/2026-12-07-cdp-extension-worker-crash-design.md`

## Global Constraints

- Do not touch `tests/test_world.py` or `tests/gpu_browser.py`.
- Do not change any other flag, the restart logic, shard settings or timeouts in `tests.yml`.
- No CHANGELOG entry: CI-only, nothing changes for the player.
- PR body: `Closes #977`.

## Files

- Modify: `.github/workflows/tests.yml` (step "Start Chromium on the GPU", the `setsid "$CHROME" …` lines, ~194-195, and its comment above, ~186-189)
- Modify: `tests/test_gpu_browser.py` (append one test)

---

### Task 1: Regression test (failing)

- [ ] **Step 1: Write the failing test** — append to `tests/test_gpu_browser.py`:

```python
WORKFLOW = Path(__file__).parent.parent / ".github" / "workflows" / "tests.yml"


def _gpu_chrome_script():
    """The gpu-chrome.sh heredoc the CI writes and runs (also the #746 restart command)."""
    text = WORKFLOW.read_text()
    start = text.index("cat > \"$RUNNER_TEMP/gpu-chrome.sh\" <<'EOF'")
    end = text.index("\n          EOF", start)
    return text[start:end]


def test_ci_gpu_chrome_disables_component_extensions():
    """#977: the built-in extension's service worker (thunk.js) has no browserContextId; when it attaches during
    connect_over_cdp, Playwright's driver asserts and exits ("Connection closed while reading from the driver").
    Playwright's own launch() passes these switches; the hand-started CI browser must too."""
    script = _gpu_chrome_script()
    assert "--disable-extensions" in script
    assert "--disable-component-extensions-with-background-pages" in script
```

Add `from pathlib import Path` to the imports at the top of the file if it is not already there.

- [ ] **Step 2: Run it, expect FAIL**

Run: `python -m pytest tests/test_gpu_browser.py::test_ci_gpu_chrome_disables_component_extensions -v`
Expected: FAIL on `assert "--disable-extensions" in script`.

### Task 2: Add the flags

- [ ] **Step 1: Edit the Chromium command line** in `.github/workflows/tests.yml`, inside the heredoc:

```bash
          setsid "$CHROME" --headless=new --remote-debugging-port=9222 --user-data-dir="$(mktemp -d)" --no-first-run --no-sandbox \
            --ignore-gpu-blocklist --enable-gpu --use-angle=gl-egl --use-gl=angle --disable-dev-shm-usage \
            --disable-extensions --disable-component-extensions-with-background-pages \
            >>"$RUNNER_TEMP/gpu-chrome.log" 2>&1 < /dev/null &
```

- [ ] **Step 2: Extend the step comment** (the `#` lines above `run: |`) with:

```yaml
        # #977: --disable-extensions / --disable-component-extensions-with-background-pages, as Playwright's own launch()
        # passes: the built-in extension's service worker (thunk.js) has no browserContextId, and when it attaches during
        # connect_over_cdp the driver asserts and exits ("Connection closed while reading from the driver").
```

- [ ] **Step 3: Run the test, expect PASS**

Run: `python -m pytest tests/test_gpu_browser.py tests/test_select_tests.py -v`
Expected: all pass.

- [ ] **Step 4: Check the YAML still parses**

Run: `python3 -c "import yaml,sys;yaml.safe_load(open('.github/workflows/tests.yml'))" 2>/dev/null || python3 -c "print('pyyaml missing; check with: gh workflow view tests.yml')"`

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/tests.yml tests/test_gpu_browser.py
git commit -m "fix(ci): start the GPU Chromium without component extensions (#977)"
```

### Task 3: Verify in CI

- [ ] **Step 1:** Push the branch and open the PR (`Closes #977`). `tests/select_tests.py` treats `tests.yml` as tooling, so the PR's `Tests` run covers the browser shards with the new flags.
- [ ] **Step 2:** In a browser shard log, confirm `gpu-chrome.log` shows no startup error and the shards connect (no `Chromium did not open its debug port`).
