"""#2212: the baked light-profile field ground loads in the browser and matches the live build (bake step 3).

A normal light load uses the bake (window.__mm.fieldBake().source === 'baked', live === 0); &nobake=1 forces the
live build (source === 'live'). Both must agree on the triangle counts (window.__mm.counts) and the sampled draped
triangles (every 100th parcel index, within 0.01 m). The full profile always refines fields live (source === 'live',
reason 'profile refines fields'). A separate check triangulates every field ring with THREE.ShapeUtils.triangulateShape
and with the vendored triangulateRing and expects them to be identical, since both now run the same earcut.

Slow (Playwright, several page loads): run in the foreground.
"""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

ROOT = Path(__file__).parents[1]
WORLD = ROOT / "data" / "world_hochrhein.json"
TERRAIN_BAKES = [ROOT / "data" / f"bake_hochrhein_{p}_terrain.bin" for p in ("full", "light")]
FIELD_BAKE = ROOT / "data" / "bake_hochrhein_light_fields.bin"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 300000
PIN = "season=green&advent=0"
needs_world = pytest.mark.skipif(
    not WORLD.exists() or not all(b.exists() for b in TERRAIN_BAKES) or not FIELD_BAKE.exists(),
    reason="run pipeline/osm.py build, pipeline/bake_terrain.mjs and pipeline/bake_fields.mjs first",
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
    page.wait_for_function("() => typeof window.__mm.fieldBake === 'function'", timeout=T)
    return b, page


def load_field_bake(p, server, query):
    br, page = open_page(p, server, query)
    out = page.evaluate("() => window.__mm.fieldBake()")
    counts = page.evaluate("() => ({ fields: window.__mm.counts.fields, eraFields: window.__mm.counts.eraFields })")
    errors = list(page.errors)
    br.close()
    return out, counts, errors


@needs_world
def test_baked_light_fields_match_live(server):
    """A normal light load uses the bake with no live fallback; ?nobake=1 forces the live build; both agree."""
    with sync_playwright() as p:
        baked, baked_counts, errors = load_field_bake(p, server, "gfx=light")
        assert errors == [], errors
        live, live_counts, errors = load_field_bake(p, server, "gfx=light&nobake=1")
        assert errors == [], errors

    assert baked["source"] == "baked", baked
    assert baked["live"] == 0, baked
    assert live["source"] == "live", live

    assert baked_counts["fields"]["tris"] == live_counts["fields"]["tris"], (baked_counts, live_counts)
    assert baked_counts["eraFields"]["tris"] == live_counts["eraFields"]["tris"], (baked_counts, live_counts)

    for kind in ("fields", "eraFields"):
        for a, b in zip(baked["sample"][kind], live["sample"][kind]):
            assert len(a) == len(b), (kind, a, b)
            for x, y in zip(a, b):
                assert abs(x - y) <= 0.01, (kind, x, y)


@needs_world
def test_full_profile_builds_fields_live(server):
    with sync_playwright() as p:
        full, _, errors = load_field_bake(p, server, "gfx=full")
        assert errors == [], errors

    assert full["source"] == "live", full
    assert full["reason"] == "profile refines fields", full


@needs_world
def test_triangulator_matches_three(server):
    """triangulateRing (the vendored earcut) and THREE.ShapeUtils.triangulateShape triangulate every field ring
    identically, since both now call the same earcut.js -- 0 differences across the real world's fields and
    era.fields rings/holes."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 960, "height": 540}).new_page()
        page.route("**/api/gallery", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html?{PIN}&gfx=light")
        page.wait_for_selector("#startbtn", timeout=T)
        page.wait_for_function(start_ready(), timeout=T)
        result = page.evaluate("""
            async () => {
              const THREE = await import('three');
              const { triangulateRing } = await import('./triangulate.js');
              const world = await (await fetch('./data/world_hochrhein.json')).json();
              const v2 = (r) => r.map(([x, z]) => new THREE.Vector2(x, z));
              let diffs = 0, rings = 0;
              const check = (ring, holes) => {
                rings++;
                const a = THREE.ShapeUtils.triangulateShape(v2(ring), (holes || []).map(v2));
                const b = triangulateRing(ring, holes || []);
                if (JSON.stringify(a) !== JSON.stringify(b)) diffs++;
              };
              for (const f of world.fields || []) check(f.ring, f.holes);
              for (const f of (world.era && world.era.fields) || []) check(f.ring, f.holes);
              return { diffs, rings };
            }
        """)
        b.close()

    assert result["rings"] > 0, result
    assert result["diffs"] == 0, result
