# Zürich `cutting_ends_shots.py` runs again: implementation plan (#2672)

**Goal:** `poc/webgpu-zuerich/tools/cutting_ends_shots.py` runs again, and a CI test catches the next break of this kind.

**Architecture:** The tool hands its own argparse namespace to `patrol_shots.open_page`, which reads `args.game` and
`args.report_service`. The tool's `parse_args` sets both as fixed defaults. A test without a browser runs the tool's shot
pass, and the test map selects it when either tool changes.

**Tech stack:** Python 3, argparse, pytest, `unittest.mock`.

**Spec:** `docs/superpowers/specs/2026-12-26-zuerich-cutting-ends-shots-design.md`

## Global constraints

- Do not change `poc/webgpu-zuerich/tools/patrol_shots.py`: the nightly patrol runs it.
- The test builds its arguments with the tool's own `parse_args`, never with a hand-made namespace.
- Do not stub `playwright` in `sys.modules`: CI installs it, and a stub would leak into other tests of the same process.
- No changelog entry: a developer tool, nothing changes on the page.

## Review focus

- `ANOMALY_TOKEN` set in the shell: the tool must not put it into the page (second test).
- A new attribute read in `open_page` later: the first test must fail, and CI must select it (Steps 1 and 5).

### Task 1: The tool sets what `open_page` reads (TDD)

**Files:** `poc/webgpu-zuerich/tools/cutting_ends_shots.py`, `tests/test_cutting_ends_shots.py`, `tests/test-map.json`

- [ ] **Step 1: Write the failing test.** Create `tests/test_cutting_ends_shots.py`:

```python
"""#2672: the cutting-end look gate (poc/webgpu-zuerich/tools/cutting_ends_shots.py) hands its own arguments to
patrol_shots.open_page. This runs its shot pass on a mocked browser -- no GPU -- so an attribute open_page starts to read
and the tool does not set fails here. The real shots need the GPU browser (PW_CDP_ENDPOINT)."""
import importlib.util
from pathlib import Path
from unittest.mock import MagicMock

import pytest

ROOT = Path(__file__).resolve().parents[1]
SPOT = {"id": "4687956:1:0", "end": "from", "kind": "named", "x": 1.0, "z": 2.0, "th": 0.5}


def load_tool():
    path = ROOT / "poc" / "webgpu-zuerich" / "tools" / "cutting_ends_shots.py"
    spec = importlib.util.spec_from_file_location("cutting_ends_shots", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def browser():
    """A browser whose page answers every evaluate with a hardware renderer name, so open_page's guard lets it pass."""
    mock = MagicMock()
    mock.new_context.return_value.new_page.return_value.evaluate.return_value = "AMD Radeon Vega 11"
    return mock


def test_shootPass_ownArguments_opensThePocAndTakesTheShot(browser, tmp_path):
    tool = load_tool()
    args = tool.parse_args(["--out", str(tmp_path)])
    names, errors = tool.shoot_pass(browser, "http://h:1", [SPOT], tmp_path, args)
    assert (names, errors) == (["4687956-1-0-from-after.png"], [])
    page = browser.new_context.return_value.new_page.return_value
    assert page.goto.call_args.args == ("http://h:1/poc/webgpu-zuerich/?webgl=1",)


def test_shootPass_tokenInTheEnvironment_neverReachesThePage(browser, tmp_path, monkeypatch):
    monkeypatch.setenv("ANOMALY_TOKEN", "secret")
    tool = load_tool()
    tool.shoot_pass(browser, "http://h:1", [SPOT], tmp_path, tool.parse_args(["--out", str(tmp_path)]))
    browser.new_context.return_value.add_init_script.assert_not_called()
```

- [ ] **Step 2: Run it and see it fail.**

Run: `python -m pytest tests/test_cutting_ends_shots.py -q`
Expected: 2 failed, both with `AttributeError: 'Namespace' object has no attribute 'game'`.

- [ ] **Step 3: Fix the tool.** In `parse_args` of `poc/webgpu-zuerich/tools/cutting_ends_shots.py`, insert this
  directly before `return ap.parse_args(argv)`:

```python
    ap.set_defaults(game="zuerich", report_service=None)   # #2672: patrol_shots.open_page reads both; nothing is reported
```

- [ ] **Step 4: Run it and see it pass.**

Run: `python -m pytest tests/test_cutting_ends_shots.py -q`
Expected: 2 passed.

- [ ] **Step 5: Map both tools to the test.** In `tests/test-map.json`, add these entries next to the
  `scripts/patrol.py` one:

```json
  "poc/webgpu-zuerich/tools/patrol_shots.py": ["test_cutting_ends_shots.py"],
  "poc/webgpu-zuerich/tools/cutting_ends_shots.py": ["test_cutting_ends_shots.py"],
```

- [ ] **Step 6: Check the selection.**

Run: `echo poc/webgpu-zuerich/tools/patrol_shots.py | python tests/select_tests.py select`
Expected: the list contains `tests/test_cutting_ends_shots.py`.

- [ ] **Step 7: Run the related tests.**

Run: `python -m pytest tests/test_cutting_ends_shots.py tests/test_patrol_shots_report.py tests/test_select_tests.py tests/test_poc_backends.py -q`
Expected: all pass.

- [ ] **Step 8: Commit and push.**

```bash
git add poc/webgpu-zuerich/tools/cutting_ends_shots.py tests/test_cutting_ends_shots.py tests/test-map.json
git commit -m "fix(poc): Zürich cutting_ends_shots.py sets what open_page reads (#2672)"
git push
```
