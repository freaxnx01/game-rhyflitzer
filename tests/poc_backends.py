"""#1708: the Zürich PoC on either renderer backend, for the page tests and the patrol tool.

`webgl`: the LAN http origin of tests/conftest.py's server with ?webgl=1, as before. `webgpu`: WebGPU needs a secure context, which
a LAN http origin is not, so the page is opened on https://poc.test and every request to that origin is answered from the repo files
by Playwright's routing (route_repo). No certificate, no server: the browser never reaches poc.test over the network.

The guards return a message (or None) so the tests can pytest.fail with it and the tools can refuse with it:
software_gl_problem on the WebGL2 path (PW_ALLOW_SOFTWARE_GL=1 relaxes it), adapter_problem and backend_problem on the WebGPU path
(nothing relaxes them: a fallback or software adapter, or a page that rendered through WebGL2, never counts as a WebGPU run).
"""
import re
from pathlib import Path
from urllib.parse import unquote, urlparse

ORIGIN = "https://poc.test"
POC_PATH = "/poc/webgpu-zuerich/"
BACKENDS = ("webgl", "webgpu")
SOFTWARE = re.compile(r"swiftshader|llvmpipe|lavapipe|softpipe", re.I)

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".wasm": "application/wasm",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".ktx2": "image/ktx2",
}
OCTET_STREAM = "application/octet-stream"   # .zth tiles, .bin and anything unknown

GL_RENDERER = """() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown';
}"""

# isFallbackAdapter moved from GPUAdapter to GPUAdapterInfo; Chrome 153 has it on info (and leaves description empty)
ADAPTER_INFO = """async () => {
  const secure = window.isSecureContext;
  if (!navigator.gpu) return { secure, present: false };
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return { secure, present: false };
  const info = adapter.info || {};
  return { secure, present: true, fallback: Boolean(info.isFallbackAdapter ?? adapter.isFallbackAdapter),
           vendor: info.vendor || '', architecture: info.architecture || '', device: info.device || '', description: info.description || '' };
}"""
PAGE_BACKEND = "() => window.__poc?.backend ?? null"


def content_type(path):
    return CONTENT_TYPES.get(Path(path).suffix.lower(), OCTET_STREAM)


def repo_file(root, url):
    """The file under `root` that `url` on ORIGIN names (a directory: its index.html), or None if missing or outside `root`."""
    root = Path(root).resolve()
    relative = unquote(urlparse(url).path).lstrip("/")
    candidate = (root / relative).resolve()
    if candidate != root and root not in candidate.parents:
        return None
    if candidate.is_dir():
        candidate = candidate / "index.html"
    return candidate if candidate.is_file() else None


def route_repo(target, root):
    """Answers every request to ORIGIN on `target` (a page or a browser context) from the files under `root`; 404 for the rest."""
    def answer(route):
        path = repo_file(root, route.request.url)
        if path is None:
            route.fulfill(status=404, body="")
            return
        route.fulfill(status=200, body=path.read_bytes(), content_type=content_type(path))
    target.route(f"{ORIGIN}/**", answer)


def page_url(backend, server, query=""):
    """The PoC's URL: on `server` with ?webgl=1 for webgl, on the routed ORIGIN without it for webgpu; `query` is appended."""
    if backend not in BACKENDS:
        raise ValueError(f"unknown backend {backend!r}; one of {', '.join(BACKENDS)}")
    params = (["webgl=1"] if backend == "webgl" else []) + ([query] if query else [])
    base = (server if backend == "webgl" else ORIGIN) + POC_PATH
    return base + ("?" + "&".join(params) if params else "")


def software_gl_problem(renderer, env):
    """Why a WebGL2 run on `renderer` must not proceed, or None. PW_ALLOW_SOFTWARE_GL=1 lets a software renderer through knowingly."""
    if env.get("PW_ALLOW_SOFTWARE_GL") == "1" or not SOFTWARE.search(renderer or ""):
        return None
    hint = "" if env.get("PW_CDP_ENDPOINT") else " (GPU browser not set: set PW_CDP_ENDPOINT or PW_ALLOW_SOFTWARE_GL=1)"
    return f"software WebGL renderer {renderer!r}{hint}; set PW_ALLOW_SOFTWARE_GL=1 to run on it knowingly"


def adapter_problem(info):
    """Why the WebGPU adapter `info` (ADAPTER_INFO's result) is not a real GPU, or None."""
    if not info.get("secure"):
        return "the page is not a secure context, so it has no navigator.gpu (open it on the routed https origin)"
    if not info.get("present"):
        return "no WebGPU adapter: the browser needs --enable-unsafe-webgpu (and Vulkan) on a real GPU"
    names = " ".join(str(info.get(key, "")) for key in ("vendor", "architecture", "device", "description"))
    if info.get("fallback") or SOFTWARE.search(names):
        return f"fallback/software WebGPU adapter ({names.strip() or 'no name'}, isFallbackAdapter {info.get('fallback')}); not a WebGPU run"
    return None


def backend_problem(backend):
    """Why the page's renderer backend (window.__poc.backend) is not WebGPU, or None."""
    if backend == "webgpu":
        return None
    return f"the page renders through {backend!r}, not WebGPU (three's WebGPURenderer fell back, or the page is on ?webgl=1)"


def adapter_info(page):
    return page.evaluate(ADAPTER_INFO)


def gl_renderer(page):
    return page.evaluate(GL_RENDERER)


def page_backend(page):
    return page.evaluate(PAGE_BACKEND)


def goto_problem(page, backend):
    """Right after the goto, before the page builds anything: why the run must not go on, or None (WebGPU: the adapter)."""
    return adapter_problem(adapter_info(page)) if backend == "webgpu" else None


def ready_problem(page, backend, env):
    """Once the page is ready: why the run must not go on, or None (WebGPU: the page's backend; WebGL2: a software renderer)."""
    if backend == "webgpu":
        return backend_problem(page_backend(page))
    return software_gl_problem(gl_renderer(page), env)
