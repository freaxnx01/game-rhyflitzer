"""#1243: no slits in the ground at the water's edge (the evening sky showed through as orange triangles).
Real world + real terrain. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
# a horizontal ray 0.5 m above the lower side of a coarse cell's edge, aimed at the seam: it must hit grass
RAY = "(a) => window.__mm.rayFirst(...a)"
SPOT1 = [1240, 11.5, 22.2, -1, 0, 0, 40]
# measured on the unfixed ground: at x -2300.7 the drawn ground drops from -0.49 (z 433.8) to -3.36 (z 434.6) across the seam
# z = 434.2; a ray along -z at y -1.5 from z 440.2 went through the slit (null within 20 m). The seam z = 418.2 showed no
# height step at x -2312..-2290 (continuous within 0.05 m), so no ray through it could be demonstrated and it is not asserted.
SPOT2 = [-2300.7, -1.5, 440.2, 0, 0, -1, 10]


def test_no_sky_through_the_ground_at_the_water_edge(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 480, "height": 270}).new_page()
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        page.click("#startbtn", timeout=180000)
        spot1 = page.evaluate(RAY, SPOT1)
        spot2 = page.evaluate(RAY, SPOT2)
        b.close()
    # measured: unfixed, this ray (y 11.5, 40 m) found no ground at all; fixed, the ground is continuous (10.74 m at the seam x 1231.34)
    # and rises westwards, so the ray meets it at x 1229.0, 2.3 m past the seam -- the plan's x >= 1231 was too tight
    assert spot1 is not None and spot1["dist"] <= 20, spot1
    assert spot2 is not None and spot2["dist"] <= 10, spot2
