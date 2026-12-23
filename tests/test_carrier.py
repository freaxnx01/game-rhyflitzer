"""#2140: the aircraft carrier in the Rhine at Sisslerfeld -- built in code the first time a plane is boarded (like the
Venom twin), standing on the water with its flight deck 16 m up, four arrestor wires and the parked Venoms. Real world
(the Rhine and the airfield are in it), terrain blocked like test_plane. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_plane import board, jump_into, needs_world, open_page, plane, plane_pose, plane_sim

STERN_X, STERN_Z = 850 - 267 / 2, -524.5   # the stern centre: the carrier lies east-west, bow to the east
DECK_Y = 5.5 + 16   # the water level at berth B plus the Essex freeboard (carrier.js deckY)


def carrier(page):
    return page.evaluate("() => window.__mm.carrier()")


@needs_world
def test_carrier_builds_lazily_and_stands_on_the_water(server):
    """Before anyone flies there is no carrier at all; boarding the Venom builds it once, shows it, with its four wires,
    its parked jets and the deck top at the water level plus the freeboard."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        before = carrier(page)
        jump_into(page, "Venom (ready")
        after = carrier(page)
        b.close()
    assert before == {"built": False, "shown": False, "active": False}, before
    assert after["built"] is True and after["shown"] is True, after
    assert after["wires"] == 4 and after["parked"] >= 2, after
    assert abs(after["deckY"] - DECK_Y) < 0.6, after
    assert errors == []


@needs_world
def test_shown_only_while_flying(server):
    """The carrier is in sight while a plane is boarded, gone again once the player leaves the plane, and 1952 never shows it."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        flying = carrier(page)
        page.evaluate("() => window.__mm.planeCrash()")   # back on the stand, stopped
        page.keyboard.press("KeyE")
        left = carrier(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        jump_into(page, "Venom (ready")
        era = carrier(page)
        b.close()
    assert flying["shown"] is True and flying["active"] is True, flying
    assert left["shown"] is False and left["active"] is False, left
    assert era["shown"] is False and era["active"] is False, era
    assert errors == []


@needs_world
def test_cub_lands_freely_on_the_deck(server):
    """A soft Cub touchdown on the planks is a landing on the deck (y = the deck's top), not a crash into the hull."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        before = plane(page)["crashes"]
        plane_pose(page, x=STERN_X + 20, z=STERN_Z, agl=2, v=25, vy=-1.5, th=0, throttle=0)   # the strip test's soft touchdown (a throttle-0 Cub at 20 m/s sinks faster than the 5 m/s crash limit)
        end = plane_sim(page, 12, ["AltLeft"])
        b.close()
    assert end["ground"] is True and end["last"] == "landed", end
    assert abs(end["y"] - DECK_Y) < 0.6, end
    assert STERN_X < end["x"] < STERN_X + 267 and abs(end["z"] - STERN_Z) < 16.5, end
    assert end["crashes"] == before, end
    assert errors == []


@needs_world
def test_flying_into_the_hull_side_is_a_crash(server):
    """Below the deck, the hull is a wall: a Cub flying into it from the west crashes."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        before = plane(page)["crashes"]
        ground_y = plane_pose(page, x=STERN_X - 60, z=STERN_Z, agl=0)["y"]   # the water there, to pose at y 15
        plane_pose(page, x=STERN_X - 60, z=STERN_Z, agl=15 - ground_y, v=40, vy=0, th=0, throttle=1)
        after = plane_sim(page, 3)
        b.close()
    assert after["crashes"] == before + 1, after
    assert errors == []
