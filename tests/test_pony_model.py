"""The Rhy Pony's 3D model (assets/pony.glb). Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_carselect import T, open_carsel, open_page, pick_vehicle, wait_frames

STATS_JS = "() => window.__mm.carStats()"


def load_pony(page):
    g = page.evaluate("async () => { await window.__mm.loadVehicle('pony'); return window.__mm.gltfVehicle('pony'); }")
    page.evaluate("() => window.__mm.setVehicle(window.__mm.vehicles().pony)")
    wait_frames(page)
    return g


def test_pony_model_builds_true_to_size_paintable_with_lamps(server):
    """The pony is 4.66 m long and 1.83 m wide; four wheel nodes, two of them steering; one head and one
    tail lamp material; a paint material that takes the chosen colour."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        g = load_pony(page)
        stats = page.evaluate(STATS_JS)
        size = page.evaluate("() => window.__mm.carSize()")
        yaw = page.evaluate("() => window.__mm.wheelYaw()")
        b.close()
    assert g["state"] == "ready", g
    assert stats["triangles"] <= 30000, stats
    assert abs(size["l"] - 4.66) <= 0.06 and abs(size["w"] - 1.83) <= 0.08, size
    assert g["wheels"] == 4 and len(yaw["front"]) == 2 and len(yaw["rear"]) == 2, (g, yaw)
    assert g["lamps"]["head"] == 1 and g["lamps"]["tail"] == 1, g
    assert "Paint" in g["materials"] and g["paintColor"], g
    assert not errors, errors


def test_pony_wheels_face_outwards(server):
    """No wheel inside out (the Coupé's right wheels were, #721): every wheel shows the same share of outward faces."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        load_pony(page)
        facing = page.evaluate("() => window.__mm.wheelFacing()")
        b.close()
    assert len(facing) == 4 and min(facing) > 0.6 and max(facing) - min(facing) < 0.05, facing
    assert not errors, errors


def test_pony_is_yellow_from_the_factory(server):
    """Picking the pony from the start car shows it in its own factory paint: Sunflower #ffc61a, the swatch named."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        open_carsel(page)
        pick_vehicle(page, "pony")
        page.wait_for_function("() => window.__mm.carsel().id === 'pony'", timeout=T)
        page.wait_for_function("() => window.__mm.gltfVehicle('pony').state === 'ready' && window.__mm.vehicle().model === 'gltf'", timeout=T)
        got = page.evaluate("() => ({ name: document.querySelector('#cspaintname').textContent, body: window.__mm.carMats().body.color })")
        b.close()
    assert got == {"name": "Sunflower", "body": "#ffc61a"}, got
    assert not errors, errors
