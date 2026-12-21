"""#750: the two Sisseln info boards stand at both ends of the village and page on the game clock.
#2126: they are steles -- the plinth and the screen keep their clearance from the asphalt and the screen hangs
towards the road. Slow (Playwright): foreground."""
import json
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")

PLINTH_CLEAR, SCREEN_CLEAR = 0.5, 0.3   # m off the asphalt, infoboard.js CLEAR


def open_page(p, server):
    b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 640, "height": 360})
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && window.__mm.infoBoards && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    return b, page, errors


def nearest_road(x, z):
    """The nearest road: its distance to the centreline and to the asphalt edge, from the world file."""
    best = None
    for r in json.loads(WORLD.read_text())["roads"]:
        for (ax, az), (bx, bz) in zip(r["pts"], r["pts"][1:]):
            dx, dz = bx - ax, bz - az
            l2 = dx * dx + dz * dz
            t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / l2)) if l2 else 0.0
            d = ((x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2) ** 0.5
            if best is None or d - r["w"] / 2 < best[1]:
                best = (d, d - r["w"] / 2)
    return best


@needs_world
def test_info_boards_stand_at_both_ends_and_page_on_the_game_clock(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        s = page.evaluate("() => window.__mm.infoBoards(0)")
        assert [x["id"] for x in s["boards"]] == ["west", "east"]
        # the maintainer's measured feet (2026-12-18), the west one pushed off the asphalt by under a metre
        assert abs(s["boards"][0]["x"] - 1343.0) < 1.0 and abs(s["boards"][0]["z"] + 146.6) < 1.0
        assert abs(s["boards"][1]["x"] - 2058.1) < 1.0 and abs(s["boards"][1]["z"] + 310.6) < 1.0
        r0, p0 = s["redraws"], s["page"]
        assert page.evaluate("() => window.__mm.infoBoards(0).redraws") == r0   # same key: no redraw
        s2 = page.evaluate("() => window.__mm.infoBoards(6.05)")
        assert s2["page"] == (p0 + 1) % s["pages"] and s2["redraws"] == r0 + 1   # #2126: the page count follows the date
        page.evaluate("() => window.ggSetLang(window.GG_LANG === 'en' ? 'de' : 'en')")   # #2126: the Advent text is translated,
        assert page.evaluate("() => window.__mm.infoBoards(0).redraws") == r0 + 2      # so a language switch redraws the screen
        assert errors == []
        b.close()


@needs_world
def test_screen_sticks_out_towards_the_road(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        for board in page.evaluate("() => window.__mm.infoBoards(0).boards"):
            end = nearest_road(board["screenEnd"]["x"], board["screenEnd"]["z"])
            foot = nearest_road(board["foot"]["x"], board["foot"]["z"])
            assert end[0] < foot[0], f"{board['id']}: screen end {end[0]} m from the centreline, foot {foot[0]} m"
        assert errors == []
        b.close()


@needs_world
def test_steles_clear_the_asphalt(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        for board in page.evaluate("() => window.__mm.infoBoards(0).boards"):
            for corner in board["plinth"]:
                edge = nearest_road(corner["x"], corner["z"])[1]
                assert edge >= PLINTH_CLEAR, f"{board['id']}: a plinth corner is {edge} m off the asphalt"
            edge = nearest_road(board["screenEnd"]["x"], board["screenEnd"]["z"])[1]
            assert edge >= SCREEN_CLEAR, f"{board['id']}: the screen edge is {edge} m off the asphalt"
        assert errors == []
        b.close()


@needs_world
def test_steles_are_gone_in_1952_and_their_page_clock_stops(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        s = page.evaluate("() => window.__mm.infoBoards(0)")
        assert all(x["shown"] and x["meshes"] == 3 for x in s["boards"])   # plinth, slab and screen
        r0 = s["redraws"]
        page.keyboard.press("Control+y")
        if page.evaluate("() => window.__mm.era().on"):
            s2 = page.evaluate("() => window.__mm.infoBoards(6.05)")
            assert s2["redraws"] == r0
            assert all(not x["shown"] for x in s2["boards"]), "a stele is still on screen in 1952"
        assert errors == []
        b.close()


@needs_world
def test_a_car_cannot_drive_through_a_stele(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        for board in page.evaluate("() => window.__mm.infoBoards(0).boards"):
            fx, fz, yaw = board["foot"]["x"], board["foot"]["z"], board["yaw"]
            dx, dz = -math.sin(yaw), -math.cos(yaw)               # towards the LED face, along the road
            sx, sz = fx - dx * 12, fz - dz * 12
            r = page.evaluate(f"() => window.__mm.sim({sx}, {sz}, {math.atan2(dz, dx)}, 10, 2)")
            past = (r["x"] - fx) * dx + (r["z"] - fz) * dz
            assert past < 0, f"the car drove through the {board['id']} stele: {past:.2f} m past its foot"
        assert errors == []
        b.close()
