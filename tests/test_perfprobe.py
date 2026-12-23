"""#550: the pure parts of scripts/perfprobe.py (no browser; wait_for_quiet gets a page stub)."""
import sys
import time
from pathlib import Path

import pytest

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


def test_summary_table_labels_the_fps_and_renders_skipped_scenes():
    res = {"phone": {"ready_ms": 5000, "loaded_ms": 61000, "bytes": 14_000_000, "heap_mb": 410,
                     "scenes": {"sisseln": {"fps": 0.6, "calls": 900, "triangles": 2_100_000, "phys_ms": 4.2},
                                "hideout": {"skipped": "hideout() is null"},
                                "props": {"fps": 0.8, "calls": 700, "triangles": 1_500_000, "phys_ms": 3.0}}}}
    table = perfprobe.summary_table(res)
    assert "fps (GPU browser)" in table and "SwiftShader" not in table
    assert "| phone |" in table and "61.0 s" in table and "14.0 MB" in table
    assert "skipped" in table and "900" in table


def test_measure_webgl_off_closes_its_context_and_not_the_shared_browser(monkeypatch):
    import hermetic_api
    calls = []

    class Page:
        def on(self, *args): pass
        def goto(self, *args, **kwargs): raise RuntimeError("stop here")

    class Context:
        def add_init_script(self, script): calls.append(script)
        def new_page(self): return Page()
        def close(self): calls.append("context closed")

    class Browser:
        def new_context(self, **kwargs): return Context()
        def close(self): calls.append("browser closed")

    monkeypatch.setattr(hermetic_api, "route_gallery", lambda context: None)
    with pytest.raises(RuntimeError, match="stop here"):
        perfprobe.measure_webgl_off(Browser(), "http://x")
    assert calls == [perfprobe.WEBGL_OFF, "context closed"]


def test_cli_requires_out_and_rejects_unknown_profiles():
    with pytest.raises(SystemExit):
        perfprobe.parse_args([])
    with pytest.raises(SystemExit):
        perfprobe.parse_args(["--out", "/tmp/x", "--profile", "toaster"])
    args = perfprobe.parse_args(["--out", "/tmp/x"])
    assert args.profile == ["baseline", "laptop", "phone"]


def test_wait_for_quiet_waits_out_a_download_still_in_flight():
    """#550: a lone long download (the hideout's lazy Eiffel tower) must hold wait_for_quiet until it lands,
    whatever the last completion recency was -- its bytes are dropped by the context.close() right after."""
    activity = {"outstanding": {"eiffel.glb"}}
    pumps = []

    class Page:
        def wait_for_timeout(self, ms):
            pumps.append(ms)
            if len(pumps) == 3:   # the download lands on the third pump
                activity["outstanding"].discard("eiffel.glb")

    perfprobe.wait_for_quiet(Page(), activity)
    assert activity["outstanding"] == set()
    assert len(pumps) == 3


def test_wait_for_quiet_returns_at_once_when_nothing_is_in_flight():
    activity = {"outstanding": set()}
    pumps = []

    class Page:
        def wait_for_timeout(self, ms):
            pumps.append(ms)

    perfprobe.wait_for_quiet(Page(), activity)
    assert pumps == []


def test_wait_for_quiet_gives_up_on_a_stuck_download_at_the_cap(monkeypatch):
    monkeypatch.setattr(perfprobe, "QUIET_CAP_S", 0.2)
    activity = {"outstanding": {"never-lands.glb"}}
    pumps = []

    class Page:
        def wait_for_timeout(self, ms):
            pumps.append(ms)
            time.sleep(0.05)

    perfprobe.wait_for_quiet(Page(), activity)
    assert "never-lands.glb" in activity["outstanding"]   # it gave up on the stuck request instead of hanging
    assert pumps


def test_no_workflow_runs_the_probe():
    workflows = Path(__file__).parents[1] / ".github" / "workflows"
    assert not any("perfprobe" in p.read_text(encoding="utf-8") for p in workflows.glob("*.yml"))
