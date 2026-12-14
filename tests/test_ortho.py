"""#1338: the SWISSIMAGE yards of a generated world -- streaming, the offline fallback, and where the photo stays off.

Every test routes `wmts.geo.admin.ch` itself: the real swisstopo host is never asked. Slow (Playwright): run in the
foreground.
"""
from pathlib import Path

from playwright.sync_api import sync_playwright

from tests.test_world import ID, T, boot, make_world, needs_ehr

TILE = Path(__file__).parent / "fixtures" / "ortho_tile.jpg"
WMTS = "**/wmts.geo.admin.ch/**"
GREEN = "&season=green"      # the photo is off in winter, and seasonFor() makes that the default half the year
ORTHO_ID, WINTER_ID = "aaaa1111bbbb", "cccc2222dddd"


def serve_tile(urls):
    """A route that answers every WMTS request with the fixture tile and records what was asked for."""
    def handler(route):
        urls.append(route.request.url)
        route.fulfill(status=200, content_type="image/jpeg", body=TILE.read_bytes())
    return handler


def refuse(urls):
    def handler(route):
        urls.append(route.request.url)
        route.abort("connectionfailed")
    return handler


@needs_ehr
def test_ortho_streams_tiles_in_a_generated_world(server, world_host):
    url, root = world_host
    make_world(root, ORTHO_ID)
    urls = []
    with sync_playwright() as p:
        b, page = boot(p, server, url, ORTHO_ID, extra=GREEN, routes=[(WMTS, serve_tile(urls))])
        assert page.evaluate("() => window.__mm.ortho().on") is True
        assert page.evaluate("() => window.__mm.ortho().yard") > 0
        page.evaluate("() => document.getElementById('startbtn').click()")
        page.wait_for_function("() => window.__mm.ortho().meshes > 0", timeout=T)   # downloaded *and* draped on the terrain
        assert page.evaluate("() => window.__mm.ortho().live") > 0
        assert urls
        assert all("/1.0.0/ch.swisstopo.swissimage/default/current/2056/27/" in u for u in urls), urls[:3]
        assert all(u.endswith(".jpeg") for u in urls), urls[:3]
        b.close()


@needs_ehr
def test_ortho_offline_falls_back_to_grass(server, world_host):
    url, root = world_host
    make_world(root, ORTHO_ID)
    urls, errors = [], []
    with sync_playwright() as p:
        b, page = boot(p, server, url, ORTHO_ID, extra=GREEN, routes=[(WMTS, refuse(urls))])
        # Chromium reports every blocked request on the console itself ("Failed to load resource: net::ERR_..."); what
        # must not appear is anything the game logs -- a throw out of the texture loader, a warning about a dead tile.
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" and not m.text.startswith("Failed to load resource") else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.evaluate("() => document.getElementById('startbtn').click()")
        page.wait_for_function("() => window.__mm.ortho().failed > 0", timeout=T)
        assert page.evaluate("() => window.__mm.ortho().live") == 0
        asked = len(urls)
        page.wait_for_timeout(3000)                     # a failed tile is never asked for again
        assert len(urls) == asked
        assert page.evaluate("() => window.__mm.car() !== null")      # the world plays as it does today
        assert errors == []
        b.close()


def test_ortho_off_in_the_bundled_world(server, world_host):
    url, _ = world_host
    urls = []
    with sync_playwright() as p:
        b, page = boot(p, server, url, extra=GREEN, routes=[(WMTS, serve_tile(urls))])   # green: the gate under test is GEN, not the season
        page.evaluate("() => document.getElementById('startbtn').click()")
        page.wait_for_timeout(3000)
        assert page.evaluate("() => window.__mm.ortho()") == {"on": False, "yard": 0, "live": 0, "loading": 0, "failed": 0, "meshes": 0}
        assert urls == []
        b.close()


@needs_ehr
def test_ortho_off_in_winter(server, world_host):
    url, root = world_host
    make_world(root, WINTER_ID)
    urls = []
    with sync_playwright() as p:
        b, page = boot(p, server, url, WINTER_ID, extra="&season=winter", routes=[(WMTS, serve_tile(urls))])
        page.evaluate("() => document.getElementById('startbtn').click()")
        page.wait_for_timeout(3000)
        assert page.evaluate("() => window.__mm.ortho().on") is False
        assert urls == []
        b.close()
