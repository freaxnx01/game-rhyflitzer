"""#304: the pure parts of scripts/gpu_browser_check.py (no browser: the pipeline has no GPU browser)."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import gpu_browser_check as gc  # noqa: E402

VEGA = "ANGLE (AMD, AMD Radeon Vega 11 Graphics (radeonsi, raven, LLVM 15.0.6, DRM 3.49, 6.8.12), OpenGL ES 3.2 Mesa 22.3.6)"
SWIFT = "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)"
ENV = {"PW_CDP_ENDPOINT": "http://gpu.example:9223"}


def _never(*args, **kwargs):
    raise AssertionError("must not be called")


def test_classify_renderer_real_gpu_is_gpu():
    assert gc.classify_renderer(VEGA) == "gpu"
    assert gc.classify_renderer("ANGLE (Intel, Mesa Intel(R) UHD Graphics (JSL), OpenGL ES 3.2)") == "gpu"


def test_classify_renderer_software_markers_and_missing_webgl_are_software():
    assert gc.classify_renderer(SWIFT) == "software"
    assert gc.classify_renderer("llvmpipe (LLVM 15.0.6, 256 bits)") == "software"
    assert gc.classify_renderer("softpipe") == "software"
    assert gc.classify_renderer("Google SwiftShader") == "software"
    assert gc.classify_renderer("Microsoft Basic Render Driver (Software)") == "software"
    assert gc.classify_renderer(None) == "software"


def test_check_is_off_without_endpoint_and_never_touches_a_browser():
    for env in ({}, {"PW_CDP_ENDPOINT": "   "}):
        result = gc.check(env, probe=_never, version=_never, renderer=_never)
        assert result == {"endpoint": None, "reachable": False, "browser": None,
                          "renderer": None, "error": None, "verdict": "off"}


def test_check_unreachable_when_the_probe_fails():
    result = gc.check(ENV, probe=lambda e: False, version=_never, renderer=_never)
    assert result["verdict"] == "unreachable" and result["endpoint"] == "http://gpu.example:9223"
    assert result["reachable"] is False


def test_check_unreachable_with_error_when_the_cdp_connect_fails():
    def boom(endpoint):
        raise RuntimeError("connect_over_cdp: Timeout 30000ms exceeded")
    result = gc.check(ENV, probe=lambda e: True, version=lambda e: "Chrome/141.0", renderer=boom)
    assert result["verdict"] == "unreachable"
    assert result["reachable"] is True and result["browser"] == "Chrome/141.0"
    assert "Timeout 30000ms" in result["error"]


def test_check_gpu_and_software_verdicts():
    gpu = gc.check(ENV, probe=lambda e: True, version=lambda e: "Chrome/141.0", renderer=lambda e: VEGA)
    assert gpu["verdict"] == "gpu" and gpu["renderer"] == VEGA and gpu["error"] is None
    soft = gc.check(ENV, probe=lambda e: True, version=lambda e: "Chrome/141.0", renderer=lambda e: SWIFT)
    assert soft["verdict"] == "software"
    no_webgl = gc.check(ENV, probe=lambda e: True, version=lambda e: None, renderer=lambda e: None)
    assert no_webgl["verdict"] == "software" and no_webgl["browser"] is None


def test_exit_codes():
    assert gc.EXIT_CODES == {"gpu": 0, "software": 1, "unreachable": 2, "off": 3}


def test_report_lines_name_verdict_endpoint_renderer_and_error():
    result = {"endpoint": "http://gpu.example:9223", "reachable": True, "browser": "Chrome/141.0",
              "renderer": None, "error": "boom", "verdict": "unreachable"}
    lines = gc.report_lines(result)
    assert lines[0] == "GPU browser: unreachable"
    text = "\n".join(lines)
    assert "http://gpu.example:9223" in text and "Chrome/141.0" in text and "boom" in text


def test_main_json_off_prints_one_object_and_returns_3(monkeypatch, capsys):
    monkeypatch.delenv("PW_CDP_ENDPOINT", raising=False)
    assert gc.main(["--json"]) == 3
    data = json.loads(capsys.readouterr().out)
    assert data["verdict"] == "off"
    assert set(data) == {"endpoint", "reachable", "browser", "renderer", "error", "verdict"}


def test_read_version_tolerates_a_trailing_slash_and_a_dead_endpoint():
    assert gc.read_version("http://127.0.0.1:9/", timeout=0.5) is None
