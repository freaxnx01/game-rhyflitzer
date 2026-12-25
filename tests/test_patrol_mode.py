"""#1698: ?patrol=1 drives the roads on its own, lists what looks wrong and keeps the findings over a reload.
Slow (Playwright): run in the foreground.

The Hochrhein world is clean for every check at its own tolerance (measured: worst house base 0.19 m of 0.5, worst
green-over-road -0.04 m), so a real run finds nothing and the panel's list cannot be asserted from driving alone.
The list, the report text and Clear are therefore checked against a finding seeded into localStorage in the stored
format -- the format patrolreport.js round-trips under node --test.
"""
import json
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
SEEDED = {"kind": "house", "id": 4711, "x": 12.0, "z": -40.5, "value": 0.8, "key": "house:4711"}


def open_page(p, server, query="?patrol=1&pr=200"):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720}, locale="en-US")
    page.set_default_timeout(300000)   # stepping the patrol headlessly is slow: the checks read the drawn triangles
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    return b, page


@needs_world
def test_patrol_url_drives_the_loops_without_input_and_a_driving_key_takes_over(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        try:
            # ?patrol=1 planned a ring of stops around the start and took the wheel
            assert page.evaluate("() => window.__mm.patrol.running") is True
            assert page.evaluate("() => window.__mm.patrol.span") > 2 * 3.14159 * 200
            assert page.evaluate("() => window.__mm.patrol.stops") >= 6
            page.click("#startbtn")
            assert page.locator("#patrol").is_visible()

            # it drives with no input at all, and keeps driving: progress grows over both stretches
            first = page.evaluate("() => window.__mm.patrolSim(20)")
            second = page.evaluate("() => window.__mm.patrolSim(20)")
            assert first["progress"] > 0, first
            assert second["progress"] > first["progress"], (first, second)
            assert second["running"] is True, second
            assert "of" in page.locator("#patrolprogress").inner_text()

            # #2633: the patrol also measures every road cell it passes -- roadGap counts with the other kinds
            assert "roadGap" in second["counts"], second
            print("roadGap", second["counts"]["roadGap"])

            # the report carries the run's own header
            header = page.evaluate("() => window.__mm.patrol.report()").split("\n")[0]
            assert header.startswith("Rhyflitzer patrol "), header
            assert "centre x " in header and "r 200 m" in header, header

            # a driving key hands the car back, as it does under the autopilot
            page.keyboard.press("KeyW")
            assert page.evaluate("() => window.__mm.patrol.running") is False
        finally:
            b.close()


@needs_world
def test_findings_survive_a_reload_are_copied_as_a_report_and_cleared_on_request(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        context = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US",
                               permissions=["clipboard-read", "clipboard-write"])
        page = context.new_page()
        page.set_default_timeout(300000)
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        try:
            page.goto(f"{server}/index.html?patrol=0")
            page.wait_for_function("() => window.__mm && window.__mm.sim", timeout=240000)
            page.evaluate("(stored) => localStorage.setItem('mm.patrolFindings', stored)", json.dumps([SEEDED]))

            # a reload shows the earlier findings again, without a patrol running
            page.reload()
            page.wait_for_function("() => window.__mm && window.__mm.sim", timeout=240000)
            assert page.evaluate("() => window.__mm.patrol.running") is False
            assert page.evaluate("() => window.__mm.patrol.findings.length") == 1
            assert page.evaluate("() => window.__mm.patrol.counts.house") == 1
            page.click("#startbtn")
            assert page.locator("#patrol").is_visible()
            assert "House floats" in page.locator("#patrolrows").inner_text()

            # Copy findings puts the report on the clipboard: the header, then the finding's own line
            page.click("#patrolcopy")
            page.wait_for_function("() => navigator.clipboard.readText().then(t => t.includes('id=4711'))")
            lines = page.evaluate("() => navigator.clipboard.readText()").split("\n")
            assert lines[0].startswith("Rhyflitzer patrol ")
            assert lines[1] == "House floats · 0.8 m · x 12.0 z -40.5 · id 4711 @12.0,-40.5 id=4711 kind=house", lines[1]

            # Clear list empties the panel and the storage
            page.evaluate("() => window.__mm.patrol.clear()")
            assert page.evaluate("() => window.__mm.patrol.findings.length") == 0
            assert page.evaluate("() => localStorage.getItem('mm.patrolFindings')") is None
            assert page.locator("#patrol").is_hidden()
        finally:
            b.close()
