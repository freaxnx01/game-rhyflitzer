"""#1968: the Ente's 3D model (assets/duck.glb). Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_carselect import open_page, wait_frames

STATS_JS = "() => window.__mm.carStats()"


def load_duck(page):
    g = page.evaluate("async () => { await window.__mm.loadVehicle('duck'); return window.__mm.gltfVehicle('duck'); }")
    page.evaluate("() => window.__mm.setVehicle(window.__mm.vehicles().duck)")
    wait_frames(page)
    return g


def test_duck_model_builds_with_four_turning_wheels_true_to_size(server):
    """The model is 3.83 m long, 1.60 m high and 1.48 m wide; four wheel nodes; one head and one tail lamp material."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        g = load_duck(page)
        stats = page.evaluate(STATS_JS)
        size = page.evaluate("() => window.__mm.carSize()")
        yaw = page.evaluate("() => window.__mm.wheelYaw()")
        b.close()
    assert g["state"] == "ready", g
    assert stats["triangles"] <= 40000, stats
    assert abs(size["l"] - 3.83) <= 0.1 and abs(size["h"] - 1.60) <= 0.08 and abs(size["w"] - 1.48) <= 0.08, size
    assert g["wheels"] == 4 and len(yaw["front"]) == 2 and len(yaw["rear"]) == 2, (g, yaw)
    assert g["lamps"]["head"] == 1 and g["lamps"]["tail"] == 1, g
    assert not errors, errors


def test_duck_model_swaps_in_from_the_url(server):
    """?vehicle=duck starts with the compact standing in and swaps the model in when it arrives."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, query="?vehicle=duck")
        page.wait_for_function("() => window.__mm.gltfVehicle('duck').state === 'ready' && window.__mm.gltfVehicle('duck').wheels === 4", timeout=180000)
        size = page.evaluate("() => window.__mm.carSize()")
        b.close()
    assert abs(size["l"] - 3.83) <= 0.1, size
    assert not errors, errors
