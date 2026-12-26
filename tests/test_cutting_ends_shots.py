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