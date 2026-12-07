# Weak-Hardware Measurement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A headless probe `scripts/perfprobe.py` that measures load time, scene cost, memory and the WebGL-missing case under throttled "weak device" profiles, and a committed report with the numbers, the biggest brakes and proposed follow-up issues.

**Architecture:** Pure helpers (profiles, console-line parsing, top-requests, summary table) in `scripts/perfprobe.py`, unit-tested without a browser like `tests/test_patrol.py`. A browser runner in the same file reuses `scripts/shots.py` (`serve`, `ARGS`, `READY`, `LOADED`, `T`) and drives CDP throttling. The report is written by hand from the probe's `summary.md`.

**Tech Stack:** Python 3, Playwright (sync API, Chromium over CDP), pytest.

**Spec:** `docs/superpowers/specs/2026-12-07-weak-hardware-perf-design.md`

## Global Constraints

- **No product-code changes** (no edits to `game.js`, `index.html`, any game module). Only `scripts/perfprobe.py`, `tests/test_perfprobe.py`, `docs/ai-notes/<run-date>-weak-hardware-perf.md`, and a `CHANGELOG.md` entry are added.
- Profiles exactly: `baseline` CPU 1×, no network throttle; `laptop` CPU 4×, 10 Mbit/s down, 2 Mbit/s up, 40 ms RTT; `phone` CPU 6×, 4 Mbit/s down, 1 Mbit/s up, 150 ms RTT, viewport 412×915, DPR 2.625, touch. All use SwiftShader (`shots.ARGS`) and `Network.setCacheDisabled({cacheDisabled: true})`.
- Scene window: 10 s real time per scene. Scenes: `sisseln` (`place(1620, -468, 0)`, `KeyW` held), `hideout` (`place(*hideout().mouth, 0)`), `props` (`place(yard().start...)`).
- Stage console line format (from `game.js:198`): `Building the world: the <stage> stage took <N> ms.`
- SwiftShader fps is labelled **"fps floor (SwiftShader)"** everywhere it appears; it is never presented as a device's fps.
- The probe and the agent **file no issues**; the report only proposes them.
- No GitHub Actions workflow runs the probe.
- Playwright runs in the **foreground**, generous timeout; commit and push before running it. Run under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0` on agent-dev.
- Report and CHANGELOG entry in English prose; CHANGELOG entry timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords.

## Review Focus

- **A stage line that never appears** (e.g. terrain 404, region without that stage) → `parse_stage_times` returns only the stages seen, no crash. Pinned in Task 1.
- **The page crashes or a scene hook returns `null`** (`hideout()` / `yard()` is `null` in a region without one) → that scene is recorded as `{"skipped": "<reason>"}`, the other scenes and profiles still run. Pinned in Task 1 (`summary_table` renders `skipped`) and Task 2 (try/except per scene).
- **WebGL disabled** → the run records the visible `#loadmsg` text and the first page error instead of timing out the whole probe; `READY`/`LOADED` waits are bounded (60 s) in that run. Task 2.
- **Requests without `encodedDataLength`** (failed or cached) → counted as 0 bytes, not a KeyError. Pinned in Task 1.
- **The fps floor read as real fps** → the column header carries "(SwiftShader)". Pinned in Task 1.

---

### Task 1: Pure helpers of the probe

**Files:**
- Create: `scripts/perfprobe.py`
- Test: `tests/test_perfprobe.py`

**Interfaces:**
- Produces:
  - `PROFILES: dict[str, dict]` — keys `baseline`, `laptop`, `phone`; each `{"cpu": float, "net": dict | None, "viewport": dict | None, "dpr": float | None, "touch": bool}`; `net` = `{"down_kbps": int, "up_kbps": int, "rtt_ms": int}`.
  - `network_conditions(net: dict | None) -> dict` — CDP `Network.emulateNetworkConditions` params: `{"offline": False, "latency": rtt_ms, "downloadThroughput": down_kbps * 1000 / 8, "uploadThroughput": up_kbps * 1000 / 8}`; `None` → latency 0, throughputs -1.
  - `parse_stage_times(lines: list[str]) -> dict[str, int]` — stage → ms, in order seen.
  - `top_requests(requests: list[dict], n: int = 5) -> list[dict]` — input dicts `{"url", "bytes"}` (bytes may be missing/None → 0), sorted desc, first n.
  - `summary_table(results: dict[str, dict]) -> str` — Markdown table, one row per profile.
  - `SCENES: tuple[str, ...] = ("sisseln", "hideout", "props")`

- [ ] **Step 1: Write the failing tests**

```python
"""#550: the pure parts of scripts/perfprobe.py (no browser)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import perfprobe  # noqa: E402


def test_profiles_match_the_spec():
    p = perfprobe.PROFILES
    assert set(p) == {"baseline", "laptop", "phone"}
    assert p["baseline"]["cpu"] == 1 and p["baseline"]["net"] is None
    assert p["laptop"]["cpu"] == 4 and p["laptop"]["net"] == {"down_kbps": 10000, "up_kbps": 2000, "rtt_ms": 40}
    assert p["phone"]["cpu"] == 6 and p["phone"]["net"] == {"down_kbps": 4000, "up_kbps": 1000, "rtt_ms": 150}
    assert p["phone"]["viewport"] == {"width": 412, "height": 915} and p["phone"]["dpr"] == 2.625 and p["phone"]["touch"]


def test_network_conditions_in_bytes_per_second():
    assert perfprobe.network_conditions({"down_kbps": 4000, "up_kbps": 1000, "rtt_ms": 150}) == {
        "offline": False, "latency": 150, "downloadThroughput": 500000.0, "uploadThroughput": 125000.0}
    assert perfprobe.network_conditions(None) == {"offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1}


def test_parse_stage_times_reads_only_the_stage_lines():
    lines = ["Building the world: starting the map stage.",
             "Building the world: the map stage took 120 ms.",
             "unrelated",
             "Building the world: the terrain stage took 3400 ms."]
    assert perfprobe.parse_stage_times(lines) == {"map": 120, "terrain": 3400}
    assert perfprobe.parse_stage_times([]) == {}


def test_top_requests_sorts_and_tolerates_missing_bytes():
    reqs = [{"url": "a", "bytes": 10}, {"url": "b"}, {"url": "c", "bytes": None}, {"url": "d", "bytes": 99}]
    assert perfprobe.top_requests(reqs, 2) == [{"url": "d", "bytes": 99}, {"url": "a", "bytes": 10}]
    assert perfprobe.top_requests(reqs)[-1]["bytes"] == 0


def test_summary_table_labels_the_fps_floor_and_renders_skipped_scenes():
    res = {"phone": {"ready_ms": 5000, "loaded_ms": 61000, "bytes": 14_000_000, "heap_mb": 410,
                     "scenes": {"sisseln": {"fps": 0.6, "calls": 900, "triangles": 2_100_000, "phys_ms": 4.2},
                                "hideout": {"skipped": "hideout() is null"},
                                "props": {"fps": 0.8, "calls": 700, "triangles": 1_500_000, "phys_ms": 3.0}}}}
    table = perfprobe.summary_table(res)
    assert "fps floor (SwiftShader)" in table
    assert "| phone |" in table and "61.0 s" in table and "14.0 MB" in table
    assert "skipped" in table and "900" in table
```

- [ ] **Step 2: Run to verify they fail**

Run: `python3 -m pytest tests/test_perfprobe.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'perfprobe'`

- [ ] **Step 3: Implement the helpers in `scripts/perfprobe.py`**

Module docstring in the style of `scripts/patrol.py` (issue number, usage line `python scripts/perfprobe.py --out /tmp/perf-xyz [--profile phone]`, "No tokens, no CI, files nothing."). `parse_stage_times` uses the regex `r"^Building the world: the (\w+) stage took (\d+) ms\.$"`. `summary_table` columns: `Profile | Start screen | World loaded | Transferred | Heap | <scene>: fps floor (SwiftShader) / calls / triangles / sim ms` (one cell per scene, `skipped (<reason>)` when skipped); seconds with one decimal (`61.0 s`), bytes as MB with one decimal (`14.0 MB`, 1 MB = 1 000 000 bytes). Keep each function ≤20 lines.

- [ ] **Step 4: Run to verify they pass**

Run: `python3 -m pytest tests/test_perfprobe.py -v`
Expected: 5 passed

- [ ] **Step 5: Commit**

```bash
git add scripts/perfprobe.py tests/test_perfprobe.py
git commit -m "chore(perf): add the pure helpers of the weak-hardware probe (#550)"
```

### Task 2: Browser runner and CLI

**Files:**
- Modify: `scripts/perfprobe.py`
- Test: `tests/test_perfprobe.py`

**Interfaces:**
- Consumes: Task 1's `PROFILES`, `network_conditions`, `parse_stage_times`, `top_requests`, `summary_table`, `SCENES`; `shots.serve(endpoint)`, `shots.ARGS`, `shots.READY`, `shots.LOADED`, `shots.T` (`scripts/shots.py:171-174, 309`).
- Produces:
  - `measure_profile(browser, base_url: str, name: str) -> dict` — keys `ready_ms`, `loaded_ms`, `stages`, `bytes`, `top`, `heap_mb`, `heap_after_mb`, `metrics`, `scenes`, `errors`, `crashed`.
  - `measure_webgl_off(playwright, base_url: str) -> dict` — keys `loadmsg`, `overlay_visible`, `first_error`, `ready` (bool).
  - `main(argv=None) -> int` — `--out DIR` (required), `--profile NAME` (repeatable, default all three); writes `<profile>.json`, `webgl-off.json`, `summary.md`; returns 0.

- [ ] **Step 1: Write the failing tests**

```python
def test_cli_requires_out_and_rejects_unknown_profiles():
    import pytest
    with pytest.raises(SystemExit):
        perfprobe.parse_args([])
    with pytest.raises(SystemExit):
        perfprobe.parse_args(["--out", "/tmp/x", "--profile", "toaster"])
    args = perfprobe.parse_args(["--out", "/tmp/x"])
    assert args.profile == ["baseline", "laptop", "phone"]


def test_no_workflow_runs_the_probe():
    workflows = Path(__file__).parents[1] / ".github" / "workflows"
    assert not any("perfprobe" in p.read_text(encoding="utf-8") for p in workflows.glob("*.yml"))
```

- [ ] **Step 2: Run to verify they fail**

Run: `python3 -m pytest tests/test_perfprobe.py -v`
Expected: FAIL — `AttributeError: module 'perfprobe' has no attribute 'parse_args'`

- [ ] **Step 3: Implement `parse_args`, `measure_profile`, `measure_webgl_off`, `main`**

- `measure_profile`: new context per profile (viewport/DPR/`has_touch` from the profile), `page.context.new_cdp_session(page)`; send `Network.enable`, `Network.setCacheDisabled`, `Network.emulateNetworkConditions(network_conditions(...))`, `Emulation.setCPUThrottlingRate({"rate": cpu})`, `Performance.enable`. Collect console `info` texts, `pageerror`s, `page.on("crash")`, and `Network.loadingFinished` `encodedDataLength` keyed by `requestId` → url from `Network.responseReceived`. Time from `goto(f"{base_url}/index.html?region=hochrhein")` to `READY`, click `#startbtn`, time to `LOADED` (arg `True`), all with `timeout=shots.T`.
- Per scene, inside `try/except` that records `{"skipped": str(e)}`: place the car (Global Constraints coordinates; `hideout()`/`yard()` returning `null` → skipped with `"<hook>() is null"`), for `sisseln` `page.keyboard.down("KeyW")` and `up` after; count frames with
  `"() => new Promise(r => { let n = 0; const t0 = performance.now(); (function f() { n++; if (performance.now() - t0 < 10000) requestAnimationFrame(f); else r(n / ((performance.now() - t0) / 1000)); })(); })"`;
  then read `__mm.renderInfo()` and `__mm.physMs`.
- Heap: `performance.memory.usedJSHeapSize` after `LOADED` and after the scenes (MB); `Performance.getMetrics` → keep `JSHeapUsedSize`, `Nodes`.
- `measure_webgl_off`: `chromium.launch(args=shots.ARGS + ["--disable-webgl", "--disable-3d-apis"])`; goto; wait `READY` with `timeout=60000` (catch timeout → `ready: False`); if ready, click `#startbtn` and wait 30 s; record `#loadmsg` text, whether `#overlay` is visible, the first `pageerror` message.
- `main`: `shots.serve(os.environ.get("PW_CDP_ENDPOINT"))`, launch Chromium with `shots.ARGS`, run each selected profile, write JSON (`indent=2`) and `summary.md`, shut the server down, print the summary path. Log before/after each profile in plain sentences (`print("Measuring the phone profile ...")`, `print("phone: world loaded in 61.0 s.")`).

- [ ] **Step 4: Run the unit tests**

Run: `python3 -m pytest tests/test_perfprobe.py -v`
Expected: 7 passed

- [ ] **Step 5: Commit and push before the browser run**

```bash
git add scripts/perfprobe.py tests/test_perfprobe.py
git commit -m "chore(perf): run the weak-hardware probe in throttled Chromium (#550)"
git push
```

- [ ] **Step 6: Run the probe once (foreground)**

Run: `OUT=$(mktemp -d) && systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 scripts/perfprobe.py --out "$OUT"` (Bash timeout 600000; on a CI runner without `systemd-run`, run the python command directly).
Expected: exit 0; `$OUT` holds `baseline.json`, `laptop.json`, `phone.json`, `webgl-off.json`, `summary.md`; every profile has `loaded_ms` > 0 and ≥1 stage in `stages`. If a single profile exceeds the timeout, rerun with `--profile phone` alone and record the timeout as a finding.

### Task 3: Report and CHANGELOG

**Files:**
- Create: `docs/ai-notes/<run-date>-weak-hardware-perf.md`
- Modify: `CHANGELOG.md` (`[Unreleased]`, newest first)

**Interfaces:**
- Consumes: the `$OUT` directory from Task 2 Step 6.

- [ ] **Step 1: Write the report** with these sections, in order:
  1. `## Setup` — date, commit SHA, host, SwiftShader note, the three profiles (table from Global Constraints).
  2. `## Results` — `summary.md` pasted verbatim, then per profile the stage ms and the 5 largest requests.
  3. `## WebGL not available` — what the reader sees (from `webgl-off.json`), with `game.js:2788` (renderer created without try/catch).
  4. `## Biggest brakes` — 3-6 items ranked by the spec's order (time to `LOADED` under `phone` by stage and bytes; draw calls / triangles per scene; sim ms; heap), each with its number.
  5. `## Proposed follow-up issues` — one per brake plus one for the WebGL message, each as a Conventional Commits title and one line (e.g. `feat(settings): graphics level (low/medium/high)`). **Not filed.**
  6. `## Real-device checklist` — for a human: open `https://github.freaxnx01.ch/game-rhyflitzer/?debug` on an old laptop / Chromebook / old phone; note time to start screen and to driving (stopwatch), the `fps`, `gpu` and `mem` lines of the debug panel in Sisseln, the Hideout and the yard; any crash or "WebGL" message. A small empty table to fill in.

- [ ] **Step 2: Add the CHANGELOG entry** under `[Unreleased]`, e.g.
  `` - `<TZ=Europe/Zurich date '+%F %H:%M'>` Measured **loading time** and **frame cost** on simulated weak laptops and phones, ahead of the press article. ``

- [ ] **Step 3: Verify**

Run: `python3 -m pytest tests/test_perfprobe.py -v && grep -c "^## " docs/ai-notes/*-weak-hardware-perf.md`
Expected: 7 passed; 6 sections.

- [ ] **Step 4: Commit and push**

```bash
git add docs/ai-notes/*-weak-hardware-perf.md CHANGELOG.md
git commit -m "docs(perf): weak-hardware measurement report (#550)"
git push
```
