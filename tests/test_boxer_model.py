"""The Rhy Boxer's 3D model (assets/boxer.glb), the rally saloon with the rear wing. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_carselect import open_page, wait_frames

STATS_JS = "() => window.__mm.carStats()"


def load_boxer(page):
    g = page.evaluate("async () => { await window.__mm.loadVehicle('boxer'); return window.__mm.gltfVehicle('boxer'); }")
    page.evaluate("() => window.__mm.setVehicle(window.__mm.vehicles().boxer)")
    wait_frames(page)
    return g


def test_boxer_model_builds_true_to_size_with_lamps_and_gold_rims(server):
    """The saloon is 4.4 m long, a four-wheel glTF model with two steering wheels, one head and one tail lamp
    material, the fixed blue-and-gold livery (a Rim material, no paint material)."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        g = load_boxer(page)
        stats = page.evaluate(STATS_JS)
        size = page.evaluate("() => window.__mm.carSize()")
        yaw = page.evaluate("() => window.__mm.wheelYaw()")
        b.close()
    assert g["state"] == "ready", g
    assert stats["triangles"] <= 25000, stats
    assert abs(size["l"] - 4.4) <= 0.1, size
    assert g["wheels"] == 4 and len(yaw["front"]) == 2 and len(yaw["rear"]) == 2, (g, yaw)
    assert g["lamps"]["head"] == 1 and g["lamps"]["tail"] == 1, g
    assert "Paint" not in g["materials"], g
    assert "Rim" in g["materials"], g
    assert not errors, errors
