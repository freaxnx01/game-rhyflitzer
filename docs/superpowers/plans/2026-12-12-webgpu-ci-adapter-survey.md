# WebGPU adapter survey on the CI GPU runners (#1708) — implementation plan

**Goal:** every CI run on a `gpu-browser` runner reports which WebGPU adapter (real / fallback / none) and which
WebGL renderer that runner's Chromium has, without failing CI when there is no adapter.

**Architecture:** a pure `adapter_summary(info)` in `tests/poc_backends.py` on top of the existing `adapter_problem`,
and one survey test that opens a blank page on the routed secure origin `https://poc.test` and records the summary
via `record_property` (lands in each shard's junit XML artifact). The Windows runner's Chromium gets
`--enable-unsafe-webgpu`; the Linux CI Chromium's flags live in a workflow file and are a manual post-merge step.

**Spec:** [`docs/superpowers/specs/2026-12-12-webgpu-ci-adapter-survey-design.md`](../specs/2026-12-12-webgpu-ci-adapter-survey-design.md)

## Global constraints

- Do not edit `.github/workflows/` (the implement run's App token cannot push it, #469). Task 4 is for the maintainer.
- Do not change `tests/test_poc_webgpu_zuerich.py`: the WebGPU subset stays local-only (`PW_GPU_LOCAL_CHECKS`, #1551 I3).
- Test naming: `function_state_expected` in the repo's existing camel-ish style (see `tests/test_poc_backends.py`).
- Playwright runs in the foreground only. Commit and push before any browser check.
- No CHANGELOG entry (nothing changes for the player).

---

### Task 1: `adapter_summary` (pure)

**Files:** `tests/poc_backends.py`, `tests/test_poc_backends.py`

- [ ] **Step 1: Write the failing test** — append to `tests/test_poc_backends.py` (it already defines `GOOD_ADAPTER`):

```python
def test_adapter_summary_realAdapter_namesVendorAndArchitecture():
    assert pb.adapter_summary(GOOD_ADAPTER) == "real: amd gcn-5"


def test_adapter_summary_fallbackAdapter_saysFallbackWithItsName():
    summary = pb.adapter_summary({**GOOD_ADAPTER, "fallback": True, "vendor": "google", "architecture": "swiftshader"})
    assert summary == "fallback: google swiftshader"


def test_adapter_summary_softwareAdapterNotMarkedFallback_isFallbackToo():
    assert pb.adapter_summary({**GOOD_ADAPTER, "vendor": "mesa", "architecture": "lavapipe"}).startswith("fallback: ")


def test_adapter_summary_noAdapter_isNoneWithTheReason():
    summary = pb.adapter_summary({"secure": True, "present": False})
    assert summary.startswith("none: ") and "no WebGPU adapter" in summary


def test_adapter_summary_noSecureContext_isNoneWithTheReason():
    summary = pb.adapter_summary({"secure": False, "present": False})
    assert summary.startswith("none: ") and "secure context" in summary
```

- [ ] **Step 2: Run, expect failure** — `python -m pytest tests/test_poc_backends.py -q` → `AttributeError: ... adapter_summary`.

- [ ] **Step 3: Implement** — in `tests/poc_backends.py`, after `adapter_problem`:

```python
def adapter_summary(info):
    """One line on the WebGPU adapter `info` (ADAPTER_INFO's result) for the CI survey: real, fallback or none."""
    if not info.get("secure") or not info.get("present"):
        return f"none: {adapter_problem(info)}"
    names = " ".join(str(info.get(key, "")) for key in ("vendor", "architecture", "device", "description")).split()
    kind = "fallback" if adapter_problem(info) else "real"
    return f"{kind}: {' '.join(names) or 'no name'}"
```

- [ ] **Step 4: Run** — `python -m pytest tests/test_poc_backends.py -q` → all pass.
- [ ] **Step 5: Commit** — `test(poc): summarise the WebGPU adapter in one line (#1708)`.

### Task 2: the survey test

**Files:** `tests/test_webgpu_adapter_survey.py`

- [ ] **Step 1: Write the test** — `tests/test_webgpu_adapter_survey.py`:

```python
"""#1708: which WebGPU adapter the GPU browser of this run has (real / fallback / none), and its WebGL renderer.

A survey, not a guard: a runner without a real adapter does not fail it (the Zürich page tests refuse such a run on
their own, tests/test_poc_webgpu_zuerich.py). It fails only when the routed https origin is not a secure context,
which would make every WebGPU answer meaningless. The result lands in the junit XML (`webgpu_adapter`,
`webgl_renderer` properties) and in the output as a WEBGPU_SURVEY line. Runs only with PW_CDP_ENDPOINT (a GPU browser);
on local SwiftShader it would only ever report the fallback.
"""
import os

import pytest
from playwright.sync_api import sync_playwright

import poc_backends

BLANK_URL = f"{poc_backends.ORIGIN}/webgpu-survey"
BLANK_HTML = "<!doctype html><meta charset=utf-8><title>WebGPU survey</title>"


def test_webgpu_adapter_survey_gpuBrowser_reportsAdapterAndRenderer(record_property):
    if not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("the survey needs the GPU browser (set PW_CDP_ENDPOINT)")
    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            context = browser.new_context()
            context.route(f"{poc_backends.ORIGIN}/**",
                          lambda route: route.fulfill(status=200, body=BLANK_HTML, content_type="text/html; charset=utf-8"))
            page = context.new_page()
            page.goto(BLANK_URL)
            info = poc_backends.adapter_info(page)
            renderer = poc_backends.gl_renderer(page)
            context.close()
        finally:
            browser.close()
    assert info["secure"], "the routed https origin is not a secure context; the WebGPU answer would be meaningless"
    summary = poc_backends.adapter_summary(info)
    record_property("webgpu_adapter", summary)
    record_property("webgl_renderer", renderer)
    print(f"\nWEBGPU_SURVEY {summary} | {renderer}")
```

- [ ] **Step 2: Run without a GPU browser** — `env -u PW_CDP_ENDPOINT python -m pytest tests/test_webgpu_adapter_survey.py -q`
  → 1 skipped. (The pipeline runner cannot reach the LAN GPU browser; the real run is CI's and Task 5's.)
- [ ] **Step 3: Collection check** — `python -m pytest --collect-only -q tests/test_webgpu_adapter_survey.py` lists the one test;
  `python -m pytest tests/test_shard_plan.py -q` passes (an unknown test takes `default` in `tests/shard_durations.json`).
- [ ] **Step 4: Commit** — `test(poc): survey the GPU browser's WebGPU adapter on every run (#1708)`.

### Task 3: WebGPU flag on the Windows runner's Chromium

**Files:** `tools/windows-runner/gpu-chrome.ps1`

- [ ] **Step 1:** in `$arguments`, append `'--enable-unsafe-webgpu'` after `'--use-angle=d3d11'`:

```powershell
$arguments = @(
    '--headless=new', "--remote-debugging-port=$Port", "--user-data-dir=`"$profile`"", '--no-first-run',
    '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--enable-unsafe-webgpu'
)
```

  Windows WebGPU runs on D3D12; no Vulkan feature flag. Keep the file Windows PowerShell 5.1-compatible (no new syntax).
- [ ] **Step 2: Commit** — `test(ci): Windows runner Chromium exposes WebGPU (#1708)`.

### Task 4: WebGPU flags on the Linux CI Chromium — manual post-merge step (maintainer)

**Files:** none (manual post-merge step by the maintainer; the implementing agent must not edit the workflow)

- [ ] **Step 1:** in the tests workflow's "Start Chromium on the GPU" step, extend the `gpu-chrome.sh` heredoc's Chromium
  line from `--use-angle=gl-egl --use-gl=angle --disable-dev-shm-usage` to
  `--use-angle=gl-egl --use-gl=angle --disable-dev-shm-usage --enable-unsafe-webgpu --enable-features=Vulkan`
  (the same flags the `gpu-chrome` unit on CT 141/145 got; WebGL's ANGLE renderer was unchanged there).
- [ ] **Step 2:** open it as its own PR (`ci(tests): Linux GPU runner Chromium exposes WebGPU (#1708)`).

### Task 5: read the survey (verification)

**Files:** none (verification only)

- [ ] **Step 1:** after merge (and after Task 4), run the tests workflow by `workflow_dispatch` (pool: both) so every
  runner kind takes a shard; read `WEBGPU_SURVEY` per shard from the `junit-*` artifacts (`webgpu_adapter` property).
- [ ] **Step 2:** post the table (runner → adapter → WebGL renderer) as a comment on #1708. If any runner reports
  `real`, open a follow-up issue to run the `BOTH_BACKENDS` subset there; if `none` on Linux, note that the runner image
  likely lacks a Vulkan ICD (`services/gh-runner-gpu`, another repo).
