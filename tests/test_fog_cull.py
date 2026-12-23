"""#2200 (fps on the Tab A8): light does not draw what lies wholly in its fog (fogcull.js) and draws its whole-map role
meshes as tiles (tiles.js), so the fog and the frustum cull most of them; full draws everything as before. Light also composes
the matrices of the forest and the ground tiles once (staticfreeze.js), so a frame's matrix update visits under half the scene.

At the Sisseln Hauptstrasse, looking west, light drew ~770 calls before -- ~500 of them meshes past the fog's end. A teleport
puts everything back first, so the new spot is never found still culled. Slow (two page loads): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_world_fingerprint import open_world

SPOT = "() => window.__mm.place(1883, -291, Math.PI)"


def settle(page):
    page.evaluate(SPOT)
    page.wait_for_timeout(3000)
    return page.evaluate("() => ({ ...window.__mm.renderInfo(), ...window.__mm.fogCull(), tiles: window.__mm.tiles(), frozen: window.__mm.frozen() })")


def test_light_skips_what_lies_in_its_fog(server):
    with sync_playwright() as p:
        b, page = open_world(p, server, "&gfx=light")
        page.click("#startbtn")
        light = settle(page)
        reset = page.evaluate("() => { window.__mm.place(1883, -291, Math.PI); return window.__mm.fogCull().hidden; }")   # in one task: no frame between
        errors = page.errors
        b.close()
    assert errors == []
    assert light["on"] and light["reach"] == 840
    assert light["hidden"] > 300
    assert light["calls"] < 400
    assert light["tiles"]["on"] and light["tiles"]["tiles"] > 100   # the whole-map role meshes drawn as 512 m tiles
    assert light["triangles"] < 2_000_000                            # 4.3 M before the tiles
    assert reset == 0
    frozen = light["frozen"]                                         # staticfreeze.js: the forest and the ground tiles
    assert frozen["on"] and frozen["frozen"] > 4000                  # composed once, not every frame
    assert frozen["walked"] < frozen["objects"] * 0.5                # ~3 000 of ~8 000 objects visited per frame (all before)


def test_full_draws_everything(server):
    with sync_playwright() as p:
        b, page = open_world(p, server, "&gfx=full")
        page.click("#startbtn")
        full = settle(page)
        b.close()
    assert not full["on"] and full["hidden"] == 0
    assert not full["tiles"]["on"] and full["tiles"]["tiles"] == 0
    assert not full["frozen"]["on"] and full["frozen"]["frozen"] == 0
    assert full["frozen"]["walked"] == full["frozen"]["objects"]     # every object, every frame, as before
