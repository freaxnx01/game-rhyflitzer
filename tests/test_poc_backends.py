"""#1708: the pure parts of tests/poc_backends.py (no browser): the routed https origin's files, the PoC URLs, the guards."""
from pathlib import Path

import poc_backends as pb

ROOT = Path(__file__).resolve().parents[1]


def test_content_type_knownExtensions_matchTheStaticServer():
    assert pb.content_type(Path("a/index.html")) == "text/html; charset=utf-8"
    assert pb.content_type(Path("a/main.js")) == "text/javascript; charset=utf-8"
    assert pb.content_type(Path("a/tool.mjs")) == "text/javascript; charset=utf-8"
    assert pb.content_type(Path("a/index.json")) == "application/json"
    assert pb.content_type(Path("a/car.glb")) == "model/gltf-binary"
    assert pb.content_type(Path("a/8_5.zth")) == "application/octet-stream"
    assert pb.content_type(Path("a/draco.wasm")) == "application/wasm"
    assert pb.content_type(Path("a/wall.JPG")) == "image/jpeg"
    assert pb.content_type(Path("a/poc.css")) == "text/css; charset=utf-8"


def test_content_type_unknownExtension_isOctetStream():
    assert pb.content_type(Path("a/LICENSE")) == "application/octet-stream"


def test_repo_file_pocPage_isTheIndexHtml():
    assert pb.repo_file(ROOT, "https://poc.test/poc/webgpu-zuerich/") == ROOT / "poc/webgpu-zuerich/index.html"


def test_repo_file_queryAndEncoding_areIgnored():
    assert pb.repo_file(ROOT, "https://poc.test/poc/webgpu-zuerich/data/index.json?v=2#x") == ROOT / "poc/webgpu-zuerich/data/index.json"
    assert pb.repo_file(ROOT, "https://poc.test/poc/webgpu%2Dzuerich/js/main.js") == ROOT / "poc/webgpu-zuerich/js/main.js"


def test_repo_file_missingFile_isNone():
    assert pb.repo_file(ROOT, "https://poc.test/poc/webgpu-zuerich/data/tiles/99_99.zth") is None


def test_repo_file_pathOutsideTheRepo_isNone():
    assert pb.repo_file(ROOT, "https://poc.test/../../etc/passwd") is None
    assert pb.repo_file(ROOT, "https://poc.test/poc/%2e%2e/%2e%2e/%2e%2e/etc/passwd") is None


def test_page_url_webgl_isTheHttpOriginWithWebglOne():
    assert pb.page_url("webgl", "http://10.0.0.1:8000") == "http://10.0.0.1:8000/poc/webgpu-zuerich/?webgl=1"
    assert pb.page_url("webgl", "http://h:1", "rt=1000&rb=1000") == "http://h:1/poc/webgpu-zuerich/?webgl=1&rt=1000&rb=1000"


def test_page_url_webgpu_isTheRoutedHttpsOriginWithoutWebgl():
    assert pb.page_url("webgpu", "http://h:1") == "https://poc.test/poc/webgpu-zuerich/"
    assert pb.page_url("webgpu", "http://h:1", "rt=1000&rb=1000") == "https://poc.test/poc/webgpu-zuerich/?rt=1000&rb=1000"


def test_page_url_unknownBackend_raises():
    try:
        pb.page_url("canvas2d", "http://h:1")
    except ValueError as error:
        assert "canvas2d" in str(error)
    else:
        raise AssertionError("no ValueError")


def test_software_gl_problem_hardwareRenderer_isNone():
    assert pb.software_gl_problem("ANGLE (AMD, Vega 11, OpenGL 4.6)", {}) is None


def test_software_gl_problem_swiftshader_isAMessageNamingTheRenderer():
    problem = pb.software_gl_problem("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))", {})
    assert "SwiftShader Device" in problem and "PW_ALLOW_SOFTWARE_GL=1" in problem and "PW_CDP_ENDPOINT" in problem


def test_software_gl_problem_allowed_isNone():
    assert pb.software_gl_problem("llvmpipe (LLVM 15.0.7, 256 bits)", {"PW_ALLOW_SOFTWARE_GL": "1"}) is None


GOOD_ADAPTER = {"present": True, "fallback": False, "vendor": "amd", "architecture": "gcn-5", "description": "", "secure": True}


def test_adapter_problem_realAdapter_isNone():
    assert pb.adapter_problem(GOOD_ADAPTER) is None


def test_adapter_problem_noSecureContext_saysSo():
    assert "secure context" in pb.adapter_problem({**GOOD_ADAPTER, "secure": False, "present": False})


def test_adapter_problem_noAdapter_saysSo():
    assert "no WebGPU adapter" in pb.adapter_problem({**GOOD_ADAPTER, "present": False})


def test_adapter_problem_fallbackAdapter_failsEvenWhenSoftwareGlIsAllowed():
    problem = pb.adapter_problem({**GOOD_ADAPTER, "fallback": True, "vendor": "google", "architecture": "swiftshader"})
    assert "fallback" in problem and "swiftshader" in problem


def test_adapter_problem_softwareAdapterNotMarkedFallback_fails():
    assert pb.adapter_problem({**GOOD_ADAPTER, "description": "llvmpipe (LLVM 15)"}) is not None
    assert pb.adapter_problem({**GOOD_ADAPTER, "vendor": "mesa", "architecture": "lavapipe"}) is not None


def test_backend_problem_webgpu_isNone():
    assert pb.backend_problem("webgpu") is None


def test_backend_problem_otherBackend_namesIt():
    assert "webgl" in pb.backend_problem("webgl")
    assert "None" in pb.backend_problem(None)


class FakePage:
    """Answers page.evaluate with what a page of the given kind would report."""

    def __init__(self, adapter=None, backend=None, renderer=""):
        self.answers = {pb.ADAPTER_INFO: adapter, pb.PAGE_BACKEND: backend, pb.GL_RENDERER: renderer}

    def evaluate(self, script):
        return self.answers[script]


def test_goto_problem_webglRun_checksNothing():
    assert pb.goto_problem(FakePage(), "webgl") is None


def test_goto_problem_webgpuRun_checksTheAdapter():
    assert pb.goto_problem(FakePage(adapter=GOOD_ADAPTER), "webgpu") is None
    assert "fallback" in pb.goto_problem(FakePage(adapter={**GOOD_ADAPTER, "fallback": True}), "webgpu")


def test_ready_problem_webgpuRun_refusesAPageOnWebgl_evenWhenSoftwareGlIsAllowed():
    assert pb.ready_problem(FakePage(backend="webgpu"), "webgpu", {}) is None
    assert pb.ready_problem(FakePage(backend="webgl"), "webgpu", {"PW_ALLOW_SOFTWARE_GL": "1"}) is not None


def test_ready_problem_webglRun_refusesSoftwareUnlessAllowed():
    swiftshader = FakePage(renderer="ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))")
    assert pb.ready_problem(swiftshader, "webgl", {}) is not None
    assert pb.ready_problem(swiftshader, "webgl", {"PW_ALLOW_SOFTWARE_GL": "1"}) is None


def patrol_shots():
    import importlib.util
    spec = importlib.util.spec_from_file_location("patrol_shots", ROOT / "poc/webgpu-zuerich/tools/patrol_shots.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_patrol_shots_pageUrl_defaultIsWebglAndWebgpuIsTheRoutedOrigin():
    tool = patrol_shots()
    assert tool.page_url("http://h:1", tool.parse_args(["--out", "x"])) == "http://h:1/poc/webgpu-zuerich/?webgl=1&r=400&warp=6"
    assert tool.page_url("http://h:1", tool.parse_args(["--out", "x", "--webgpu"])) == "https://poc.test/poc/webgpu-zuerich/?r=400&warp=6"
