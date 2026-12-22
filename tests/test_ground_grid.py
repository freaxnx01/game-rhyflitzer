"""Debug ground grid: the Ground grid button in the debug panel drapes a wire lattice over the ground within 40 m and puts a
post on every road edge coloured by how far it stands over the ground beside it; the panel reads the gaps. Slow (Playwright):
run in the foreground."""
from playwright.sync_api import sync_playwright

from conftest import start_ready
from test_world_fingerprint import needs_world

T = 300000
SPOT = (1605, -307)   # the Sisseln Hauptstrasse spot of the maintainer's Chromebook screenshot (its viewport, too)


@needs_world
def test_ground_grid_shows_the_road_edge_gaps_and_hides_again(server):
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_context(viewport={"width": 1536, "height": 872}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html?season=green&advent=0&gfx=light&debug")
        page.wait_for_selector("#startbtn", timeout=T)
        page.wait_for_function(start_ready(), timeout=T)
        page.click("#startbtn", timeout=180000)
        page.evaluate(f"() => window.__mm.place({SPOT[0]}, {SPOT[1]}, 0)")
        assert page.evaluate("() => window.__mm.groundGrid().shown") is False
        page.click("#debuggrid")
        page.wait_for_function("() => { const g = window.__mm.groundGrid(); return g.shown && g.stats && g.stats.n > 0; }", timeout=60000)
        g = page.evaluate("() => window.__mm.groundGrid()")
        page.wait_for_function("() => /^gap near /m.test(document.getElementById('debugtext').innerText)", timeout=10000)
        line = next(l for l in page.inner_text("#debugtext").split("\n") if "gap near" in l)
        pressed = page.get_attribute("#debuggrid", "aria-pressed")
        stored = page.evaluate("() => localStorage.getItem('mm.debugGrid')")
        page.click("#debuggrid")
        page.wait_for_function("() => !window.__mm.groundGrid().shown", timeout=10000)
        off = page.evaluate("() => window.__mm.groundGrid()")
        b.close()
    assert g["on"] and g["edges"] == g["stats"]["n"] > 50
    assert g["segments"] == 2 * 41 * 40   # 41 lines each way, 2 m apart, 40 segments each
    assert 0 < g["stats"]["mean"] <= g["stats"]["max"]
    assert pressed == "true" and stored == "1"
    assert "max" in line and "mean" in line
    assert not off["on"] and off["stats"] is None and off["segments"] == 0
    assert errors == []
