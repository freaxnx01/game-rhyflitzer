"""#2445 Task 7: the ground colour maps' budget on the GPU browser -- the memory and build-step numbers the acceptance
asks for, with the real maps at the Limmatquai:

- the console stays empty while the maps load,
- a load -> unload -> reload cycle returns to the same renderer.info.memory counts (after one warm-up cycle that
  uploads the persistent coarse and far meshes once),
- the maps' textures are exactly the loaded tiles plus one: a page without any ground map request (every .gc.webp and
  ground-coarse.webp routed to 404) holds exactly `loaded + 1` fewer map textures than the page with them (it uploads the
  3 transparent placeholders instead, which the page with maps never binds), counted with the whole ring in view,
- no tile build step goes over 25 ms because of the maps (the upload and mip generation happen at the first draw,
  outside the counted build steps; the frame-time comparison against main is the review's screenshots, not this file).

Slow (Playwright): run in the foreground. With PW_CDP_ENDPOINT set, tests/conftest.py makes `chromium.launch` connect
to the GPU browser (#304); without it a local SwiftShader launch is blocked. The WebGL2 path (?webgl=1) runs on the CI
GPU runners; the WebGPU path is a hardware-bound check (PW_GPU_LOCAL_CHECKS=1, local GPU browser).
"""
import json
import math
import os
import re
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
GEOMETRY_NOISE = 3   # geometries two identical page loads may differ by (see the geometry assertion)
GROUND_PLACEHOLDERS = 3   # the ground materials that sample a map, each with its own 1 x 1 transparent stand-in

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


MAP_404 = re.compile(r"/data/(tiles/[^/]+\.gc\.webp|ground-coarse\.webp)$")


def routed_map_404(message):
    """Chrome logs every failed resource request as a console *error* with the request's URL as its location; the
    page itself only warns (zuerich-tile-fetch.js, main.js loadGroundCoarse). Exactly the 404s of the map requests
    routed away on purpose are expected -- as test_smoke.py filters its own routed 404s by URL -- nothing else."""
    url = message.location.get("url", "")
    return "status of 404" in message.text and MAP_404.search(url.split("?")[0]) is not None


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
    page.on("console", lambda m: None if m.type != "error" or (without_maps and routed_map_404(m)) else page.errors.append(m.text))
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


def go_to(page, pose):
    """Puts the car at `pose`, waits for the ring there and returns the page's state; its maxStepMs is this trip's own
    (the counter starts afresh here -- the page's own load, outside the cycle, is not what the step check measures)."""
    page.evaluate("window.__poc.tiles.resetMaxBuildMs()")
    page.evaluate("(pose) => window.__poc.setPose(pose)", pose)
    page.evaluate("window.__poc.settle()")
    page.wait_for_timeout(SETTLE_MS)
    return read_state(page)


def test_loadUnloadReload_returnsToTheSameCounts(browser_backend, server):
    browser, backend = browser_backend
    context, page = open_page(browser, server, backend)
    try:
        assert page.errors == [], page.errors
        # One warm-up cycle first: the meshes the page never disposes (the coarse ground and the far city of every tile)
        # are uploaded the first time they are drawn, and the start ring's are hidden behind its detail from
        # the first frame on -- the first trip away uploads them once (+75 geometries on the CI runner, textures
        # unchanged) and every later cycle returns to exactly the same counts. A leak grows with every cycle; the
        # measured cycle is the second one.
        go_to(page, FAR)
        start = go_to(page, START)

        far = go_to(page, FAR)
        assert not set(far["loaded"]) & set(start["loaded"]), "the far pose shares no tile with the start"

        back = go_to(page, START)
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


def view_whole_ring(page):
    """Holds the camera straight over the loaded ring, high enough that every loaded tile is in view, for a few frames.
    A texture reaches renderer.info.memory at its first draw (the maps upload there, outside the build steps), so from
    the car's own camera only the tiles in its view count -- 12 of 41 at the start; from up here every map is drawn."""
    grid = index["tile"]
    cells = [tuple(map(int, tile.split("_"))) for tile in page.evaluate("window.__poc.tiles.loaded")]
    x0 = grid["x0"] + min(i for i, _ in cells) * grid["size"]
    x1 = grid["x0"] + (max(i for i, _ in cells) + 1) * grid["size"]
    z0 = grid["z0"] + min(j for _, j in cells) * grid["size"]
    z1 = grid["z0"] + (max(j for _, j in cells) + 1) * grid["size"]
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    # the 55 degree vertical field of view over the larger half extent, with a margin; the camera's far plane is 6 km
    height = 1.2 * max(x1 - x0, z1 - z0) / 2 / math.tan(math.radians(55 / 2))
    ground = page.evaluate("([x, z]) => window.__poc.heightAt(x, z)", [cx, cz])
    page.evaluate("([e, t]) => window.__poc.lookFrom({x: e[0], y: e[1], z: e[2]}, {x: t[0], y: t[1], z: t[2]})",
                  [[cx, ground + height, cz + 1], [cx, ground, cz]])
    frames = page.evaluate("window.__poc.frames")
    page.wait_for_function("(n) => window.__poc.frames > n + 5", arg=frames, timeout=60000)
    wait_memory_stable(page)


def wait_memory_stable(page, quiet_samples=6, timeout_ms=90000):
    """Waits until the renderer's geometry and texture counts have not moved for `quiet_samples` samples half a second
    apart: the landmark models and far meshes that arrive late (one more geometry on one page than on the other) are
    in by then, so the two pages are counted in the same state."""
    page.wait_for_function(
        "() => Object.values(window.__poc.landmarks.state()).every((model) => model.status !== 'loading')", timeout=timeout_ms)
    last, quiet, waited = None, 0, 0
    while quiet < quiet_samples and waited < timeout_ms:
        page.wait_for_timeout(500)
        waited += 500
        memory = page.evaluate("window.__poc.tiles.memory()")
        current = (memory["geometries"], memory["textures"])
        quiet = quiet + 1 if current == last else 0
        last = current


def test_groundMapTextures_equalLoadedTilesPlusOne(browser_backend, server):
    browser, backend = browser_backend
    with_maps, page = open_page(browser, server, backend)
    try:
        view_whole_ring(page)
        with_state = read_state(page)
        assert page.errors == [], page.errors
    finally:
        with_maps.close()
    without_maps, page = open_page(browser, server, backend, without_maps=True)
    try:
        view_whole_ring(page)
        without_state = read_state(page)
        # the routed map 404s are filtered by URL in open_page (the page only warns about them); nothing else may differ
        assert page.errors == [], page.errors
        assert without_state["loaded"] == with_state["loaded"], "both pages load the same ring"
        maps = with_state["memory"]["textures"] - without_state["memory"]["textures"]
        # without the maps every ground mesh draws its material's transparent placeholder instead, one per material
        # (terrain, road surface, coarse: groundSample and createCoarseMaterial, zuerich-materials.js); with them every
        # drawn ground mesh binds its own map and no placeholder is ever uploaded -- the difference is the maps less those
        assert maps == len(with_state["loaded"]) + 1 - GROUND_PLACEHOLDERS, (
            f"{maps} ground map textures for {len(with_state['loaded'])} tiles: one per tile plus the coarse map, "
            f"less the {GROUND_PLACEHOLDERS} placeholders only the page without maps uploads"
        )
        # not ==: two page loads differ by one or two geometries either way (1999 vs 2001 locally, 2002 vs 2001 on the CI
        # runner, stable after the landmarks and the counts settle; cause not pinned down). A map that added geometry would
        # add at least one per tile (41 in the ring), so a few are noise and the guard stays sharp.
        assert abs(with_state["memory"]["geometries"] - without_state["memory"]["geometries"]) <= GEOMETRY_NOISE, (
            f"the maps add no geometry: {with_state['memory']} against {without_state['memory']}")
    finally:
        without_maps.close()
