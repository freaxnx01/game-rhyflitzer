"""The Rhy Rumble's 3D model (assets/rumble.glb): a Model A Tudor cut down to an open roadster. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_carselect import T, open_carsel, open_page, pick_vehicle, wait_frames

STATS_JS = "() => window.__mm.carStats()"


def load_rumble(page):
    g = page.evaluate("async () => { await window.__mm.loadVehicle('rumble'); return window.__mm.gltfVehicle('rumble'); }")
    page.evaluate("() => window.__mm.setVehicle(window.__mm.vehicles().rumble)")
    wait_frames(page)
    return g


def test_rumble_model_builds_true_to_size_open_paintable_with_lamps(server):
    """The roadster is 3.7 m long and about 1.85 m wide over the fenders, and with the roof gone no taller than 1.65 m at the
    windscreen; four wheel nodes, two of them steering; one head and one tail lamp material; a paint material that takes the
    chosen colour."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        g = load_rumble(page)
        stats = page.evaluate(STATS_JS)
        size = page.evaluate("() => window.__mm.carSize()")
        yaw = page.evaluate("() => window.__mm.wheelYaw()")
        b.close()
    assert g["state"] == "ready", g
    assert stats["triangles"] <= 30000, stats
    assert 3.6 <= size["l"] <= 3.8 and 1.75 <= size["w"] <= 1.9, size
    assert size["h"] <= 1.65, size   # the roof is gone: the windscreen is the tallest part
    assert g["wheels"] == 4 and len(yaw["front"]) == 2 and len(yaw["rear"]) == 2, (g, yaw)
    assert g["lamps"]["head"] == 1 and g["lamps"]["tail"] == 1, g
    assert "Paint" in g["materials"] and g["paintColor"], g
    assert not errors, errors


def test_rumble_wheels_face_outwards(server):
    """No wheel inside out (the Coupé's right wheels were, #721): every wheel shows the same share of outward faces."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        load_rumble(page)
        facing = page.evaluate("() => window.__mm.wheelFacing()")
        b.close()
    assert len(facing) == 4 and min(facing) > 0.6 and max(facing) - min(facing) < 0.05, facing
    assert not errors, errors


def test_rumble_is_rhine_blue_from_the_factory(server):
    """Picking the rumble from the start car shows it in its own factory paint: Rhine blue #2f6a96, the swatch named."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        open_carsel(page)
        pick_vehicle(page, "rumble")
        page.wait_for_function("() => window.__mm.carsel().id === 'rumble'", timeout=T)
        page.wait_for_function("() => window.__mm.gltfVehicle('rumble').state === 'ready' && window.__mm.vehicle().model === 'gltf'", timeout=T)
        got = page.evaluate("() => ({ name: document.querySelector('#cspaintname').textContent, body: window.__mm.carMats().body.color })")
        b.close()
    assert got == {"name": "Rhine blue", "body": "#2f6a96"}, got
    assert not errors, errors
