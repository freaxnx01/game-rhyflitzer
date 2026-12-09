"""#1190/#1415: pontoon bridges in a shared drive -- one per player. A lay shows for everyone, U takes the nearest
deck down whoever laid it, and a deck under a car comes down with it (A11); a fresh drive starts with the host's
decks. OSM world, terrain blocked, like test_pontoon.py -- the Rhine bank needs it.
Slow (Playwright, two heavy pages): run in the foreground."""
import math
from pathlib import Path

import pytest

from test_multiplayer_cruise import pair_world_fixture, ready_both  # noqa: F401  (registers the `pair_world` fixture)
from test_multiplayer_lobby import T, connect, net

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
BANK = (1404.4, -425.5)            # Innermattstrasse, 20 m from the water, facing north (-z) -- tests/test_pontoon.py
NORTH = -math.pi / 2
BANK2 = (400.0, -432.0)            # #1278: the same south bank ~1 km west, where U lays a 246 m crossing (probed 2026-12-02)
BANK3 = (900.0, -430.0)           # #1415: a third bank between them, a 255 m crossing (probed 2026-12-09)


def pontoon(page):
    return page.evaluate("() => window.__mm.pontoon()")


def pontoon_sim(page, secs):
    return page.evaluate("(s) => window.__mm.pontoonSim(s)", secs)


def press_u(page):
    page.evaluate("() => window.__mm.pressPontoon()")


def place(page, xz, th):
    page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", [xz[0], xz[1], th])


def deck_of(page, owner):
    """the deck of one owner as __mm.pontoon().all reports it, or None"""
    for d in pontoon(page)["all"]:
        if d["owner"] == owner:
            return d
    return None


def wait_on(page, on=True):
    page.wait_for_function("(want) => window.__mm.pontoon().on === want", arg=on, polling=250, timeout=T)


def wait_all(page, n):
    page.wait_for_function(f"() => window.__mm.pontoon().all.length === {n}", polling=250, timeout=T)


def wait_dir(page, dir_):
    page.wait_for_function(f"() => window.__mm.pontoon().on && window.__mm.pontoon().dir === {dir_}", polling=250, timeout=T)


def wait_deck_dir(page, owner, dir_):
    page.wait_for_function(f"() => window.__mm.pontoon().all.some(d => d.owner === {owner} && d.dir === {dir_})", polling=250, timeout=T)


def wait_gap(host):
    """the host takes one pontoon press per slot per PONTOON_GAP_MS (netsync.js) and drops a faster one as a flood;
    a teleport plus a press lands inside the gap, so let it pass on the host's clock first."""
    gap = host.evaluate("async () => (await import('./netsync.js')).PONTOON_GAP_MS")   # wait_for_function takes no async predicate: its Promise is truthy at once
    host.wait_for_function("([t0, gap]) => performance.now() - t0 > gap", arg=[host.evaluate("() => performance.now()"), gap], polling=50, timeout=T)


def start_session(host, guest):
    host.click("#mpgo")
    for page in (host, guest):
        page.wait_for_function("() => window.__mm.net().session && document.querySelector('#mplobby').hidden", timeout=T)


def leave_session(page):
    page.click("#pausebtn")
    page.click("#pausemenu")
    if page.is_visible("#abandon"):
        page.click("#abandonok")
    page.wait_for_function("() => !window.__mm.net().session && window.__mm.net().role === null", timeout=T)


def same_ends(h, g):
    """both pages see the same deck -- the wire rounds to 2 decimals, the host's own is full precision"""
    for end in ("a", "b"):
        for k in ("x", "z"):
            if abs(h[end][k] - g[end][k]) > 0.011:
                return False
    return True


@needs_world
def test_a_bridge_one_player_lays_shows_and_toggles_for_everyone(pair_world):
    """The guest's U lays the guest's own bridge, the host's U takes it down for everyone (the nearest deck,
    whoever laid it, #1415 A6), a deck under the guest's car comes down with it (A11, no occupancy check), and
    a fresh drive starts with the host's bridge (A2) even on a guest whose own world has none."""
    host, guest, errors = pair_world
    connect(host, guest)
    ready_both(host, guest)
    start_session(host, guest)

    # (1) the guest lays its own deck: both pages see owner 1's deck, only the guest owns one
    place(guest, BANK, NORTH)
    press_u(guest)
    for page in (host, guest):
        wait_all(page, 1)
    assert pontoon(host)["all"][0]["owner"] == 1 and pontoon(guest)["all"][0]["owner"] == 1
    assert pontoon(guest)["on"] is True and pontoon(host)["on"] is False
    for page in (host, guest):
        pontoon_sim(page, 3.1)      # each device runs its own build animation (A4)
    h, g = deck_of(host, 1), deck_of(guest, 1)
    assert h["built"] > 0.999 and g["built"] > 0.999, (h, g)
    assert h["dir"] == 1 and g["dir"] == 1, (h, g)
    assert same_ends(h, g), (h, g)

    # (2) the host takes the guest's deck down: no deck left on either side
    place(host, BANK, NORTH)
    assert pontoon(host)["prompt"] == "remove"       # near the guest's deck, none of the host's own
    press_u(host)
    for page in (host, guest):
        wait_deck_dir(page, 1, -1)
    for page in (host, guest):
        pontoon_sim(page, 3.2)
        assert pontoon(page)["all"] == []

    # (3) the host lays its own, the guest's car sits on it when the host takes it down (A11):
    # the deck shrinks from under the car, it splashes into the Rhine and sinks on the host's screen too
    press_u(host)
    for page in (host, guest):
        wait_all(page, 1)
    assert deck_of(host, 0)["owner"] == 0            # this one is the host's own
    for page in (host, guest):
        pontoon_sim(page, 3.1)
    st = deck_of(guest, 0)
    mid = ((st["a"]["x"] + st["b"]["x"]) / 2, (st["a"]["z"] + st["b"]["z"]) / 2)
    th = math.atan2(st["b"]["z"] - st["a"]["z"], st["b"]["x"] - st["a"]["x"])
    guest.evaluate("([x, z, th]) => window.__mm.sim(x, z, th, 0, 0)", [mid[0], mid[1], th])
    assert guest.evaluate("() => window.__mm.car()")["bridge"] is True   # standing on the deck, over the river
    press_u(host)
    wait_deck_dir(guest, 0, -1)
    pontoon_sim(guest, 2)             # the build front shrinks past the car's bay
    guest.wait_for_function("() => window.__mm.car().bridge === false", polling=250, timeout=T)
    guest.wait_for_function("() => window.__mm.car().splash > 0", polling=250, timeout=T)   # fell into the Rhine
    host.wait_for_function("() => { const c = window.__mm.netCars().find(c => c.id === 1); return !!c && !!c.pos && c.pos[1] < 0.2; }", polling=250, timeout=T)
    for page in (host, guest):
        pontoon_sim(page, 3.2)
        assert pontoon(page)["all"] == []

    # (4) a fresh drive starts with the host's bridge: leaving keeps each side's bridge (A10), the guest
    # removes the leftover one in a solo run (single-player U, as before), so only the start sync (A2) can bring it back
    press_u(host)
    for page in (host, guest):
        wait_all(page, 1)
    for page in (host, guest):
        pontoon_sim(page, 3.1)
    leave_session(guest)
    leave_session(host)
    guest.click("#startbtn")          # a solo cruise: the leftover bridge is the guest's own now (solo owner 0)
    place(guest, BANK, NORTH)
    press_u(guest)                    # single-player U still takes it down (dir -1, no host round trip)
    wait_dir(guest, -1)
    pontoon_sim(guest, 3.2)
    assert pontoon(guest)["on"] is False and pontoon(guest)["all"] == []
    leave_session(guest)              # back to the main menu, its world bridge-free
    connect(host, guest)
    ready_both(host, guest)
    assert pontoon(guest)["all"] == []   # still none before the start
    start_session(host, guest)
    wait_all(guest, 1)                # the host's bridge arrives with the start, before any U of the guest's own
    assert same_ends(deck_of(host, 0), deck_of(guest, 0))

    assert net(host)["bad"] == 0 and net(guest)["bad"] == 0
    assert errors == []


@needs_world
def test_u_at_a_second_bank_moves_only_that_players_own_bridge(pair_world):
    """#1278/#1415: a guest's U at a second Rhine bank moves only the guest's own bridge -- the host decides, then syncs everyone."""
    host, guest, errors = pair_world
    connect(host, guest)
    ready_both(host, guest)
    start_session(host, guest)

    place(guest, BANK, NORTH)
    press_u(guest)
    wait_all(host, 1)
    wait_on(guest)                     # the guest's own deck stands (owner 1)
    first = deck_of(guest, 1)
    assert pontoon(guest)["prompt"] == "remove"
    wait_gap(host)

    place(guest, BANK2, NORTH)
    guest.wait_for_function("() => window.__mm.pontoon().prompt === 'move'", polling=250, timeout=T)
    press_u(guest)
    assert pontoon(guest)["error"] is None, pontoon(guest)   # a refused crossing at the guest never reaches the host
    moved_far = "(a) => window.__mm.pontoon().all.some(d => d.owner === 1 && Math.abs(d.a.x - a) > 50)"
    host.wait_for_function(moved_far, arg=first["a"]["x"], polling=250, timeout=T)
    guest.wait_for_function(moved_far, arg=first["a"]["x"], polling=250, timeout=T)
    assert same_ends(deck_of(host, 1), deck_of(guest, 1))
    assert deck_of(guest, 1)["dir"] == 1
    assert net(host)["bad"] == 0 and net(guest)["bad"] == 0   # no press was dropped by the host's flood gate

    leave_session(guest)
    leave_session(host)
    assert errors == []


@needs_world
def test_each_player_lays_their_own_bridge_and_a_take_drops_the_car_on_it(pair_world):
    """#1415: both players lay their own bridge (two decks stand, owners 0 and 1), a second lay moves only the
    layer's own deck, and the guest's U takes the host's deck down so the host's car on it falls into the Rhine."""
    host, guest, errors = pair_world
    connect(host, guest)
    ready_both(host, guest)
    start_session(host, guest)

    # (1) each lays their own: two decks on both pages, owners 0 and 1
    place(host, BANK, NORTH)
    press_u(host)
    for page in (host, guest):
        wait_all(page, 1)             # the host's deck, owner 0, reaches the guest through the sync
    wait_gap(host)
    place(guest, BANK3, NORTH)
    guest.wait_for_function("() => window.__mm.pontoon().prompt === 'build'", polling=250, timeout=T)
    press_u(guest)
    for page in (host, guest):
        wait_all(page, 2)
    for page in (host, guest):
        assert sorted(d["owner"] for d in pontoon(page)["all"]) == [0, 1], pontoon(page)["all"]
    for page in (host, guest):
        pontoon_sim(page, 3.1)
    host_a = deck_of(host, 0)["a"]["x"]
    guest_a = deck_of(guest, 1)["a"]["x"]

    # (2) the guest lays again elsewhere: still two decks, only the guest's own moved, the host's stands where it was
    place(guest, BANK2, NORTH)
    guest.wait_for_function("() => window.__mm.pontoon().prompt === 'move'", polling=250, timeout=T)
    wait_gap(host)
    press_u(guest)
    moved = "(a) => window.__mm.pontoon().all.some(d => d.owner === 1 && Math.abs(d.a.x - a) > 50)"
    for page in (host, guest):
        page.wait_for_function(moved, arg=guest_a, polling=250, timeout=T)
    assert len(pontoon(host)["all"]) == 2 and len(pontoon(guest)["all"]) == 2
    assert abs(deck_of(host, 0)["a"]["x"] - host_a) < 1, deck_of(host, 0)   # the host's deck did not move
    assert abs(deck_of(guest, 1)["a"]["x"] - guest_a) > 50

    # (3) the guest takes the host's deck down; the host's car mid-river on it falls into the Rhine
    st = deck_of(host, 0)
    mid = ((st["a"]["x"] + st["b"]["x"]) / 2, (st["a"]["z"] + st["b"]["z"]) / 2)
    th = math.atan2(st["b"]["z"] - st["a"]["z"], st["b"]["x"] - st["a"]["x"])
    host.evaluate("([x, z, th]) => window.__mm.sim(x, z, th, 0, 0)", [mid[0], mid[1], th])
    assert host.evaluate("() => window.__mm.car()")["bridge"] is True       # the host's car, on its own deck
    place(guest, BANK, NORTH)                                               # the guest drives to the host's bridge
    guest.wait_for_function("() => window.__mm.pontoon().prompt === 'remove'", polling=250, timeout=T)
    wait_gap(host)
    press_u(guest)
    for page in (host, guest):
        wait_deck_dir(page, 0, -1)
    host.wait_for_function("() => window.__mm.car().bridge === false", polling=250, timeout=T)
    host.wait_for_function("() => window.__mm.car().splash > 0", polling=250, timeout=T)
    host.wait_for_function("() => { const c = window.__mm.car(); return c.water !== null && c.submerged === true; }", polling=250, timeout=T)
    for page in (host, guest):
        pontoon_sim(page, 3.2)
        assert sorted(d["owner"] for d in pontoon(page)["all"]) == [1], pontoon(page)["all"]   # only the guest's deck stands
    assert net(host)["bad"] == 0 and net(guest)["bad"] == 0

    leave_session(guest)
    leave_session(host)
    assert errors == []
