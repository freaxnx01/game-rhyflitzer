"""#2437: every vehicle shows white rear lamps while it drives backwards, and the large ones (mass >= 5) beep.
The lamps sit on the visible tail of each model -- the tanker's on its trailer, swinging with it -- and never show
while standing, driving forwards or braking. The beeper follows the Sound switch (a one-shot per beep, so a pause,
a swap or getting out silences it). Hand-traced layout (world + terrain blocked): no data files needed, deterministic.
Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_carselect import T, open_page, wait_frames, wait_for_the_start_car

REV = "() => window.__mm.reversing()"


def reversing(page):
    return page.evaluate(REV)


def set_vehicle(page, vid):
    page.evaluate(f"(v) => window.__mm.setVehicle(window.__mm.vehicles()[v])", vid)


def start(page):
    """Start a run in the car the test picked, and let the loop settle (a headless renderer draws under 1 fps)."""
    wait_for_the_start_car(page)   # #830: the start car's late model would swap itself in over the picked one
    page.click("#startbtn", timeout=T)
    wait_frames(page)


def test_reversing_lights_show_only_while_backing_up(server):
    """Backing up (S) lights the two white rear lamps; driving off (W) or braking while rolling forwards does not;
    the compact never beeps."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        set_vehicle(page, "compact")
        start(page)
        page.evaluate("() => window.__mm.step(2, ['KeyS'])")            # from rest: S is the brake, so it reverses
        on = reversing(page)["on"]
        beeps1 = reversing(page)["beeps"]
        page.keyboard.down("KeyS")                                       # the real key, so the loop applies the lamps
        page.wait_for_function("() => window.__mm.reversing().visible", timeout=T)
        held = reversing(page)
        page.keyboard.up("KeyS")
        page.evaluate("() => window.__mm.step(3, ['KeyW'])")            # gas: forwards, no lamps
        fwd = reversing(page)
        page.evaluate("() => window.__mm.step(0.3, ['KeyS'])")          # braking while still rolling forwards
        braking = reversing(page)
        b.close()
    assert on is True and beeps1 == 0
    assert held["visible"] is True and len(held["lamps"]) == 2, held
    assert fwd["on"] is False and braking["on"] is False
    assert braking["beeps"] == 0
    assert errors == []


def test_the_bus_beeps_while_backing_up(server):
    """The bus (mass 8) beeps at once and then about once a second while it backs up, and stops with the lamps."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        set_vehicle(page, "bus")
        start(page)
        before = reversing(page)["beeps"]
        page.evaluate("() => window.__mm.step(3.5, ['KeyS'])")
        backing = reversing(page)
        page.evaluate("() => window.__mm.step(2, ['KeyW'])")
        after = reversing(page)
        b.close()
    assert backing["beeps"] - before >= 3, (before, backing)
    assert after["on"] is False and after["beeps"] == backing["beeps"], (backing, after)
    assert errors == []


def test_the_tankers_lamps_hang_on_its_trailer(server):
    """The tanker's lamps sit in its trailer node's metres (so they swing with it); a swap to the compact re-hangs
    them on the car itself, still two."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        page.evaluate("async () => { await window.__mm.loadVehicle('tanker'); window.__mm.setVehicle(window.__mm.vehicles().tanker); }")
        wait_frames(page)
        tanker = reversing(page)
        set_vehicle(page, "compact")
        wait_frames(page)
        compact = reversing(page)
        b.close()
    assert tanker["parent"] == "trailer", tanker
    assert len(tanker["lamps"]) == 2 and all(abs(l[0] - -8.45) <= 0.01 for l in tanker["lamps"]), tanker
    assert compact["parent"] != "trailer" and len(compact["lamps"]) == 2, compact
    assert errors == []


def test_the_main_menu_puts_the_reversing_lights_out(server):
    """Back to the main menu through the pause menu while reversing: stepCar no longer runs, and the lamps go out."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        set_vehicle(page, "compact")
        start(page)
        page.keyboard.down("KeyS")
        page.wait_for_function("() => window.__mm.reversing().visible", timeout=T)
        page.keyboard.up("KeyS")
        page.keyboard.press("Escape")                                    # the pause menu, like test_pause.py
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        page.click("#pausemenu")
        page.wait_for_function("() => window.__mm.pause().confirm || !document.querySelector('#overlay').hidden", timeout=T)
        if page.is_visible("#abandon"):                                  # the clock ran: the abandon question first
            page.click("#abandonok")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=T)
        page.wait_for_function("() => !window.__mm.reversing().on && !window.__mm.reversing().visible", timeout=T)
        menu = reversing(page)
        b.close()
    assert menu["on"] is False and menu["visible"] is False, menu
    assert errors == []


def test_parked_vehicles_have_no_reversing_lamps(server):
    """A depot clone carries no reversing lamps at all -- the tanker's own slot included, so the parked 18 m
    combination shows nothing at its tail."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        page.click("#startbtn", timeout=T)
        wait_frames(page)
        page.evaluate("() => window.__mm.sim(400.0, 170.0, 0, 0, 0.1, [])")   # the depot meadow, like test_depot.py
        page.wait_for_function("() => window.__mm.depot().slots.length > 0", timeout=T)
        slot = next(s for s in page.evaluate("() => window.__mm.depot().slots") if s["id"] == "tanker")
        page.evaluate("([x, z]) => window.__mm.sim(x, z, 0, 0, 0.1, [])", [slot["x"], slot["z"]])
        page.wait_for_function("() => window.__mm.depot().slots.some(s => s.id === 'tanker' && s.model === 'gltf')", timeout=T)
        parked = reversing(page)
        b.close()
    assert parked["depotLamps"] == 0, parked
    assert errors == []