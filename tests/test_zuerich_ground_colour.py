"""#2445 Task 5: the aerial ground colour reaches the GPU on both backends -- the spec's first-task check.

Two neighbouring tiles of the Zürich start (the tile the car stands in and its east neighbour) get synthetic
one-colour maps routed over their baked .gc.webp -- one solid red, one solid blue -- and the camera is held above
each tile's centre. If the per-object texture swap (texture(placeholder, uv).onObjectUpdate, zuerich-materials.js)
did not reach the GPU, both tiles would keep today's procedural colour and the two shots would not differ; the
fallback is then one ground material per tile from the material cache, and the PR must say so.

The map-less tiles around them (the rest of the ring, their map requests routed to 404) keep today's look, so the
page still renders with a failed map.

Slow (Playwright): run in the foreground. With PW_CDP_ENDPOINT set, tests/conftest.py makes `chromium.launch` connect
to the GPU browser (#304); without it a local SwiftShader launch is blocked. The WebGL2 path (?webgl=1) runs on the
CI GPU runners; the WebGPU path is a hardware-bound check (PW_GPU_LOCAL_CHECKS=1, local GPU browser) and skips on
browsers that never composite a WebGPU canvas into a screenshot (#2420).
"""
import io
import json
import os
from pathlib import Path

import pytest
from PIL import Image
from playwright.sync_api import sync_playwright

import poc_backends

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__poc?.ready === true"
READY_TIMEOUT = 180000
SETTLE_MS = 2500
ROOT = Path(__file__).resolve().parents[1]
HIDE_HUD = ".hud, #loading-overlay, #spot-label { visibility: hidden !important; }"
LOCAL_GPU_CHECKS = "PW_GPU_LOCAL_CHECKS"
CAMERA_AGL = 250          # metres over the ground, looking at the tile centre: the frame shows only that tile
LOOK_AHEAD = 60           # metres the eye sits south of the centre, so a straight-down view never degenerates

index = json.loads((ROOT / "poc/webgpu-zuerich/data/index.json").read_text(encoding="utf-8"))
GRID = index["tile"]


def tile_of(x, z):
    i = int((x - GRID["x0"]) // GRID["size"])
    j = int((z - GRID["z0"]) // GRID["size"])
    return (i, j)


def tile_centre(cell):
    i, j = cell
    return (GRID["x0"] + (i + 0.5) * GRID["size"], GRID["z0"] + (j + 0.5) * GRID["size"])


START_TILE = tile_of(index["start"]["x"], index["start"]["z"])
NEIGHBOUR = (START_TILE[0] + 1, START_TILE[1])          # the east neighbour, loaded with the start ring
assert index["tiles"]["_".join(map(str, NEIGHBOUR))].get("gnd"), "the neighbour tile has no baked map"


def solid_webp(rgb):
    image = Image.new("RGB", (512, 512), rgb)
    buffer = io.BytesIO()
    image.save(buffer, format="WEBP", quality=80)
    return buffer.getvalue()


RED_MAP = solid_webp((255, 0, 0))
BLUE_MAP = solid_webp((0, 0, 255))


@pytest.fixture(scope="module", params=poc_backends.BACKENDS)
def ground_page(request, server):
    backend = request.param
    if backend == "webgpu" and not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("the WebGPU path needs the GPU browser (set PW_CDP_ENDPOINT)")
    if backend == "webgpu" and os.environ.get(LOCAL_GPU_CHECKS) != "1":
        pytest.skip(f"the WebGPU path is a hardware-bound check: runs only with {LOCAL_GPU_CHECKS}=1 (local GPU browser), not on CI runners")
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        context = browser.new_context(viewport={"width": 1024, "height": 640})
        if backend == "webgpu":
            poc_backends.route_repo(context, ROOT)   # first: everything from the repo files ...
        # ... then the synthetic maps over the two tiles' baked ones (the later registration wins)
        context.route(f"**/data/tiles/{START_TILE[0]}_{START_TILE[1]}.gc.webp",
                      lambda route: route.fulfill(status=200, body=RED_MAP, content_type="image/webp"))
        context.route(f"**/data/tiles/{NEIGHBOUR[0]}_{NEIGHBOUR[1]}.gc.webp",
                      lambda route: route.fulfill(status=200, body=BLUE_MAP, content_type="image/webp"))
        page = context.new_page()
        page.backend = backend
        page.errors = []
        page.on("pageerror", lambda e: page.errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: page.errors.append(m.text) if m.type == "error" else None)
        page.goto(poc_backends.page_url(backend, server))
        page.wait_for_function(READY, timeout=READY_TIMEOUT)
        problem = poc_backends.ready_problem(page, backend, os.environ)
        if problem:
            pytest.fail(problem, pytrace=False)
        page.wait_for_timeout(SETTLE_MS)
        yield page
        context.close()
        browser.close()


def wait_frames(page, count, timeout=60000):
    frames = page.evaluate("window.__poc.frames")
    page.wait_for_function(f"(n) => window.__poc.frames > n + {count}", arg=frames, timeout=timeout)


def shot_of(page, cell, tmp_path=None):
    """A screenshot of the tile's ground, the camera held over its centre and looking down."""
    cx, cz = tile_centre(cell)
    ground = page.evaluate("([x, z]) => window.__poc.heightAt(x, z)", [cx, cz])
    # lookFrom takes {x, y, z} objects (main.js); arrays make the held camera NaN and every frame throw
    page.evaluate("([e, t]) => window.__poc.lookFrom({x: e[0], y: e[1], z: e[2]}, {x: t[0], y: t[1], z: t[2]})",
                  [[cx, ground + CAMERA_AGL, cz + LOOK_AHEAD], [cx, ground, cz]])
    wait_frames(page, 3)
    box = page.locator("#canvas-container canvas").bounding_box()
    clip = {"x": box["x"], "y": box["y"], "width": box["width"], "height": box["height"]}
    png = page.screenshot(clip=clip)
    if tmp_path:
        (tmp_path / f"ground-{cell[0]}_{cell[1]}-{page.backend}.png").write_bytes(png)
    return png


def red_blue_tilt(png):
    """mean(r) - mean(b) of the shot: how much redder than bluer the ground reads."""
    image = Image.open(io.BytesIO(png)).convert("RGB")
    pixels = list(image.getdata())
    count = len(pixels)
    mean_r = sum(p[0] for p in pixels) / count
    mean_b = sum(p[2] for p in pixels) / count
    return mean_r - mean_b


PRESENT_PROBE = """async () => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  canvas.style.cssText = 'position:fixed;left:0;top:0;width:64px;height:64px;z-index:2147483647';
  document.body.appendChild(canvas);
  const device = await (await navigator.gpu.requestAdapter()).requestDevice();
  const context = canvas.getContext('webgpu');
  context.configure({ device, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'opaque' });
  for (let i = 0; i < 3; i++) {
    const encoder = device.createCommandEncoder();
    encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear',
      clearValue: { r: 1, g: 0, b: 0, a: 1 }, storeOp: 'store' }] }).end();
    device.queue.submit([encoder.finish()]);
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  canvas.id = 'present-probe';
}"""


def webgpu_canvas_presents(page):
    page.evaluate(PRESENT_PROBE)
    shot = page.screenshot(clip={"x": 0, "y": 0, "width": 64, "height": 64})
    page.evaluate("() => document.getElementById('present-probe').remove()")
    r, g, b = Image.open(io.BytesIO(shot)).convert("RGB").getpixel((32, 32))
    return r > 200 and g < 60 and b < 60


def test_twoTiles_showTheirOwnMapColour_eachOnTheGPU(ground_page, tmp_path):
    page = ground_page
    if page.backend == "webgpu" and not webgpu_canvas_presents(page):
        pytest.skip("this browser does not composite WebGPU canvases into screenshots (a plain WebGPU clear stays invisible, #2420)")
    assert page.errors == [], page.errors
    loaded = page.evaluate("window.__poc.tiles.loaded")
    for cell in [START_TILE, NEIGHBOUR]:
        assert f"{cell[0]}_{cell[1]}" in loaded, f"{cell} is not loaded"
    page.evaluate("window.__poc.waitTiles()")
    page.add_style_tag(content=HIDE_HUD)

    red = red_blue_tilt(shot_of(page, START_TILE, tmp_path))
    blue = red_blue_tilt(shot_of(page, NEIGHBOUR, tmp_path))
    print(f"\nGROUND {page.backend}: red tile tilt {red:.1f}, blue tile tilt {blue:.1f}")
    assert red - blue >= 30, (
        f"the per-object texture swap did not reach the GPU: the red tile ({red:.1f}) and the blue tile ({blue:.1f}) "
        "read the same -- use one ground material per tile from the material cache and say so in the PR"
    )
    assert page.errors == [], page.errors
