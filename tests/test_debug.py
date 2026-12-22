"""#39: debug overlay (F3 or ?debug) with car coordinates and building heights. Slow (Playwright): run in the foreground."""
import json
import re
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
BODENACKER_6 = 171822634
TALLEST = 155170807                                  # roof top 38.1 m (h 32.5 + rh 5.6), the tallest in the region
SPOT_DX = {BODENACKER_6: 20, TALLEST: 22}            # car this far east of the footprint centre, clear of the façade
CHASE_ARRIVED = ("() => { const c = window.__mm.cam(), d = c.d, th = window.__mm.heading(); return c.view === 0"
                 " && Math.hypot(d[0] + 6.9 * Math.cos(th), d[1] - 2.6, d[2] + 6.9 * Math.sin(th)) < 0.3; }")   # #143: at the chase target BEHIND the car, not anywhere on the 6.9 m ring
COCKPIT_ARRIVED = ("() => { const c = window.__mm.cam(), d = c.d; return c.view === 2"
                   " && Math.abs(d[0] - 0.2) < 0.05 && Math.abs(d[1] - 1.18) < 0.05 && Math.abs(d[2] - 0.37) < 0.05; }")   # cockpit eye x scale 1.0 (#69) of the hatchback start car (#830)


def open_page(p, server, block_world=False, query="", **page_opts):
    b = p.chromium.launch(args=ARGS); page = b.new_page(**{"viewport": {"width": 960, "height": 540}, **page_opts})
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    if block_world:
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(start_ready("hud"), timeout=240000)
    return b, page


def year_text(b):
    """#1970: the GWR build year of a Swiss building, mirroring debug.js yearText."""
    if isinstance(b.get("gy"), int):
        return f"{b['gy']}-{b['gyMax']}" if isinstance(b.get("gyMax"), int) else str(b["gy"])
    return b.get("gp") or ""


def height_text(b):
    ridge = f" +{b['rh']:.1f}" if isinstance(b.get("rh"), (int, float)) else ""
    year = year_text(b)
    return f"{b['h']:.1f} m{ridge} {b.get('hsrc') or 'osm'}" + (f" · {year}" if year else "")


def snap_chase_camera(page):
    """#143: a change of the look-back flag snaps the chase camera to its target (index.html, CAM.back),
    so hold and release B instead of waiting out the 25-35-frame fly-in from START."""
    page.keyboard.down("KeyB")
    page.wait_for_function("() => window.__mm.cam().back === true", timeout=120000)
    page.keyboard.up("KeyB")
    page.wait_for_function("() => window.__mm.cam().back === false", timeout=120000)


def test_f3_toggles_the_panel_and_the_hand_layout_has_no_lv95(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True)
        dbg = lambda: page.evaluate("() => window.__mm.debug()")
        start = dbg()["on"]; hidden_at_start = not page.is_visible("#debug")
        page.keyboard.press("F3")
        page.wait_for_function("() => window.__mm.debug().lines.length > 0", timeout=60000)
        on = dbg(); shown = page.is_visible("#debug"); text = page.inner_text("#debug")
        page.keyboard.press("F3")
        off = dbg()["on"]; hidden_again = not page.is_visible("#debug")
        help_text = page.text_content("#help")
        br.close()
    assert start is False and hidden_at_start
    assert on["on"] is True and shown
    assert text.startswith("x ") and "LV95 —" in text and "bldg —" in text, text
    assert on["pos"]["E"] is None and on["heights"] == [] and on["sprites"] == 0
    assert off is False and hidden_again
    assert "Ctrl" in help_text and "debug" in help_text.lower()


@pytest.mark.parametrize("query,expected", [("?debug", True), ("?debug=1", True), ("?debug=0", False)])
def test_url_flag_switches_debug_on_at_load(server, query, expected):
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query=query)
        on = page.evaluate("() => window.__mm.debug().on")
        visible = page.is_visible("#debug")
        br.close()
    assert on is expected and visible is expected


@needs_world
def test_coordinates_and_building_heights_near_the_car(server):
    w = json.loads(WORLD.read_text(encoding="utf-8")); o = w["origin"]
    b = next(x for x in w["buildings"] if x["id"] == BODENACKER_6)
    want = height_text(b)
    cx, cz = b["rect"][0] + 20, b["rect"][1]
    with sync_playwright() as p:
        br, page = open_page(p, server, query="?debug")
        page.evaluate(f"() => window.__mm.place({cx}, {cz})")
        page.wait_for_function(f"() => window.__mm.debug().heights.some(l => l.id === {BODENACKER_6})", timeout=60000)
        dbg = page.evaluate("() => window.__mm.debug()")
        addr_before = page.evaluate("() => window.__mm.labelSprites()")
        page.keyboard.press("F3")
        page.wait_for_function("() => window.__mm.debug().sprites === 0", timeout=60000)
        addr_after = page.evaluate("() => window.__mm.labelSprites()")
        br.close()
    pos = dbg["pos"]
    assert abs(pos["E"] - pos["x"] - o["E"]) < 1e-6 and abs(pos["N"] + pos["z"] - o["N"]) < 1e-6, pos
    assert abs(pos["lat"] - o["lat"]) < 0.05 and abs(pos["lon"] - o["lon"]) < 0.05, pos
    assert f"LV95 {round(pos['E'])} / {round(pos['N'])}" in dbg["lines"], dbg["lines"]
    label = next(l for l in dbg["heights"] if l["id"] == BODENACKER_6)
    assert label["t"] == want and label["d"] <= 60, label
    assert 1 <= len(dbg["heights"]) <= 40 and dbg["sprites"] == len(dbg["heights"])
    near = dbg["heights"][0]
    assert f"bldg {near['id']} · {near['t']}" in dbg["lines"], dbg["lines"]
    assert addr_before > 0 and addr_after == addr_before                     # house numbers are not the debug layer


def test_click_on_the_panel_copies_one_line(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug")
        page.click("#startbtn")
        page.wait_for_function("() => window.__mm.debug().lines.length > 0", timeout=60000)
        page.evaluate("() => { window.__copied = null; navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); }; }")
        page.click("#debug")
        page.wait_for_function("() => window.__copied !== null", timeout=30000)
        copied = page.evaluate("() => window.__copied")
        lines = page.evaluate("() => window.__mm.debug().lines")
        toast = page.text_content("#toast")                               # CSS upper-cases the toast
        br.close()
    assert copied.startswith("x ") and " | LV95 —" in copied, copied
    assert copied.split(" | ")[0].split("  ")[0] == lines[0].split("  ")[0]    # same panel (the car may have moved a frame since)
    assert toast == "Copied"


def panel_lines(page):
    page.keyboard.press("F3")
    page.wait_for_function("() => window.__mm.debug().lines.length > 0", timeout=60000)
    return page.evaluate("() => window.__mm.debug().lines")


SIZE_LINE = re.compile(r"size (\d+\.\d\d) × (\d+\.\d\d) × (\d+\.\d\d) m")
HAND_MAP_LINE = "map 6.40 × 3.80 km · 24.3 km²"


def test_panel_shows_car_size_and_hand_layout_map(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True)
        lines = panel_lines(page)
        size = page.evaluate("() => window.__mm.carSize()")
        text = page.evaluate("() => window.__mm.debug().copy")
        page.evaluate("() => { const c = window.__mm.vehicles()[window.__mm.carsel().id]; c.scale = 1.5; window.__mm.setVehicle(c); }")   # #830: the start car is no longer the compact
        page.wait_for_function("() => window.__mm.debug().lines.some(l => l.startsWith('size ') && parseFloat(l.slice(5)) > 6)", timeout=60000)
        scaled = next(l for l in page.evaluate("() => window.__mm.debug().lines") if l.startswith("size "))
        br.close()
    got = next(l for l in lines if l.startswith("size "))
    m = SIZE_LINE.fullmatch(got)
    assert m, got
    l, w, h = (float(v) for v in m.groups())
    assert (l, w, h) == (pytest.approx(size["l"], abs=0.02), pytest.approx(size["w"], abs=0.02), pytest.approx(size["h"], abs=0.02)), got
    assert HAND_MAP_LINE in lines, lines
    copied = text.split(" | ")
    assert got in copied and HAND_MAP_LINE in copied, text
    ms = SIZE_LINE.fullmatch(scaled)                                       # the size follows the selected vehicle
    assert ms, scaled
    assert [float(v) for v in ms.groups()] == [pytest.approx(v * 1.5, abs=0.03) for v in (l, w, h)], (got, scaled)


CAR_POSE = ("() => { const p = window.__mm.carPose(); return { rot: p.rot.map(v => +v.toFixed(9)), visible: p.visible }; }")
SPY_MEASURE = """async () => { const THREE = await import('three'); const orig = THREE.Box3.prototype.expandByObject;
  window.__measured = 0; THREE.Box3.prototype.expandByObject = function (...a) { window.__measured++; return orig.apply(this, a); }; }"""


def test_panel_ticks_leave_the_car_alone(server):
    """#124 AC 5: the size line reads a value measured when the car is built; the 250 ms panel tick never re-measures
    (rotates) the car, and the car's rotation and visibility are the same after several ticks."""
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True)
        before = page.evaluate(CAR_POSE)
        page.evaluate(SPY_MEASURE)
        frame0 = page.evaluate("() => window.__mm.pause().frame")
        lines = panel_lines(page)
        page.wait_for_function(f"() => window.__mm.pause().frame >= {frame0} + 12", timeout=120000)
        page.wait_for_timeout(1500)                                            # several 250 ms ticks
        measured = page.evaluate("() => window.__measured")
        after = page.evaluate(CAR_POSE)
        br.close()
    assert any(l.startswith("size ") for l in lines), lines
    assert measured == 0, measured
    assert after == before, (before, after)


def test_panel_shows_fps_and_gpu_lines(server):
    """#1069: with the panel open, a `fps <n> · <ms> ms` line with a positive frame rate
    and a `gpu <calls> calls · ...` line appear."""
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug")
        page.wait_for_function(
            "() => window.__mm.debug().lines.some(l => /^fps (\\d+) ·/.test(l) && parseFloat(l.split(' ')[1]) > 0)",
            timeout=120000,
        )
        lines = page.evaluate("() => window.__mm.debug().lines")
        br.close()
    assert any(l.startswith("fps ") for l in lines), lines
    assert any(l.startswith("gpu ") and " calls · " in l and " tris · " in l for l in lines), lines


def test_panel_shows_screen_and_device_lines(server):
    """#655: screen size + pixel ratios, CPU cores + GPU name."""
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug")
        page.wait_for_function("() => window.__mm.debug().lines.some(l => l.startsWith('device '))", timeout=60000)
        lines = page.evaluate("() => window.__mm.debug().lines")
        size = page.evaluate("() => [innerWidth, innerHeight]")
        br.close()
    assert any(l.startswith(f"screen {size[0]} × {size[1]} · ratio ") and " · render " in l for l in lines), lines
    dev = next(l for l in lines if l.startswith("device "))
    assert " cores · " in dev and not dev.endswith("· n/a"), dev   # swiftshader exposes a RENDERER string


@needs_world
def test_panel_shows_world_map_extent(server):
    with sync_playwright() as p:
        br, page = open_page(p, server)
        lines = panel_lines(page)
        br.close()
    assert "map 9.47 × 7.95 km · 75.3 km²" in lines, lines   # #47 moved the south edge to Flugplatz Schupfart


@needs_world
@pytest.mark.parametrize("bid", [BODENACKER_6, TALLEST])
def test_tall_building_label_stays_on_screen(server, bid):
    """#70: facing a tall building from close by, its height label is lowered into the screen (NDC y <= 0.8)."""
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    b = next(x for x in w["buildings"] if x["id"] == bid)
    cx, cz = b["rect"][0] + SPOT_DX[bid], b["rect"][1]
    label = f"window.__mm.debug().heights.find(l => l.id === {bid})"
    with sync_playwright() as p:
        br, page = open_page(p, server, query="?debug")
        page.click("#startbtn", timeout=180000)
        page.evaluate(f"() => window.__mm.sim({cx}, {cz}, Math.PI, 0, 0, [])")     # heading pi = facing west, at the building
        snap_chase_camera(page)
        page.wait_for_function(CHASE_ARRIVED, timeout=120000)
        page.wait_for_function(f"() => !!{label}", timeout=60000)
        chase = page.evaluate(f"() => {label}")
        page.keyboard.press("KeyC")
        page.keyboard.press("KeyC")
        page.wait_for_function(COCKPIT_ARRIVED, timeout=120000)
        page.wait_for_function(f"() => !!{label}", timeout=60000)
        cockpit = page.evaluate(f"() => {label}")
        br.close()
    for view, l in (("chase", chase), ("cockpit", cockpit)):
        assert l.get("clamped") is True, (view, l)
        assert l.get("ny") is not None and -1 <= l["ny"] <= 0.8 + 1e-3, (view, l)


# #74: a short label left of every line, drawn by CSS ::before so the line text and the copied text stay bare
HAND_LABELS = ["car", "Swiss", "nearest", "car body", "world", "frame", "GPU", "memory", "screen", "device", "graphics", "load", "build"]


def test_every_panel_line_has_a_label(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug")
        page.wait_for_function("() => (window.__mm.debug().labels || []).length > 0", timeout=60000)
        dbg = page.evaluate("() => window.__mm.debug()")
        drawn = page.evaluate("() => [...document.querySelectorAll('#debugtext > div')].map(d => getComputedStyle(d, '::before').content)")
        text = page.inner_text("#debug")
        br.close()
    assert dbg["labels"] == HAND_LABELS, dbg   # #655: 'memory' always shows (n/a without performance.memory)
    assert len(dbg["labels"]) == len(dbg["lines"])
    assert all(dbg["labels"]), dbg["labels"]                               # no line is left unexplained
    assert drawn == [f'"{l}"' for l in HAND_LABELS], drawn                 # drawn by ::before, not a text node
    assert text.startswith("x ") and "LV95 —" in text and "bldg —" in text, text


@needs_world
def test_world_layout_labels_every_line(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, query="?debug")
        page.wait_for_function("() => (window.__mm.debug().labels || []).includes('GPU')", timeout=120000)
        dbg = page.evaluate("() => window.__mm.debug()")
        br.close()
    perf = ["frame", "GPU", "memory", "screen", "device", "graphics", "load", "build"]   # #655: 'memory' always shows (n/a without performance.memory)
    assert dbg["labels"] == ["car", "Swiss", "GPS", "nearest", "car body", "world"] + perf, dbg
    assert dbg["lines"][2].startswith("WGS84 "), dbg["lines"]


def install_copy_spy(page):
    page.evaluate("() => { window.__copied = null; navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); }; }")


def test_question_button_toggles_the_legend_without_copying(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug")
        page.click("#startbtn")
        page.wait_for_function("() => window.__mm.debug().lines.length > 0", timeout=60000)
        install_copy_spy(page)
        hidden_at_start = not page.is_visible("#debuglegend")
        no_fold = not page.is_visible("#debugfold")
        page.click("#debughelp")
        page.wait_for_timeout(400)                                           # > one 250 ms debug tick: the tick must not wipe the legend
        shown = page.is_visible("#debuglegend"); expanded = page.get_attribute("#debughelp", "aria-expanded")
        legend = page.text_content("#debuglegend"); hook = page.evaluate("() => window.__mm.debug().legend")
        focused = page.evaluate("() => document.activeElement && document.activeElement.id")
        panel = page.locator("#debug").bounding_box()
        page.click("#debuglegend")
        page.click("#debughelp")
        hidden_again = not page.is_visible("#debuglegend"); collapsed = page.get_attribute("#debughelp", "aria-expanded")
        page.wait_for_timeout(300)
        copied = page.evaluate("() => window.__copied")
        br.close()
    assert hidden_at_start and shown and expanded == "true" and hook is True
    assert no_fold   # #449: the fold header is for a phone in portrait only
    for term in ["eaves", "roof", "dsm", "digital surface model", "terrain model", "osm", "2.5 m", "east", "south", "heading", "LV95", "WGS84"]:
        assert term in legend, term
    assert focused != "debughelp"
    assert panel["y"] >= 0 and panel["y"] + panel["height"] <= 540, panel   # the open legend scrolls instead of pushing the panel off screen
    assert hidden_again and collapsed == "false"
    assert copied is None                                                    # neither the button nor the legend copies


def test_tap_on_the_question_button_opens_the_legend(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug", viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        page.tap("#startbtn")
        page.wait_for_function("() => window.__mm.debug().lines.length > 0", timeout=60000)
        coarse = page.evaluate("() => matchMedia('(pointer:coarse)').matches")
        page.tap("#debugfold")
        box = page.locator("#debughelp").bounding_box()
        page.tap("#debughelp")
        shown = page.is_visible("#debuglegend")
        panel = page.locator("#debug").bounding_box()
        br.close()
    assert coarse and box["width"] >= 35.99 and box["height"] >= 35.99, box   # 36 CSS px, finger-sized (the device pixel ratio costs a 10^-5 of a px)
    assert shown
    assert panel["y"] >= 0 and panel["y"] + panel["height"] <= 844, panel     # and it fits the phone screen too


PHONE = {"viewport": {"width": 390, "height": 844}, "has_touch": True, "is_mobile": True}
FOLD_STATE = """() => { const r = id => { const b = document.getElementById(id).getBoundingClientRect();
    return b.width ? { x: b.left, y: b.top, width: b.width, height: b.height } : null; };
  const d = window.__mm.debug();
  return { vh: innerHeight, panel: r('debug'), text: r('debugtext'), legend: r('debuglegend'), open: d.open, legendOn: d.legend,
           steer: ['tStick', 'tG', 'tB', 'tH', 'tMenu'].map(r).filter(Boolean) }; }"""


def test_phone_portrait_panel_starts_folded_and_unfolds_on_tap(server):
    """#449: one header line at first; a tap shows the values above the steering buttons; the legend replaces the values."""
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug", **PHONE)
        page.tap("#startbtn")
        page.wait_for_function("() => window.__mm.debug().lines.length > 0", timeout=60000)
        install_copy_spy(page)
        folded = page.evaluate(FOLD_STATE)
        page.tap("#debugfold"); unfolded = page.evaluate(FOLD_STATE)
        expanded = page.get_attribute("#debugfold", "aria-expanded")
        focused = page.evaluate("() => document.activeElement && document.activeElement.id")
        page.tap("#debughelp"); legend = page.evaluate(FOLD_STATE)
        page.tap("#debugfold"); refolded = page.evaluate(FOLD_STATE)
        copied = page.evaluate("() => window.__copied")
        br.close()
    assert folded["open"] is False and folded["text"] is None and folded["panel"]["height"] <= 60, folded
    assert len(folded["steer"]) >= 3, folded                                 # the steering buttons are there to be missed
    assert unfolded["open"] is True and expanded == "true" and unfolded["text"], unfolded
    assert focused != "debugfold"
    assert len(unfolded["steer"]) == len(folded["steer"]), unfolded
    for state in (folded, unfolded):
        assert state["panel"]["y"] >= 0 and state["panel"]["y"] + state["panel"]["height"] <= state["vh"], state
        for box in state["steer"]:
            assert not boxes_overlap(state["panel"], box), (state["panel"], box)
    assert legend["legendOn"] and legend["legend"] and legend["text"] is None and legend["steer"] == [], legend
    assert legend["panel"]["y"] + legend["panel"]["height"] <= legend["vh"], legend
    assert refolded["open"] is False and refolded["legendOn"] is False and refolded["text"] is None, refolded
    assert len(refolded["steer"]) == len(folded["steer"]), refolded          # folding closed the legend, the buttons are back
    assert copied is None                                                    # the header tap copies nothing


def test_labels_and_legend_follow_the_language(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug")
        page.wait_for_function("() => (window.__mm.debug().labels || []).length > 0", timeout=60000)
        page.evaluate("() => window.ggSetLang('de')")
        page.wait_for_function("() => window.__mm.debug().labels[0] === 'Auto'", timeout=30000)
        labels = page.evaluate("() => window.__mm.debug().labels")
        legend = page.text_content("#debuglegend")
        aria = page.get_attribute("#debughelp", "aria-label")
        copy = page.evaluate("() => window.__mm.debug().copy")
        page.evaluate("() => window.ggSetLang('en')")                         # gg-lang is shared across the site's games
        br.close()
    perf = ["Bild", "GPU", "Speicher", "Bildschirm", "Gerät", "Grafik", "Laden", "Build"]   # #655: 'Speicher' always shows (n/a without performance.memory)
    assert labels == ["Auto", "Schweiz", "nächstes", "Karosserie", "Welt"] + perf, labels
    assert "Traufe" in legend and "Dach" in legend and "2.5 m" in legend and "digitales Oberflächenmodell (DSM)" in legend, legend
    assert "Bildschirm" in legend and "Gerät" in legend, legend   # #655: the legend explains the new lines too
    assert aria == "Debug-Werte erklären"
    assert copy.startswith("x ") and " | LV95 —" in copy                      # the copied text stays language-neutral


def boxes_overlap(a, b):
    return a["x"] < b["x"] + b["width"] and b["x"] < a["x"] + a["width"] and a["y"] < b["y"] + b["height"] and b["y"] < a["y"] + a["height"]


# boxes and the viewport are compared in CSS (layout) pixels throughout; since the viewport meta (#354) a phone lays out at its device width
VIEWPORT = "() => ({ width: innerWidth, height: innerHeight })"


@needs_world
@pytest.mark.parametrize("name,opts", [("desktop", {}), ("phone", {"viewport": {"width": 390, "height": 844}, "has_touch": True, "is_mobile": True})])
def test_panel_with_the_legend_open_stays_on_screen(server, name, opts):
    """The world layout has the longest lines (bldg <id> · <h> m +<rh> dsm) and one more of them than the hand
    layout, so it is what decides whether the labelled panel plus the open legend still fit on screen."""
    with sync_playwright() as p:
        br, page = open_page(p, server, query="?debug", **opts)
        page.click("#startbtn", timeout=180000)
        page.wait_for_function("() => (window.__mm.debug().labels || []).includes('world')", timeout=120000)   # the world layout is up; a count would also have to know the perf lines (#1069)
        if name == "phone": page.click("#debugfold")
        page.click("#debughelp")
        page.wait_for_function("() => window.__mm.debug().legend", timeout=30000)
        vp = page.evaluate(VIEWPORT)
        panel = page.locator("#debug").bounding_box()
        button = page.locator("#debughelp").bounding_box()
        steering = [page.locator(sel).bounding_box() for sel in ("#tStick", "#tG", "#tB", "#tH", "#tMenu")]
        steering = [b for b in steering if b]                                # display:none off a coarse pointer, so no box on the desktop
        lines = page.evaluate("() => window.__mm.debug().lines")
        br.close()
    assert any(l.startswith("bldg 1") for l in lines), lines                 # a real building, not the "bldg —" placeholder
    assert panel["x"] >= 0 and panel["x"] + panel["width"] <= vp["width"], (panel, vp)
    assert panel["y"] >= 0 and panel["y"] + panel["height"] <= vp["height"], (panel, vp)
    assert button["y"] >= 0, (button, vp)                                    # the ? stays clickable, so the legend can be closed again
    for box in steering:
        assert not boxes_overlap(panel, box), (panel, box)                   # the open legend still leaves the steering buttons free


# #63: map links -- OSM / Google Maps / Street View at the car's spot, in a new tab
LINK_RE = {
    "osm": r"^https://www\.openstreetmap\.org/\?mlat=(-?\d+\.\d{6})&mlon=(-?\d+\.\d{6})#map=18/\1/\2$",
    "maps": r"^https://www\.google\.com/maps/@\?api=1&map_action=map&center=(-?\d+\.\d{6}),(-?\d+\.\d{6})&zoom=18$",
    "street": r"^https://www\.google\.com/maps/@\?api=1&map_action=pano&viewpoint=(-?\d+\.\d{6}),(-?\d+\.\d{6})&heading=(\d{1,3})&pitch=0&fov=90$",
}
SPY_OPEN = ("() => { window.__opened = []; window.open = (u, t, f) => { window.__opened.push([u, t, f]); return null; };"
            " window.__copied = null; navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); }; }")

CLICK_NOW = """(sel) => {
  const el = document.querySelector(sel);
  if (!el || el.hidden || el.disabled) return 'missing-or-disabled';
  el.scrollIntoView({ block: 'nearest' });   // #2200: the debug panel scrolls once it is taller than the screen
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) return 'outside-viewport';
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (hit !== el) return 'covered-by:' + (hit && (hit.id || hit.tagName));
  el.focus(); el.click(); return 'ok';
}"""


def click_now(page, selector):
    """#174: Playwright's click waits two animation frames ("stable"), and the real-world scene draws under one frame per
    several seconds on SwiftShader, so it timed out. Same checks in one evaluate (exists, enabled, in the viewport, not covered), no frames."""
    got = page.evaluate(CLICK_NOW, selector)
    assert got == "ok", (selector, got)


@needs_world
def test_map_links_open_the_cars_spot_in_a_new_tab(server):
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    b = next(x for x in w["buildings"] if x["id"] == BODENACKER_6)
    with sync_playwright() as p:
        br, page = open_page(p, server, query="?debug")
        click_now(page, "#startbtn")                                         # the start overlay would swallow the clicks
        page.evaluate(f"() => window.__mm.place({b['rect'][0] + 20}, {b['rect'][1]})")
        page.wait_for_function("() => window.__mm.debug().links !== null && window.__mm.debug().lines.length > 0", timeout=60000)
        page.evaluate(SPY_OPEN)
        page.wait_for_timeout(600)                                           # let debugTick run twice: it must not wipe the row
        visible = page.is_visible("#debuglinks")
        title = page.get_attribute('#debuglinks button[data-map="street"]', "title")
        for kind in ("osm", "maps", "street"):
            click_now(page, f'#debuglinks button[data-map="{kind}"]')
        page.wait_for_function("() => window.__opened.length === 3", timeout=30000)
        opened = page.evaluate("() => window.__opened")
        dbg = page.evaluate("() => window.__mm.debug()")
        in_row = page.evaluate("() => !!(document.activeElement && document.activeElement.closest('#debuglinks'))")
        page.wait_for_timeout(300)
        copied = page.evaluate("() => window.__copied")
        br.close()
    pos, links = dbg["pos"], dbg["links"]
    assert visible and title == "Open in Google Street View (new tab) — only where Google has images; otherwise use Maps", title
    assert [o[1:] for o in opened] == [["_blank", "noopener"]] * 3, opened
    assert copied is None and not in_row                                     # no copy, focus left the button
    assert set(links) == {"osm", "maps", "street"}
    for (url, _, _), kind in zip(opened, ("osm", "maps", "street")):
        m = re.match(LINK_RE[kind], url); assert m, url
        assert abs(float(m.group(1)) - pos["lat"]) < 1e-5 and abs(float(m.group(2)) - pos["lon"]) < 1e-5, (url, pos)
    heading = int(re.match(LINK_RE["street"], opened[2][0]).group(3))
    shown = int(dbg["lines"][0].split()[-1].rstrip("°")) % 360               # the panel's bearing, same rounding
    assert 0 <= heading <= 359 and min(abs(heading - shown), 360 - abs(heading - shown)) <= 1, (heading, shown)


def test_map_links_hidden_without_a_world_origin(server):
    with sync_playwright() as p:
        br, page = open_page(p, server, block_world=True, query="?debug")
        page.click("#startbtn")
        page.wait_for_function("() => window.__mm.debug().lines.length > 0", timeout=60000)
        hidden = not page.is_visible("#debuglinks")
        links = page.evaluate("() => window.__mm.debug().links")
        text = page.inner_text("#debug")
        br.close()
    assert hidden and links is None
    assert text.startswith("x ") and "OSM" not in text, text


@needs_world
def test_debug_panel_jumps_to_any_hideout_room(server):
    """#591: Ctrl+D has a Hideout row with both rings and all 16 rooms; Go lands in the room and does not copy the panel."""
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 960, "height": 540})   # not open_page: the hideout needs the real terrain, which open_page blocks
        page.goto(f"{server}/index.html?debug")
        page.wait_for_function(start_ready("hud"), timeout=240000)
        page.click("#startbtn", timeout=180000)
        page.wait_for_function("() => window.__mm.debug().lines.length > 0", timeout=60000)
        page.evaluate("() => { window.__copied = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__copied = t; return Promise.resolve(); } } }); }")   # served over plain http off localhost, navigator.clipboard is missing
        opts = page.eval_on_selector_all("#debugjumpsel option", "os => os.map(o => o.textContent)")
        page.select_option("#debugjumpsel", label="Ring 1 · Ferris wheel")
        page.click("#debugjumpgo")
        page.wait_for_function("() => window.__mm.level().id === 'room6'", timeout=60000)
        level = page.evaluate("() => window.__mm.level()")
        page.wait_for_timeout(300)
        copied = page.evaluate("() => window.__copied")
        br.close()
    assert len(opts) == 18 and "Ring 1 · Ferris wheel" in opts and "Ring 2 · Enterprise" in opts and "Ring 2" in opts, opts
    assert abs(level["y"] + 600) < 1, level
    assert copied is None                                                    # Go does not copy the panel
