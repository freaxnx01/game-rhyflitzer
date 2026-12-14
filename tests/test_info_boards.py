"""#750: the two Sisseln LCD info boards stand at both ends of the village and page on the game clock.
Slow (Playwright): foreground."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")


def open_page(p, server):
    b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 640, "height": 360})
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && window.__mm.infoBoards && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    return b, page, errors


@needs_world
def test_info_boards_stand_at_both_ends_and_page_on_the_game_clock(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        s = page.evaluate("() => window.__mm.infoBoards(0)")
        assert [x["id"] for x in s["boards"]] == ["west", "east"]
        assert abs(s["boards"][0]["x"] - 1367.05) < 0.01 and abs(s["boards"][1]["z"] + 306.92) < 0.01
        r0, p0 = s["redraws"], s["page"]
        assert page.evaluate("() => window.__mm.infoBoards(0).redraws") == r0   # same key: no redraw
        s2 = page.evaluate("() => window.__mm.infoBoards(6.05)")
        assert s2["page"] == (p0 + 1) % 4 and s2["redraws"] == r0 + 1
        page.keyboard.press("Control+y")                                        # 1952: boards hidden, page clock paused
        if page.evaluate("() => window.__mm.era().on"):
            assert page.evaluate("() => window.__mm.infoBoards(6.05).redraws") == r0 + 1
        assert errors == []
        b.close()
