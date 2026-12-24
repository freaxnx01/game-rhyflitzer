"""#2200 (fps on the Tab A8): light uploads what lies within its fog's reach plus a margin before the drive gets there
(preupload.js), so driving into a new area no longer uploads buffers and textures at first sight. Before, a 20 s drive
west from the Sisseln Hauptstrasse uploaded ~40 geometries in the main pass, each one a frame spike on the tablet.
Slow (one page load): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_world_fingerprint import open_world

SPOT = "() => window.__mm.place(1883, -291, Math.PI)"
PRE = "() => window.__mm.preUpload()"


def test_light_drive_finds_its_meshes_uploaded(server):
    with sync_playwright() as p:
        b, page = open_world(p, server, "&gfx=light")
        page.click("#startbtn")
        page.wait_for_function("() => !window.__mm.stage2().pending", timeout=240000)
        page.evaluate(SPOT)
        page.wait_for_timeout(1000)
        page.wait_for_function("() => window.__mm.preUpload().queued === 0", timeout=120000)
        before = page.evaluate(PRE)
        page.keyboard.down("KeyW")
        page.wait_for_timeout(8000)
        page.keyboard.up("KeyW")
        after = page.evaluate(PRE)
        errors = page.errors
        b.close()
    assert errors == []
    assert before["on"] and before["meshes"] > 200                  # ~500 meshes within ~1.5 km of the start
    assert before["programs"] == after["programs"]                  # the pre-upload draws with the main pass' programs
    assert after["firstSight"]["geometries"] - before["firstSight"]["geometries"] <= 3   # ~15 in 8 s without it
