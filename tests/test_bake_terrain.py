"""#2215: the baked terrain patches load in the browser and match the live build exactly (bake step 2b).

For both graphics profiles (gfx=light, gfx=full): a normal load uses the bake (window.__mm.terrainPatches().source
=== 'baked'); &nobake=1 forces the live build (source === 'live'). Both must agree on the cut/fit cell key set
(keysHash) and the sampled values (every 50th sorted key, within 0.01 m) -- the point of baking is that it's
indistinguishable from the live build, not just that it loads.

Slow (Playwright, two page loads per profile): run in the foreground.
"""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

ROOT = Path(__file__).parents[1]
WORLD = ROOT / "data" / "world_hochrhein.json"
BAKES = [ROOT / "data" / f"bake_hochrhein_{p}_terrain.bin" for p in ("full", "light")]
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 300000
PIN = "season=green&advent=0"
needs_world = pytest.mark.skipif(
    not WORLD.exists() or not all(b.exists() for b in BAKES),
    reason="run pipeline/osm.py build and pipeline/bake_terrain.mjs first",
)


def open_page(p, server, query):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 960, "height": 540}).new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route("**/api/gallery", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?{PIN}&{query}")
    page.wait_for_selector("#startbtn", timeout=T)
    page.wait_for_function(start_ready(), timeout=T)
    page.wait_for_function("() => typeof window.__mm.terrainPatches === 'function'", timeout=T)
    return b, page


def load_terrain_patches(p, server, query):
    br, page = open_page(p, server, query)
    out = page.evaluate("() => ({ ...window.__mm.terrainPatches(), fine: window.__mm.fineBake })")
    errors = list(page.errors)
    br.close()
    return out, errors


@needs_world
@pytest.mark.parametrize("gfx", ["light", "full"])
def test_baked_terrain_matches_live(server, gfx):
    """A normal load uses the bake; ?nobake=1 forces the live build; both agree on keys and sampled values."""
    with sync_playwright() as p:
        baked, errors = load_terrain_patches(p, server, f"gfx={gfx}")
        assert errors == [], errors
        live, errors = load_terrain_patches(p, server, f"gfx={gfx}&nobake=1")
        assert errors == [], errors

    assert baked["source"] == "baked", baked
    assert live["source"] == "live", live
    # #2200: light draws its fine cells from the fine bake, every one of them; full and ?nobake=1 draw them live
    if gfx == "light":
        assert baked["fine"] and baked["fine"]["baked"] > 0 and baked["fine"]["live"] == 0, baked["fine"]
    else:
        assert baked["fine"] is None, baked["fine"]
    assert live["fine"] is None, live["fine"]
    assert baked["cut"] == live["cut"] and baked["fit"] == live["fit"], (baked, live)
    assert baked["keysHash"] == live["keysHash"], (baked["keysHash"], live["keysHash"])
    for kind in ("cut", "fit"):
        for a, b in zip(baked["sample"][kind], live["sample"][kind]):
            assert len(a) == len(b), (kind, a, b)
            for x, y in zip(a, b):
                assert abs(x - y) <= 0.01, (kind, x, y)
