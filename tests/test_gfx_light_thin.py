"""#2203: the light profile's thinning and knock sync, measured against the real world (no route stubs) -- the
hand-traced layout has far too few trees/props to show a believable ratio. Needs the real data files (osm.py /
terrain.py); PW_CDP_ENDPOINT (GPU browser) makes this fast, SwiftShader works but is slow on the real world.
Slow (Playwright, two full loads): run in the foreground."""
from playwright.sync_api import sync_playwright

from conftest import start_ready
from test_testhub import needs_world

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = start_ready()
T = 300000


def boot(p, server, query):
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=T)
    page.wait_for_function("() => window.__mm.gfx().loading === null", timeout=10000)
    return b, page, errors


@needs_world
def test_light_thins_forest_and_props_to_the_expected_fraction(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?gfx=light")
        light_counts = page.evaluate("() => ({ forest: window.__mm.counts.forest, props: window.__mm.counts.props })")
        b.close()
    assert errors == []

    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?gfx=full")
        full_counts = page.evaluate("() => ({ forest: window.__mm.counts.forest, props: window.__mm.counts.props })")
        b.close()
    assert errors == []

    light_forest, full_forest = light_counts["forest"], full_counts["forest"]
    ratio_forest = light_forest["solid"] / full_forest["solid"]
    assert 0.45 <= ratio_forest <= 0.55, (light_forest, full_forest)
    assert light_forest["dropped"] > 0, light_forest
    assert full_forest["dropped"] == 0, full_forest

    light_props, full_props = light_counts["props"], full_counts["props"]
    assert "lamp" in light_props and "hydrant" in light_props, light_props
    for kind, full_n in full_props.items():
        ratio = light_props[kind] / full_n
        band = max(0.10, 3 * (0.25 / full_n) ** 0.5)   # a hash keep of 0.5 is binomial: rare kinds (69 bike racks) spread wider
        assert abs(ratio - 0.5) <= band, (kind, light_props.get(kind), full_n)


@needs_world
def test_light_knock_props_match_full_by_unthinned_index(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?gfx=full")
        full_bench = page.evaluate("() => window.__mm.knockProps('bench')")
        b.close()
    assert errors == []

    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?gfx=light")
        light_bench = page.evaluate("() => window.__mm.knockProps('bench')")
        b.close()
    assert errors == []

    assert len(light_bench) > 0 and len(light_bench) < len(full_bench), (len(light_bench), len(full_bench))
    for entry in light_bench:
        match = full_bench[entry["n"]]
        assert (match["x"], match["z"]) == (entry["x"], entry["z"]), (entry, match)


@needs_world
def test_light_profile_pause_and_resume_still_reaches_driveable(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?gfx=light")
        page.click("#startbtn", timeout=180000)
        page.keyboard.down("Space")
        page.wait_for_function("() => window.__mm.pause().state === 'racing' && window.__mm.pause().t > 0.3", timeout=T)
        page.keyboard.up("Space")
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        page.keyboard.press("Escape")
        page.wait_for_function("() => !window.__mm.pause().on", timeout=T)
        page.keyboard.down("Space")
        page.wait_for_function("() => window.__mm.pause().t > 0.3", timeout=T)
        b.close()
    assert errors == []
