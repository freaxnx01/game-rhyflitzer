"""#1368: photo facade tiles -- with an empty FACADE_TILES no photo role exists and nothing
changes; a test manifest served through page.route turns the roles on in both styles. Slow
(Playwright): run in the foreground."""
import json
import re
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
TILES_JS = ROOT / "facadetiles.js"
FIXTURES = ROOT / "tests" / "fixtures" / "facades"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not (ROOT / "data" / "world_hochrhein.json").exists(),
                                 reason="run pipeline/osm.py build first")
READY = "() => window.__mm && window.__mm.hud && document.querySelector('#worldstatus')?.textContent"


def open_page(p, server, manifest=None):
    """The game page, with FACADE_TILES replaced by manifest (None: as shipped, empty) and the tile
    requests answered from tests/fixtures/facades/."""
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 640, "height": 360})
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    if manifest is not None:
        src = re.sub(r"export const FACADE_TILES = \{.*?\n\};",   # the shipped manifest nests one object per type
                     f"export const FACADE_TILES = {json.dumps(manifest)};",
                     TILES_JS.read_text(encoding="utf-8"), count=1, flags=re.S)
        assert json.dumps(manifest) in src, "the manifest replacement did not apply"
        page.route("**/facadetiles.js", lambda r: r.fulfill(content_type="text/javascript", body=src))
        page.route("**/textures/facades/*", lambda r: r.fulfill(path=str(FIXTURES / Path(r.request.url).name)))
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=240000)
    return b, page


@needs_world
def test_emptyManifest_noPhotoRoles(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, {})
        ft = page.evaluate("() => window.__mm.facadeTypes()")
        assert ft["photo"] == 0
        assert sum(ft["byType"].values()) > 0
        assert not any(r.startswith("fac_") for r in page.evaluate("() => window.__mm.roles()"))
        br.close()


@needs_world
def test_houseManifest_rolesInBothStyles(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, {"house": {"variants": 1, "door": True}})
        ft = page.evaluate("() => window.__mm.facadeTypes()")
        assert ft["photo"] > 0
        for style in ("original", "smooth", "original"):
            page.evaluate(f"() => window.__mm.setStyle('{style}')")
            for role in ("fac_house_1", "fac_house_1Door"):
                assert page.evaluate(f"() => window.__mm.roleMaps('{role}')") == {"original": True, "smooth": True}
        br.close()


@needs_world
def test_publicTileWithoutDoor_keepsCanvasDoor(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, {})  # an empty manifest: today's canvas doors
        doors = page.evaluate("() => window.__mm.counts.houseDoors")
        br.close()
        br, page = open_page(p, server, {"public": {"variants": 1, "door": False}})
        assert page.evaluate("() => window.__mm.counts.houseDoors") == doors
        roles = [r for r in page.evaluate("() => window.__mm.roles()") if r.startswith("fac_")]
        assert "fac_public_1" in roles and "fac_public_1Door" not in roles
        br.close()
