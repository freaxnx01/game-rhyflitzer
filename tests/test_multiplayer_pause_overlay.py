"""#1391: in a multiplayer session the pause menu is an overlay: the world, the remote cars and the host's
race logic keep running under it, and the own car brakes to a standstill. Single player is covered by test_pause.py.

Slow (Playwright, two heavy pages): run in the foreground."""
from test_multiplayer_cruise import pair_fixture  # noqa: F401  (fixture)
from test_multiplayer_lobby import T
from test_multiplayer_race_cp import SEEN_NEAR, start_race


def open_menu(page):
    page.bring_to_front()
    page.keyboard.press("Escape")
    assert page.evaluate("() => window.__mm.pause().on") is True


def test_host_pause_keeps_the_race_running(pair):
    host, guest, errors = pair
    start_race(host, guest)
    open_menu(host)
    assert host.evaluate("() => window.__mm.pause().held") is True
    t0 = host.evaluate("() => window.__mm.pause().t")
    x, z = guest.evaluate("() => window.__mm.netRace().cps")[0]
    guest.evaluate("([x, z]) => window.__mm.place(x - 12, z, 0)", [x, z])
    host.wait_for_function(SEEN_NEAR, arg=[1, x - 12, z], timeout=T)   # stepNetCars runs under the menu
    host.wait_for_function("(t0) => window.__mm.pause().t > t0 + 0.5", arg=t0, timeout=T)   # the race clock too
    assert errors == []


def test_own_car_brakes_to_a_standstill_under_the_menu(pair):
    host, guest, errors = pair
    start_race(host, guest)
    host.bring_to_front()
    host.keyboard.down("KeyW")
    host.wait_for_function("() => window.__mm.pause().speed > 5", timeout=T)
    open_menu(host)
    host.keyboard.up("KeyW")
    host.wait_for_function("() => window.__mm.pause().speed === 0", timeout=T)
    a = host.evaluate("() => window.__mm.pause()")
    host.wait_for_timeout(1000)
    b = host.evaluate("() => window.__mm.pause()")
    assert (b["x"], b["z"], b["speed"]) == (a["x"], a["z"], 0)
    guest.wait_for_function(SEEN_NEAR, arg=[0, a["x"], a["z"]], timeout=T)   # the others see it standing there
    assert errors == []
