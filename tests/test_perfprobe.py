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
