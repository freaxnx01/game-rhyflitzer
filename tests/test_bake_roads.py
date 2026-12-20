"""#2240 + #2327 (A2): the baked road ribbon heights, markings and discs load in the browser and match the live
build (road bake step 2, step 3).

A normal load (either profile) uses the bake (window.__mm.roadBake().source === 'baked', ribbons.live === 0,
discs.live === 0); &nobake=1 forces the live build (source === 'live'). Both must agree on the mark/disc counts and
the sampled positions (every 50th mark record's first 6 vertices, every 500th disc's tris), within 0.01 m.

Every marking vertex of the baked load is also compared, in order, against a live build on the same baked terrain
(the road bake's fetch blocked, so markings and ribbon heights fall back to live): within 0.01 m. Not against
&nobake=1: there the terrain itself is built live, and the live terrain differs from the baked one under the
markings by up to ~0.14 m. The drawn road geometry (position sums, per role) is compared the same way, against the
same-terrain build, not &nobake=1, for the same reason -- within 0.01 m, same as the rest of this module, not
exact equality: Node and Chromium take the same height formula to very slightly different float64 results
(tests/roadbuild.test.mjs documents ~8e-7 m, sub-micrometre), which on rare occasion lands a value on opposite
sides of a float32 rounding boundary -- confirmed once in 3667 roads' worth of vertices (a 0.001 digest-sum
difference, i.e. a single float32 ULP on one vertex). A real road-stage bug would move a sum by orders of
magnitude more than that.

Slow (Playwright, several page loads): run in the foreground.
"""
import base64
from array import array
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

ROOT = Path(__file__).parents[1]
WORLD = ROOT / "data" / "world_hochrhein.json"
TERRAIN_BAKES = [ROOT / "data" / f"bake_hochrhein_{p}_terrain.bin" for p in ("full", "light")]
ROAD_BAKES = [ROOT / "data" / f"bake_hochrhein_{p}_roads.bin" for p in ("full", "light")]
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 300000
PIN = "season=green&advent=0"
needs_world = pytest.mark.skipif(
    not WORLD.exists() or not all(b.exists() for b in TERRAIN_BAKES) or not all(b.exists() for b in ROAD_BAKES),
    reason="run pipeline/osm.py build, pipeline/bake_terrain.mjs and pipeline/bake_roads.mjs first",
)


def open_page(p, server, query, block_road_bake=False):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 960, "height": 540}).new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route("**/api/gallery", lambda r: r.fulfill(status=404, body=""))
    if block_road_bake:
        page.route("**/data/bake_hochrhein_*_roads.bin", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?{PIN}&{query}")
    page.wait_for_selector("#startbtn", timeout=T)
    page.wait_for_function(start_ready(), timeout=T)
    page.wait_for_function("() => typeof window.__mm.roadBake === 'function'", timeout=T)
    return b, page


ROAD_ROLES = ["motorway", "gravel", "roadOsm", "road"]


def load_road_bake(p, server, query, block_road_bake=False):
    br, page = open_page(p, server, query, block_road_bake)
    out = page.evaluate("() => window.__mm.roadBake()")
    out["markPos"] = array("f", base64.b64decode(page.evaluate("() => window.__mm.roadMarkPositions()")))
    out["roadGeomDigest"] = page.evaluate(
        "(roles) => { const keys = window.__mm.roleDigestKeys(roles); const all = window.__mm.geometryDigest();"
        " const out = {}; for (const k of keys) out[k] = all[k]; return out; }",
        ROAD_ROLES,
    )
    errors = list(page.errors)
    br.close()
    return out, errors


def max_diff(a, b):
    """The largest coordinate difference between two equally long vertex lists, and the first vertex reaching it."""
    assert len(a) == len(b), (len(a), len(b))
    worst, at = 0.0, None
    for i, (x, y) in enumerate(zip(a, b)):
        d = abs(x - y)
        if d > worst:
            worst, at = d, i // 3
    return worst, at


@needs_world
@pytest.mark.parametrize("gfx", ["light", "full"])
def test_baked_roads_match_live(server, gfx):
    """A normal load uses the bake with no live disc fallback; ?nobake=1 forces the live build; both agree."""
    with sync_playwright() as p:
        baked, errors = load_road_bake(p, server, f"gfx={gfx}")
        assert errors == [], errors
        live, errors = load_road_bake(p, server, f"gfx={gfx}&nobake=1")
        assert errors == [], errors
        same_terrain, errors = load_road_bake(p, server, f"gfx={gfx}", block_road_bake=True)
        assert errors == [], errors

    assert baked["source"] == "baked", baked
    assert baked["ribbons"]["live"] == 0, baked
    assert baked["discs"]["live"] == 0, baked
    assert live["source"] == "live", live
    assert same_terrain["source"] == "live" and same_terrain["reason"] == "fetch failed", same_terrain

    # #2327 (A2): the baked ribbon heights drive buildRoadSurfaces directly, so the drawn road geometry matches a
    # live build on the same (baked) terrain -- see the module docstring for why this is compared against
    # same_terrain (not &nobake=1) and within 0.01 m (not exact equality).
    baked_digest, live_digest = baked["roadGeomDigest"], same_terrain["roadGeomDigest"]
    assert baked_digest, "no road role geometry found"
    assert set(baked_digest) == set(live_digest), (sorted(baked_digest), sorted(live_digest))
    for key in baked_digest:
        a, b = baked_digest[key], live_digest[key]
        assert a[0] == b[0], f"{key}: vertex count differs ({a[0]} vs {b[0]})"
        for x, y in zip(a[1:], b[1:]):
            assert abs(x - y) <= 0.01, f"{key}: digest sum differs by {abs(x - y):.4f} (baked={x}, same_terrain={y})"

    assert baked["marks"]["runs"] == live["marks"]["runs"], (baked, live)
    assert baked["marks"]["verts"] == live["marks"]["verts"], (baked, live)
    assert baked["discs"]["n"] == live["discs"]["n"], (baked, live)

    for kind in ("marks", "discs"):
        for a, b in zip(baked["sample"][kind], live["sample"][kind]):
            assert len(a) == len(b), (kind, a, b)
            for x, y in zip(a, b):
                assert abs(x - y) <= 0.01, (kind, x, y)

    assert len(baked["markPos"]) > 0, "no marking vertices read"
    worst, at = max_diff(baked["markPos"], same_terrain["markPos"])
    assert worst <= 0.01, f"baked marking vertex {at} is {worst:.3f} m off the live build on the same terrain"
