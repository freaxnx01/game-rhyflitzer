"""#1165: Sumo -- two cars on a 40 m ring, the first one out loses the round, best of three. Reuses the lobby handshake
and the cruise pair fixture; the new surface is the #mpsumo button, the held start, the round verdict and the forfeit.

Slow (Playwright, two heavy pages): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_multiplayer_cruise import NO_THROTTLE, pair_fixture, ready_both  # noqa: F401  (fixture)
from test_multiplayer_lobby import ARGS, READY, T, connect, refuse_relay, RELAY

POSE = "() => window.__mm.carPose().pos"
SUMO = "() => window.__mm.net().sumo"


def dist(a, b):
    return ((a[0] - b[0]) ** 2 + (a[2] - b[2]) ** 2) ** 0.5


def real_errors(errors):
    """Page errors, minus the known gallery-API failures a localhost page gets (403 / CORS)."""
    return [e for e in errors if "/api/gallery" not in e]


def start_sumo(host, guest):
    connect(host, guest)
    ready_both(host, guest)
    host.click("#mpsumo")
    for page in (host, guest):
        page.wait_for_function("() => window.__mm.net().sumo && document.querySelector('#mplobby').hidden", timeout=T)


def test_sumo_button_disabled_until_two_ready(pair):
    host, guest, errors = pair
    connect(host, guest)
    assert guest.is_hidden("#mpsumo")
    assert host.is_visible("#mpsumo")
    assert host.is_disabled("#mpsumo")          # nobody is ready yet
    ready_both(host, guest)
    host.wait_for_function("() => !document.querySelector('#mpsumo').disabled", timeout=T)
    assert real_errors(errors) == []


def test_sumo_start_places_cars_24m_apart_and_holds(pair):
    host, guest, errors = pair
    start_sumo(host, guest)
    gap = dist(host.evaluate(POSE), guest.evaluate(POSE))
    assert 23 < gap < 25, gap
    for page in (host, guest):
        before = page.evaluate(POSE)
        s = page.evaluate(SUMO)
        assert s["held"] and s["round"] == 1 and s["score"] == [0, 0], s
        page.evaluate("() => window.__mm.driveSim(0.5, ['ArrowUp'])")
        assert dist(before, page.evaluate(POSE)) < 0.5            # held through the count
    for page in (host, guest):
        page.wait_for_function("() => !window.__mm.net().sumo.held", timeout=T)   # Los!
    assert real_errors(errors) == []


def test_sumo_guest_out_gives_host_the_round(pair):
    host, guest, errors = pair
    start_sumo(host, guest)
    for page in (host, guest):
        page.wait_for_function("() => !window.__mm.net().sumo.held", timeout=T)
    spot = host.evaluate("() => window.__mm.sumoSpots()[window.__mm.net().sumo.spot]")
    guest.evaluate(f"() => window.__mm.place({spot['x'] + 25}, {spot['z']})")
    for page in (host, guest):
        page.wait_for_function("() => { const s = window.__mm.net().sumo; return s.score[0] + s.score[1] === 1; }", timeout=T)
    assert host.evaluate(SUMO)["score"] == [1, 0]
    assert guest.evaluate(SUMO)["score"] == [1, 0]
    assert real_errors(errors) == []


def test_sumo_spots_flat(server):
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="en-US")
        ctx.route_web_socket(RELAY, refuse_relay)
        page = ctx.new_page()
        page.set_default_timeout(T)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html?netice=none")      # the real terrain: flatness is about the measured ground
        page.wait_for_function(READY, timeout=600000)
        spots = page.evaluate("() => window.__mm.sumoSpots()")
        assert spots, spots
        for sp in spots:
            assert sp["range"] <= 0.5, sp
        assert real_errors(errors) == []
        browser.close()


def test_sumo_guest_leaves_host_wins_by_forfeit(pair):
    host, guest, errors = pair
    start_sumo(host, guest)
    guest.close()                                    # the guest's peer connection drops mid-match
    host.wait_for_function("() => !document.querySelector('#mpresult').hidden", timeout=T)
    assert "Anna wins by forfeit" in host.inner_text("#mpresult")
    assert real_errors(errors) == []
