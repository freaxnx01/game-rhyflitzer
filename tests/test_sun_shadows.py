"""#1435: the Original style casts real sun shadows -- a stronger sun over a dimmer hemisphere (a shadow removes
~49 % of flat-ground light instead of ~37 %), the edge softened with sun.shadow.radius 3, the AO contact strip
kept at 60 % opacity. Smooth is unchanged: sun 1.6, radius 1 (the three.js default), strip hidden. Slow
(Playwright): run in the foreground. Real world, like tests/test_baked_ao.py -- the strip is built per OSM
building, so the hand-traced layout has no contactShade mesh to read."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && window.__mm.sunlight && document.querySelector('#worldstatus')?.textContent"
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")

SUNLIGHT_JS = "() => window.__mm.sunlight()"


def open_page(p, server):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 480, "height": 270}).new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=300000)
    return b, page


def assert_original(s):
    assert s["shadows"] is True and s["cast"] is True, s
    assert s["intensity"] == pytest.approx(1.0), s
    assert s["radius"] == 3, s
    assert s["strip"] == pytest.approx(0.6), s
    assert s["stripVisible"] is True, s


@needs_world
def test_original_castsSoftShadows(server):
    """#1435: default style -- the shadow map is on, the sun casts, the edge is soft (radius 3), the strip at 60 %."""
    with sync_playwright() as p:
        b, page = open_page(p, server)
        s = page.evaluate(SUNLIGHT_JS)
        errors = page.errors
        b.close()
    assert_original(s)
    assert errors == []


@needs_world
def test_smooth_unchanged(server):
    """#1435: Smooth keeps its own mix: sun 1.6, the default radius 1, no baked strip. With a real shadow map the
    car's decal is contact darkening only."""
    with sync_playwright() as p:
        b, page = open_page(p, server)
        page.evaluate("() => window.__mm.setStyle('smooth')")
        s = page.evaluate(SUNLIGHT_JS)
        errors = page.errors
        b.close()
    assert s["shadows"] is True, s
    assert s["intensity"] == pytest.approx(1.6), s
    assert s["radius"] == 1, s
    assert s["stripVisible"] is False, s
    assert errors == []


@needs_world
def test_original_roundTrip_keepsValues(server):
    """#1435: original -> smooth -> original rebuilds every material through St.mat; all values survive, the strip's
    opacity included."""
    with sync_playwright() as p:
        b, page = open_page(p, server)
        page.evaluate("() => window.__mm.setStyle('smooth')")
        page.evaluate("() => window.__mm.setStyle('original')")
        s = page.evaluate(SUNLIGHT_JS)
        errors = page.errors
        b.close()
    assert_original(s)
    assert errors == []
