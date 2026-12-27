"""#2217: the Zürich PoC's touch controls -- stick and gas drive the car, the reset button works, and nothing overlaps.

Slow (Playwright): run in the foreground on the GPU browser. has_touch without is_mobile makes the pointer coarse, as in
tests/test_touch_controls.py.
"""
import os

import pytest
from playwright.sync_api import sync_playwright

import poc_backends

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__poc?.ready === true"
READY_TIMEOUT = 180000
T = 60000
TABLET = {"width": 1280, "height": 800}
CONTROLS = ["#tStick", "#tG", "#tB", "#tR"]
HUD = ["#map-mini", ".cluster", "#credit", "#debug", "#fountain-btn", "#fountain-panel"]
# two synthetic pointers at once are a pair of thumbs; Playwright's own tap cannot hold two
PTR = """([sel, type, id, dx]) => { const el = document.querySelector(sel), r = el.getBoundingClientRect();
  el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', bubbles: true, cancelable: true,
    clientX: r.left + r.width / 2 + dx, clientY: r.top + r.height / 2 })); }"""
BOXES = """(sels) => Object.fromEntries(sels.map((s) => { const b = document.querySelector(s).getBoundingClientRect();
  return [s, b.width ? [b.left, b.top, b.right, b.bottom] : null]; }))"""


def ptr(page, sel, kind, pointer_id, dx=0):
    page.evaluate(PTR, [sel, kind, pointer_id, dx])


def overlap(a, b):
    return not (a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1])


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        yield b
        b.close()


@pytest.fixture(scope="module")
def touch_page(server, browser):
    context = browser.new_context(viewport=TABLET, has_touch=True, locale="de-CH")
    page = context.new_page()
    page.goto(poc_backends.page_url("webgl", server, "rt=1000&rb=1000&debug=1"))
    page.wait_for_function(READY, timeout=READY_TIMEOUT)
    problem = poc_backends.software_gl_problem(poc_backends.gl_renderer(page), os.environ)
    if problem:
        pytest.fail(problem, pytrace=False)
    yield page
    context.close()


def test_stick_and_gas_drive_and_release_zeroes(touch_page):
    page = touch_page
    ptr(page, "#tG", "pointerdown", 1)
    page.wait_for_function("() => window.__poc.state().speed > 5", timeout=T)
    before = page.evaluate("window.__poc.state().heading")
    ptr(page, "#tStick", "pointerdown", 2)
    ptr(page, "#tStick", "pointermove", 2, dx=56)
    held = page.evaluate("window.__poc.touch()")
    page.wait_for_function("(th) => window.__poc.state().heading > th + 0.05", arg=before, timeout=T)   # right = heading grows
    ptr(page, "#tStick", "pointerup", 2)
    ptr(page, "#tG", "pointerup", 1)
    assert held == {"x": 1, "y": 0, "g": 1, "b": 0}
    assert page.evaluate("window.__poc.touch()") == {"x": 0, "y": 0, "g": 0, "b": 0}


def test_brake_reverses_and_the_reset_button_stops_the_car(touch_page):
    page = touch_page
    ptr(page, "#tB", "pointerdown", 1)
    page.wait_for_function("() => window.__poc.state().speed < -1", timeout=T)
    ptr(page, "#tB", "pointerup", 1)
    page.tap("#tR")
    page.wait_for_function("() => document.getElementById('spot-label').textContent === 'Zurückgesetzt'", timeout=T)
    page.wait_for_function("() => Math.abs(window.__poc.state().speed) < 0.5", timeout=T)


@pytest.mark.parametrize("size", [(1280, 800), (390, 844), (844, 390)])
def test_controls_cover_nothing(touch_page, size):
    page = touch_page
    page.evaluate("() => window.__poc.fountainHunt.toggle()")   # #2686: the chip and panel must cover nothing either
    page.set_viewport_size({"width": size[0], "height": size[1]})
    boxes = page.evaluate(BOXES, CONTROLS + HUD)
    hint = page.evaluate("getComputedStyle(document.querySelector('.hud-bottom-center')).display")
    page.set_viewport_size(TABLET)
    page.evaluate("() => window.__poc.fountainHunt.toggle()")   # leave the mode as the test found it
    assert hint == "none"
    for i, a in enumerate(CONTROLS):
        assert boxes[a] is not None, a
        assert boxes[a][0] >= 0 and boxes[a][1] >= 0 and boxes[a][2] <= size[0] and boxes[a][3] <= size[1], (a, boxes[a])
        for other in CONTROLS[i + 1:] + HUD:
            assert boxes[other] is None or not overlap(boxes[a], boxes[other]), (a, other, boxes[a], boxes[other])
    assert (boxes["#map-mini"] is None) == (size[1] <= 500)


def test_names_follow_the_language(touch_page):
    page = touch_page
    page.evaluate("window.ggSetLang('en')")
    assert page.get_attribute("#tG", "aria-label") == "Accelerate"
    page.evaluate("window.ggSetLang('de')")
    assert page.get_attribute("#tB", "aria-label") == "Bremsen"


def test_no_controls_with_a_mouse(server, browser):
    context = browser.new_context(viewport=TABLET)
    page = context.new_page()
    page.goto(poc_backends.page_url("webgl", server), wait_until="domcontentloaded")
    display = page.evaluate("getComputedStyle(document.getElementById('touch')).display")
    context.close()
    assert display == "none"
