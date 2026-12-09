"""#657: the limited nitro tank — time trial drains it under <kbd>N</kbd>, an empty tank gives no boost but still
drives, a restart refills it, knocking a prop tops it up, and Cruise keeps unlimited nitro with no bar.
The fast tests run on the hand layout (world + terrain blocked, like test_blitz); the knock test loads the real
OSM world, the only layout that has knock-over props (#1191). Slow (Playwright): run in the foreground."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from test_blitz import open_page as blitz_open_page, T   # hand layout: world + terrain blocked

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"]


def open_page(p, server):
    b, page, errors = blitz_open_page(p, server)
    page.wait_for_function("() => window.__mm.nitroTank", timeout=T)   # the tank hook boots with the game
    return b, page, errors


def tank(page):
    return page.evaluate("() => window.__mm.nitroTank()")


def start_run(page, btn="#startbtn"):
    page.click(btn)
    page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=T)


def test_trial_has_a_tank_that_drains_with_n_and_shows_in_the_hud(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        start_run(page)
        page.wait_for_function("() => window.__mm.nitroTank().shown", timeout=T)
        s = tank(page)
        assert s["on"] is True and s["level"] == 1 and s["shown"] is True
        page.keyboard.down("KeyN")                                     # boosting empties the tank
        page.wait_for_function("() => window.__mm.nitroTank().level < 0.9", timeout=T)
        page.keyboard.up("KeyN")
        assert errors == []
        b.close()


def test_empty_tank_gives_no_nitro_flag_but_still_drives(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        start_run(page)
        page.evaluate("() => window.__mm.setNitroLevel(0)")
        d = page.evaluate("() => { window.__mm.driveSim(1, ['KeyN']); return window.__mm.drive(); }")   # one held second, no frame in between
        assert d["nitro"] == 0, d                                      # dry: no boost flag
        assert d["gas"] == 1, d                                       # but N still drives
        assert tank(page)["level"] > 0                                 # and the tank refills while it does
        assert errors == []
        b.close()


def test_restart_refills_the_tank(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        start_run(page)
        page.evaluate("() => window.__mm.setNitroLevel(0.1)")
        page.keyboard.press("Escape"); page.click("#pauserestart")
        page.wait_for_function("() => window.__mm.nitroTank().level === 1", timeout=T)
        assert tank(page)["level"] == 1                                # every start begins full
        assert errors == []
        b.close()


def test_cruise_has_no_tank_and_no_bar(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        start_run(page, "#cruisebtn")
        s = tank(page)
        assert s["on"] is False                                        # Cruise keeps unlimited nitro
        page.wait_for_function("() => !window.__mm.nitroTank().shown", timeout=T)
        assert tank(page)["shown"] is False                            # and no bar
        assert errors == []
        b.close()


@needs_world
def test_knocking_a_prop_tops_up_the_tank(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/data/terrain_hochrhein.mmh", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.nitroTank && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        start_run(page)
        page.evaluate("() => window.__mm.setNitroLevel(0.1)")
        prop = page.evaluate("() => window.__mm.knockHit ? window.__mm.knockHit() : null")
        if prop is None:
            b.close()
            pytest.skip("no knockable prop in this world")
        level = tank(page)["level"]
        assert abs(level - 0.3) < 0.05, level                          # one prop knocked over: +0.2
        assert errors == []
        b.close()
