"""#2418: the Zürich PoC's debug metre grid -- K toggles it (default off, no modifiers, no auto-repeat), the F3 debug
window's switch follows the key and vice versa without copying the panel, the jump search field swallows a typed k,
and the grid changes the drawn pixels: more cyan (1 m) and amber (10 m) ones with it on. Runs on both backends.

Slow (Playwright): run in the foreground. With PW_CDP_ENDPOINT set, tests/conftest.py makes `chromium.launch` connect
to the GPU browser (#304); without it a local SwiftShader launch is blocked, and the WebGPU page is skipped (poc_backends refuses a fallback adapter). The look gate -- three
1920x1080 views judged by a person on the GPU browser -- is not this file's business.
"""
import io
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
HIDE_HUD = ".hud, #loading-overlay { visibility: hidden !important; }"
GRID = "() => window.__poc.grid"
SPOT_LABEL = "() => document.getElementById('spot-label').textContent"
NOTES = {"de": {"on": "Raster an", "off": "Raster aus"}, "en": {"on": "Grid on", "off": "Grid off"}}
HINTS = {"de": "Raster", "en": "Grid"}
LOCAL_GPU_CHECKS = "PW_GPU_LOCAL_CHECKS"
WEBGPU_CHECKS = "PW_WEBGPU_CHECKS"   # #2510: the Windows runners composite WebGPU
LABELS = {"de": "Raster 1 m / 10 m (K)", "en": "Grid 1 m / 10 m (K)"}


@pytest.fixture(scope="module", params=poc_backends.BACKENDS)
def grid_page(request, server):
    backend = request.param
    if backend == "webgpu" and not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("the WebGPU path needs the GPU browser (set PW_CDP_ENDPOINT)")
    if backend == "webgpu" and os.environ.get(LOCAL_GPU_CHECKS) != "1" and os.environ.get(WEBGPU_CHECKS) != "1":
        # #1551 I3, as in test_poc_webgpu_zuerich.py: the WebGPU page never gets ready in the CI runners' browsers (setup times out
        # at 180 s on gpu-cirrus and gpu-odroid), so the WebGPU run is a local GPU-browser check; the WebGL2 run covers CI.
        pytest.skip(f"the WebGPU path is a hardware-bound check: runs only with {LOCAL_GPU_CHECKS}=1 or {WEBGPU_CHECKS}=1 (a browser that composites WebGPU)")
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


def test_grid_defaultOff_keyToggles(grid_page):
    page = grid_page
    assert page.evaluate(GRID) is False
    page.keyboard.press("KeyK")
    assert page.evaluate(GRID) is True
    assert page.evaluate(SPOT_LABEL) == NOTES[page.evaluate("window.GG_LANG")]["on"]
    page.keyboard.press("KeyK")
    assert page.evaluate(GRID) is False
    assert page.evaluate(SPOT_LABEL) == NOTES[page.evaluate("window.GG_LANG")]["off"]


def test_grid_debugSwitch_followsKey(grid_page):
    page = grid_page
    page.keyboard.press("F3")
    assert page.is_visible("#debug")
    assert page.locator("#debug-grid").is_checked() is False
    page.keyboard.press("KeyK")
    assert page.evaluate(GRID) is True
    assert page.locator("#debug-grid").is_checked() is True
    page.click("#debug-grid")   # the row stops propagation: the panel must not copy its lines
    assert page.locator("#debug-grid").is_checked() is False
    assert page.evaluate(GRID) is False
    assert page.text_content("#debugnote") == ""
    page.keyboard.press("F3")   # leave the window as the test found it
    assert page.is_hidden("#debug")


def test_grid_jumpField_ignoresK(grid_page):
    page = grid_page
    page.keyboard.press("KeyJ")
    assert page.is_visible("#jump")
    page.keyboard.type("k")
    assert page.input_value("#jump-q") == "k"
    assert page.evaluate(GRID) is False
    page.keyboard.press("Escape")
    assert page.is_hidden("#jump")


def grid_colours(png):
    """The cyan-ish and amber-ish pixel counts of a shot: tone mapping shifts the material colours, the hues stay."""
    image = Image.open(io.BytesIO(png)).convert("RGB")
    cyan = amber = 0
    for r, g, b in image.getdata():
        if b > 80 and b > r + 30 and g > r + 20:
            cyan += 1
        elif r > 120 and r > b + 40 and g > b + 20:
            amber += 1
    return cyan, amber


# #2420: a plain WebGPU clear to red on a canvas of its own, then a screenshot of it. The Windows GPU runners' headless Chrome
# (gpu-desktop-*, AMD RDNA3, a real adapter) never composites a WebGPU canvas: neither this clear nor the PoC's frames reach a
# screenshot or a 2D drawImage readback (all page background, #0b0d12), while WebGL2 canvases do. There no WebGPU pixel test can
# see anything, so it is skipped with this reason instead of failing on byte-identical shots.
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
    """Whether a WebGPU canvas shows up in this browser's screenshots at all (see PRESENT_PROBE)."""
    page.evaluate(PRESENT_PROBE)
    shot = page.screenshot(clip={"x": 0, "y": 0, "width": 64, "height": 64})
    page.evaluate("() => document.getElementById('present-probe').remove()")
    r, g, b = Image.open(io.BytesIO(shot)).convert("RGB").getpixel((32, 32))
    return r > 200 and g < 60 and b < 60


def test_grid_changesPixels(grid_page, tmp_path):
    page = grid_page
    if page.backend == "webgpu" and not webgpu_canvas_presents(page):
        pytest.skip("this browser does not composite WebGPU canvases into screenshots (a plain WebGPU clear stays invisible, #2420)")
    assert page.evaluate("() => window.__poc.state().spot") == "Limmatquai"   # spot 1: standing on a road
    page.evaluate("() => window.__poc.waitTiles()")
    wait_frames(page, 2)
    page.add_style_tag(content=HIDE_HUD)   # the HUD's own pixels must not weigh in
    box = page.locator("#canvas-container canvas").bounding_box()
    clip = {"x": box["x"], "y": box["y"], "width": box["width"], "height": box["height"]}
    off = page.screenshot(clip=clip)
    try:
        page.keyboard.press("KeyK")
        wait_frames(page, 3)   # the grid must be in the drawn frames, not in the keydown alone
        on = page.screenshot(clip=clip)
    finally:
        page.evaluate("() => { window.__poc.grid = false; }")   # leave the grid as the test found it, also when it fails (#2420)
    assert on != off
    off_cyan, off_amber = grid_colours(off)
    on_cyan, on_amber = grid_colours(on)
    print(f"\nGRID {page.backend}: cyan {off_cyan} -> {on_cyan}, amber {off_amber} -> {on_amber}")
    assert on_cyan - off_cyan >= 50, (off_cyan, on_cyan)
    assert on_amber - off_amber >= 50, (off_amber, on_amber)
    (tmp_path / f"metre-grid-on-{page.backend}.png").write_bytes(on)


def test_grid_strings_follow_the_language_toggle(grid_page):
    page = grid_page
    assert page.locator("#hint-grid span").text_content() == HINTS[page.evaluate("window.GG_LANG")]
    other = "de" if page.evaluate("window.GG_LANG") == "en" else "en"
    page.evaluate("(lang) => window.ggSetLang(lang)", other)
    assert page.locator("#hint-grid span").text_content() == HINTS[other]
    assert page.text_content("#debug-grid-label") == LABELS[other]
    page.keyboard.press("KeyK")
    assert page.evaluate(SPOT_LABEL) == NOTES[other]["on"]
    page.keyboard.press("KeyK")
    assert page.evaluate(SPOT_LABEL) == NOTES[other]["off"]
    page.evaluate("(lang) => window.ggSetLang(lang)", "en" if other == "de" else "de")   # back for the next run
