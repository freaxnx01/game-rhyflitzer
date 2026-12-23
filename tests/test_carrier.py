"""#2140: the aircraft carrier in the Rhine at Sisslerfeld -- built in code the first time a plane is boarded (like the
Venom twin), standing on the water with its flight deck 16 m up, four arrestor wires and the parked Venoms. Real world
(the Rhine and the airfield are in it), terrain blocked like test_plane. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_plane import jump_into, needs_world, open_page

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
    assert before == {"built": False, "shown": False}, before
    assert after["built"] is True and after["shown"] is True, after
    assert after["wires"] == 4 and after["parked"] >= 2, after
    assert abs(after["deckY"] - DECK_Y) < 0.6, after
    assert errors == []
