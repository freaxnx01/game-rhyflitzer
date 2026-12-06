"""#1409: the depot's slab reads as one continuous asphalt surface -- no field or meadow strip shows through it.
Needs the real OSM world and the measured terrain (both committed under data/). Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_jump import ARGS, needs_measured


@needs_measured
def test_depot_slab_is_one_asphalt_surface_over_the_fields(server):
    """#1409: 237 of 306 points showed field or meadow above the slab (up to 1.0 m), grass up to 4.9 cm, before the
    depot's fields were cut out from under its asphalt slab."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_page(viewport={"width": 1280, "height": 720})
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.sim && /measured/.test(document.querySelector('#mmhstatus')?.textContent || '')", timeout=240000)
        page.click("#startbtn", timeout=180000)
        g = page.evaluate("() => window.__mm.counts.depotGround")
        bad = page.evaluate("""() => { const g = window.__mm.counts.depotGround, out = [];
          for (let x = g.x0 + 1; x < g.x0 + g.length; x += 6) for (let z = g.z0 + 1; z < g.z0 + g.width; z += 6) {
            const s = window.__mm.depotSlabAt(x, z), h = window.__mm.rayHits(x, z);
            if (s === null) { out.push([x, z, 'no slab']); continue; }
            for (const k of ['field', 'meadow']) if (h[k] != null && h[k] > s - 0.01) out.push([x, z, k, h[k] - s]);
            if (h.grass != null && h.grass > s - 0.01) out.push([x, z, 'grass', h.grass - s]); }
          return out; }""")
        b.close()
    assert g["surface"] == "asphalt" and g["maxLift"] < 0.15, g
    assert not bad, bad[:10]
