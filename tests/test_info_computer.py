"""#2129: SisselnOS on the grey box at the Sisseln info boards -- the test hook opens the desktop, the "Infotafel"
app takes 3 x 16 characters, Senden masks a blocklisted word as *** and puts the text first in both boards' rotation,
Tafel zuruecksetzen restores the municipal pages, Esc closes. Needs the Hochrhein world and the GPU browser
(PW_CDP_ENDPOINT; this runner cannot reach it -- tests/gpu_browser.py then fails fast instead of using SwiftShader).
Slow (Playwright): run in the foreground."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && window.__mm.infoBoards && window.__mm.infoComputer && document.querySelector('#worldstatus')?.textContent"
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")


def open_game(p, server):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=240000)
    page.click("#startbtn", timeout=180000)
    return b, page


@needs_world
def test_info_computer_send_and_reset(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => (window.__mm.infoBoards(0)?.boards?.length ?? 0) === 2", timeout=60000)
        before = page.evaluate("() => window.__mm.infoBoards(0).pages")
        page.evaluate("() => window.__mm.infoComputerOpen()")
        page.wait_for_function("() => !document.querySelector('#sisselnos').hidden", timeout=60000)
        assert page.evaluate("() => window.__mm.infoComputer().open") is True
        page.click("#icicon")   # the one desktop icon
        page.wait_for_function("() => !document.querySelector('#icpane').hidden", timeout=60000)
        page.fill("#icline0", "Klasse 4 war hier")
        page.fill("#icline1", "Arschloch")   # blocklisted: *** , while line 1 stays readable
        page.click("#ic-send")
        pc = page.evaluate("() => window.__mm.infoComputer()")
        after = page.evaluate("() => window.__mm.infoBoards(0).pages")
        assert pc["text"][0] == "Klasse 4 war hier", pc
        assert pc["text"][1] == "***", pc
        assert after == before + 1, (before, after)   # the custom page rides first in the rotation
        page.click("#ic-reset")
        reset = page.evaluate("() => window.__mm.infoComputer()")
        assert reset["text"] is None and page.evaluate("() => window.__mm.infoBoards(0).pages") == before, reset
        page.keyboard.press("Escape")
        page.wait_for_function("() => document.querySelector('#sisselnos').hidden", timeout=60000)
        assert page.evaluate("() => window.__mm.infoComputer().open") is False
        assert page.errors == []
        b.close()
