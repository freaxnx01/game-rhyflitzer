"""#1280: key 3 fires a signal flare; the other player sees it in the sender's colour and gets a map ping. Slow: foreground."""
from test_multiplayer_cruise import pair_fixture, ready_both  # noqa: F401  (registers the `pair` fixture)
from test_multiplayer_lobby import T, connect, net


def test_flare_reaches_the_other_player_once_per_cooldown(pair):
    host, guest, errors = pair
    assert host.evaluate("() => window.__mm.pressFlare()") is False       # A7: outside a session the key says so
    assert "multiplayer" in host.inner_html("#toast")
    connect(host, guest)
    ready_both(host, guest)
    host.click("#mpgo")
    for page, other in ((host, 1), (guest, 0)):
        page.wait_for_function("(id) => window.__mm.netCars().some(c => c.id === id && c.visible)", arg=other, timeout=T)
    assert guest.evaluate("() => window.__mm.hintsStep(0.1).card") == "flare"   # A9: the session's one hint names the key
    assert host.evaluate("() => window.__mm.pressFlare()") is True
    guest.wait_for_function("() => window.__mm.flares().some(f => f.id === 0)", polling=250, timeout=T)
    assert guest.evaluate("() => window.__mm.flares().find(f => f.id === 0).color") == host.evaluate("() => window.__mm.flares()[0].color")
    assert guest.evaluate("() => window.__mm.flarePings().filter(p => p.id === 0).length") == 1
    assert host.evaluate("() => window.__mm.pressFlare()") is False            # cooling down
    assert "Flare ready in" in host.inner_html("#toast")                       # with the seconds left
    assert host.evaluate("() => window.__mm.flarePings().length") == 0         # the own flare makes no ping
    assert guest.evaluate("() => window.__mm.pressFlare()") is True
    host.wait_for_function("() => window.__mm.flares().some(f => f.id === 1)", polling=250, timeout=T)
    assert net(host)["bad"] == 0 and net(guest)["bad"] == 0
    assert errors == []
