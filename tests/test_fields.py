"""#506: real farm parcels on the Swiss side, draped on the terrain, never on a road."""
import json

import pytest
from playwright.sync_api import sync_playwright

from test_smoke import ARGS, WORLD, MMH   # flat import, like test_suedspange.py's `from test_street_labels import ARGS, WORLD`


def _served_world_has_lwb_fields() -> bool:
    """The served world file carries cantonal fields only when it was rebuilt with --fields."""
    if not WORLD.exists():
        return False
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    return any(f.get("src") == "lwb" for f in w.get("fields", []))


needs_fields_world = pytest.mark.skipif(
    not (WORLD.exists() and MMH.exists() and _served_world_has_lwb_fields()),
    reason="run pipeline/osm.py build --fields and terrain.py first (docs/11-pipeline-osm.md)")


@needs_fields_world
def test_fields_are_drawn_on_the_terrain_and_off_the_roads(server):
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 320, "height": 180})
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.counts && window.__mm.counts.fields && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        page.wait_for_selector("#mmhstatus.real", timeout=240000)
        counts = page.evaluate("() => window.__mm.counts.fields")        # n, tris, lwb, osm
        centre = page.evaluate("() => window.__mm.fieldProbe()")          # a ray at the centre of the largest Sisslerfeld parcel
        road = page.evaluate("() => window.__mm.rayHits(280, 418.2)")     # Geuerenstrasse centre line (#290 spot)
        staffelweg = page.evaluate("""() => { const out = [];
          for (const [px, pz] of [[-1011.3, 4713.9], [-1013.3, 4707.4], [-1000, 4694]]) for (let s = 0; s <= 30; s++) {
            const x = px + 0.97 * s, z = pz + 0.24 * s, r = window.__mm.rayHits(x, z), f = Math.max(r.field ?? -1e9, r.meadow ?? -1e9);
            if (f > -1e8) out.push([x, z, f - window.__mm.terrainAt(x, z)]); }
          return out; }""")   # #1943: beside the Staffelweg at Flugplatz Schupfart (was up to 1.74 m)
        br.close()
    print(counts, centre, road)
    assert counts["n"] >= 3000 and counts["lwb"] >= 2500 and counts["osm"] >= 1 and counts["tris"] < 1000000, counts
    assert centre["hit"] in ("field", "meadow") and 0.01 <= centre["y"] - centre["terrain"] <= 0.6, centre
    assert road["field"] is None and road["meadow"] is None, road
    assert staffelweg, "no field hit on the Staffelweg lines"
    assert max(d for *_, d in staffelweg) <= 0.6, max(staffelweg, key=lambda p: p[2])


@needs_fields_world
def test_meadow_and_field_are_stored_indexed(server):
    """#2147: the two roles share their corners again (main: 2.48 M vertices, 66 MB, no index) and look the same."""
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 320, "height": 180})
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.gpuGeometry && window.__mm.counts && window.__mm.counts.fields && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        g = page.evaluate("() => window.__mm.gpuGeometry()")
        tris = page.evaluate("() => window.__mm.counts.fields.tris")
        flat = page.evaluate("() => [window.__mm.roleFlat('field'), window.__mm.roleFlat('meadow'), window.__mm.roleFlat('grass')]")
        br.close()
    roles = [g[r] for r in ("field", "meadow") if r in g]
    assert roles, g
    for r in roles:
        assert r["index"] >= 2 * r["verts"], r
    assert sum(r["bytes"] for r in roles) <= 0.35 * sum(r["flatBytes"] for r in roles), roles   # expected 0.20-0.25, main 0.61
    drawn = sum(r["index"] for r in roles) // 3
    assert 0.95 * tris <= drawn <= tris, (drawn, tris)                                          # same triangles as before
    assert flat == [True, True, False], flat                                                    # only the two roles are flat-shaded
