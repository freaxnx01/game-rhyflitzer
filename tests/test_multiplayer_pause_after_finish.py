"""#1262: after the own finish in a multiplayer race the car keeps driving (#1120), so Esc/P must still
open the usual pause menu -- without Restart race -- as long as the net race is not over yet. Once the
race turns over while the menu is open, it closes so the result dialog shows instead of sitting behind it.

Slow (Playwright, two heavy pages): run in the foreground."""
from test_multiplayer_cruise import pair_fixture  # noqa: F401  (fixture)
from test_multiplayer_lobby import T
from test_multiplayer_race_cp import start_race
from test_multiplayer_race_result import host_drive_all


def pass_checkpoint(guest, i, x, z, t):
    """Drives the guest onto checkpoint i and has the host accept it, without depending on the host's
    rendered netCars() mesh position (as guest_pass() does): with the host paused its render loop is frozen
    (#1262 A5), so driveSim forces the car mesh to the placed spot instead of waiting on a real rAF frame,
    and the 'cp' message goes straight to the host's real acceptance path (netHostPass), near-pose check
    included -- the same path a real approach would take, just not driven by the frozen frame loop."""
    guest.evaluate("([x, z]) => { window.__mm.place(x, z, 0); window.__mm.driveSim(1 / 60); }", [x, z])
    guest.wait_for_timeout(300)   # one real pose broadcast (setInterval, 50 ms) to reach the host
    guest.evaluate("([i, t]) => window.__mm.netSend(0, { type: 'cp', i, t })", [i, t])
    guest.wait_for_function(
        "(i) => !!((window.__mm.netRace().board || []).find((r) => r.id === 1)?.mask & (1 << i))",
        arg=i, timeout=T)


def guest_finishes_while_host_paused(host, guest):
    cps = guest.evaluate("() => window.__mm.netRace().cps")
    for i, (x, z) in enumerate(cps):
        pass_checkpoint(guest, i, x, z, 1000 * (i + 1))
    fx, fz = guest.evaluate("() => window.__mm.netRace().finish")
    guest.evaluate("([x, z]) => { window.__mm.place(x, z, 0); window.__mm.driveSim(1 / 60); }", [fx, fz])
    guest.wait_for_timeout(300)
    guest.evaluate("() => window.__mm.netSend(0, { type: 'finish', t: 999999 })")
    host.wait_for_function("() => window.__mm.netRace().result", timeout=T)


def test_esc_after_own_finish_opens_the_pause_menu(pair):
    host, guest, errors = pair
    start_race(host, guest)
    host_drive_all(host)
    host.wait_for_function("() => window.__mm.netRace().state === 'finished'", timeout=T)
    assert host.evaluate("() => window.__mm.netRace().over") is False   # the guest is still racing
    host.bring_to_front()
    host.keyboard.press("Escape")
    assert host.evaluate("() => window.__mm.pause().on") is True
    assert host.is_visible("#pause")
    assert not host.is_visible("#pauserestart")
    host.keyboard.press("Escape")
    assert host.evaluate("() => window.__mm.pause().on") is False
    assert errors == []


def test_race_over_closes_the_pause_menu(pair):
    host, guest, errors = pair
    start_race(host, guest)
    host_drive_all(host)
    host.wait_for_function("() => window.__mm.netRace().state === 'finished'", timeout=T)
    host.bring_to_front()
    host.keyboard.press("Escape")
    assert host.evaluate("() => window.__mm.pause().on") is True
    guest_finishes_while_host_paused(host, guest)
    assert host.evaluate("() => window.__mm.pause().on") is False
    assert not host.is_visible("#pause")
    assert errors == []
