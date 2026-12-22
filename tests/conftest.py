import http.server
import os
import socket
import threading
from functools import partial
from pathlib import Path

import pytest
from playwright.sync_api import Browser, BrowserType

import context_loss
import fixture_server
import gpu_browser
import hermetic_api
import menu_flat
import mute_audio
import visual_runs

ROOT = Path(__file__).parents[1]

# #324: the GPU browser (#304), opt-in via PW_CDP_ENDPOINT; resolved once per session in pytest_configure
GPU = {"endpoint": None, "launch": None}
# #332: records every session that launched a browser; wraps whatever BrowserType.launch is current (after the GPU patch)
RUNS = visual_runs.Collector()
RUN_HOOK = {"launch": None}
# every locally started browser is muted (the maintainer's desktop runs the tests)
MUTE_HOOK = {"launch": None}
# #348: every new browser context answers the production /api/gallery, so no test reaches the deployed API
API_HOOK = {"new_context": None, "new_page": None}
# #747: every new browser context logs a lost WebGL context on stderr, so a context loss is not mistaken for a game bug
LOSS_HOOK = {"new_context": None, "new_page": None}


def start_ready(hook="sim"):
    """JS predicate: the world is loaded and the start car is ready. #840 keeps the start bar disabled while the
    default glTF car (#830) loads, so '#worldstatus has text' alone lets a test press a disabled button."""
    return ("() => window.__mm && window.__mm." + hook + " && document.querySelector('#worldstatus')?.textContent"
            " && !window.__mm.stage2?.().pending"   # #2200 B3: the world is complete only once stage 2 has built the far houses
            " && (() => { const id = window.__mm.carsel?.().id, d = id && window.__mm.vehicles?.()[id];"
            " return !!d && (!d.gltf || ['ready', 'failed'].includes(window.__mm.gltfVehicle(d.gltf.id).state)); })()")


def _install_gpu_hook(config):
    endpoint, warning = gpu_browser.resolve_endpoint(os.environ)
    if warning:
        config.issue_config_time_warning(pytest.PytestConfigWarning(warning), stacklevel=2)
    if endpoint is None:
        if not gpu_browser.software_allowed(os.environ):   # no SwiftShader: a browser test without a GPU browser fails fast
            BrowserType.launch = gpu_browser.blocked_launch(BrowserType.launch, gpu_browser.local_launch_reason(os.environ, warning))
        return
    GPU["endpoint"], GPU["launch"] = endpoint, BrowserType.launch
    # the restart command belongs to the primary browser; a fallback that was chosen at start-up is not restarted
    primary = gpu_browser.endpoint_from(os.environ)
    restart = gpu_browser.restart_from(os.environ) if endpoint == primary else None
    fallbacks = [e for e in [primary, *gpu_browser.fallbacks_from(os.environ)] if e != endpoint]
    BrowserType.launch = gpu_browser.remote_launch(endpoint, BrowserType.launch, restart=restart, fallbacks=fallbacks)


def _install_api_hook():
    API_HOOK["new_context"], API_HOOK["new_page"] = Browser.new_context, Browser.new_page
    Browser.new_context = menu_flat.flat_new_context(hermetic_api.hermetic_new_context(Browser.new_context))   # #2492: the start menu's sub-rows stay open for every test
    Browser.new_page = menu_flat.flat_new_page(hermetic_api.hermetic_new_page(Browser.new_page))


def _remove_api_hook():
    if API_HOOK["new_context"] is None:
        return
    Browser.new_context, Browser.new_page = API_HOOK["new_context"], API_HOOK["new_page"]
    API_HOOK["new_context"] = API_HOOK["new_page"] = None


def _install_loss_hook():
    LOSS_HOOK["new_context"], LOSS_HOOK["new_page"] = Browser.new_context, Browser.new_page
    Browser.new_context = context_loss.logging_new_context(Browser.new_context)
    Browser.new_page = context_loss.logging_new_page(Browser.new_page)


def _remove_loss_hook():
    if LOSS_HOOK["new_context"] is None:
        return
    Browser.new_context, Browser.new_page = LOSS_HOOK["new_context"], LOSS_HOOK["new_page"]
    LOSS_HOOK["new_context"] = LOSS_HOOK["new_page"] = None


def pytest_configure(config):
    _install_api_hook()
    _install_loss_hook()
    MUTE_HOOK["launch"] = BrowserType.launch
    BrowserType.launch = mute_audio.muted_launch(BrowserType.launch)   # innermost: only local launches, not the remote GPU browser
    _install_gpu_hook(config)
    RUNS.start()
    RUN_HOOK["launch"] = BrowserType.launch
    BrowserType.launch = visual_runs.counting_launch(RUNS, BrowserType.launch)


def pytest_unconfigure(config):
    if RUN_HOOK["launch"] is not None:
        BrowserType.launch = RUN_HOOK["launch"]
        RUN_HOOK["launch"] = None
    if GPU["launch"] is not None:
        BrowserType.launch = GPU["launch"]
        GPU["endpoint"] = GPU["launch"] = None
    if MUTE_HOOK["launch"] is not None:
        BrowserType.launch = MUTE_HOOK["launch"]
        MUTE_HOOK["launch"] = None
    _remove_loss_hook()
    _remove_api_hook()


def pytest_collection_modifyitems(items):
    """#1763: a test module may define `collection_order(item)`; its tests then run in that order (stable, other modules keep theirs).
    The Zürich page tests use it to run the tests that share a page together, so one world is alive on the GPU browser at a time."""
    keys = {}
    for item in items:
        order = getattr(getattr(item, "module", None), "collection_order", None)
        if order:
            keys[item] = (item.module.__name__, order(item))
    modular = sorted((i for i in items if i in keys), key=lambda i: keys[i][1])
    slots = iter(modular)
    items[:] = [next(slots) if item in keys else item for item in items]


def pytest_report_header(config):
    return f"GPU browser: {GPU['endpoint'] or 'off'}"


def pytest_runtest_logstart(nodeid, location):
    RUNS.begin(nodeid)


def pytest_runtest_logfinish(nodeid, location):
    RUNS.end()


def pytest_runtest_logreport(report):
    RUNS.report(report.nodeid, report.when, report.outcome, report.duration)


def pytest_sessionfinish(session, exitstatus):
    if hasattr(session.config, "workerinput"):   # an xdist worker: the controller sees no launches
        return
    lines = visual_runs.finish_session(RUNS, os.environ, GPU["endpoint"], ROOT / ".test-runs")
    reporter = session.config.pluginmanager.get_plugin("terminalreporter")
    for line in lines:
        reporter.write_line(line) if reporter else print(line)


@pytest.fixture(scope="session")
def server():
    bind, host = gpu_browser.bind_for(GPU["endpoint"])
    s = socket.socket(); s.bind((bind, 0)); port = s.getsockname()[1]; s.close()
    handler = partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    httpd = fixture_server.FixtureHTTPServer((bind, port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://{host}:{port}"
    httpd.shutdown()


class _CorsHandler(http.server.SimpleHTTPRequestHandler):
    """The game page and the world host are different origins in production, so the fixture host allows cross-origin reads."""

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def log_message(self, *args):
        pass


@pytest.fixture(scope="session")
def world_host(tmp_path_factory):
    """#167: a local world host serving a temp directory (worlds/<id>/..., api/worlds/<id>). Yields (url, root)."""
    if gpu_browser.is_remote(GPU["endpoint"]):   # #879: worlds.js honours ?worldhost= only on a localhost page (a guard, kept)
        pytest.skip("?worldhost= needs a localhost page; the GPU browser on another machine opens a LAN address")
    root = tmp_path_factory.mktemp("worldhost")
    bind, host = gpu_browser.bind_for(GPU["endpoint"])
    s = socket.socket(); s.bind((bind, 0)); port = s.getsockname()[1]; s.close()
    httpd = fixture_server.FixtureHTTPServer((bind, port), partial(_CorsHandler, directory=str(root)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://{host}:{port}", root
    httpd.shutdown()
