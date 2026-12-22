"""#10 helicopter mode: F takes off and lands, flight controls, no checkpoints from the air, a flight is not counted.
Hand-traced layout (world + terrain blocked): no data files needed, deterministic. (1780, 560) is a vertex of the hand
Bahnhofstrasse and checkpoint 1 (Bahnhof Sisseln). flySim steps the flight headless (a headless frame is slow).
Slow (Playwright): run in the foreground."""
import math

import pytest
from playwright.sync_api import sync_playwright

MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
SISSELN = (1780, 560)
FRAMES = "() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))"


def open_hand(p, server):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720})
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    return b, page


def fly(page):
    return page.evaluate("() => window.__mm.fly()")


def fly_sim(page, secs, hold=()):
    return page.evaluate("([s, h]) => window.__mm.flySim(s, h)", [secs, list(hold)])


def flags(page):
    return page.evaluate("() => window.__mm.raceFlags()")


def text(page, sel):
    """textContent, not inner_text: #toast and the #result lines are text-transform: uppercase."""
    return page.evaluate("(s) => document.querySelector(s).textContent", sel)


def take_off(page):
    page.keyboard.press("KeyF")
    return fly_sim(page, 10)


def test_f_does_nothing_on_the_start_screen(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.keyboard.press("KeyF")
        state = fly(page)
        b.close()
    assert state["on"] is False


def test_f_takes_off_climbs_and_shows_the_helicopter(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        s = take_off(page)
        page.wait_for_function("() => window.__mm.fly().heliVisible && !window.__mm.fly().carVisible", timeout=120000)
        toast = text(page, "#toast")
        b.close()
    assert s["on"] is True
    assert abs(s["y"] - s["ground"] - 120) < 6, s
    assert "Rotor clear" in toast, toast   # #2139: the first take-off says the heliTakeoff saying, not "Helicopter!"


def test_flight_controls(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        s0 = take_off(page)
        fwd = fly_sim(page, 3, ["KeyW"])
        before_yaw = fly(page); yawed = fly_sim(page, 1, ["KeyD"])
        before_up = fly(page); up = fly_sim(page, 2, ["Space"])
        down = fly_sim(page, 40, ["ShiftLeft"])
        b.close()
    ahead = (fwd["x"] - s0["x"]) * math.cos(s0["th"]) + (fwd["z"] - s0["z"]) * math.sin(s0["th"])
    assert ahead > 30 and fwd["v"] > 30, (s0, fwd)
    assert abs(yawed["th"] - before_yaw["th"] - 1.2) < 1e-6, (before_yaw, yawed)
    assert 20 < up["y"] - before_up["y"] < 34, (before_up, up)
    assert down["ground"] + 3 - 0.01 <= down["y"] < down["ground"] + 60, down


def test_c_does_nothing_while_flying(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        view = page.evaluate("() => window.__mm.camView")
        page.keyboard.press("KeyC")
        in_flight = page.evaluate("() => window.__mm.camView")
        page.keyboard.press("KeyF")
        page.keyboard.press("KeyC")
        landed = page.evaluate("() => window.__mm.camView")
        b.close()
    assert in_flight == view and landed != view, (view, in_flight, landed)


def test_f_again_lands_on_a_road_without_a_jump(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        fly_sim(page, 5, ["KeyW"])
        page.keyboard.press("KeyF")
        state = fly(page)
        car = page.evaluate("() => window.__mm.car()")
        road = page.evaluate("() => window.__mm.roadDist()")
        f = flags(page)
        toast = text(page, "#toast")
        page.wait_for_function("() => !window.__mm.fly().heliVisible && window.__mm.fly().carVisible", timeout=120000)
        b.close()
    assert state["on"] is False
    assert road < 0 and abs(car["y"] - car["ground"]) < 0.5, (car, road)
    assert f["flown"] is True and f["jumped"] is False, f
    assert "Landed" in toast, toast


def test_r_ends_a_flight(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        page.keyboard.press("KeyR")
        state = fly(page)
        b.close()
    assert state["on"] is False


def test_no_checkpoint_from_the_air(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        page.evaluate(f"() => window.__mm.place({SISSELN[0]}, {SISSELN[1]})")
        page.evaluate(FRAMES)
        in_air = text(page, "#cpn")
        page.keyboard.press("KeyF")      # lands on the Bahnhofstrasse vertex = the checkpoint
        page.wait_for_function("() => document.querySelector('#cpn').textContent === '1'", timeout=120000)
        b.close()
    assert in_air == "0", in_air


def test_a_run_with_a_flight_is_not_counted(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        page.keyboard.press("KeyF")
        page.evaluate("() => window.__mm.finishNow()")
        result = text(page, "#result")
        best = page.evaluate("() => localStorage.getItem('mm.best2')")
        b.close()
    assert "with the helicopter, not counted" in result and "with a jump" not in result, result
    assert best is None


def test_help_lists_f(server):
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.keyboard.press("F1")
        help_text = page.inner_text("#help")
        b.close()
    assert "helicopter" in help_text, help_text


def test_car_engine_and_tyres_are_silent_in_flight(server):
    """Review of #84: the car's engine and tyre noise must not follow the helicopter's airspeed; landing brings them back."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        page.wait_for_function("() => window.__mm.sfx().engine > 0", timeout=120000)   # idling on the road
        take_off(page)
        fly_sim(page, 3, ["KeyW"])                                                      # cruising: the heli sets P.vx/vz
        n = page.evaluate("() => window.__mm.sfx().frames")
        page.wait_for_function("(n) => window.__mm.sfx().frames > n + 1", arg=n, timeout=120000)   # two frames in flight
        flying = page.evaluate("() => window.__mm.sfx()")
        page.keyboard.press("KeyF")                                                     # land
        page.wait_for_function("() => !window.__mm.fly().on && window.__mm.sfx().engine > 0", timeout=120000)
        b.close()
    assert flying["engine"] == 0 and flying["noise"] == 0, flying


def test_no_landing_without_a_road_below(server):
    """Review of #84: F over a roadless spot (more than landRadius from any road) keeps flying and says why, instead of
    teleporting the car to a far road and making that the new reset spot."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        spot = page.evaluate("""() => { for (let r = 300; r < 6000; r += 100) for (let a = 0; a < 360; a += 15) {
            const x = r * Math.cos(a * Math.PI / 180), z = r * Math.sin(a * Math.PI / 180);
            const n = window.__mm.nearestRoad(x, z); if (n && n.d > 250) return [x, z]; } return null; }""")
        assert spot, "no roadless spot found"
        page.evaluate("([x, z]) => window.__mm.place(x, z)", spot)
        page.keyboard.press("KeyF")
        state = fly(page)
        toast = text(page, "#toast")
        b.close()
    assert state["on"] is True, state
    assert "road" in toast.lower(), toast


def test_the_helicopter_leans_into_speed_and_turns(server):
    """#731: pitch (nose down) with speed, roll into the turn; the drawn model follows the state."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        level = fly(page)
        fwd = fly_sim(page, 3, ["KeyW"])
        turn = fly_sim(page, 1, ["KeyW", "KeyD"])
        b.close()
    assert abs(level["pitch"]) < 0.01 and abs(level["roll"]) < 0.01, level
    assert fwd["pitch"] > 0.1 and fwd["drawnPitch"] > 0.1, fwd
    assert turn["roll"] > 0.1 and turn["drawnRoll"] > 0.1, turn


def test_the_chase_camera_sits_close_behind_and_does_not_trail(server):
    """#731: after settling the camera is within ~3x the machine length behind, at a steady distance in fast flight."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        # W stays held so the live loop keeps flying at top speed while the camera settles (flySim releases its holds, and
        # the loop would brake the machine back to a hover between the reads). The camera moves in the render loop and its
        # dt is clamped to 0.05 s per frame, so a loaded headless run converges slowly in wall-clock time: poll, don't sleep.
        page.keyboard.down("KeyW")
        arrived = "() => { const f = window.__mm.fly(); const d = Math.hypot(f.x - f.cam.x, f.z - f.cam.z); return d > 23 && d < 25; }"
        page.wait_for_function("() => window.__mm.fly().v >= 39.9", timeout=120000)
        page.wait_for_function(arrived, timeout=120000)
        a = page.evaluate("() => { const f = window.__mm.fly(); return Math.hypot(f.x - f.cam.x, f.z - f.cam.z); }")
        page.wait_for_timeout(2000)
        page.wait_for_function(arrived, timeout=120000)
        c = page.evaluate("() => { const f = window.__mm.fly(); return Math.hypot(f.x - f.cam.x, f.z - f.cam.z); }")
        page.keyboard.up("KeyW")
        b.close()
    assert 10 < a < 40 and abs(a - c) < 1.5, (a, c)


def test_q_and_e_slide_sideways_without_turning(server):
    """#762: E slides right, Q left; the nose (th) stays."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        s0 = take_off(page)
        right = fly_sim(page, 2, ["KeyE"])
        left = fly_sim(page, 4, ["KeyQ"])
        b.close()
    side = lambda s: -(s["x"] - s0["x"]) * math.sin(s0["th"]) + (s["z"] - s0["z"]) * math.cos(s0["th"])
    assert right["th"] == s0["th"] and left["th"] == s0["th"], (s0, right, left)
    assert side(right) > 10 and right["u"] > 10, right
    assert side(left) < side(right) - 10 and left["u"] < -10, left


def test_e_in_flight_does_not_open_a_context_action(server):
    """#762: E is strafe right in the air -- no timetable, no boarding, even over a stop."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        page.keyboard.press("KeyE")
        is_null = page.evaluate("() => window.__mm.contextAction() === null")
        b.close()
    assert is_null


def test_b_looks_back_in_flight(server):
    """#762: hold B -- the chase cam swings in front of the helicopter; release -- back behind."""
    with sync_playwright() as p:
        b, page = open_hand(p, server)
        page.click("#startbtn")
        take_off(page)
        ahead = ("() => { const f = window.__mm.fly(); return (f.cam.x - f.x) * Math.cos(f.th) + (f.cam.z - f.z) * Math.sin(f.th); }")
        page.keyboard.down("KeyB")
        page.wait_for_function(f"() => ({ahead})() > 10", timeout=120000)
        page.keyboard.up("KeyB")
        page.wait_for_function(f"() => ({ahead})() < -10", timeout=120000)
        b.close()
