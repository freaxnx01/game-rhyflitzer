"""#1700: look around in the cockpit views -- hold the left mouse button and drag on the canvas (a swipe on a phone)
and the view turns left, right, up and down; release and it glides back to the front. The chase views ignore the drag,
C resets the look at once. Hand-traced layout (world + terrain blocked): no data files needed, deterministic and fast.
Slow (Playwright): run in the foreground."""
import math

from playwright.sync_api import sync_playwright

MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
WORLD_ROUTE = "**/data/world_hochrhein.json"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
# the loop's headless frames are slow (dt clamped to 0.05 s), so the released glide is stepped by hand, like __mm.camStep in test_plane
HEADING_07 = math.atan2(4556.7 - 4700.6, -1014.3 + 1523.8)   # the runway 07 heading, as in test_plane
STRIP_X, STRIP_Z = -1523.8 + math.cos(HEADING_07) * 250, 4700.6 + math.sin(HEADING_07) * 250
STEP = "(n) => { for (let i = 0; i < n; i++) window.__mm.camStep(1 / 60); }"


def open_page(p, server, errors):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720})
    page.on("pageerror", lambda e: errors.append(str(e)))
    for route in (WORLD_ROUTE, MMH_ROUTE):
        page.route(route, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?advent=0")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn", timeout=180000)
    return b, page


def test_drag_looks_around_in_the_cockpit_and_glides_back(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        page.keyboard.press("KeyC")            # chase -> near
        page.keyboard.press("KeyC")            # near -> cockpit
        assert page.evaluate("() => window.__mm.camView") == 2
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(840, 360, steps=8)      # 200 px right: 200 px * 0.25 deg/px = 50 deg = 0.87 rad
        cockpit = page.evaluate("() => window.__mm.look()")
        page.keyboard.press("KeyC")             # cockpit -> bumper: the look snaps to the front at once, mid-drag
        reset = page.evaluate("() => window.__mm.look()")
        page.mouse.up()
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(1040, 160, steps=8)     # the bumper is an eye view too: 400 px right, 200 px up
        bumper = page.evaluate("() => window.__mm.look()")
        page.mouse.up()
        page.evaluate(STEP, 150)                # ~2.5 s of sim: the released glide settles to exactly zero
        back = page.evaluate("() => window.__mm.look()")
        b.close()
    assert cockpit["yaw"] > 0.5 and cockpit["pitch"] == 0 and cockpit["held"] is True, cockpit
    assert reset == {"yaw": 0, "pitch": 0, "held": False}, reset
    assert bumper["yaw"] > 0.5 and bumper["pitch"] > 0.5 and bumper["held"] is True, bumper
    assert back == {"yaw": 0, "pitch": 0, "held": False}, back
    assert errors == []


def test_no_look_drag_under_the_open_help_panel(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        page.keyboard.press("KeyC")
        page.keyboard.press("KeyC")            # cockpit
        page.keyboard.press("F1")              # the help panel is open; #gl is still under the pointer at (100, 100)
        assert page.evaluate("() => window.__mm.hud().help") is True
        page.mouse.move(100, 100)
        page.mouse.down()
        page.mouse.move(300, 100, steps=8)
        under_help = page.evaluate("() => window.__mm.look()")
        page.mouse.up()
        page.keyboard.press("F1")              # closed again: the same drag turns the view
        assert page.evaluate("() => window.__mm.hud().help") is False
        page.mouse.move(100, 100)
        page.mouse.down()
        page.mouse.move(300, 100, steps=8)
        closed = page.evaluate("() => window.__mm.look()")
        page.mouse.up()
        b.close()
    assert under_help == {"yaw": 0, "pitch": 0, "held": False}, under_help
    assert closed["yaw"] > 0.5 and closed["held"] is True, closed
    assert errors == []


def test_no_look_in_the_chase_view(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(840, 360, steps=8)
        held = page.evaluate("() => window.__mm.look()")
        page.mouse.up()
        page.evaluate(STEP, 60)
        after = page.evaluate("() => window.__mm.look()")
        b.close()
    assert held == {"yaw": 0, "pitch": 0, "held": False}, held
    assert after == {"yaw": 0, "pitch": 0, "held": False}, after
    assert errors == []


def angle(a, b):
    return math.acos(max(-1.0, min(1.0, sum(x * y for x, y in zip(a, b)))))


def open_page_with_world(p, server, errors):
    """The Cub's airfield is in the real world, so only the terrain is blocked (like test_plane)."""
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?advent=0")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn", timeout=180000)
    return b, page


def test_drag_looks_around_in_the_cub_cockpit_on_top_of_the_bank_and_glides_back(server):
    """#1676 cockpit view of the Super Cub: the drag offset is applied after the view's own lookAt, so the bank that
    rides in camera.up survives a yaw drag, and the glide ends exactly on the front."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page_with_world(p, server, errors)
        page.keyboard.press("KeyJ")
        page.keyboard.type("flugplatz")
        page.keyboard.press("Enter")
        page.keyboard.press("KeyE")
        assert page.evaluate("() => window.__mm.plane().on") is True
        page.keyboard.press("KeyC")            # chase -> near
        page.keyboard.press("KeyC")            # near -> cockpit
        page.evaluate("(p) => window.__mm.planePose(p)", {"x": STRIP_X, "z": STRIP_Z, "agl": 120, "th": HEADING_07, "v": 25, "roll": 0.5})
        page.evaluate(STEP, 2)
        front = page.evaluate("() => window.__mm.cam()")
        assert page.evaluate("() => window.__mm.plane().view") == "cockpit"
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(840, 360, steps=8)      # 200 px right = 0.87 rad of yaw
        page.evaluate(STEP, 2)
        held = page.evaluate("() => ({ look: window.__mm.look(), cam: window.__mm.cam() })")
        page.mouse.up()
        page.evaluate(STEP, 150)                # ~2.5 s of sim: the glide settles
        back = page.evaluate("() => ({ look: window.__mm.look(), cam: window.__mm.cam() })")
        b.close()
    assert abs(front["up"][1]) < 0.95, front        # the Cub is banked
    assert held["look"]["yaw"] > 0.5 and held["look"]["held"] is True, held
    assert 0.6 < angle(front["look"], held["cam"]["look"]) < 1.1, (front["look"], held["cam"]["look"])   # the view turned by ~ the yaw
    assert angle(held["cam"]["top"], held["cam"]["up"]) < 0.02, held["cam"]   # a yaw keeps the bank: the camera's own up is still the plane's
    assert back["look"] == {"yaw": 0, "pitch": 0, "held": False}, back
    assert angle(front["look"], back["cam"]["look"]) < 0.15, (front["look"], back["cam"]["look"])
    assert errors == []
