"""#1284: a guest's Leave button on the result screen does not get focus, so Enter/Space
cannot trigger it accidentally. When Leave is clicked (by the guest) or Main menu is called
from pause (both host and guest), a dialog asks "Really leave multiplayer?" — only leaving
the session when confirmed.

Reuses the lobby handshake and pair fixture: the finish sequence moves from
test_multiplayer_race_result.py into a helper."""
from test_multiplayer_cruise import pair_fixture  # noqa: F401  (fixture)
from test_multiplayer_lobby import T
from test_multiplayer_race_cp import guest_pass, start_race
from test_multiplayer_race_result import host_drive_all  # noqa: F401  (helper)


def finish_race(host, guest):
    """The host drives all checkpoints, then the guest does, so both reach the finish."""
    start_race(host, guest)
    host_drive_all(host)
    n = len(guest.evaluate("() => window.__mm.netRace().cps"))
    for i in range(n):
        guest_pass(host, guest, i)
        guest.wait_for_function("(i) => window.__mm.netRace().done[i]", arg=i, timeout=T)
    x, z = guest.evaluate("() => window.__mm.netRace().finish")
    guest.evaluate("([x, z]) => window.__mm.place(x - 12, z, 0)", [x, z])
    host.wait_for_function(
        "([x, z]) => window.__mm.netCars().some(c => c.id === 1 && c.pos"
        " && Math.hypot(c.pos[0] - x, c.pos[2] - z) < 20)", arg=[x, z], timeout=T)
    guest.evaluate("([x, z]) => window.__mm.place(x, z, 0)", [x, z])
    for page in (host, guest):
        page.wait_for_function("() => window.__mm.netRace().result", timeout=T)


def session(page):
    """Current session state."""
    return page.evaluate("() => window.__mm.net().session")


def active(page):
    """Currently focused element's id."""
    return page.evaluate("() => document.activeElement && document.activeElement.id")


def test_guest_result_focus_and_keys_do_not_leave(pair):
    """#1284 A1 + A6: after a race, the guest's #mpleave has no focus, so Enter/Space pass through."""
    host, guest, errors = pair
    finish_race(host, guest)
    assert active(guest) != "mpleave"
    guest.bring_to_front()
    for key in ("Enter", "Space"):
        guest.keyboard.press(key)
    guest.wait_for_timeout(1000)
    assert session(guest)
    assert errors == []


def test_leave_button_asks_then_cancel_keeps_then_ok_leaves(pair):
    """#1284 A2 + A3: clicking #mpleave shows the dialog, Esc/Cancel keeps the session,
    Leave ends it. The host stays in."""
    host, guest, errors = pair
    finish_race(host, guest)
    guest.click("#mpleave")
    assert guest.is_visible("#abandon")
    # Check that the dialog title contains the leave question (de or en).
    title = guest.inner_text("#abandontitle").lower()
    assert "verlassen" in title or "leave" in title
    guest.bring_to_front()
    guest.keyboard.press("Escape")
    assert not guest.is_visible("#abandon") and session(guest)
    # Click Leave again, then confirm.
    guest.click("#mpleave")
    guest.click("#abandonok")
    guest.wait_for_function("() => !window.__mm.net().session", timeout=T)
    assert session(host)  # the host stays in
    assert errors == []


def test_host_main_menu_asks_too(pair):
    """#1284 A2: the way through the main menu asks the host as well, and Stay keeps the session."""
    host, guest, errors = pair
    start_race(host, guest)
    host.bring_to_front()
    host.click("#pausebtn")
    host.click("#pausemenu")
    assert host.is_visible("#abandon")
    title = host.inner_text("#abandontitle").lower()
    assert "verlassen" in title or "leave" in title
    host.click("#abandoncancel")
    assert not host.is_visible("#abandon") and session(host)
    host.click("#pausemenu")
    host.click("#abandonok")
    host.wait_for_function("() => !window.__mm.net().session", timeout=T)
    assert errors == []
