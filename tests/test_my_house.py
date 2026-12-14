"""#1340: the player's own house (?my=<id>.<facade>.<shutters>.<frames>.<garage>) in a generated world -- the building
wears the colours, no other building's draw moves (the seed right after the building loop), the choice is remembered
per world on the device, and a malformed or unknown my= loads the world normally.
Slow (Playwright): run in the foreground. Reuses the generated-world fixture of test_world.py (the Ehrendingen data)."""

from playwright.sync_api import sync_playwright

from test_analytics import boot
from test_world import make_world, needs_ehr

WID = "bbccddeeff00"
HID = "37051831"   # an Ehrendingen gable house (Au 15) whose street face has room beside the door
MY = f"{HID}.e8d8b0.5a6b4a.ffffff.8a8f96"


@needs_ehr
def test_my_house_is_coloured_and_no_other_draw_moves(server, world_host):
    url, root = world_host
    make_world(root, WID)
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}")
        page.wait_for_function("() => window.__mm && window.__mm.myHouse", timeout=180000)
        plain = page.evaluate("() => window.__mm.myHouse()"); b.close()
        b, page, errors2 = boot(p, server, f"?worldhost={url}&world={WID}&my={MY}")
        page.wait_for_function("() => window.__mm && window.__mm.myHouse", timeout=180000)
        mine = page.evaluate("() => window.__mm.myHouse()"); b.close()
    assert not errors and not errors2
    assert plain["found"] is False and plain["id"] is None
    assert mine["found"] is True and mine["id"] == HID and mine["fc"] == "#e8d8b0"
    assert {"ownWall", "ownDoor"} <= set(mine["roles"]) and mine["garage"] in ("placed", "skipped")
    assert mine["seedAfter"] == plain["seedAfter"]   # no rr()/rnd() draw moved: every other building keeps its colours


@needs_ehr
def test_saved_house_returns_without_the_link_and_bad_link_is_ignored(server, world_host):
    url, root = world_host
    make_world(root, WID)
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}&my={MY}")
        page.goto(f"{server}/index.html?worldhost={url}&world={WID}")   # same context, no my=: the saved house returns
        page.wait_for_function("() => window.__mm && window.__mm.sim", timeout=240000)
        saved = page.evaluate("() => window.__mm.myHouse()")
        b.close()
        b, page, errors2 = boot(p, server, f"?worldhost={url}&world={WID}&my=1.<b>.-.-.-")   # fresh context
        bad = page.evaluate("() => window.__mm.myHouse()")
        stored = page.evaluate(f"() => localStorage.getItem('mm.my.{WID}')")
        world = page.evaluate("() => window.__mm.world")
        b.close()
    assert not errors and not errors2
    assert saved["found"] is True and saved["id"] == HID   # remembered per world on the device
    assert bad["found"] is False and bad["id"] is None and stored is None   # malformed: ignored, nothing saved
    assert world["id"] == WID   # ... and the world still loads normally


@needs_ehr
def test_unknown_building_id_loads_normally(server, world_host):
    url, root = world_host
    make_world(root, WID)
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}&my=1.ffffff.-.-.-")   # no such OSM id
        mine = page.evaluate("() => window.__mm.myHouse()")
        world = page.evaluate("() => window.__mm.world")
        b.close()
    assert not errors
    assert mine["found"] is False and mine["id"] == "1" and mine["fc"] is None
    assert world["id"] == WID
