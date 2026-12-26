"""#2691: the Hunter, a second jet beside the Venom. Its code (hunter.js, huntermesh.js) and its model (assets/hunter.glb) load only
on the first J pick -- nothing of it is in the start. Real world (the airfield is in it), terrain blocked like test_plane.
Slow (Playwright): run in the foreground."""
import math

from playwright.sync_api import sync_playwright

from test_plane import ARGS, FRAMES, HEADING_07, MMH_ROUTE, WIND_ROUTE, jump_into, needs_world, plane, plane_pose, plane_sim, strip

# draw calls the plane group reports (game.js drawnMeshes), measured: the file's body and canopy and its three gear units
# (the plan's code-built mesh was 3); the gear retracts to two. In the seat view the body and the canopy go, planeCamera
# hides the gear, and the drawn cabin comes: shell, glass, reticle and four needles (the plan's 7 holds).
OUTSIDE, GEAR_UP, COCKPIT = 5, 2, 7
MODEL_FILE = "/assets/hunter.glb"


def open_listening(p, server, errors, urls):
    """test_plane.open_page, with the request listener attached before the first byte is asked for."""
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: urls.append(r.url))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route(WIND_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?advent=0")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn", timeout=180000)
    return b, page


def hunter_requests(urls):
    return [u for u in urls if "/hunter" in u]


def pick_hunter(page, wait=True):
    page.keyboard.press("KeyJ")
    page.keyboard.type("Hunter (")
    page.keyboard.press("Enter")
    if wait:
        page.wait_for_function("() => window.__mm.plane().kind === 'hunter'", timeout=120000)
    return plane(page)


def toast_text(page):
    return page.evaluate("() => document.querySelector('#toast').textContent")


def hold_route(page, pattern):
    """Keeps every request for `pattern` back until release() -- the way a slow school Wi-Fi does."""
    held = []
    page.route(pattern, lambda r: held.append(r))

    def wait_held(n=1):
        for _ in range(600):
            if len(held) >= n:
                return
            page.wait_for_timeout(100)
        raise AssertionError(f"{pattern} was not asked for {n} times")

    def release():
        while held:
            held.pop().continue_()
    return wait_held, release


def settle(page):
    page.wait_for_function("() => window.__mm.hunter().loaded", timeout=120000)
    page.evaluate(FRAMES)


@needs_world
def test_nothing_of_the_hunter_loads_before_it_is_picked(server):
    errors, urls = [], []
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, urls)
        at_start = hunter_requests(urls)
        before = page.evaluate("() => window.__mm.hunter()")
        jump_into(page, "super cub")
        jump_into(page, "venom (")
        after_others = hunter_requests(urls)
        pick_hunter(page)
        picked = hunter_requests(urls)
        b.close()
    assert at_start == [] and after_others == [], (at_start, after_others)
    assert before == {"loaded": False, "loading": False}
    assert len([u for u in picked if u.endswith("/huntermesh.js")]) == 1, picked
    assert len([u for u in picked if u.endswith("/hunter.js")]) == 1, picked
    assert len([u for u in picked if u.endswith(MODEL_FILE)]) == 1, picked
    assert errors == []


@needs_world
def test_the_hunter_boards_flies_and_shows_its_cockpit(server):
    errors = []
    step = "(n) => { for (let i = 0; i < n; i++) window.__mm.camStep(1 / 60); }"
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, [])
        seated = pick_hunter(page)
        stand = seated["stand"]
        for _ in range(2):                                   # chase -> near -> cockpit
            page.keyboard.press("KeyC")
            page.evaluate(step, 2)
        inside = plane(page)
        ndc = page.evaluate("() => window.__mm.cockpitNdc()")
        hud = page.evaluate("() => window.__mm.jetHud()")
        page.keyboard.press("Shift+KeyC")                    # back to the near view, then the chase view
        page.keyboard.press("Shift+KeyC")
        page.evaluate(step, 2)
        roll = plane_sim(page, 10, ["Space", "ArrowDown"])
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=300, th=HEADING_07, v=100)
        fast = plane_sim(page, 40, ["Space"])
        page.evaluate(FRAMES)
        gear_up = plane(page)
        plane_pose(page, x=x, z=z, agl=300, th=HEADING_07, v=100)
        page.keyboard.down("KeyN")                           # held for real: planeSim lets go of its own keys when it returns
        plane_sim(page, 1, ["Space"])
        plane_sim(page, 0.1)
        page.evaluate(FRAMES)
        burning = page.evaluate("() => window.__mm.planeNitro()")
        page.keyboard.up("KeyN")
        b.close()
    assert seated["on"] is True and seated["kind"] == "hunter" and seated["ground"] is True and seated["v"] == 0, seated
    assert seated["gear"] is True and seated["drawCalls"] == OUTSIDE, seated
    assert seated["groups"].get("venom") is not True and seated["groups"]["hunter"] is True, seated["groups"]
    assert math.hypot(seated["x"] - stand["x"], seated["z"] - stand["z"]) < 1000 and seated["shown"] is True
    assert inside["cockpit"] is True and inside["view"] == "cockpit" and inside["drawCalls"] == COCKPIT, inside
    assert hud["on"] is True, hud
    assert 0.5 < ndc["topRail"] < 1 and -1 < ndc["panelTop"] < 0, ndc
    assert roll["ground"] is False, roll
    assert fast["v"] > 185 and fast["gear"] is False, fast
    assert gear_up["drawCalls"] == GEAR_UP, gear_up
    assert burning["boost"] is True and burning["flame"] is True and burning["plume"]["glow"] is True, burning
    assert errors == []


@needs_world
def test_switch_from_the_venom_and_back(server):
    errors, urls = [], []
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, urls)
        venom1 = jump_into(page, "venom (")
        hunter = pick_hunter(page)
        asked = len(hunter_requests(urls))
        venom2 = jump_into(page, "venom (")
        hunter2 = pick_hunter(page)                          # once loaded the pick is synchronous: no new request
        b.close()
    for a, c in ((venom1, hunter), (hunter, venom2), (venom2, hunter2)):
        assert math.hypot(a["car"]["x"] - c["car"]["x"], a["car"]["z"] - c["car"]["z"]) < 1.0, (a["car"], c["car"])
    assert hunter["groups"]["venom"] is False and hunter["groups"]["hunter"] is True, hunter["groups"]
    assert venom2["kind"] == "venom" and venom2["groups"]["venom"] is True and venom2["groups"]["hunter"] is False, venom2["groups"]
    assert hunter2["kind"] == "hunter" and hunter2["groups"]["venom"] is False, hunter2
    assert asked == 3 and len(hunter_requests(urls)) == 3, hunter_requests(urls)
    assert errors == []


@needs_world
def test_picked_twice_while_loading_it_boards_once(server):
    errors, urls = [], []
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, urls)
        wait_held, release = hold_route(page, "**/huntermesh.js")
        pick_hunter(page, wait=False)
        wait_held(1)
        pick_hunter(page, wait=False)
        page.wait_for_timeout(300)
        loading = page.evaluate("() => window.__mm.hunter()")
        release()
        page.wait_for_function("() => window.__mm.plane().kind === 'hunter'", timeout=120000)
        seated = plane(page)
        b.close()
    assert loading["loading"] is True and loading["loaded"] is False, loading
    assert len([u for u in urls if u.endswith("/huntermesh.js")]) == 1, urls
    assert len([u for u in urls if u.endswith(MODEL_FILE)]) == 1, urls
    assert seated["on"] is True and seated["kind"] == "hunter"
    assert errors == []


@needs_world
def test_a_superseded_pick_never_seats_late(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, [])
        wait_held, release = hold_route(page, "**/huntermesh.js")
        pick_hunter(page, wait=False)
        wait_held(1)
        page.keyboard.press("KeyJ")
        page.keyboard.type("Volg Sisseln")
        page.keyboard.press("Enter")
        noted = page.evaluate("() => window.__mm.car()")
        release()
        settle(page)
        after, car = plane(page), page.evaluate("() => window.__mm.car()")
        b.close()
    assert after["on"] is False, after
    assert math.hypot(car["x"] - noted["x"], car["z"] - noted["z"]) < 5, (noted, car)
    assert errors == []


@needs_world
def test_going_on_foot_while_loading_cancels_the_seat(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, [])
        wait_held, release = hold_route(page, "**/huntermesh.js")
        pick_hunter(page, wait=False)
        wait_held(1)
        page.keyboard.press("z")
        page.wait_for_timeout(300)
        out = page.evaluate("() => window.__mm.foot().on")
        release()
        settle(page)
        after, foot = plane(page), page.evaluate("() => window.__mm.foot().on")
        b.close()
    assert out is True
    assert after["on"] is False and foot is True, (after, foot)
    assert errors == []


@needs_world
def test_a_failed_load_says_so_and_can_be_retried(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, [])
        before = page.evaluate("() => window.__mm.car()")
        failures = []

        def fail_once(route):
            if failures:
                route.continue_()
            else:
                failures.append(1)
                route.abort()
        page.route("**/huntermesh.js", fail_once)
        pick_hunter(page, wait=False)
        page.wait_for_function("() => document.querySelector('#toast').textContent.includes('could not be loaded')", timeout=60000)
        failed = {"toast": toast_text(page), "plane": plane(page), "car": page.evaluate("() => window.__mm.car()"), "state": page.evaluate("() => window.__mm.hunter()")}
        page.unroute("**/huntermesh.js")
        pick_hunter(page, wait=False)
        # Chromium may keep a failed module in its module map: either the Hunter boards or the same toast shows again
        page.wait_for_function("() => window.__mm.plane().kind === 'hunter' || document.querySelector('#toast').textContent.includes('could not be loaded')", timeout=120000)
        page.wait_for_timeout(500)
        retried = {"plane": plane(page), "state": page.evaluate("() => window.__mm.hunter()")}
        b.close()
    assert "could not be loaded" in failed["toast"], failed
    assert failed["plane"]["on"] is False
    assert math.hypot(failed["car"]["x"] - before["x"], failed["car"]["z"] - before["z"]) < 5
    assert failed["state"]["loading"] is False and failed["state"]["loaded"] is False, failed
    assert retried["plane"]["kind"] == "hunter" or retried["state"]["loading"] is False, retried
    assert errors == []
