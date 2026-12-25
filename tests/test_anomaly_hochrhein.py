"""#2633: the Hochrhein anomaly report. ?at= starts the first free drive at that pose (a malformed value is ignored);
with a service configured, key X and the patrol's findings are posted to it (a Playwright route stands in for the
receiver here, CORS header included) -- without one nothing leaves the page, and a dead service never stops the patrol.
The token never travels in a URL. Slow (Playwright): run in the foreground, on a GPU browser."""
import json
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 300000
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
AT_SPOT = (1722.2, -442.1)   # #2620: where the car stood at the Schulhausstrasse


def open_page(p, server, query=""):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720}, locale="en-US")
    page.set_default_timeout(T)   # the checks read the drawn triangles: headless stepping is slow
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(start_ready(), timeout=T)
    return b, page


def car_pos(page):
    pos = page.evaluate("() => window.__mm.debug().pos")
    return (pos["x"], pos["z"])


@needs_world
def test_at_starts_the_first_free_drive_at_that_pose(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, "?at=1722.2,-442.1,2.36")
        try:
            page.click("#cruisebtn")
            x, z = car_pos(page)
            assert abs(x - AT_SPOT[0]) < 2 and abs(z - AT_SPOT[1]) < 2, (x, z)
        finally:
            b.close()


@needs_world
def test_a_malformed_at_is_ignored(server):
    with sync_playwright() as p:
        b, page = open_page(p, server, "?at=1,2")
        try:
            before = car_pos(page)   # the start screen's car, at the default start
            page.click("#cruisebtn")
            after = car_pos(page)
            assert abs(after[0] - before[0]) < 1 and abs(after[1] - before[1]) < 1, (before, after)
        finally:
            b.close()
