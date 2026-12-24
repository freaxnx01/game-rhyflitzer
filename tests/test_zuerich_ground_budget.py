"""#2445 Task 7: the ground colour maps' budget on the GPU browser -- the memory and build-step numbers the acceptance
asks for, with the real maps at the Limmatquai:

- the console stays empty while the maps load,
- a load -> unload -> reload cycle returns to the same renderer.info.memory counts,
- the maps' textures are exactly the loaded tiles plus one: a page without any ground map request (every .gc.webp and
  ground-coarse.webp routed to 404) holds exactly `loaded + 1` fewer textures than the page with them,
- no tile build step goes over 25 ms because of the maps (the upload and mip generation happen at the first draw,
  outside the counted build steps; the frame-time comparison against main is the review's screenshots, not this file).

Slow (Playwright): run in the foreground. With PW_CDP_ENDPOINT set, tests/conftest.py makes `chromium.launch` connect
to the GPU browser (#304); without it a local SwiftShader launch is blocked. The WebGL2 path (?webgl=1) runs on the CI
GPU runners; the WebGPU path is a hardware-bound check (PW_GPU_LOCAL_CHECKS=1, local GPU browser).
"""
import json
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
MAX_STEP_MS = 25

index = json.loads((ROOT / "poc/webgpu-zuerich/data/index.json").read_text(encoding="utf-8"))
START = index["start"]
# a pose whose whole load ring shares no tile with the start's (the frame is 11.5 km wide, the load ring 1.5 km)
FAR = {"x": index["tile"]["x0"] + 1.5 * index["tile"]["size"], "z": index["tile"]["z0"] + 1.5 * index["tile"]["size"], "th": 0}


@pytest.fixture(scope="module", params=poc_backends.BACKENDS)
def browser_backend(request):
    backend = request.param
    if backend == "webgpu" and not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("the WebGPU path needs the GPU browser (set PW_CDP_ENDPOINT)")
    if backend == "webgpu" and os.environ.get(LOCAL_GPU_CHECKS) != "1":
        pytest.skip(f"the WebGPU path is a hardware-bound check: runs only with {LOCAL_GPU_CHECKS}=1 (local GPU browser), not on CI runners")
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        yield browser, backend
        browser.close()


def open_page(browser, server, backend, without_maps=False):
    """The rendered page at the start (Limmatquai); `without_maps` fails every ground map request, so the page runs
    exactly as it did before this part -- the difference in texture counts is then the maps' own."""
    context = browser.new_context(viewport={"width": 1024, "height": 640})
    if backend == "webgpu":
        poc_backends.route_repo(context, ROOT)
    if without_maps:
        context.route("**/data/tiles/*.gc.webp", lambda route: route.fulfill(status=404, body=""))
        context.route("**/data/ground-coarse.webp", lambda route: route.fulfill(status=404, body=""))
    page = context.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: page.errors.append(m.text) if m.type == "error" else None)
    page.goto(poc_backends.page_url(backend, server))
    page.wait_for_function(READY, timeout=READY_TIMEOUT)
    problem = poc_backends.ready_problem(page, backend, os.environ)
    if problem:
        pytest.fail(problem, pytrace=False)
    page.wait_for_timeout(SETTLE_MS)
    page.evaluate("window.__poc.settle()")
    page.wait_for_timeout(SETTLE_MS)
    return context, page


def read_state(page):
    """{ memory, loaded, maxStepMs } of the page as it stands."""
    return {
        "memory": page.evaluate("window.__poc.tiles.memory()"),
        "loaded": sorted(page.evaluate("window.__poc.tiles.loaded")),
        "maxStepMs": page.evaluate("window.__poc.tiles.stats().maxStepMs")
    }


def test_loadUnloadReload_returnsToTheSameCounts(browser_backend, server):
    browser, backend = browser_backend
    context, page = open_page(browser, server, backend)
    try:
        start = read_state(page)
        assert page.errors == [], page.errors

        page.evaluate("(pose) => window.__poc.setPose(pose)", FAR)
        page.evaluate("window.__poc.settle()")
        page.wait_for_timeout(SETTLE_MS)
        far = read_state(page)
        assert not set(far["loaded"]) & set(start["loaded"]), "the far pose shares no tile with the start"

        page.evaluate("(pose) => window.__poc.setPose(pose)", START)
        page.evaluate("window.__poc.settle()")
        page.wait_for_timeout(SETTLE_MS)
        back = read_state(page)
        assert back["loaded"] == start["loaded"], "the start ring is loaded again"
        assert back["memory"] == start["memory"], (
            f"a load, unload, reload cycle moved the renderer's counts: {start['memory']} -> {back['memory']}"
        )
        assert far["maxStepMs"] <= MAX_STEP_MS, f"a tile build step took {far['maxStepMs']} ms"
        assert back["maxStepMs"] <= MAX_STEP_MS, f"a tile build step took {back['maxStepMs']} ms"
        assert page.errors == [], page.errors
        print(f"\nBUDGET {backend}: memory {start['memory']}, {len(start['loaded'])} tiles, "
              f"max step {max(far['maxStepMs'], back['maxStepMs']):.1f} ms")
    finally:
        context.close()


def test_groundMapTextures_equalLoadedTilesPlusOne(browser_backend, server):
    browser, backend = browser_backend
    with_maps, page = open_page(browser, server, backend)
    try:
        with_state = read_state(page)
        assert page.errors == [], page.errors
    finally:
        with_maps.close()
    without_maps, page = open_page(browser, server, backend, without_maps=True)
    try:
        without_state = read_state(page)
        # the failed requests are logged warnings, not errors; nothing else may differ
        assert page.errors == [], page.errors
        assert without_state["loaded"] == with_state["loaded"], "both pages load the same ring"
        maps = with_state["memory"]["textures"] - without_state["memory"]["textures"]
        assert maps == len(with_state["loaded"]) + 1, (
            f"{maps} ground map textures for {len(with_state['loaded'])} tiles: one per tile plus the coarse map"
        )
        assert with_state["memory"]["geometries"] == without_state["memory"]["geometries"], "the maps add no geometry"
    finally:
        without_maps.close()
