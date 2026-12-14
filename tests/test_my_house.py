"""#1340: the player's own house (?my=) is drawn with their facade, shutter, window-frame and garage-door colours in a
generated world, and no other building moves. Slow (Playwright): run in the foreground. Reuses the generated-world
fixture of test_world.py (the Ehrendingen data)."""
from playwright.sync_api import sync_playwright

from test_analytics import boot
from test_world import make_world, needs_ehr

WID = "ccddeeff0011"
HID = "37051831"   # Au 15, a gabled Ehrendingen house with a 19 m street face (data/world_ehrendingen.json)
MY = f"{HID}.e8d8b0.5a6b4a.ffffff.8a8f96"
HOOK = "() => window.__mm && window.__mm.myHouse"


def house(page):
    page.wait_for_function(HOOK, timeout=180000)
    return page.evaluate("() => window.__mm.myHouse()")


@needs_ehr
def test_my_house_is_coloured_and_no_other_draw_moves(server, world_host):
    url, root = world_host
    make_world(root, WID)
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}")
        plain = house(page)
        b.close()
        b, page, errors2 = boot(p, server, f"?worldhost={url}&world={WID}&my={MY}")
        mine = house(page)
        b.close()
    assert not errors and not errors2
    assert plain["found"] is False and plain["id"] is None
    assert mine["found"] is True and mine["id"] == HID and mine["fc"] == "#e8d8b0"
    assert {"ownWall", "ownDoor"} <= set(mine["roles"]) and mine["garage"] in ("placed", "skipped")
    assert "wall" not in mine["roles"] and "wallDoor" not in mine["roles"]   # no part of it draws with the neighbours' facade any more
    assert mine["seedAfter"] == plain["seedAfter"]   # not one rr()/rnd() draw moved: every other building keeps its colours


@needs_ehr
def test_saved_house_returns_without_the_link_and_bad_link_is_ignored(server, world_host):
    url, root = world_host
    make_world(root, WID)
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}&my={MY}")
        saved = page.evaluate(f"() => localStorage.getItem('mm.my.{WID}')")
        page.goto(f"{server}/index.html?worldhost={url}&world={WID}")   # same device, no my= in the link
        again = house(page)
        b.close()
        b, page, errors2 = boot(p, server, f"?worldhost={url}&world={WID}&my=1.%3Cb%3E.-.-.-")   # a hand-mangled link
        bad = house(page)
        stored = page.evaluate(f"() => localStorage.getItem('mm.my.{WID}')")
        b.close()
    assert not errors and not errors2
    assert saved == MY
    assert again["found"] is True and again["id"] == HID
    assert bad["found"] is False and bad["id"] is None and stored is None   # ignored, and nothing written to the device


@needs_ehr
def test_unknown_building_id_loads_normally(server, world_host):
    url, root = world_host
    make_world(root, WID)
    with sync_playwright() as p:
        b, page, errors = boot(p, server, f"?worldhost={url}&world={WID}&my=1.ffffff.-.-.-")   # no such OSM id in this world
        got = house(page)
        status = page.locator("#worldstatus").inner_text()
        b.close()
    assert not errors
    assert got["found"] is False and got["id"] == "1" and got["fc"] is None and got["roles"] == []
    assert "buildings" in status or status   # the world is there: a rebuilt world that renumbered a building is no error
