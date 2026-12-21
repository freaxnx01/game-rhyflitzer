"""#2162: the Street View link of the Zürich PoC -- the button and the G key open the panorama at the car's position and
heading in one named tab (`rhyflitzer-streetview`); Ctrl+G, a held G and a G typed into the jump search field do nothing,
and the button follows the language toggle.

Slow (Playwright): run in the foreground. With PW_CDP_ENDPOINT set, tests/conftest.py makes `chromium.launch` connect to
the GPU browser (#304); without it the page runs under local SwiftShader, which PW_ALLOW_SOFTWARE_GL=1 allows knowingly
(a software renderer is refused otherwise, as in tests/test_poc_webgpu_zuerich.py).
"""
import os

import pytest
from playwright.sync_api import sync_playwright

import poc_backends

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__poc?.ready === true"
READY_TIMEOUT = 180000
PANO = "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint="
TARGET = "rhyflitzer-streetview"
# window.open is stubbed after the page is ready: the calls are recorded, no tab ever opens
STUB_OPEN = """() => {
  window.__streetViewCalls = [];
  window.open = (url, target) => { window.__streetViewCalls.push({ url, target }); return {}; };
}"""
CALLS = "() => window.__streetViewCalls"


@pytest.fixture(scope="module")
def streetview_page(server):
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        context = browser.new_context(viewport={"width": 1024, "height": 640})
        page = context.new_page()
        page.goto(poc_backends.page_url("webgl", server, "rt=1000&rb=1000"))
        page.wait_for_function(READY, timeout=READY_TIMEOUT)
        problem = poc_backends.software_gl_problem(poc_backends.gl_renderer(page), os.environ)
        if problem:
            pytest.fail(problem, pytrace=False)
        page.evaluate(STUB_OPEN)
        yield page
        context.close()
        browser.close()


def open_call(page, i):
    return page.evaluate(f"{CALLS}[{i}]")


def test_g_opens_street_view_at_the_car(streetview_page):
    page = streetview_page
    page.keyboard.press("G")
    calls = page.evaluate(CALLS)
    assert len(calls) == 1
    assert calls[0]["url"].startswith(PANO)
    assert calls[0]["target"] == TARGET


def test_button_reuses_the_same_tab_and_ctrl_g_and_a_held_g_do_nothing(streetview_page):
    page = streetview_page
    before = len(page.evaluate(CALLS))
    page.click("#streetview-btn")
    calls = page.evaluate(CALLS)
    assert len(calls) == before + 1
    assert calls[-1]["target"] == TARGET
    page.keyboard.press("Control+G")
    page.keyboard.down("g")
    page.wait_for_timeout(400)   # a held G: its first press opened above, the auto-repeats must not
    page.keyboard.up("g")
    page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG', repeat: true }))")
    assert len(page.evaluate(CALLS)) == before + 2   # only the hold's first press added one


def test_g_typed_into_the_jump_search_field_does_nothing(streetview_page):
    page = streetview_page
    before = len(page.evaluate(CALLS))
    page.keyboard.press("KeyJ")
    assert page.is_visible("#jump")
    page.keyboard.type("g")
    assert page.input_value("#jump-q") == "g"
    page.keyboard.press("Escape")
    assert len(page.evaluate(CALLS)) == before


def test_the_language_toggle_relabels_the_button(streetview_page):
    page = streetview_page
    assert page.text_content("#streetview-btn") == "Street View"
    assert page.locator("#hint-streetview span").text_content() == "Street View"
    other = "de" if page.evaluate("window.GG_LANG") == "en" else "en"
    page.evaluate("(lang) => window.ggSetLang(lang)", other)
    title = page.get_attribute("#streetview-btn", "title")
    assert ("öffnen" in title) if other == "de" else ("Open" in title)
    page.evaluate("(lang) => window.ggSetLang(lang)", "de" if other == "en" else "en")
