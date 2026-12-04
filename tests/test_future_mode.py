"""#582: the future mode „Sisslerfeld morgen" on Hochrhein (the OSM world; terrain blocked).
Slow (Playwright): run in the foreground."""
import math

from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.future && document.querySelector('#worldstatus')?.textContent"
MODES_OPEN = "() => !document.querySelector('#futurebtn').disabled"
T = 240000
BACHEM = "async () => (await import('./future.js')).BACHEM"


def boot(p, server, query="", locale="en-US"):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 1280, "height": 720}, locale=locale).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=T)
    return b, page, errors


def start_cruise(page):
    """The car only drives during a run, so the collision checks need one."""
    page.wait_for_function(MODES_OPEN, timeout=T)
    page.click("#cruisebtn")
    page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)


def drive_north(page, x, z, secs=8):
    """Place the car south of the Bachem halls facing north and hold the gas; returns where it ended up.
    __mm.driveSim steps the car itself: a headless renderer draws under 1 fps, so wall-clock driving goes nowhere."""
    return page.evaluate(
        """([x, z, th, secs]) => { window.__mm.place(x, z, th); window.__mm.driveSim(secs, ['KeyW']);
            return { ...window.__mm.car(), inside: window.__mm.future().inside }; }""",
        [x, z, -math.pi / 2, secs])


def test_the_future_switch_hides_the_site_signs_and_puts_the_bachem_halls_up(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        bachem = page.evaluate(BACHEM)
        before = page.evaluate("() => window.__mm.future()")
        signs_before = page.evaluate("() => window.__mm.roadSigns().filter(s => s.present).map(s => s.shown)")
        start_cruise(page)
        page.evaluate("() => window.__mm.setFuture(true)")
        after = page.evaluate("() => window.__mm.future()")
        signs_after = page.evaluate("() => window.__mm.roadSigns().filter(s => s.present).map(s => s.shown)")
        inside_hall = page.evaluate("([x, z]) => { window.__mm.place(x, z, 0); return window.__mm.future().inside; }",
                                    [bachem["halls"][0]["x"], bachem["halls"][0]["z"]])
        blocked = drive_north(page, 720.0, 612.0)
        page.evaluate("() => window.__mm.setFuture(false)")
        back = page.evaluate("() => window.__mm.future()")
        signs_back = page.evaluate("() => window.__mm.roadSigns().filter(s => s.present).map(s => s.shown)")
        through = drive_north(page, 720.0, 612.0)
        b.close()
    assert before["on"] is False and before["visible"] is False and before["solidsOn"] == 0, before
    assert before["available"] is True and before["halls"] == len(bachem["halls"]), before
    assert signs_before == [True] * 4, signs_before            # #42: the four Südspange site signs stand today
    assert after["on"] is True and after["visible"] is True, after
    assert after["solidsOn"] == after["solids"] == len(bachem["halls"]), after
    assert signs_after == [False] * 4, signs_after
    assert math.hypot(after["ribbon"][0] - 1230.0, after["ribbon"][1] - 573.5) < 2, after   # the opening scene at station 1
    assert math.hypot(after["board"][0] - bachem["board"]["x"], after["board"][1] - bachem["board"]["z"]) < 2, after
    assert inside_hall is True, "the halls are solid while the future is on"
    assert through["z"] < 592, through                         # today the field is open: the car drives on through
    assert blocked["z"] > 594 and blocked["inside"] is False, blocked   # the wall of the first hall stops it
    assert back == before, (back, before)
    assert signs_back == [True] * 4, signs_back
    assert errors == []
