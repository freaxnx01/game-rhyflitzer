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


SCAN_JS = """() => { const c = document.getElementById('map'), g = c.getContext('2d'), mc = window.__mm.mapCrisp();
  const [px, py] = window.__mm.worldToMap(1660, 330), k = mc.k;
  const cx = Math.round(px * k), cy = Math.round(py * k), half = 80;
  const x0 = Math.max(0, cx - half), w = Math.min(c.width, cx + half + 1) - x0;
  const d = g.getImageData(x0, cy, w, 1).data;
  const at = (i) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
  const dist = (p, q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
  const road = [141, 150, 163];
  let i0 = -1, i1 = -1;
  for (let i = 0; i < w; i++) if (dist(at(i), road) < 50) { if (i0 < 0) i0 = i; i1 = i; }
  if (i0 < 0 || i1 - i0 > 60 || i0 < 4 || i1 > w - 5) return { found: false, plateau: i1 - i0 + 1, span: -1 };
  let left = 0; for (let i = i0 - 1; i > 0 && dist(at(i), at(i + 1)) > 4; i--) left++;
  let right = 0; for (let i = i1 + 1; i < w - 1 && dist(at(i), at(i - 1)) > 4; i++) right++;
  return { found: true, plateau: i1 - i0 + 1, span: Math.max(left, right) }; }"""


def test_rebuilds_happen_only_on_view_changes(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn"); wait_frames(page, 5)
        idle = crisp(page)["rebuilds"]; wait_frames(page, 20)
        assert crisp(page)["rebuilds"] == idle                                   # idle minimap frames never rebuild
        page.keyboard.press("NumpadAdd"); wait_frames(page, 3)
        z2 = crisp(page)["rebuilds"]; assert z2 - idle == 1                      # one zoom key = one rebuild
        page.keyboard.press("NumpadAdd"); wait_frames(page, 3)
        z4 = crisp(page)["rebuilds"]; assert z4 - z2 == 1
        page.keyboard.press("NumpadSubtract"); wait_frames(page, 3)
        page.keyboard.press("NumpadSubtract"); wait_frames(page, 3)
        back = crisp(page)["rebuilds"]; assert back - z4 == 2
        wait_frames(page, 20)
        assert crisp(page)["rebuilds"] == back                                   # parked car, clamped view: still no rebuild
        page.keyboard.press("KeyG"); wait_frames(page, 3)
        g = crisp(page)["rebuilds"]; assert g - back == 1                        # one bounds toggle = one rebuild
        page.keyboard.press("KeyG"); wait_frames(page, 3)
        assert crisp(page)["rebuilds"] - g == 1
        hold_tab(page); wait_frames(page, 5)
        held = crisp(page)["rebuilds"]
        wait_frames(page, 20)
        assert crisp(page)["rebuilds"] == held                                  # idle full-map frames never rebuild
        mid = box(page, "#map"); page.mouse.move(mid["x"] + mid["width"] / 2, mid["y"] + mid["height"] / 2)
        page.mouse.wheel(0, -100); wait_frames(page, 3)
        wheel = crisp(page)["rebuilds"]; assert wheel - held == 1                # one wheel notch = one rebuild
        wait_frames(page, 20)
        assert crisp(page)["rebuilds"] == wheel
        release_tab(page)
        b.close()


def test_big_map_at_8x_draws_the_road_edges_crisp(server):
    """At 8x the Bahnhofstrasse at UPHILL must be vector-drawn: the colour transition at its edge spans a couple of
    pixels, not the ~12 px a blown-up baked pixel shows."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        page.evaluate(f"() => window.__mm.place({SISSELN[0]}, {SISSELN[1]})")
        hold_tab(page); wait_frames(page, 3)
        px, py = page.evaluate("() => window.__mm.worldToMap(1660, 330)")
        bb = box(page, "#map")
        page.mouse.move(bb["x"] + px * bb["width"] / 800, bb["y"] + py * bb["height"] / 400)
        for _ in range(3):
            page.mouse.wheel(0, -100); wait_frames(page, 3)                       # 1x -> 2x -> 4x -> 8x
        wait_frames(page, 5)
        scan = page.evaluate(SCAN_JS)
        release_tab(page)
        b.close()
    assert scan["found"], scan
    assert scan["span"] <= 3, scan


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
