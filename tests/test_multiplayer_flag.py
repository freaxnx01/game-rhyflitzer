"""#1164: Fahnenklau -- one car carries the flag on its roof, bumping the carrier steals it (the host decides
from the poses it receives), the flag is protected 2.5 s after every handover, the first to 60 s held wins.

Like the bump test: after Go the pages tick frames by hand while the poses keep flowing on their timer.
Slow (Playwright, two heavy pages): run in the foreground."""
from test_multiplayer_cruise import pair_fixture, ready_both  # noqa: F401  (registers the `pair` fixture)
from test_multiplayer_lobby import T, connect, net

POS = "() => window.__mm.carPose().pos"
GO = "() => window.__mm.netFlag && window.__mm.netFlag().go"


def real_errors(errors):
    """Page errors, minus the known gallery-API failures a localhost page gets (403 / CORS)."""
    return [e for e in errors if "/api/gallery" not in e]


def test_flag_mode_steal_guard_and_result(pair):
    host, guest, errors = pair
    connect(host, guest)
    ready_both(host, guest)
    host.click("#mpflag")
    for page in (host, guest):
        page.wait_for_function(GO, timeout=T)

    # the host's drawn holder is on every device, and the roof flag sits on that car
    first = host.evaluate("() => window.__mm.netFlag().holder")
    assert first in (0, 1)
    for page in (host, guest):
        f = page.evaluate("() => window.__mm.netFlag()")
        assert f["holder"] == first
        assert f["flagOn"] == first
        assert len(f["rows"]) == 2
        assert f["over"] is False

    # past the guard after Go, the guest drives onto the host's spot: the bump steals the flag
    host.wait_for_timeout(2600)
    for page in (host, guest):
        page.evaluate("() => window.__mm.stepped(true)")
    hx, hy, hz = host.evaluate(POS)
    th = -host.evaluate("() => window.__mm.carPose().rot[1]")
    guest.evaluate("([x, z, th]) => { window.__mm.place(x, z, th); window.__mm.tick(1 / 60); }", [hx + 1.0, hz, th])
    host.wait_for_function("(id) => window.__mm.netContacts().some(c => c.id === id)", arg=1, polling=100, timeout=T)
    for _ in range(5):                  # interleaved
        for page in (host, guest):
            page.evaluate("() => window.__mm.tick(1 / 60)")

    # the bumper has the flag now, on both devices, behind a fresh guard
    for page in (host, guest):
        page.wait_for_function("(was) => window.__mm.netFlag().holder === 1 - was", arg=first, timeout=T)
        assert page.evaluate("() => window.__mm.netFlag().guard") > 0
        assert page.evaluate("() => window.__mm.netFlag().flagOn") == 1 - first
    taken = host.evaluate("() => window.__mm.netFlag().holder")
    for _ in range(20):                 # still bumping: the guard holds, no ping-pong
        for page in (host, guest):
            page.evaluate("() => window.__mm.tick(1 / 60)")
    for page in (host, guest):
        assert page.evaluate("() => window.__mm.netFlag().holder") == taken

    # the end: both see the ranked result, only the host gets the two ways on
    for page in (host, guest):
        page.evaluate("() => window.__mm.stepped(false)")
    assert len(guest.evaluate("() => window.__mm.netFlag().rows")) == 2
    host.evaluate("() => window.__mm.netFlagFinish()")
    for page in (host, guest):
        page.wait_for_function("() => window.__mm.netFlag().result !== null", timeout=T)
        assert len(page.evaluate("() => window.__mm.netFlag().result")) == 2
    assert host.is_visible("#mprematch") and not guest.is_visible("#mprematch")
    for page in (host, guest):
        assert net(page)["bad"] == 0
    assert real_errors(errors) == []
