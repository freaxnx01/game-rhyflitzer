"""#1374: the Original style's HDRI light probe is live in the scene and carries its share of the
ambient; Smooth is untouched and under water the probe steps out of the way. Hand-traced layout
(world + terrain blocked), as tests/test_underwater.py. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
MID_RHINE = (863.6, -647.7)   # the middle of the hand-traced Rhine, as tests/test_underwater.py

ORIGINAL_HEMI = 0.76          # STYLES.original.hemi in game.js (#1435: ORIGINAL_LIGHT.hemi in sunlight.js)
SMOOTH_HEMI = 0.55            # STYLES.smooth.hemi
PROBE_SHARE = 0.4             # hdriprobe.js


def open_hand(p, server):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 480, "height": 270}).new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && window.__mm.lightProbe"
                           " && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    return b, page


def assert_original(probe):
    assert probe["visible"] is True, probe
    assert probe["inScene"] is True, probe
    assert len(probe["sh"]) == 27 and any(abs(v) > 1e-6 for v in probe["sh"]), probe
    assert abs(probe["hemi"] + probe["intensity"] - ORIGINAL_HEMI) < 1e-6, probe
    assert abs(probe["intensity"] - ORIGINAL_HEMI * PROBE_SHARE) < 1e-6, probe


def test_original_probeLive(server):
    with sync_playwright() as p:
        br, page = open_hand(p, server)
        probe = page.evaluate("() => window.__mm.lightProbe()")
        errors = page.errors
        br.close()
    assert_original(probe)
    assert errors == []


def test_smooth_probeOff_thenRestored(server):
    with sync_playwright() as p:
        br, page = open_hand(p, server)
        page.evaluate("() => window.__mm.setStyle('smooth')")
        smooth = page.evaluate("() => window.__mm.lightProbe()")
        page.evaluate("() => window.__mm.setStyle('original')")
        back = page.evaluate("() => window.__mm.lightProbe()")
        errors = page.errors
        br.close()
    assert smooth["visible"] is False, smooth
    assert smooth["intensity"] == 0, smooth
    assert abs(smooth["hemi"] - SMOOTH_HEMI) < 1e-6, smooth   # Smooth keeps its whole ambient on the hemisphere
    assert_original(back)
    assert errors == []


def test_underwater_probeStepsAside_thenRestored(server):
    """Under water the look is hand-set (UW.hemiFactor), so the probe's weight is 0 -- but it stays
    visible, because toggling that recompiles every program."""
    with sync_playwright() as p:
        br, page = open_hand(p, server)
        page.click("#startbtn")
        page.evaluate("([x, z]) => window.__mm.place(x, z)", list(MID_RHINE))
        page.wait_for_function("() => window.__mm.underwater().on", timeout=180000)
        under = page.evaluate("() => window.__mm.lightProbe()")
        page.evaluate("() => { window.__mm.place(0, 0); }")
        page.wait_for_function("() => !window.__mm.underwater().on", timeout=180000)
        after = page.evaluate("() => window.__mm.lightProbe()")
        errors = page.errors
        br.close()
    assert under["intensity"] == 0, under
    assert under["visible"] is True, under
    assert abs(under["hemi"] - ORIGINAL_HEMI * 0.6) < 1e-6, under   # UW.hemiFactor, undivided
    assert_original(after)
    assert errors == []
