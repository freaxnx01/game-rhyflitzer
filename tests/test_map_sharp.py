"""#1063: the map stays sharp at every zoom of the big Tab map and the minimap. The canvas backing follows the css
size x min(DPR, 2) (capped at 2.4 Mpx, never below the logical 800x400), while every pick and placement stays in the
logical 800x400 space. Hand-traced layout (world + terrain blocked): no data files needed, deterministic."""
import pytest
from playwright.sync_api import sync_playwright

MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
SISSELN = (1780, 560)   # hand Bahnhofstrasse vertex = checkpoint 1, Bahnhof Sisseln
UPHILL = (1660, 330)    # hand Bahnhofstrasse vertex, 260 m from SISSELN


def open_hand(p, server, width=1280, height=720, dpr=1):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": width, "height": height}, device_scale_factor=dpr)
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    return b, page


def mm(page):
    return page.evaluate("() => window.__mm.map()")


def crisp(page):
    return page.evaluate("() => window.__mm.mapCrisp()")


def box(page, sel):
    return page.locator(sel).bounding_box()


def hold_tab(page):
    page.keyboard.down("Tab")
    page.wait_for_function("() => window.__mm.map().full === true", timeout=120000)


def release_tab(page):
    page.keyboard.up("Tab")
    page.wait_for_function("() => window.__mm.map().full === false", timeout=120000)


def wait_frames(page, n=3):
    """A headless tab only renders while a raf-polled wait drives it, so count frames instead of waiting on the clock."""
    page.evaluate("() => { if (window.__frames === undefined) { window.__frames = 0; const tick = () => { window.__frames++; requestAnimationFrame(tick); }; requestAnimationFrame(tick); } }")
    f0 = page.evaluate("() => window.__frames")
    page.wait_for_function("f0 => window.__frames > f0 + %d" % n, arg=f0, timeout=120000)


def test_tab_map_backing_follows_the_css_size_at_dpr1(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        hold_tab(page); wait_frames(page)
        c = crisp(page); css = box(page, "#map")
        release_tab(page)
        b.close()
    assert abs(c["w"] - css["width"]) <= 1 and abs(c["h"] - css["height"]) <= 1, (c, css)
    assert c["k"] == pytest.approx(css["width"] / 800, abs=0.01), c


def test_dpr2_backing_is_capped_and_the_minimap_stays_logical(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server, dpr=2)
        page.click("#startbtn"); wait_frames(page)
        mini = crisp(page)
        hold_tab(page); wait_frames(page)
        big = crisp(page); css = box(page, "#map")
        release_tab(page)
        b.close()
    assert (mini["w"], mini["h"]) == (800, 400), mini
    assert big["w"] * big["h"] <= 2.45e6 and big["w"] > 1.5 * css["width"], (big, css)


def test_picking_stays_in_the_logical_space_across_tab(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        before = mm(page)
        centre = page.evaluate("() => window.__mm.mapToWorld(400, 200)")
        rt = page.evaluate(f"() => window.__mm.worldToMap({before['cx']}, {before['cz']})")
        hold_tab(page); wait_frames(page)
        after = mm(page)
        centre_full = page.evaluate("() => window.__mm.mapToWorld(400, 200)")
        rt_full = page.evaluate(f"() => window.__mm.worldToMap({after['cx']}, {after['cz']})")
        release_tab(page)
        b.close()
    assert (after["cx"], after["cz"]) == pytest.approx((before["cx"], before["cz"]), abs=1e-6)
    assert centre == pytest.approx(centre_full, abs=1e-6)
    assert centre == pytest.approx([before["cx"], before["cz"]], abs=0.5)
    assert rt == pytest.approx([400, 200], abs=0.5) and rt_full == pytest.approx([400, 200], abs=0.5)
