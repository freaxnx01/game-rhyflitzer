"""#2183: the Schupfart windsock -- it points where the live wind blows (Open-Meteo), limp when calm; boarding the Cub
starts it on the runway threshold with a headwind, heading along the strip; the cockpit HUD shows a one-line wind
readout; offline or a failing API keeps the game loading and playable, with no console error and no HUD wind line.
Real world (the airfield is in it), terrain blocked like test_plane. Slow (Playwright): run in the foreground."""
import math

from playwright.sync_api import sync_playwright

from test_plane import ARGS, FRAMES, MMH_ROUTE, PLATE_SHOWN, RUNWAY_A, RUNWAY_B, WIND_ROUTE, jump_to_airfield, needs_world, plane, text


def threshold(end, setback=25):
    """wind.js endPose, hand-computed: setback metres in from the mapped runway endpoint, along a->b."""
    ax, az = RUNWAY_A
    bx, bz = RUNWAY_B
    ln = math.hypot(bx - ax, bz - az)
    ux, uz = (bx - ax) / ln, (bz - az) / ln
    return (ax + ux * setback, az + uz * setback) if end == '07' else (bx - ux * setback, bz - uz * setback)


def open_page(p, server, errors=None, wind_status=None):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720})
    if errors is not None:
        page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    if wind_status is not None:
        page.route(WIND_ROUTE, lambda r: r.fulfill(status=wind_status, body=""))
    page.goto(f"{server}/index.html?advent=0")
    page.wait_for_function("() => window.__mm && window.__mm.sim && window.__mm.setWind && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn", timeout=180000)
    return b, page


def set_wind(page, speed, frm, gust=None):
    page.evaluate("(w) => window.__mm.setWind(w)", {"speed": speed, "from": frm, "gust": gust if gust is not None else speed})


def board_cub(page):
    jump_to_airfield(page)
    page.keyboard.press("KeyE")
    return plane(page)


# wind FROM 250 deg blows roughly down the 25 end's own heading (b->a, bearing ~254 deg) -- a headwind on 25, the
# runway number real pilots would pick for this wind (matches wind.test.mjs's intoWindEnd test)
@needs_world
def test_boards_on_the_25_threshold_with_a_250_degree_wind(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors, wind_status=404)
        set_wind(page, 4, 250, 5)
        pl = board_cub(page)
        b.close()
    tx, tz = threshold('25')
    assert math.hypot(pl["x"] - tx, pl["z"] - tz) < 40, pl
    assert errors == []


@needs_world
def test_boards_on_the_07_threshold_with_a_70_degree_wind(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors, wind_status=404)
        set_wind(page, 4, 70, 5)
        pl = board_cub(page)
        b.close()
    tx, tz = threshold('07')
    assert math.hypot(pl["x"] - tx, pl["z"] - tz) < 40, pl
    assert errors == []


@needs_world
def test_the_hud_shows_the_wind_reading(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors, wind_status=404)
        set_wind(page, 4, 250, 5)
        board_cub(page)
        page.wait_for_function(PLATE_SHOWN, timeout=120000)
        plate = text(page, "#planeplate")
        b.close()
    assert "4 m/s" in plate and "250" in plate, plate
    assert errors == []


@needs_world
def test_a_failing_api_still_loads_and_plays_with_no_hud_wind(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors, wind_status=500)
        pl = board_cub(page)
        page.evaluate(FRAMES)
        plate = text(page, "#planeplate")
        reading = page.evaluate("() => window.__mm.wind()")
        b.close()
    assert pl["on"] is True   # the game loads and plays regardless
    assert reading is None
    assert "Wind" not in plate, plate   # no reading yet -- the HUD line stays off
    assert errors == []
