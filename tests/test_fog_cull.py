"""#2200 (fps on the Tab A8): light does not draw what lies wholly in its fog (fogcull.js); full draws everything.

At the Sisseln Hauptstrasse, looking west, light drew ~770 calls before -- ~500 of them meshes past the fog's end. A teleport
puts everything back first, so the new spot is never found still culled. Slow (two page loads): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_world_fingerprint import open_world

SPOT = "() => window.__mm.place(1883, -291, Math.PI)"


def settle(page):
    page.evaluate(SPOT)
    page.wait_for_timeout(3000)
    return page.evaluate("() => ({ ...window.__mm.renderInfo(), ...window.__mm.fogCull() })")


def test_light_skips_what_lies_in_its_fog(server):
    with sync_playwright() as p:
        b, page = open_world(p, server, "&gfx=light")
        page.click("#startbtn")
        light = settle(page)
        page.evaluate(SPOT)
        reset = page.evaluate("() => window.__mm.fogCull().hidden")
        errors = page.errors
        b.close()
    assert errors == []
    assert light["on"] and light["reach"] == 840
    assert light["hidden"] > 300
    assert light["calls"] < 400
    assert reset == 0


def test_full_draws_everything(server):
    with sync_playwright() as p:
        b, page = open_world(p, server, "&gfx=full")
        page.click("#startbtn")
        full = settle(page)
        b.close()
    assert not full["on"] and full["hidden"] == 0
