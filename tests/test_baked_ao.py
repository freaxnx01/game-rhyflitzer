"""#1366: baked ambient occlusion -- foot/eave/corner wall shades in Original, none in Smooth, vertex budget held.
Slow (Playwright): run in the foreground. Like tests/test_gpu_geometry.py this loads the real measured terrain,
so the byte budget is the one that test asserts too."""
import json
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && window.__mm.gpuGeometry && document.querySelector('#worldstatus')?.textContent"
MB = 1048576
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")

DOOR_IDS = [171822842, 171822922, 199700571]   # as tests/test_house_facades.py: two on the Hauptstrasse, one on the Winkelackerstrasse
L_ID = 26270374                                # an L-shaped flat building (2 concave ring corners), no photo tile, not modern
AO_ROLES = ["wall", "wallDoor", "plaster", "hall", "hallBand", "rowHouse", "bodenacker", "bodenackerLoggia"]
BASE_WALL_VERTS = 106734                       # summed AO_ROLES verts of __mm.gpuGeometry(), measured on main fea35a4
FOOT = 0.72                                    # 1 - AO.foot (ao.js): the box() foot keeps today's darkBottom value
EAVE = 0.85                                    # 1 - AO.eave (ao.js)


def open_page(p, server):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 1280, "height": 720}).new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=300000)
    return b, page


@needs_world
def test_gable_houses_foot_and_eave_darkened(server):
    """Every reported gable house has its darkest shade at the foot and under the eave, and stays flat-lit between."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        for i in DOOR_IDS:
            ao = page.evaluate(f"() => window.__mm.aoBuilding({i})")
            assert ao, i
            assert abs(ao["footMin"] - FOOT) <= 0.02, (i, ao)
            assert abs(ao["eaveMin"] - EAVE) <= 0.02, (i, ao)
            assert ao["flatShare"] > 0.3, (i, ao)
        assert page.errors == [], page.errors
        br.close()


@needs_world
def test_l_shaped_flat_concave_corner_darkened(server):
    """The L-shaped flat building darkens at its concave footprint corners (extrudeFootprint ring)."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        ao = page.evaluate(f"() => window.__mm.aoBuilding({L_ID})")
        assert ao, L_ID
        assert ao["corners"] >= 1, ao
        assert page.errors == [], page.errors
        br.close()


@needs_world
def test_bodenacker_parapet_has_no_ao(server):
    """plasterWhite (the parapet band, tinted in Smooth) and the roofs keep a shade of exactly 1."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        for role in ("plasterWhite", "roof"):
            assert page.evaluate(f"() => window.__mm.aoRoleMin({role!r})") == 1, role
        assert page.errors == [], page.errors
        br.close()


@needs_world
def test_smooth_ao_roles_have_no_vertex_colours(server):
    """Smooth draws every present AO role without vertex colours, so it cannot see the baked AO."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        page.evaluate("() => window.__mm.setStyle('smooth')")
        for role in AO_ROLES:
            v = page.evaluate(f"() => window.__mm.roleVertexColors({role!r})")
            if v is not None:
                assert v is False, role
        assert page.errors == [], page.errors
        br.close()


@needs_world
def test_wall_vertex_budget(server):
    """The band split may at most 2.5x the AO-role wall vertices, and the GPU byte budget of #1065 still holds."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        out = page.evaluate(
            """() => { const g = window.__mm.gpuGeometry();
                return { verts: %r.reduce((s, r) => s + (g[r]?.verts || 0), 0),
                         bytes: Object.values(g).reduce((s, r) => s + r.bytes, 0) }; }""" % (AO_ROLES,))
        assert page.errors == [], page.errors
        br.close()
    assert out["verts"] <= 2.5 * BASE_WALL_VERTS, out
    assert out["bytes"] <= 170 * MB, out


def door_normal(k, rot):
    """The outward normal (world frame) of facade face k, as gableHouseWalls winds its corners (test_house_facades)."""
    import math
    c, s = math.cos(rot), math.sin(rot)
    return [(-s, c), (c, s), (s, -c), (-c, -s)][k]


@needs_world
def test_strip_original_only(server):
    """The contact strip's material is visible in Original, hidden in Smooth, back in Original."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        assert page.evaluate("() => window.__mm.ao().meshes.length") > 0, "no strip mesh"
        assert all(m["materialVisible"] for m in page.evaluate("() => window.__mm.ao()")["meshes"])
        page.evaluate("() => window.__mm.setStyle('smooth')")
        assert all(not m["materialVisible"] for m in page.evaluate("() => window.__mm.ao()")["meshes"])
        page.evaluate("() => window.__mm.setStyle('original')")
        assert all(m["materialVisible"] for m in page.evaluate("() => window.__mm.ao()")["meshes"])
        assert page.errors == [], page.errors
        br.close()


@needs_world
def test_strip_one_per_layer_era_switch(server):
    """One strip mesh per era layer: at most two shown, and Ctrl+Y hides the modern ones and shows the 1952 ones."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        page.click("#startbtn", timeout=180000)
        meshes = page.evaluate("() => window.__mm.ao().meshes")
        assert len(meshes) <= 3, meshes   # today + modern + past, one per layer
        shown = [m["layer"] for m in meshes if m["visible"] and m["materialVisible"]]
        assert len(shown) <= 2, shown
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        after = page.evaluate("() => window.__mm.ao().meshes")
        hidden = [m["layer"] for m in after if not m["visible"]]
        shown_after = [m["layer"] for m in after if m["visible"] and m["materialVisible"]]
        assert "modern" in hidden, after
        assert "past" in shown_after, after
        assert page.errors == [], page.errors
        br.close()


@needs_world
def test_strip_compact_and_not_raycast(server):
    """The strip keeps its per-vertex alpha through the GPU compaction, and no ray ever hits it."""
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    by_id = {b["id"]: b for b in w["buildings"]}
    with sync_playwright() as p:
        br, page = open_page(p, server)
        fmt = page.evaluate("() => window.__mm.gpuGeometry()['contactShade']?.formats.color")
        assert fmt == "Uint8Array/4", fmt
        for i in DOOR_IDS:
            door = page.evaluate(f"() => window.__mm.houseDoor({i})")
            n = door_normal(door["k"], by_id[i]["rect"][4])
            x, z = door["x"] + n[0] * 0.5, door["z"] + n[1] * 0.5   # 0.5 m outside the wall: on the strip
            hit = page.evaluate(f"() => window.__mm.topAt({x}, {z})")
            assert hit and hit["role"] != "contactShade", (i, hit)
        assert page.errors == [], page.errors
        br.close()


@needs_world
def test_strip_vertex_budget(server):
    """Every reported house carries a strip, and the strips stay cheap against the wall vertex baseline.

    The plan drafted a 0.25 cap, but the design (#1366) fixes a band around every building sampled every
    AO.stripStep = 4 m, and the 3165 buildings sum ~95 km of footprint edge: even the theoretical 2 shared
    vertices per sample measure ~0.7x BASE. The flat-run collapsing lands at ~0.45 today; 0.6 still catches
    a collapse that silently stopped working (~0.71 without it)."""
    with sync_playwright() as p:
        br, page = open_page(p, server)
        for i in DOOR_IDS:
            assert page.evaluate(f"() => window.__mm.aoBuilding({i}).stripVerts") > 0, i
        meshes = page.evaluate("() => window.__mm.ao().meshes")
        assert page.errors == [], page.errors
        br.close()
    today = next((m["verts"] for m in meshes if m["layer"] == "today"), 0)
    assert today > 0, meshes
    assert today <= 0.6 * BASE_WALL_VERTS, today
