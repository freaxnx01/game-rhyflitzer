"""#2359: Winkelackerstrasse 10 (Sisseln) is drawn as its own wood house: wood-clad storeys, a concrete east side
and a set-back top floor over the northern part only.
Slow (Playwright): run in the foreground."""
import json
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
OSM_ID = 1326045746


def _rect():
    if not WORLD.exists():
        return None
    for b in json.loads(WORLD.read_text(encoding="utf-8"))["buildings"]:
        if b.get("id") == OSM_ID:
            return b["rect"]
    return None


RECT = _rect()
needs_house = pytest.mark.skipif(RECT is None, reason="building 1326045746 not in the world file")


def open_page(p, server):
    br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=180000)
    return br, page


def role(page, x, z, tx, tz, up):
    return page.evaluate(f"() => window.__mm.wallRoleAt({x}, {z}, {tx}, {tz}, {up})")


@needs_house
def test_wood_house_has_wood_storeys_concrete_east_side_and_a_southern_top_floor(server):
    """Heights are over the terrain at the ray's target (the house stands on its street front, ~0.2 m above the centre's
    ground). From the west road (20 m) north of the loggia at 1.2 m -- under the ground-floor sills -- the ray hits the
    wood boards; from 11 m east (short of the neighbour beyond) at 2.5 m the concrete skin. At 8.8 m (above the 6.95 m
    slab and its 1 m railing) a ray from the west over the northern part hits the top floor (boards or a window); over
    the southern part there is no top floor to hit."""
    cx, cz = RECT[0], RECT[1]
    with sync_playwright() as p:
        br, page = open_page(p, server)
        count = page.evaluate("() => window.__mm.counts.winkelacker10")
        west = role(page, cx - 20, cz - 3, cx, cz - 3, 1.2)
        east = role(page, cx + 11, cz, cx, cz, 2.5)
        attic_north = role(page, cx - 20, cz - 5, cx, cz - 5, 8.8)
        attic_south = role(page, cx - 20, cz + 6, cx, cz + 6, 8.8)
        br.close()
    assert count == 1, count
    assert west == "woodFacade", west
    assert east == "exposedConcrete", east
    assert attic_north in ("woodFacade", "blindWindow"), attic_north
    assert attic_south not in ("woodFacade", "blindWindow", "exposedConcrete"), attic_south
