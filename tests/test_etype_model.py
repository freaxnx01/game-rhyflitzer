"""The Rhy Cat's 3D model (assets/etype.glb). Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_carselect import open_page, wait_frames

STATS_JS = "() => window.__mm.carStats()"


def load_etype(page):
    g = page.evaluate("async () => { await window.__mm.loadVehicle('etype'); return window.__mm.gltfVehicle('etype'); }")
    page.evaluate("() => window.__mm.setVehicle(window.__mm.vehicles().etype)")
    wait_frames(page)
    return g


def test_etype_model_builds_true_to_size_paintable_with_lamps(server):
    """The cat is about 4.44 m long and 1.66 m wide; four wheel nodes, two of them steering; one head and one
    tail lamp material; a paint material that takes the chosen colour."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        g = load_etype(page)
        stats = page.evaluate(STATS_JS)
        # atomic rebuild + read: CAR_SIZE is a shared global that background builds (parked cars, depot slots) rewrite
        # between frames, so the size must be read in the same JS task as the cat's own build
        size = page.evaluate("() => { window.__mm.setVehicle(window.__mm.vehicles().etype); return window.__mm.carSize(); }")
        yaw = page.evaluate("() => window.__mm.wheelYaw()")
        b.close()
    assert g["state"] == "ready", g
    assert stats["triangles"] <= 30000, stats
    assert abs(size["l"] - 4.44) <= 0.06 and abs(size["w"] - 1.66) <= 0.06, size
    assert g["wheels"] == 4 and len(yaw["front"]) == 2 and len(yaw["rear"]) == 2, (g, yaw)
    assert g["lamps"]["head"] == 1 and g["lamps"]["tail"] == 1, g
    assert "Paint" in g["materials"] and g["paintColor"], g
    assert not errors, errors


def test_etype_wheels_face_outwards(server):
    """No wheel inside out (the Coupé's right wheels were, #721): every wheel shows the same share of outward faces."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        load_etype(page)
        facing = page.evaluate("() => window.__mm.wheelFacing()")
        b.close()
    assert len(facing) == 4 and min(facing) > 0.6 and max(facing) - min(facing) < 0.05, facing
    assert not errors, errors


def test_british_racing_green_paints_the_cat_and_keeps_the_plain_finish(server):
    """British racing green is #1a5a3a on the body and, unlike silver metallic, brings no finish of its own: the
    plain finish stays, and navy afterwards keeps it too."""
    from test_carselect import open_carsel
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        load_etype(page)
        open_carsel(page)
        page.click("#cspaints button[data-paint=brg]")
        brg = page.evaluate("() => ({ name: document.querySelector('#cspaintname').textContent, body: window.__mm.carMats().body })")
        page.click("#cspaints button[data-paint=navy]")
        navy = page.evaluate("() => window.__mm.carMats().body")
        b.close()
    assert brg["name"] == "British racing green" and brg["body"]["color"] == "#1a5a3a" and brg["body"]["metalness"] == 0, brg
    assert navy["color"] == "#1b2d5e" and navy["metalness"] == 0, navy
    assert not errors, errors
