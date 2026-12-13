"""The Rhy Wedge's 3D model (assets/wedge.glb). Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_carselect import open_carsel, open_page, wait_frames

STATS_JS = "() => window.__mm.carStats()"


def load_wedge(page):
    g = page.evaluate("async () => { await window.__mm.loadVehicle('wedge'); return window.__mm.gltfVehicle('wedge'); }")
    page.evaluate("() => window.__mm.setVehicle(window.__mm.vehicles().wedge)")
    wait_frames(page)
    return g


def test_wedge_model_builds_true_to_size_paintable_with_lamps(server):
    """The wedge is 4.17 m long and about 2.09 m wide with the mirrors; four wheel nodes, two of them steering; one head and one
    tail lamp material; a paint material that takes the chosen colour."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        g = load_wedge(page)
        stats = page.evaluate(STATS_JS)
        size = page.evaluate("() => window.__mm.carSize()")
        yaw = page.evaluate("() => window.__mm.wheelYaw()")
        b.close()
    assert g["state"] == "ready", g
    assert stats["triangles"] <= 25000, stats
    assert abs(size["l"] - 4.17) <= 0.08 and abs(size["w"] - 2.09) <= 0.08, size
    assert g["wheels"] == 4 and len(yaw["front"]) == 2 and len(yaw["rear"]) == 2, (g, yaw)
    assert g["lamps"]["head"] == 1 and g["lamps"]["tail"] == 1, g
    assert "Paint" in g["materials"] and g["paintColor"], g
    assert not errors, errors


def test_wedge_wheels_face_outwards(server):
    """No wheel inside out (the Coupé's right wheels were, #721): every wheel shows the same share of outward faces."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        load_wedge(page)
        facing = page.evaluate("() => window.__mm.wheelFacing()")
        b.close()
    assert len(facing) == 4 and min(facing) > 0.6 and max(facing) - min(facing) < 0.05, facing
    assert not errors, errors


def test_swiss_red_from_the_factory_and_another_paint_takes_it(server):
    """Swiss red is the factory paint and what the car selection shows as selected; the ice swatch recolours the body."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, query="?vehicle=wedge")
        page.wait_for_function("() => window.__mm.gltfVehicle('wedge').state === 'ready'", timeout=180000)
        factory = page.evaluate("() => window.__mm.gltfVehicle('wedge').paintColor")
        open_carsel(page)
        swiss = page.evaluate("""() => ({ pressed: document.querySelector('#cspaints button[data-paint="swiss"]').getAttribute('aria-pressed'),
          name: document.querySelector('#cspaintname').textContent })""")
        page.click('#cspaints button[data-paint="ice"]')
        wait_frames(page)
        chosen = page.evaluate("() => window.__mm.gltfVehicle('wedge').paintColor")
        b.close()
    assert factory == "#e0322d" and swiss["pressed"] == "true" and swiss["name"] == "Swiss red", (factory, swiss)
    assert chosen == "#7fd1ff", chosen
    assert not errors, errors
