"""#1698: ?patrol=1 drives the roads on its own, lists what looks wrong and keeps the findings over a reload.
Slow (Playwright): run in the foreground."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")


def open_page(p, server, query="?patrol=1&pr=200"):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720}, locale="en-US")
    page.set_default_timeout(300000)   # stepping the patrol headlessly is slow: the probe checks read the drawn triangles
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    return b, page


@needs_world
def test_patrol_drives_the_loops_finds_things_and_keeps_them_over_a_reload(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        try:
            # the URL started it: the route is planned and the panel says so
            assert page.evaluate("() => window.__mm.patrol.running") is True
            assert page.evaluate("() => window.__mm.patrol.length") > 2 * 3.14159 * 200
            page.click("#startbtn")
            assert page.locator("#patrol").is_visible()

            # it drives without any input, and the progress along its route grows
            first = page.evaluate("() => window.__mm.patrolSim(20)")
            assert first["progress"] > 0, first
            later = page.evaluate("() => window.__mm.patrolSim(20)")
            assert later["progress"] > first["progress"], (first, later)

            # whatever it found is in the report, under its header, and is written to localStorage
            report = page.evaluate("() => window.__mm.patrol.report()")
            assert report.startswith("Rhyflitzer patrol "), report[:120]
            assert "centre x " in report.split("\n")[0]
            found = page.evaluate("() => window.__mm.patrol.findings.length")
            if found:
                assert page.evaluate("() => (localStorage.getItem('mm.patrolFindings') || '').length") > 2

            # a driving key hands the car back
            page.keyboard.press("KeyW")
            assert page.evaluate("() => window.__mm.patrol.running") is False
        finally:
            b.close()

        # the findings come back after a reload, and Clear list empties panel and storage
        b2, page2 = open_page(p, server, "?patrol=0")
        try:
            restored = page2.evaluate("() => window.__mm.patrol.findings.length")
            assert restored == found, (restored, found)
            page2.evaluate("() => window.__mm.patrol.clear()")
            assert page2.evaluate("() => window.__mm.patrol.findings.length") == 0
            assert page2.evaluate("() => localStorage.getItem('mm.patrolFindings')") is None
            assert page2.locator("#patrol").is_hidden()
        finally:
            b2.close()
