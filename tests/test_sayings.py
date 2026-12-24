"""#2139: sayings shown as a toast on take-off/departure, and the water saying (moved from strings.js) following the
game language. Needs the real world (the Cub's stand, #47); reuses open_page/board/needs_world from test_plane.py.
Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_plane import board, needs_world, open_page

CUB_TAKEOFF = {
    "en": {"Only flying is finer.", "Have a good flight!", "Always a hand's breadth of air under the wheels!"},
    "de": {"Nur Fliegen ist schöner.", "Guten Flug!", "Immer eine Handbreit Luft unterm Fahrwerk!"},
}


@needs_world
def test_cub_takeoff_shows_one_of_its_sayings(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        pl = page.evaluate("() => window.__mm.planeSim(30, ['Space', 'ArrowDown'])")
        toast = page.evaluate("() => window.__mm.toast()")
        lang = page.evaluate("() => window.GG_LANG")
        b.close()
    assert pl["ground"] is False, "the Cub should be airborne after 30s of full throttle and down elevator"
    assert toast["text"] in CUB_TAKEOFF[lang], toast
    assert errors == []


@needs_world
def test_water_saying_follows_the_game_language(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        page.evaluate("() => window.ggSetLang('de')")
        shown = page.evaluate("() => window.__mm.say('water')")
        toast = page.evaluate("() => window.__mm.toast()")
        b.close()
    assert shown is True
    assert toast["text"] == "Grüss mir die Fische!"


@needs_world
def test_an_occasion_does_not_repeat_within_its_cooldown(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        first = page.evaluate("() => window.__mm.say('heliTakeoff')")
        second = page.evaluate("() => window.__mm.say('heliTakeoff')")
        b.close()
    assert first is True
    assert second is False


@needs_world
def test_an_in_flight_saying_comes_once_per_flight_even_after_its_cooldown(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        board(page)
        first = page.evaluate("() => window.__mm.say('cubTakeoff')")
        page.evaluate("() => window.__mm.sayCooldownsReset()")
        again = page.evaluate("() => window.__mm.say('cubTakeoff')")
        page.evaluate("() => window.__mm.planeCrash()")   # back on the stand: a new flight
        page.evaluate("() => window.__mm.sayCooldownsReset()")
        next_flight = page.evaluate("() => window.__mm.say('cubTakeoff')")
        b.close()
    assert first is True
    assert again is False, "the same flight must not say its take-off saying twice"
    assert next_flight is True


@needs_world
def test_r_back_to_the_stand_lets_the_flying_sayings_come_again_at_once(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        board(page)
        first = page.evaluate("() => window.__mm.say('cubTakeoff')")
        page.keyboard.press("KeyR")   # back to the stand: a new flight, and no 45 s wait for its sayings
        again = page.evaluate("() => window.__mm.say('cubTakeoff')")
        heli = [page.evaluate("() => window.__mm.say('heliTakeoff')"), page.evaluate("() => window.__mm.say('heliTakeoff')")]
        b.close()
    assert first is True
    assert again is True, "R must reset the flying sayings' cooldown, not only the flight"
    assert heli == [True, False], "the other occasions keep their cooldown"
