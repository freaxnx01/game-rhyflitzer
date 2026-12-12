# WebGPU adapter survey on the CI GPU runners (#1708) — design

## Intent

#1708 asked four things. Three already shipped with #1759 (`d54eb989`):

- **Secure origin:** `tests/poc_backends.py` opens the Zürich page on `https://poc.test`, answered from the repo
  files by Playwright routing (`route_repo`, `tests/poc_backends.py:68-76`). No certificate, no tunnel.
- **Real adapter on the GPU browsers:** the maintainer added `--enable-unsafe-webgpu --enable-features=Vulkan` to the
  `gpu-chrome` unit; CT 141 (cirrus, AMD `gcn-5`) and CT 145 (futro, Intel `gen-9`) report a non-fallback adapter
  (issue comment, 2026-12-11).
- **Zürich tests on WebGPU with a guard:** six tests are marked `BOTH_BACKENDS`
  (`tests/test_poc_webgpu_zuerich.py:37`), refused at once on a fallback/software adapter (`require_webgpu_adapter`,
  `:159`) or on a page that rendered through WebGL2 (`require_webgpu_backend`, `:168`). They run only with
  `PW_GPU_LOCAL_CHECKS=1` (`:48-52`), per #1551 final review I3.

Open is the last bullet: **"Same question for the CI runners labelled `gpu-browser`"** (Linux containers on cirrus
Vega 11, odroid UHD, futro UHD 600; plus the Windows desktop runner, #1566). Nobody knows yet whether any of them
gives a real WebGPU adapter. This change answers that question with data, cheaply, on every CI run.

## Goals

- A survey test that, on whichever GPU browser it runs, reports the WebGPU adapter (real / fallback / none, vendor,
  architecture) and the WebGL renderer into the test output and the junit XML.
- The CI browsers started with the WebGPU flags, so the survey reports what the hardware can do, not only that the
  flag was missing.

## Non-goals

- Running the `BOTH_BACKENDS` WebGPU subset on CI. That stays local-only (`PW_GPU_LOCAL_CHECKS`) until the survey
  shows real adapters on the runners; switching it on is a follow-up issue.
- Changing the runner images (Vulkan ICDs in `services/gh-runner-gpu`, another repo) or CT 141/145.
- More `BOTH_BACKENDS` tests.

## Anti-goals

- A survey that turns CI red because a runner has no adapter. The survey reports; the strict guard lives in the
  Zürich tests.
- Changing what the WebGL2 path renders on CI (the flags must leave ANGLE's renderer string as it is, as observed
  on CT 141/145).

## Approaches

1. **Survey test on a blank routed page (chosen).** One test opens a tiny HTML answered by routing on
   `https://poc.test/`, evaluates the existing `ADAPTER_INFO` and `GL_RENDERER` snippets, and records a one-line
   summary with `record_property`. Seconds per shard, runs wherever `PW_CDP_ENDPOINT` is set, uses only code that
   exists.
2. Enable the `BOTH_BACKENDS` subset on CI and read the failures. Rejected: turns CI red on any runner without an
   adapter, and re-opens #1551 I3's decision without data.
3. A standalone tool script run by hand on each runner. Rejected: the runners are ephemeral containers; only a CI
   job reaches them.

## Design

- `poc_backends.adapter_summary(info)` (pure): `"real: amd gcn-5"`, `"fallback: google swiftshader"`,
  `"none: <adapter_problem text>"`. Reuses `adapter_problem` so "real" means exactly what the Zürich guard accepts.
- `tests/test_webgpu_adapter_survey.py`: skip without `PW_CDP_ENDPOINT`; launch Chromium (conftest connects it to the
  GPU browser); new context; route `https://poc.test/**` to a fixed blank HTML; goto; **assert** `isSecureContext`
  (the routing works, which is this test's own claim); record `webgpu_adapter` and `webgl_renderer` properties;
  print `WEBGPU_SURVEY <summary> | <renderer>`.
- `tools/windows-runner/gpu-chrome.ps1`: add `--enable-unsafe-webgpu` (Windows WebGPU uses D3D12; no Vulkan flag).
- Linux CI `gpu-chrome.sh` heredoc in `.github/workflows/tests.yml`: add `--enable-unsafe-webgpu
  --enable-features=Vulkan`. **Manual post-merge step by the maintainer** — the pipeline's App token cannot push
  workflow files (#469); the survey works without it (it then reports `none`), so the PR does not wait on it.

## Left to the builder

- Exact HTML of the blank page and the print format, within the above.
- No CHANGELOG entry: nothing changes for the player.
