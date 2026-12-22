"""#2472: the Zürich metre grid's road-edge gap -- with the grid on (K or the F3 switch) posts stand on the road edges
within 40 m, coloured by the gap between the road edge and the ground beside it (green up to 10 cm, yellow up to 30 cm,
red beyond, blue where the ground stands over the road), the F3 window reads the Fahrbahnrand line (gap at the car, mean
and max within the radius), and the grid state is remembered across a reload (localStorage zh-grid). Default off.

Slow (Playwright): run in the foreground. The WebGL2 page runs on CI; the WebGPU page is a local GPU-browser check
(PW_CDP_ENDPOINT and PW_GPU_LOCAL_CHECKS=1, see #1551 and tests/test_zuerich_metre_grid.py's docstring). The posts are
one instanced mesh with per-instance colours, read back through __poc.roadEdgeGap -- `roadGap()` is how far the car is
from the nearest drivable road, a different hook.
"""
import os
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

import poc_backends

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__poc?.ready === true"
READY_TIMEOUT = 180000
SETTLE_MS = 2500
ROOT = Path(__file__).resolve().parents[1]
LOCAL_GPU_CHECKS = "PW_GPU_LOCAL_CHECKS"
GRID = "() => window.__poc.grid"
POSTS = "() => window.__poc.roadEdgeGap"
WINDOW_TEXT = "() => document.getElementById('debugtext').textContent"
# gapColor (zuerich-road-gap.js, taken from #2422): the four colours a post can wear, as __poc.roadEdgeGap.colours()
# rounds them (three digits)
GREEN, YELLOW, RED, BLUE = [0.2, 0.9, 0.2], [1, 0.85, 0.1], [1, 0.15, 0.1], [0.2, 0.5, 1]
GAP_COLOURS = [GREEN, YELLOW, RED, BLUE]


@pytest.fixture(scope="module", params=poc_backends.BACKENDS)
def grid_page(request, server):
    backend = request.param
    if backend == "webgpu" and not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("the WebGPU path needs the GPU browser (set PW_CDP_ENDPOINT)")
    if backend == "webgpu" and os.environ.get(LOCAL_GPU_CHECKS) != "1":
        # #1551 I3, as in test_zuerich_metre_grid.py: the WebGPU page never gets ready in the CI runners' browsers, so the
        # WebGPU run is a local GPU-browser check; the WebGL2 run covers CI.
        pytest.skip(f"the WebGPU path is a hardware-bound check: runs only with {LOCAL_GPU_CHECKS}=1 (local GPU browser), not on CI runners")
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        context = browser.new_context(viewport={"width": 1024, "height": 640})
        if backend == "webgpu":
            poc_backends.route_repo(context, ROOT)
        page = context.new_page()
        page.backend = backend
        page.goto(poc_backends.page_url(backend, server))
        page.wait_for_function(READY, timeout=READY_TIMEOUT)
        problem = poc_backends.ready_problem(page, backend, os.environ)
        if problem:
            pytest.fail(problem, pytrace=False)
        page.wait_for_timeout(SETTLE_MS)   # let the start tiles and the first frames settle
        yield page
        context.close()
        browser.close()


def wait_frames(page, count, timeout=60000):
    frames = page.evaluate("window.__poc.frames")
    page.wait_for_function(f"(n) => window.__poc.frames > n + {count}", arg=frames, timeout=timeout)


def test_roadGap_defaultOff_noPosts(grid_page):
    page = grid_page
    assert page.evaluate(GRID) is False
    assert page.evaluate(f"{POSTS}.shown") is False
    assert page.evaluate(f"{POSTS}.count") == 0


def test_roadGap_gridOn_postsAndLine(grid_page):
    page = grid_page
    try:
        assert page.evaluate("() => window.__poc.state().spot") == "Limmatquai"   # the start spot stands on a road
        page.keyboard.press("KeyK")
        wait_frames(page, 3)   # the posts build in the frames after the key
        assert page.evaluate(f"{POSTS}.shown") is True
        assert page.evaluate(f"{POSTS}.count") > 0
        stats = page.evaluate(f"{POSTS}.stats()")
        assert stats["n"] > 0
        assert stats["max"] >= stats["near"], stats   # the max is over a set that includes the nearest sample
        # every drawn post wears one of the four gap colours (green / yellow / red / blue)
        colours = page.evaluate(f"{POSTS}.colours()")
        assert len(colours) > 0
        for colour in colours:
            assert colour in GAP_COLOURS, colour
        page.keyboard.press("F3")
        page.wait_for_function("() => document.getElementById('debugtext').textContent.includes('Fahrbahnrand')", timeout=10000)
        assert "Fahrbahnrand" in page.evaluate(WINDOW_TEXT)
    finally:
        if page.evaluate(GRID):
            page.keyboard.press("KeyK")
        wait_frames(page, 2)
        assert page.evaluate(GRID) is False
        if page.is_visible("#debug"):
            page.keyboard.press("F3")
        assert page.evaluate(f"{POSTS}.shown") is False


def test_roadGap_remembered_afterReload(grid_page):
    page = grid_page
    page.evaluate("() => { window.__poc.grid = true; }")
    page.reload()
    page.wait_for_function(READY, timeout=READY_TIMEOUT)
    wait_frames(page, 3)
    assert page.evaluate(GRID) is True, "the grid is remembered across the reload"
    assert page.locator("#debug-grid").is_checked() is True
    assert page.evaluate(f"{POSTS}.shown") is True
    assert page.evaluate(f"{POSTS}.count") > 0
    page.keyboard.press("KeyK")
    page.reload()
    page.wait_for_function(READY, timeout=READY_TIMEOUT)
    wait_frames(page, 3)
    assert page.evaluate(GRID) is False
    assert page.evaluate(f"{POSTS}.shown") is False


def test_roadGap_gridOff_hidesPosts(grid_page):
    page = grid_page
    page.keyboard.press("KeyK")
    wait_frames(page, 3)
    assert page.evaluate(f"{POSTS}.shown") is True
    page.keyboard.press("F3")
    page.wait_for_function("() => document.getElementById('debugtext').textContent.includes('Fahrbahnrand')", timeout=10000)
    page.keyboard.press("KeyK")
    wait_frames(page, 2)
    assert page.evaluate(f"{POSTS}.shown") is False
    # the window refresh drops the road-edge line with the grid
    page.wait_for_function("() => !document.getElementById('debugtext').textContent.includes('Fahrbahnrand')", timeout=10000)
    page.keyboard.press("F3")   # leave the window as the test found it
    assert page.is_hidden("#debug")
