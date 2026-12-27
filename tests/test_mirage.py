"""#2695: the Mirage III S, a lazy jet like the Hunter (test_hunter.py covers the shared loading rules: twice, superseded,
on foot, failed). Here: nothing in the start, her flight and cockpit, the nose she lands with, and her own 1500 km/h dial.
Real world (the airfield is in it), terrain blocked like test_plane. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_hunter import OUTSIDE, GEAR_UP, COCKPIT, open_listening, pick_hunter, hold_route
from test_plane import FRAMES, HEADING_07, jump_into, needs_world, plane, plane_pose, plane_sim, strip

NOSE = "() => { const m = window.__mm.mirage(), p = window.__mm.plane(); return { nose: m.nose, drawn: m.drawnPitch, pitch: p.pitch }; }"
DIAL = "() => [...document.querySelectorAll('#speedo text')].map(t => t.textContent)"


def mirage_requests(urls):
    return [u for u in urls if "/mirage" in u]


def pick_mirage(page, wait=True):
    page.keyboard.press("KeyJ")
    page.keyboard.type("Mirage III S (")
    page.keyboard.press("Enter")
    if wait:
        page.wait_for_function("() => window.__mm.plane().kind === 'mirage'", timeout=120000)
    return plane(page)


@needs_world
def test_nothing_of_the_mirage_loads_before_she_is_picked(server):
    errors, urls = [], []
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, urls)
        at_start = mirage_requests(urls)
        jump_into(page, "venom (")
        pick_hunter(page)
        after_others = mirage_requests(urls)
        pick_mirage(page)
        picked = mirage_requests(urls)
        jump_into(page, "venom (")
        again = pick_mirage(page)
        b.close()
    assert at_start == [] and after_others == [], (at_start, after_others)
    for f in ("/mirage.js", "/miragemesh.js", "/assets/mirage.glb"):
        assert len([u for u in picked if u.endswith(f)]) == 1, (f, picked)
    assert len(mirage_requests(urls)) == 3 and again["groups"]["venom"] is False and again["groups"]["mirage"] is True
    assert errors == []


@needs_world
def test_the_mirage_boards_flies_and_shows_her_cockpit(server):
    errors = []
    step = "(n) => { for (let i = 0; i < n; i++) window.__mm.camStep(1 / 60); }"
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, [])
        seated = pick_mirage(page)
        for _ in range(2):                                   # chase -> near -> cockpit
            page.keyboard.press("KeyC")
            page.evaluate(step, 2)
        inside = plane(page)
        ndc = page.evaluate("() => window.__mm.cockpitNdc()")
        page.keyboard.press("Shift+KeyC")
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
    assert seated["on"] is True and seated["kind"] == "mirage" and seated["ground"] is True and seated["v"] == 0, seated
    assert seated["gear"] is True and seated["drawCalls"] == OUTSIDE, seated
    assert inside["cockpit"] is True and inside["view"] == "cockpit" and inside["drawCalls"] == COCKPIT, inside
    assert 0.5 < ndc["topRail"] < 1 and -1 < ndc["panelTop"] < 0, ndc
    assert roll["ground"] is False, roll
    assert fast["v"] > 210 and fast["gear"] is False, fast
    assert gear_up["drawCalls"] == GEAR_UP, gear_up
    assert burning["boost"] is True and burning["flame"] is True and burning["plume"]["glow"] is True, burning
    assert errors == []


@needs_world
def test_the_nose_stands_high_when_she_is_slow_and_never_in_the_cockpit(server):
    errors = []
    x, z = strip(250)
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, [])
        pick_mirage(page)
        plane_pose(page, x=x, z=z, agl=200, th=HEADING_07, v=62, vy=-3)
        page.evaluate(FRAMES)
        slow = page.evaluate(NOSE)
        plane_pose(page, x=x, z=z, agl=300, th=HEADING_07, v=200)
        page.evaluate(FRAMES)
        fast = page.evaluate(NOSE)
        plane_pose(page, x=x, z=z, agl=200, th=HEADING_07, v=62, vy=-3)
        for _ in range(2):
            page.keyboard.press("KeyC")
        page.evaluate(FRAMES)
        inside, view = page.evaluate(NOSE), plane(page)["view"]
        jump_into(page, "venom (")
        venom = page.evaluate(NOSE)
        b.close()
    assert slow["nose"] > 0.1 and abs(slow["drawn"] - slow["pitch"] - slow["nose"]) < 0.02, slow
    assert fast["nose"] < 0.01, fast
    assert view == "cockpit" and abs(inside["drawn"] - inside["pitch"]) < 0.02, inside
    assert venom["nose"] == 0, venom
    assert errors == []


@needs_world
def test_the_hud_dial_runs_to_1500_only_for_her(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, [])
        pick_mirage(page)
        page.evaluate(FRAMES)
        hers = page.evaluate(DIAL)
        jump_into(page, "venom (")
        page.evaluate(FRAMES)
        venoms = page.evaluate(DIAL)
        b.close()
    assert "1500" in hers and "1250" in hers, hers
    assert "1500" not in venoms and "1200" in venoms, venoms
    assert errors == []


@needs_world
def test_a_drive_off_while_loading_cancels_the_mirage(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_listening(p, server, errors, [])
        wait_held, release = hold_route(page, "**/miragemesh.js")
        pick_mirage(page, wait=False)
        wait_held(1)
        page.keyboard.press("z")
        page.wait_for_timeout(300)
        release()
        page.wait_for_function("() => window.__mm.mirage().loaded", timeout=120000)
        page.evaluate(FRAMES)
        after = plane(page)
        b.close()
    assert after["on"] is False, after
    assert errors == []
