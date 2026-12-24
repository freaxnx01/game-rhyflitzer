"""#2381: the scripts that need Chromium use the GPU browser or stop. No browser is started here."""
import importlib
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import shots  # noqa: E402

# the entry point of each script behind its argument checks (run() where main() first looks for ffmpeg)
STARTS = {
    "shots": lambda script, out: script.run([], None),
    "patrol": lambda script, out: script.run(None, {}),
    "campath_video": lambda script, out: script.run(None),
    "attract_video": lambda script, out: script.run(None),
    "attract_stills": lambda script, out: script.main([]),
    "tlm_compare": lambda script, out: script.main(["--zip", str(out / "missing.zip"), "--out", str(out / "x.json")]),
    "perfprobe": lambda script, out: script.main(["--out", str(out / "perf")]),
    "school_videos": lambda script, out: script.run([], None),
}


@pytest.mark.parametrize("name", STARTS)
def test_script_without_a_gpu_browser_exits_before_it_serves(name, monkeypatch, tmp_path):
    if name == "tlm_compare":
        pytest.importorskip("shapely")
    monkeypatch.delenv("PW_CDP_ENDPOINT", raising=False)
    monkeypatch.delenv("PW_CDP_FALLBACKS", raising=False)
    monkeypatch.setattr(shots, "serve", lambda endpoint: pytest.fail("served without a GPU browser"))
    script = importlib.import_module(name)
    with pytest.raises(SystemExit) as stop:
        STARTS[name](script, tmp_path)
    assert "no GPU browser (PW_CDP_ENDPOINT is not set)" in str(stop.value)
    assert list(tmp_path.iterdir()) == []


def test_shots_list_needs_no_gpu_browser(monkeypatch, capsys):
    monkeypatch.delenv("PW_CDP_ENDPOINT", raising=False)
    assert shots.main(["--list"]) == 0
    assert "dsm-sisseln" in capsys.readouterr().out


def test_no_script_can_start_a_software_chromium():
    banned = re.compile(r"chromium\.launch\(|use-angle=swiftshader|enable-unsafe-swiftshader")
    guilty = [str(path.relative_to(ROOT)) for path in sorted((ROOT / "scripts").rglob("*.py"))
              if banned.search(path.read_text(encoding="utf-8"))]
    assert guilty == [], "use gpu_browser.require_endpoint and gpu_browser.connect (tests/gpu_browser.py)"


def test_no_tool_connects_past_the_lease():
    """#2458: a raw connect_over_cdp puts a second full-world page on a busy GPU browser and gets Chrome OOM-killed."""
    allowed = {"scripts/gpu_browser_check.py",   # a health check must work on a busy browser
               "tools/load_peak.py"}             # async API, inside gpu_browser.leased_endpoint
    files = [path for folder in ("scripts", "tools", "poc") for path in sorted((ROOT / folder).rglob("*.py"))]
    raw = {path.relative_to(ROOT).as_posix() for path in files if "connect_over_cdp(" in path.read_text(encoding="utf-8")}
    assert raw - allowed == set(), "use gpu_browser.connect or gpu_browser.leased_endpoint (tests/gpu_browser.py)"
    assert "gpu_browser.leased_endpoint(" in (ROOT / "tools/load_peak.py").read_text(encoding="utf-8")
