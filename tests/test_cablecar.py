"""#581: the „Seilbahn Sisslerfeld" -- the cable car over the Rhine in the future mode of #582 (Hochrhein).
Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.cablecar && document.querySelector('#worldstatus')?.textContent"
MODES_OPEN = "() => !document.querySelector('#futurebtn').disabled"
T = 240000
CABLECAR = "async () => (await import('./cablecar.js')).CABLECAR"
BOARD_EN = "Seilbahn Sisslerfeld · studied 2023, dropped 2026 · only in the game"
BOARD_DE = "Seilbahn Sisslerfeld · 2023 geprüft, 2026 verworfen · gibt es nur im Spiel"


def boot(p, server, query="", locale="en-US", terrain=False):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 1280, "height": 720}, locale=locale).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    if not terrain:
        page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=T)
    return b, page, errors


def start_cruise(page):
    page.wait_for_function(MODES_OPEN, timeout=T)
    page.click("#cruisebtn")
    page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)


def inside_station(page, c):
    """Put the car in the middle of the valley station's hall; the hook says whether a cable-car solid holds it."""
    return page.evaluate("([x, z]) => { window.__mm.place(x, z, 0); return window.__mm.cablecar().inside; }",
                         [c["valley"]["x"], c["valley"]["z"] - c["station"]["d"] / 2])


def test_the_cable_car_stands_only_while_the_future_is_on(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, terrain=True)
        c = page.evaluate(CABLECAR)
        ground = page.evaluate("(ss) => ss.map(s => window.__mm.terrainAt(s.x, s.z))", [c["valley"], c["top"]])
        start_cruise(page)
        before = page.evaluate("() => window.__mm.cablecar()")
        boxes_before = page.evaluate("() => window.__mm.mapBoxes()")
        inside_before = inside_station(page, c)
        page.evaluate("() => window.__mm.setFuture(true)")
        on = page.evaluate("() => window.__mm.cablecar()")
        boxes_on = page.evaluate("() => window.__mm.mapBoxes()")
        future_on = page.evaluate("() => window.__mm.future().solidsOn")   # the Bachem halls come up with it
        inside_on = inside_station(page, c)
        page.evaluate("() => window.__mm.setFuture(false)")
        back = page.evaluate("() => window.__mm.cablecar()")
        inside_back = inside_station(page, c)
        b.close()
    solids = 2 + len(c["towers"])                                            # two stations and the masts
    assert before["visible"] is False and before["solidsOn"] == 0 and inside_before is False, before
    assert before["phase"] == "waiting" and before["boardable"] is False, before
    assert on["visible"] is True and on["solidsOn"] == on["solids"] == solids, on
    assert on["stations"] == 2 and on["towers"] == len(c["towers"]) and on["cabins"] == c["cabins"], on
    assert on["board"] == BOARD_EN, on
    assert inside_on is True, "the stations are solid while the future is on"
    assert boxes_on == boxes_before + future_on and future_on > solids, (boxes_before, boxes_on, future_on)   # on the minimap only during the tour
    assert back["visible"] is False and back["solidsOn"] == 0 and inside_back is False, back
    for s, g in zip([c["valley"], c["top"]], ground):                       # the cabin floor stands on the real ground
        assert abs(g - s["g"]) < 1, (s, g)
    assert errors == []


def test_the_board_speaks_german(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, locale="de-CH")
        start_cruise(page)
        page.evaluate("() => window.__mm.setFuture(true)")
        de = page.evaluate("() => window.__mm.cablecar().board")
        page.evaluate("() => window.ggSetLang('en')")
        en = page.evaluate("() => window.__mm.cablecar().board")
        b.close()
    assert de == BOARD_DE, de
    assert en == BOARD_EN, en                                               # a language switch redraws the board
    assert errors == []
