"""#457: leaving a room frees the geometry of its instanced meshes, never the forest's shared tree geometry. Foreground."""
from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && window.__mm.leaveRoom && document.querySelector('#worldstatus')?.textContent"


def test_leaving_a_room_frees_its_own_geometry_and_keeps_the_trees(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_function(READY, timeout=300000)
        page.evaluate("() => window.__mm.leaveRoom(1)")   # build the Atomium room (fries)
        rows = page.evaluate("() => window.__mm.leaveRoom(0)")   # leave it
        b.close()
    own = [r for r in rows if not r["shared"]]
    assert any(r["instanced"] for r in own), rows   # the fries stick: the case under test exists
    assert all(r["disposed"] for r in own), [r for r in own if not r["disposed"]]
    shared = [r for r in rows if r["shared"]]
    assert shared and not any(r["disposed"] for r in shared), shared   # the room trees keep the world's geometry
    assert errors == [], errors
