# Nightly patrol in CI (#2645) Implementation Plan

> **For agentic workers:** implement task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a workflow that patrols the Zürich PoC and Rhyflitzer once per night on a GPU runner and reports to the anomaly service.

**Architecture:** a hosted guard job (`scripts/patrol_guard.py`) decides whether to run, then one GPU job per game calls
`scripts/patrol_ci.py`, a thin wrapper round `patrol_shots.py`. The browser start moves from `tests.yml` into a composite action.

**Tech Stack:** GitHub Actions, Python 3.12 (stdlib, Pillow, Playwright as installed on the runners), pytest.

**Spec:** `docs/superpowers/specs/2026-12-25-nightly-patrol-design.md`

## Global Constraints

- **Stop first if** `git grep -q '"hochrhein"' origin/main -- poc/webgpu-zuerich/tools/patrol_shots.py` fails: #2633 has not landed.
  Names below were read from its branch; if one was renamed, follow `main`.
- Tasks 5 and 6 edit `.github/workflows/`. The pipeline's App token cannot push those: a person's PR carries them.
- No new package. Pillow is already on the runners (`tests/test_shots.py` imports it there).
- The token reaches a process only as the env `ANOMALY_TOKEN`; never an argument, a URL, a log line or a file.
- Never start a local Chromium. Pure tests run anywhere; the GPU check is the dispatch in Task 7.
- Service URL: `https://anomaly.home.freaxnx01.ch`. Budget default 25 min per game, allowed 1 to 30. Retention 7 days.
- `tests.yml` must keep the job names `guard`, `plan`, `browser`, `tests` (`tests` is the required check).

## Review Focus

- `ANOMALY_TOKEN` is empty: the leak scan must not match every file (Task 3).
- The service drops the connection mid-answer: the patrol stays green (Task 1).
- The service was down before the patrol but up after it: "new" reads unknown, not zero (Tasks 1 and 3).
- The guard sees its own run in the run list: it must not skip itself (Task 4).
- The same defect found in all three Zürich modes: counted as one new fingerprint (Task 3).

---

### Task 1: count new fingerprints against the state before the patrol

**Files:** `poc/webgpu-zuerich/tools/patrol_shots.py`, `tests/test_patrol_shots_report.py`

- Modify: `poc/webgpu-zuerich/tools/patrol_shots.py`
- Modify: `tests/test_patrol_shots_report.py`

**Interfaces:**
- Produces: `known_fingerprints(service, token, game) -> set[str] | None` (None: unreachable);
  `new_fingerprints(findings, before, game) -> list[str] | None` (sorted, unique; None when `before` is None).
- Produces: each entry of `summary.json` also has `"new"` (that list or null) and `"reported"` (`[new, known, sent]` or null).

- [ ] **Step 1: Write the failing tests** (`FINDING` is the file's existing fixture):

```python
def test_new_fingerprints_compares_with_the_state_before_the_patrol():
    findings = [FINDING, dict(FINDING), {**FINDING, "kind": "road", "id": "w123"}]
    assert patrol_shots.new_fingerprints(findings, {"zuerich:road:w123"}, "zuerich") == ["zuerich:floating:42"]
    assert patrol_shots.new_fingerprints(findings, None, "zuerich") is None


def test_known_fingerprints_unreachable_service_answers_none():
    assert patrol_shots.known_fingerprints("http://127.0.0.1:1", None, "zuerich") is None


def test_service_calls_survive_a_dropped_connection():
    """A server that closes without an answer raises RemoteDisconnected, which is no URLError when it hits the read."""
    listener = socket.create_server(("127.0.0.1", 0))

    def drop():
        for _ in range(2):
            connection, _address = listener.accept()
            connection.recv(1024)
            connection.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\n[")   # IncompleteRead
            connection.close()
    threading.Thread(target=drop, daemon=True).start()
    service = f"http://127.0.0.1:{listener.getsockname()[1]}"
    assert patrol_shots.service_get_reports(service, None, "zuerich") is None
    assert patrol_shots.service_post_report(service, None, {}) in (True, False)
    listener.close()
```

Add `import socket` to the test file.

- [ ] **Step 2: Run** `python -m pytest tests/test_patrol_shots_report.py -q`. Expected: the three new tests fail (missing names, `IncompleteRead`).
- [ ] **Step 3: Implement.** Both service functions catch `(OSError, http.client.HTTPException, ValueError)`; `URLError` and `TimeoutError` are
  `OSError`s. In `main`, read `known_fingerprints` once before the mode loop when `--report-service` is set, and pass the set to
  `patrol_mode(browser, base, out, args, mode, before)`, which stores `record["new"]`. Set `record["reported"]` and `record["new"]` to None
  without a service. Add both keys to the summary tuple. `summary_line` stays as it is.
- [ ] **Step 4: Run** the same command. Expected: all pass.
- [ ] **Step 5: Commit** `fix(patrol): count new findings against the state before the run (#2645)`

### Task 2: contact sheets without ffmpeg

**Files:** `poc/webgpu-zuerich/tools/patrol_shots.py`, `tests/test_patrol_shots_report.py`, `poc/webgpu-zuerich/README.md`

- Modify: `poc/webgpu-zuerich/tools/patrol_shots.py`
- Modify: `tests/test_patrol_shots_report.py`
- Modify: `poc/webgpu-zuerich/README.md`

**Interfaces:**
- Produces: `contact_sheets(out, prefixes=("finding", "route")) -> list[str]`, unchanged signature and file names (`sheet-<prefix>-01.jpg`, ...).

- [ ] **Step 1: Write the failing test:**

```python
def test_contact_sheets_need_no_ffmpeg(tmp_path, monkeypatch):
    from PIL import Image
    monkeypatch.setenv("PATH", "")
    for number in range(1, 18):
        Image.new("RGB", (1920, 1080), (200, 30, 30)).save(tmp_path / f"finding-{number:03d}-road.png")
    assert patrol_shots.contact_sheets(tmp_path) == ["sheet-finding-01.jpg", "sheet-finding-02.jpg"]
    with Image.open(tmp_path / "sheet-finding-01.jpg") as sheet:
        assert sheet.size == (1920, 1080)          # 4 x 4 tiles of 480 x 270
    with Image.open(tmp_path / "sheet-finding-02.jpg") as sheet:
        assert sheet.size == (1920, 1080)          # the last sheet is padded with black
```

- [ ] **Step 2: Run** `python -m pytest tests/test_patrol_shots_report.py -k contact -q`. Expected: FAIL (`FileNotFoundError: ffmpeg`).
- [ ] **Step 3: Implement** with Pillow, imported inside the function: shots sorted by name, 16 per sheet, each scaled to 480 px width, row by row.
  Remove `SHEET`, the ffmpeg check in `main`, the unused imports (`shutil`, `subprocess`) and the ffmpeg remarks in the docstring and the PoC README.
- [ ] **Step 4: Run** `python -m pytest tests/test_patrol_shots_report.py -q`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(patrol): contact sheets with Pillow, no ffmpeg (#2645)`

### Task 3: `scripts/patrol_ci.py`, the job's one command

**Files:** `scripts/patrol_ci.py`, `tests/test_patrol_ci.py`

- Create: `scripts/patrol_ci.py`
- Create: `tests/test_patrol_ci.py`

**Interfaces:**
- Consumes: `summary.json` from Task 1.
- Produces, pure: `patrol_args(game, radius, loops, budget_min, out, service) -> list[str]` (the arguments after `patrol_shots.py`);
  `summary_lines(game, runs) -> list[str]` (Markdown; `runs` is the parsed `summary.json`);
  `remove_leaks(out, token) -> list[str]` (names of deleted files, relative to `out`).
- CLI: `--game {zuerich,hochrhein} --radius TEXT --loops N --budget MIN --out DIR --service URL`. An empty `--radius` means the game's default.
  Exit code: `patrol_shots.py`'s own, or 1 when a file leaked the token.

- [ ] **Step 1: Write the failing tests:**

```python
"""#2645: the pure parts of scripts/patrol_ci.py (no browser, no network)."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import patrol_ci  # noqa: E402

SERVICE = "https://anomaly.home.freaxnx01.ch"


def value(args, name):
    return args[args.index(name) + 1]


def run(**changes):
    return {"mode": "derived", "counts": {"road": 2}, "reached_m": 900, "route_m": 900, "completed": True, "seconds": 300,
            "new": ["zuerich:road:w1"], "reported": [0, 2, 0], **changes}


def test_patrol_args_budgetIsSplitOverModesAndLoops():
    zuerich = patrol_ci.patrol_args("zuerich", "", 1, 25, "out", SERVICE)
    assert value(zuerich, "--r") == "400" and value(zuerich, "--budget") == "500"
    assert value(patrol_ci.patrol_args("zuerich", "", 2, 25, "out", SERVICE), "--budget") == "250"
    hochrhein = patrol_ci.patrol_args("hochrhein", "", 1, 25, "out", SERVICE)
    assert value(hochrhein, "--r") == "200" and value(hochrhein, "--budget") == "1500"
    assert value(hochrhein, "--cx") == "1722" and value(hochrhein, "--cz") == "-442"
    assert value(hochrhein, "--report-service") == SERVICE


def test_patrol_args_radiusInputWins():
    assert value(patrol_ci.patrol_args("zuerich", "150", 1, 25, "out", SERVICE), "--r") == "150"


@pytest.mark.parametrize("radius, loops, budget", [("abc", 1, 25), ("nan", 1, 25), ("0", 1, 25), ("", 0, 25), ("", 1, 0), ("", 1, 31)])
def test_patrol_args_badInput_raises(radius, loops, budget):
    with pytest.raises(ValueError):
        patrol_ci.patrol_args("zuerich", radius, loops, budget, "out", SERVICE)


def test_summary_sameFingerprintInTwoModes_countsOnce():
    text = "\n".join(patrol_ci.summary_lines("zuerich", {"derived": run(), "photo": run(mode="photo")}))
    assert "road: 4" in text and "New fingerprints: 1" in text and "⚠️" not in text


def test_summary_serviceDown_warnsAndNewIsUnknown():
    text = "\n".join(patrol_ci.summary_lines("zuerich", {"derived": run(new=None, reported=None)}))
    assert "⚠️" in text and "New fingerprints: unknown" in text


def test_summary_someFindingsNotTaken_warns():
    assert "⚠️" in "\n".join(patrol_ci.summary_lines("zuerich", {"derived": run(reported=[3, 0, 1])}))


def test_summary_budgetCut_saysIncomplete():
    text = "\n".join(patrol_ci.summary_lines("zuerich", {"derived": run(completed=False, reached_m=300)}))
    assert "incomplete" in text and "300 of 900 m" in text


def test_removeLeaks_deletesOnlyTheFileWithTheToken(tmp_path):
    (tmp_path / "derived").mkdir()
    (tmp_path / "derived" / "findings.json").write_text('{"x": "s3cret"}', encoding="utf-8")
    (tmp_path / "summary.json").write_text("{}", encoding="utf-8")
    assert patrol_ci.remove_leaks(tmp_path, "s3cret") == ["derived/findings.json"]
    assert not (tmp_path / "derived" / "findings.json").exists() and (tmp_path / "summary.json").exists()


def test_removeLeaks_emptyToken_touchesNothing(tmp_path):
    (tmp_path / "summary.json").write_text("{}", encoding="utf-8")
    assert patrol_ci.remove_leaks(tmp_path, "") == []
```

- [ ] **Step 2: Run** `python -m pytest tests/test_patrol_ci.py -q`. Expected: FAIL, no module `patrol_ci`.
- [ ] **Step 3: Implement.** `counts` are summed over the runs, one `- <kind>: <n>` line per kind; `new` is the union over the runs, unknown when any run has
  null. `patrol_shots.py` runs in the foreground with `subprocess.run([sys.executable, ...])`. The summary goes to stdout and is appended as UTF-8 to
  `$GITHUB_STEP_SUMMARY` when set; a warning is also printed as `::warning::`. Set stdout to UTF-8 (`sys.stdout.reconfigure`): the Windows
  runner's default code page cannot print the sign. Without a `summary.json` the summary says the patrol failed. `remove_leaks` runs last and
  always, also after a failed patrol; it compares bytes and returns posix-style names.
- [ ] **Step 4: Run** `python -m pytest tests/test_patrol_ci.py tests/test_scripts_gpu_browser.py -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(patrol): CI wrapper with budget split, job summary and token scan (#2645)`

### Task 4: `scripts/patrol_guard.py`, once per night and never beside the tests

**Files:** `scripts/patrol_guard.py`, `tests/test_patrol_guard.py`

- Create: `scripts/patrol_guard.py`
- Create: `tests/test_patrol_guard.py`

**Interfaces:**
- Produces, pure: `decide(now, event, nightly, run_id, patrol_runs, test_runs) -> (verdict, reason)`, verdict `"run"`, `"wait"` or `"skip"`;
  `now` is an aware datetime. Runs are `gh run list --json databaseId,displayTitle,event,createdAt,status,conclusion` objects.
- Constants: `NIGHTLY_TITLE = "Patrol (nightly)"`, `FULL_RUN_TITLE = "Tests (full run)"`, `LATE_HOUR = 6`, `MAX_WAIT_MIN = 150`, `POLL_S = 120`.
- CLI, from env `EVENT`, `NIGHTLY`, `REPO`, `GITHUB_RUN_ID`, `GH_TOKEN`: writes `skip=true|false` to `$GITHUB_OUTPUT` and the reason to `$GITHUB_STEP_SUMMARY`.

- [ ] **Step 1: Write the failing tests:**

```python
"""#2645: when the nightly patrol runs (scripts/patrol_guard.py, pure part)."""
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import patrol_guard  # noqa: E402

NOW = datetime(2026, 12, 26, 3, 45, tzinfo=timezone.utc)       # 04:45 in Zurich
LATE = datetime(2026, 12, 26, 5, 0, tzinfo=timezone.utc)       # 06:00 in Zurich


def run(run_id=1, title="Patrol (nightly)", created="2026-12-26T01:00:00Z", status="completed", conclusion="success",
        event="workflow_dispatch"):
    return {"databaseId": run_id, "displayTitle": title, "createdAt": created, "status": status, "conclusion": conclusion, "event": event}


def verdict(now=NOW, event="workflow_dispatch", nightly=True, patrols=(), tests=()):
    return patrol_guard.decide(now, event, nightly, 99, list(patrols), list(tests))[0]


def test_decide_nothingElseRan_runs():
    assert verdict() == "run"


def test_decide_ownRunInTheList_runs():
    assert verdict(patrols=[run(99, status="in_progress", conclusion="")]) == "run"


def test_decide_secondTriggerTheSameNight_skips():
    assert verdict(patrols=[run()]) == "skip"
    assert verdict(event="schedule", patrols=[run()]) == "skip"


@pytest.mark.parametrize("other", [
    run(created="2026-12-25T22:59:00Z"),        # 23:59 in Zurich, the day before
    run(conclusion="cancelled"),
    run(title="Patrol (zuerich)"),              # a manual run is not the night's run
])
def test_decide_runsThatDoNotCount(other):
    assert verdict(patrols=[other]) == "run"


def test_decide_lateCron_skipsButLateDispatchRuns():
    assert verdict(now=LATE, event="schedule") == "skip"
    assert verdict(now=LATE) == "run"


def test_decide_fullTestRunActive_waits():
    assert verdict(tests=[run(5, "Tests (full run)", status="in_progress", conclusion="")]) == "wait"
    assert verdict(tests=[run(5, "Tests", status="queued", conclusion="", event="schedule")]) == "wait"


def test_decide_prTestsOrFinishedFullRun_runs():
    assert verdict(tests=[run(5, "fix: x", status="in_progress", conclusion="", event="pull_request"), run(6, "Tests (full run)")]) == "run"


def test_decide_manualRun_neverWaitsNorSkips():
    busy = [run(5, "Tests (full run)", status="in_progress", conclusion="")]
    assert verdict(nightly=False, patrols=[run()], tests=busy) == "run"
```

- [ ] **Step 2: Run** `python -m pytest tests/test_patrol_guard.py -q`. Expected: FAIL, no module `patrol_guard`.
- [ ] **Step 3: Implement.** `event == "schedule"` counts as nightly. Order: not nightly, late cron, already ran, tests active. `main` reads the runs with
  `gh run list --repo $REPO --workflow <file> --limit 100`, for `patrol.yml` and `tests.yml`. The late check applies once, at the start; while the
  verdict is `wait` it polls every `POLL_S` with a log line, and after `MAX_WAIT_MIN` it skips with a warning. A failing `gh` call fails the job.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(patrol): guard for one patrol per night, after the full test run (#2645)`

### Task 5: one composite action starts the GPU browser

**Files:** `.github/actions/gpu-browser/action.yml`, `.github/workflows/tests.yml`, `tests/select_tests.py`, `tests/test_select_tests.py`

- Create: `.github/actions/gpu-browser/action.yml`
- Modify: `.github/workflows/tests.yml`
- Modify: `tests/select_tests.py`
- Modify: `tests/test_select_tests.py`

**Interfaces:**
- Produces: `uses: ./.github/actions/gpu-browser` (after checkout, no inputs). Afterwards `PW_CDP_ENDPOINT` and `PW_CDP_RESTART` are in the job's env,
  and a software renderer has failed the step.

- [ ] **Step 1: Write the failing test:** in `test_select_tooling_changes_run_smoke_and_the_selector_unit_tests` add `".github/actions/gpu-browser/action.yml"` to the paths.
- [ ] **Step 2: Run** `python -m pytest tests/test_select_tests.py -q`. Expected: FAIL for the new path.
- [ ] **Step 3: Add the path** to `TOOLING` in `tests/select_tests.py`. Run again. Expected: PASS.
- [ ] **Step 4: Move the steps** "Start Chromium on the GPU (Windows)", "Start Chromium on the GPU" and "Check the browser renders on the GPU" with their comments and scripts
  **unchanged** into the action (`runs: using: composite`). Each gets `shell: bash`. Conditions become `runner.os == 'Windows'`, `runner.os == 'Linux'` and none:
  the `browser` job only runs when `gpu == 'true'`. In `tests.yml` one step replaces them: `uses: ./.github/actions/gpu-browser`. Remove the job env `GPU` only if nothing else reads it.
- [ ] **Step 5: Verify** that `git diff --color-moved` shows the scripts as moved. The PR's own `Tests` run must be green on a Linux and a Windows shard: say in the PR which.
- [ ] **Step 6: Commit** `ci(tests): start the GPU browser from a composite action (#2645)`

### Task 6: `patrol.yml`

**Files:** `.github/workflows/patrol.yml`, `tests/test_patrol.py`

- Create: `.github/workflows/patrol.yml`
- Modify: `tests/test_patrol.py`

**Interfaces:**
- Consumes: the CLIs of Tasks 3 and 4, the action of Task 5.

- [ ] **Step 1: Replace `test_no_workflow_runs_the_patrol`.** It forbids the word "patrol" in every workflow; its reason (#1248: the visual patrol
  `scripts/patrol.py` costs a vision review) still holds for that script, and #2645 asks for this one. New rule:

```python
def test_onlyTheNightlyWorkflowRunsAPatrol():
    workflows = {p.name: p.read_text(encoding="utf-8") for p in (Path(__file__).parents[1] / ".github" / "workflows").glob("*.yml")}
    assert not any("scripts/patrol.py" in text for text in workflows.values())       # #1248: the vision patrol stays manual
    assert [name for name, text in workflows.items() if "patrol_ci.py" in text] == ["patrol.yml"]
    nightly = workflows["patrol.yml"]
    assert "pull_request" not in nightly                                             # never a PR's code with the token
    assert nightly.count("secrets.ANOMALY_TOKEN") == 1 and "if: always()" in nightly
```

- [ ] **Step 2: Run** `python -m pytest tests/test_patrol.py -q`. Expected: FAIL, no `patrol.yml`.
- [ ] **Step 3: Write the workflow** (action pins as in `tests.yml`):

```yaml
name: Patrol

# #2645: the title is what scripts/patrol_guard.py counts as the night's run
run-name: ${{ (github.event_name == 'schedule' || inputs.nightly) && 'Patrol (nightly)' || format('Patrol ({0})', inputs.game) }}

on:
  workflow_dispatch:
    inputs:
      game:
        type: choice
        options: [both, zuerich, hochrhein]
        default: both
      radius:
        description: "Radius of the outermost loop in m (empty: 400 Zürich, 200 Hochrhein)"
        type: string
        default: ""
      loops:
        type: string
        default: "1"
      budget:
        description: "Minutes per game over all modes and loops, 1 to 30"
        type: string
        default: "25"
      pool:
        description: "GPU runner pool; a pool without a way to the service only fills the artifact"
        type: choice
        options: [any, windows, linux]
        default: any
      nightly:
        description: "The homelab timer's run: once per night, after the full test run"
        type: boolean
        default: false
  schedule:
    - cron: "30 3 * * *"   # fallback only, GitHub starts it hours late (docs/ci/nightly-timer.md)

permissions:
  contents: read

concurrency:
  group: patrol-${{ (github.event_name == 'schedule' || inputs.nightly) && 'nightly' || github.run_id }}
  cancel-in-progress: false

jobs:
  guard:
    runs-on: ubuntu-latest
    timeout-minutes: 170   # MAX_WAIT_MIN 150 plus slack
    permissions:
      contents: read
      actions: read
    outputs:
      skip: ${{ steps.check.outputs.skip }}
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683  # v4.2.2
      - id: check
        env:
          GH_TOKEN: ${{ github.token }}
          REPO: ${{ github.repository }}
          EVENT: ${{ github.event_name }}
          NIGHTLY: ${{ inputs.nightly }}
        run: python3 scripts/patrol_guard.py

  patrol:
    needs: guard
    if: needs.guard.outputs.skip != 'true'
    strategy:
      fail-fast: false
      matrix:
        game: ${{ fromJSON((inputs.game || 'both') == 'both' && '["zuerich","hochrhein"]' || format('["{0}"]', inputs.game)) }}
    runs-on: ${{ fromJSON(inputs.pool == 'windows' && '["self-hosted","gpu-windows"]' || inputs.pool == 'linux' && '["self-hosted","gpu-browser","Linux"]' || '["self-hosted","gpu-browser"]') }}
    timeout-minutes: 40
    defaults:
      run:
        shell: bash
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683  # v4.2.2
      - uses: ./.github/actions/gpu-browser
      - name: Patrol
        env:
          ANOMALY_TOKEN: ${{ secrets.ANOMALY_TOKEN }}
          GAME: ${{ matrix.game }}
          RADIUS: ${{ inputs.radius }}
          LOOPS: ${{ inputs.loops || '1' }}
          BUDGET: ${{ inputs.budget || '25' }}
        run: |
          python scripts/patrol_ci.py --game "$GAME" --radius "$RADIUS" --loops "$LOOPS" --budget "$BUDGET" \
            --out patrol-out --service https://anomaly.home.freaxnx01.ch
      - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02  # v4.6.2
        if: always()
        with:
          name: patrol-${{ matrix.game }}
          path: |
            patrol-out/summary.json
            patrol-out/*/findings.json
            patrol-out/*/sheet-*.jpg
          retention-days: 7
          if-no-files-found: warn
```

- [ ] **Step 4: Run** `python -m pytest tests/test_patrol.py -q`. Expected: PASS.
- [ ] **Step 5: Commit** `ci(patrol): nightly patrol for the Zürich PoC and Rhyflitzer (#2645)`

### Task 7: docs and the first runs

**Files:** `docs/ci/nightly-timer.md`, `poc/webgpu-zuerich/README.md`, `AGENT-NOTES.md`

- Modify: `docs/ci/nightly-timer.md`
- Modify: `poc/webgpu-zuerich/README.md`
- Modify: `AGENT-NOTES.md`

- [ ] **Step 1: `docs/ci/nightly-timer.md`**, new section "Nightly patrol (#2645)": the second timer dispatches at 04:45 Europe/Zurich
  `gh workflow run patrol.yml --ref main -f nightly=true`; same token; the guard's three rules; the network requirement and which pool has it.
- [ ] **Step 2: PoC README** ("Shots for review") and **AGENT-NOTES** ("Anomaly reports from Hochrhein"): how the nightly runs, and where to look
  (`gh run list --workflow patrol.yml`, the job summary, `GET /reports?game=<game>`). No changelog entry: players see no change.
- [ ] **Step 3: Commit** `docs(patrol): how the nightly patrol runs and where to look (#2645)`
- [ ] **Step 4: After the merge, by a person** (a new workflow can only be dispatched once it is on `main`): dispatch `game=zuerich`, then
  `game=hochrhein`. Check the artifact, the summary, the job time and `GET /reports?game=...`. Until the network opening exists, a green job with a warning is the expected result.
