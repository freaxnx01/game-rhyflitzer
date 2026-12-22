"""The Rhy Tourer's 3D model (assets/tourer.glb). Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_carselect import open_page, wait_frames

STATS_JS = "() => window.__mm.carStats()"


def load_tourer(page):
    g = page.evaluate("async () => { await window.__mm.loadVehicle('tourer'); return window.__mm.gltfVehicle('tourer'); }")
    page.evaluate("() => window.__mm.setVehicle(window.__mm.vehicles().tourer)")
    wait_frames(page)
    return g


def test_tourer_model_builds_true_to_size_paintable_with_lamps(server):
    """The tourer is about 4.57 m long and 1.7 m wide; four wheel nodes, two of them steering; one head and one
    tail lamp material; a paint material that takes the chosen colour."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        g = load_tourer(page)
        stats = page.evaluate(STATS_JS)
        # atomic rebuild + read: CAR_SIZE is a shared global that background builds (parked cars, depot slots) rewrite
        # between frames, so the size must be read in the same JS task as the tourer's own build
        size = page.evaluate("() => { window.__mm.setVehicle(window.__mm.vehicles().tourer); return window.__mm.carSize(); }")
        yaw = page.evaluate("() => window.__mm.wheelYaw()")
        b.close()
    assert g["state"] == "ready", g
    assert stats["triangles"] <= 25000, stats
    assert abs(size["l"] - 4.57) <= 0.05 and abs(size["w"] - 1.68) <= 0.08, size
    assert g["wheels"] == 4 and len(yaw["front"]) == 2 and len(yaw["rear"]) == 2, (g, yaw)
    assert g["lamps"]["head"] == 1 and g["lamps"]["tail"] == 1, g
    assert "Paint" in g["materials"] and g["paintColor"], g
    assert not errors, errors


def test_tourer_wheels_face_outwards(server):
    """No wheel inside out (the Coupé's right wheels were, #721): every wheel shows the same share of outward faces."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        load_tourer(page)
        facing = page.evaluate("() => window.__mm.wheelFacing()")
        b.close()
    assert len(facing) == 4 and min(facing) > 0.6 and max(facing) - min(facing) < 0.05, facing
    assert not errors, errors


def test_silver_birch_is_metallic_and_another_paint_takes_it_back(server):
    """Silver birch brings its own finish (metalness 0.5); navy afterwards gives the body its own finish back."""
    from test_carselect import open_carsel
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        load_tourer(page)
        open_carsel(page)
        page.click("#cspaints button[data-paint=birch]")
        birch = page.evaluate("() => ({ name: document.querySelector('#cspaintname').textContent, body: window.__mm.carMats().body })")
        page.click("#cspaints button[data-paint=navy]")
        navy = page.evaluate("() => window.__mm.carMats().body")
        b.close()
    assert birch["name"] == "Silver birch" and birch["body"]["metalness"] == 0.5 and birch["body"]["color"] == "#c9cbc3", birch
    assert navy["metalness"] == 0 and navy["color"] == "#1b2d5e", navy
    assert not errors, errors