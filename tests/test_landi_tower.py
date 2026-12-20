"""#81: the LANDI silo tower by Bahnhof Sisseln stands at its anchor as a solid concrete tower.
#2358: its façades are the real ones -- cast-concrete blocks, a ribbed-metal middle, a loading canopy.
Slow (Playwright): run in the foreground."""
import json
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]


def _anchor():
    if not WORLD.exists():
        return None
    return json.loads(WORLD.read_text(encoding="utf-8"))["anchors"]["landmarks"].get("landiTurm")


TOWER = _anchor()
needs_tower = pytest.mark.skipif(TOWER is None, reason="world not rebuilt for #81 (Task 4 of docs/superpowers/plans/2026-10-03-landi-tower.md)")


def _to_world(x, z, rot, u, v=0.0):
    """#2358: silotower.js siloToWorld -- the tower's local frame (+u south along the long axis, +v east) in game coords."""
    return x + u * math.cos(rot) + v * math.sin(rot), z + u * math.sin(rot) - v * math.cos(rot)


def open_page(p, server):
    br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=180000)
    return br, page


@needs_tower
def test_tower_is_built_once_and_its_west_wall_is_concrete(server):
    """The model counts itself, and a ray from 30 m west at the south block's centre hits its 'silo' cast concrete
    (#2358 -- the material change is this issue); the ray aimed at the centre passes the recessed middle and hits
    its 'ribMetal' cladding (the long side runs roughly north-south, so west is across the 12.6 m short side)."""
    x, z, rot, w = TOWER["x"], TOWER["z"], TOWER["rot"], TOWER["size"][0]
    with sync_playwright() as p:
        br, page = open_page(p, server)
        assert page.evaluate("() => window.__mm.counts.landiTurm") == 1
        sx, sz = _to_world(x, z, rot, w / 2 - 0.365 * w / 2)   # the south block's centre
        south = page.evaluate(f"() => window.__mm.wallRoleAt({sx - 30}, {sz}, {sx}, {sz})")
        middle = page.evaluate(f"() => window.__mm.wallRoleAt({x - 30}, {z}, {x}, {z})")
        br.close()
    assert south == "silo", south
    assert middle == "ribMetal", middle


@needs_tower
def test_tower_has_the_loading_canopy_on_its_east_side(server):
    """#2358: rays from 20 m east of the north block, swept through canopy height (6-8 m over the terrain there; the
    base is measured at the tower centre, up to ~1 m away), hit the canopy (deck or edge beam) at least once."""
    x, z, rot = TOWER["x"], TOWER["z"], TOWER["rot"]
    u = -TOWER["size"][0] / 2 + TOWER["size"][0] * 0.435 / 2   # the north block's centre
    tx, tz = x + u * math.cos(rot), z + u * math.sin(rot)
    fx, fz = tx + 20 * math.sin(rot), tz - 20 * math.cos(rot)
    with sync_playwright() as p:
        br, page = open_page(p, server)
        roles = [page.evaluate(f"() => window.__mm.wallRoleAt({fx}, {fz}, {tx}, {tz}, {6 + i * 0.25})") for i in range(9)]
        br.close()
    assert any(r in ("ribMetal", "rail") for r in roles), roles


@needs_tower
def test_tower_stops_the_car(server):
    """Driving east at the tower from 30 m west at 15 m/s for 3 s (45 m without an obstacle), the car must be stopped by
    the tower and never come out on its far side."""
    x, z = TOWER["x"], TOWER["z"]
    with sync_playwright() as p:
        br, page = open_page(p, server)
        r = page.evaluate(f"() => window.__mm.sim({x - 30}, {z}, 0, 15, 3)")
        br.close()
    assert r["x"] < x, r
