"""#1700: look around in the cockpit views -- hold the left mouse button and drag on the canvas (a swipe on a phone)
and the view turns left, right, up and down; release and it glides back to the front. The chase views ignore the drag,
C resets the look at once. Hand-traced layout (world + terrain blocked): no data files needed, deterministic and fast.
Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
WORLD_ROUTE = "**/data/world_hochrhein.json"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
# the loop's headless frames are slow (dt clamped to 0.05 s), so the released glide is stepped by hand, like __mm.camStep in test_plane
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