"""#2418: the Zürich PoC's debug metre grid -- K toggles it (default off, no modifiers, no auto-repeat), the F3 debug
window's switch follows the key and vice versa without copying the panel, the jump search field swallows a typed k,
and the grid changes the drawn pixels: more cyan (1 m) and amber (10 m) ones with it on. Runs on both backends.

Slow (Playwright): run in the foreground. With PW_CDP_ENDPOINT set, tests/conftest.py makes `chromium.launch` connect
to the GPU browser (#304); without it the WebGL2 page runs under local SwiftShader, which PW_ALLOW_SOFTWARE_GL=1
allows knowingly, and the WebGPU page is skipped (poc_backends refuses a fallback adapter). The look gate -- three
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
LABELS = {"de": "Raster 1 m / 10 m (K)", "en": "Grid 1 m / 10 m (K)"}


@pytest.fixture(scope="module", params=poc_backends.BACKENDS)
def grid_page(request, server):
    backend = request.param
    if backend == "webgpu" and not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("the WebGPU path needs the GPU browser (set PW_CDP_ENDPOINT)")
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        context = browser.new_context(viewport={"width": 1024, "height": 640})
        if backend == "webgpu":
            poc_backends.route_repo(context, ROOT)
        page = context.new_page()
        page.backend = backend
        page.goto(poc_backends.page_url(backend, server, "rt=1000&rb=1000"))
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


def test_grid_changesPixels(grid_page, tmp_path):
    page = grid_page
    assert page.evaluate("() => window.__poc.state().spot") == "Limmatquai"   # spot 1: standing on a road
    page.evaluate("() => window.__poc.waitTiles()")
    wait_frames(page, 2)
    page.add_style_tag(content=HIDE_HUD)   # the HUD's own pixels must not weigh in
    box = page.locator("#canvas-container canvas").bounding_box()
    clip = {"x": box["x"], "y": box["y"], "width": box["width"], "height": box["height"]}
    off = page.screenshot(clip=clip)
    page.keyboard.press("KeyK")
    wait_frames(page, 3)   # the grid must be in the drawn frames, not in the keydown alone
    on = page.screenshot(clip=clip)
    assert on != off
    off_cyan, off_amber = grid_colours(off)
    on_cyan, on_amber = grid_colours(on)
    print(f"\nGRID {page.backend}: cyan {off_cyan} -> {on_cyan}, amber {off_amber} -> {on_amber}")
    assert on_cyan - off_cyan >= 50, (off_cyan, on_cyan)
    assert on_amber - off_amber >= 50, (off_amber, on_amber)
    (tmp_path / f"metre-grid-on-{page.backend}.png").write_bytes(on)
    page.keyboard.press("KeyK")   # leave the grid as the test found it: off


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
