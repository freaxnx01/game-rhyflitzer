"""#581: the „Seilbahn Sisslerfeld" -- the cable car over the Rhine in the future mode of #582 (Hochrhein).
Slow (Playwright): run in the foreground."""
import math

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
        cross_on = page.evaluate("() => window.__mm.futureCrossings().solidsOn")   # #1686: the Rhine crossings' parapets are bridge solids, off the minimap
        cleared = page.evaluate("() => window.__mm.futureCrossings().cleared")   # #1754: a building in a crossing's lane is gone in the future, off the minimap too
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
    assert boxes_on == boxes_before + future_on - cross_on - cleared and future_on > solids and cleared > 0, (boxes_before, boxes_on, future_on, cross_on, cleared)   # on the minimap only during the tour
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


TOUR = "async () => (await import('./future.js')).TOUR_DEFS.hochrhein"
HINT_EN = "Get out with Z, walk to the cabin and press E to ride across the Rhine."
END_EN = "The cable car over the Rhine was studied in 2023 and dropped in 2026. Here it runs anyway."
CABIN_HINT_EN = "Click once, then move the mouse to look around. Esc pauses."   # #2302
CABIN_HINT_DE = "Klick einmal, dann schau mit der Maus umher. Esc pausiert."   # #2302


# #581: the HUD as the player sees it -- the key bar's text, which panels take space on screen, the tour's hint line
HUD = """() => { const shown = (s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; };
    return { keybar: document.querySelector('#keybar').textContent, speedo: shown('#speedo'), gear: shown('#gearplate'),
             trip: shown('#tripplate'), hint: document.querySelector('#tuthint').textContent,
             hintKbd: [...document.querySelectorAll('#tuthint kbd')].map(e => e.textContent),
             ride: document.body.classList.contains('cableride') }; }"""   # #2311: hintKbd
FRAME = "() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"   # the HUD is written by the frame loop


def seat_view_clear(view, c):
    """From the seat, no ray all round meets a cable-car face closer than 3 m unless it is the player's own cabin --
    glass is ignored (the view stays free) and opaque own parts may frame at most a quarter of the side rays -- and no
    scenery cabin comes closer than a cabin length."""
    near = [r for r in view["rays"] if r["dist"] is not None and r["dist"] < 3 and not r["own"]]
    side = [r for r in view["rays"] if r["pitch"] in (0, 0.25)]
    opaque_own = [r for r in side if r["own"] and not r["glass"]]
    ok = not near and len(opaque_own) <= len(side) * 0.25
    return ok and (view["scenicMin"] is None or view["scenicMin"] > c["cabin"]["d"]), near


def start_tour(page):
    page.wait_for_function(MODES_OPEN, timeout=T)
    page.click("#futurebtn")
    page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)


def arrive(page, station, k):
    page.evaluate("([x, z]) => window.__mm.place(x, z, 0)", [station["x"], station["z"]])
    page.wait_for_function("(k) => window.__mm.tour().station === k", arg=k, timeout=T)


ARRIVED = "() => window.__mm.tour().rideDone"   # #2112: the arrival turns the ride idle in the same frame, the tour's rideDone says it came


def walk_to(page, x, z):
    page.evaluate("([x, z]) => window.__mm.place(x, z, -Math.PI / 2)", [x, z])


def board(page, c):
    """#2112: through the first three stations by car (the cable car is the third), out of the car, up to the waiting cabin and E."""
    tour = page.evaluate(TOUR)
    for k, st in enumerate(tour["stations"][:3]):
        arrive(page, st, k + 1)
    page.keyboard.press("KeyZ")
    page.wait_for_function("() => window.__mm.foot().on", timeout=T)
    walk_to(page, c["valley"]["x"], c["valley"]["z"] + 3)
    page.keyboard.press("e")
    page.wait_for_function("() => window.__mm.cablecar().phase === 'riding'", timeout=T)


def test_the_ride_over_the_rhine_continues_the_tour(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        tour = page.evaluate(TOUR)
        start_tour(page)
        of = page.evaluate("() => ({ of: window.__mm.tour().of, pips: document.querySelector('#pips').children.length })")
        arrive(page, tour["stations"][0], 1)
        arrive(page, tour["stations"][1], 2)
        arrive(page, tour["stations"][2], 3)                     # #2112: the cable car is the third station
        at3 = page.evaluate("""() => ({ tour: window.__mm.tour(), hint: document.querySelector('#tuthint').textContent,
            kbd: [...document.querySelectorAll('#tuthint kbd')].map(e => e.textContent),
            result: !document.querySelector('#result').hidden, cable: window.__mm.cablecar() })""")
        page.keyboard.press("KeyZ")
        page.wait_for_function("() => window.__mm.foot().on", timeout=T)
        walk_to(page, c["valley"]["x"], c["valley"]["z"] + 20)
        page.keyboard.press("e")
        far = page.evaluate("() => window.__mm.cablecar()")
        walk_to(page, c["valley"]["x"], c["valley"]["z"] + 3)
        page.wait_for_function("() => document.querySelector('#prompt').textContent !== ''", timeout=T)   # written on the next frame
        near = page.evaluate("() => ({ ...window.__mm.cablecar(), prompt: document.querySelector('#prompt').textContent })")
        page.keyboard.press("e")
        page.wait_for_function("() => window.__mm.cablecar().phase === 'riding'", timeout=T)
        t1 = page.evaluate("() => window.__mm.cablecar().t")
        page.keyboard.press("e")                                            # a second E changes nothing
        again = page.evaluate("() => window.__mm.cablecar()")
        page.evaluate(FRAME)
        riding_hud = page.evaluate(HUD)
        page.evaluate("() => window.__mm.cableRideSim(20)")
        views = [page.evaluate("() => window.__mm.cableView()")]
        page.evaluate("() => window.__mm.footLook(1000, 0)")                # looking back down the line, at the doors
        mid = page.evaluate("() => window.__mm.cableRideSim(20)")
        views.append(page.evaluate("() => window.__mm.cableView()"))
        views.append(page.evaluate("() => (window.__mm.cableRideSim(25), window.__mm.cableView())"))
        end = page.evaluate("() => window.__mm.cableRideSim(120)")
        after = page.evaluate("""() => ({ tour: window.__mm.tour(), hint: document.querySelector('#tuthint').textContent, result: !document.querySelector('#result').hidden,
            car: window.__mm.foot().car, ride: window.__mm.cablecar().phase })""")
        walk_to(page, c["valley"]["x"], c["valley"]["z"] + 3)               # no second boarding after the ride (the walker is teleported back to the valley for the check)
        page.evaluate(FRAME)
        page.keyboard.press("e")
        second = page.evaluate("() => ({ cable: window.__mm.cablecar(), prompt: document.querySelector('#prompt').textContent })")
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        page.click("#pausetour")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=T)
        menu = page.evaluate("() => ({ cable: window.__mm.cablecar(), foot: window.__mm.foot().on })")
        page.evaluate(FRAME)
        menu_hud = page.evaluate(HUD)
        b.close()
    assert of == {"of": 4, "pips": 4}, of
    assert at3["tour"]["station"] == 3 and at3["tour"]["done"] is False and at3["result"] is False, at3   # the checkpoint does not end the tour
    assert at3["hint"] == HINT_EN, at3
    assert at3["kbd"] == ["Z", "E"], at3                                     # #2311: the get-out and board keys draw as caps
    assert at3["cable"]["phase"] == "waiting", at3
    assert far["phase"] == "waiting" and far["boardable"] is False, far    # E 20 m from the cabin boards nothing
    assert near["boardable"] is True and near["prompt"] == "E · Ride the cable car", near
    assert again["phase"] == "riding" and again["t"] >= t1, (t1, again)
    assert "walk" not in riding_hud["keybar"] and "get in" not in riding_hud["keybar"] and "jump" not in riding_hud["keybar"], riding_hud   # no on-foot keys in a cabin
    assert "Esc" in riding_hud["keybar"] and "pause" in riding_hud["keybar"] and "look around with the mouse" in riding_hud["keybar"], riding_hud
    assert riding_hud["speedo"] is False and riding_hud["gear"] is False and riding_hud["trip"] is False, riding_hud
    assert riding_hud["hint"] == CABIN_HINT_EN, riding_hud                   # #2302: how to look around, shown from boarding
    assert riding_hud["hintKbd"] == [], riding_hud                           # #2311: the cabin hint names Esc as plain text, unaffected
    for v in views:
        ok, near = seat_view_clear(v, c)
        assert ok, (near, v["scenicMin"], v["eye"], v["own"])
    assert mid["phase"] == "riding" and mid["foot"]["y"] > 40 and mid["foot"]["z"] < c["valley"]["z"] - 200, mid   # high over the Rhine
    assert end["phase"] == "waiting" and end["foot"]["on"] is True and abs(end["foot"]["z"] - c["top"]["z"]) < 3, end   # on foot at the top station, the cabin back in the valley
    assert after["tour"]["rideDone"] is True and after["tour"]["done"] is False and after["tour"]["station"] == 3 and after["result"] is False, after   # the arrival does not end the tour
    assert "Murger Weg" in after["hint"] and after["tour"]["target"]["label"] == "Your car", after
    assert abs(after["tour"]["target"]["x"] - after["car"]["x"]) < 1 and abs(after["tour"]["target"]["z"] - after["car"]["z"]) < 1, after   # the arrow points at the car
    assert second["cable"]["phase"] == "waiting", (after, second)             # E at the cabin boards nothing a second time (rideDone)
    assert "Ride the cable car" not in second["prompt"], second
    assert menu["cable"]["visible"] is False and menu["cable"]["phase"] == "waiting" and menu["foot"] is False, menu
    assert menu_hud["ride"] is False and "look around with the mouse" not in menu_hud["keybar"], menu_hud
    assert errors == []


def test_the_cabin_has_a_floor_walls_and_windows_from_inside(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        start_tour(page)
        board(page, c)
        page.evaluate("() => window.__mm.cableRideSim(5)")
        view = page.evaluate("() => window.__mm.cableView()")
        b.close()
    down = [r for r in view["rays"] if r["pitch"] == -1.2]
    level = [r for r in view["rays"] if r["pitch"] == 0]
    raised = [r for r in view["rays"] if r["pitch"] == 0.25]
    assert len(down) == 8 and len(level) == 16 and len(raised) == 16, (len(down), len(level), len(raised))
    for r in down:                                                       # the floor: every down ray hits the own cabin close
        assert r["own"] and r["dist"] is not None and r["dist"] < 2.2, r
    for r in level:                                                      # walls/windows: every level ray hits the own cabin close
        assert r["own"] and r["dist"] is not None and r["dist"] < 2.2, r
    open_or_glass = [r for r in raised if not r["own"] or r["glass"] or r["dist"] is None or r["dist"] > 2.2]
    assert len(open_or_glass) >= 10, (len(open_or_glass), raised)         # not an opaque wall: the view over the Rhine stays free
    assert errors == []


def test_the_rhine_shows_through_clear_glass_in_every_look_direction(server):   # #1957, #2110
    """Over the river, the water is drawn before the cabin's panes whatever the look direction: before the fix the
    panes wrote depth and the 6 km river mesh sorted after them whenever its centre was behind the camera."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        mouse = page.evaluate("async () => (await import('./foot.js')).WALKER.mouse")
        start_tour(page)
        board(page, c)
        page.evaluate("() => window.__mm.cableRideSim(45)")
        frames = []
        for k in range(16):                                              # north, then clockwise round
            th = -math.pi / 2 + k * math.pi / 8
            f = page.evaluate("() => window.__mm.foot()")
            page.evaluate("([dx, dy]) => window.__mm.footLook(dx, dy)", [(th - f["th"]) / mouse, (f["pitch"] + 0.25) / mouse])
            order = page.evaluate("() => window.__mm.cableDrawOrder()")
            frames.append({**order, "k": k, "z": page.evaluate("() => window.__mm.foot().z")})
        b.close()
    for f in frames:
        assert -610 < f["z"] < -435, f                                   # still over the river
        assert f["water"] >= 0, f                                        # the river is drawn in every frame
        assert all(f["water"] < i for i in f["panes"]), f                # and always before the glass
    assert sum(1 for f in frames if f["panes"]) >= 12, frames            # the panes are in view for most yaws
    pane = frames[0]["pane"]                                             # #2110: clear, no depth, drawn last
    assert pane == {"colour": 0xdcebf2, "opacity": 0.12, "depthWrite": False, "front": True, "order": [3]}, pane
    assert errors == []


def test_end_tour_mid_ride_restores_today(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future", locale="de-CH")
        c = page.evaluate(CABLECAR)
        start_tour(page)
        board(page, c)
        riding = page.evaluate("() => window.__mm.cableRideSim(20)")
        page.evaluate(FRAME)
        riding_hud = page.evaluate(HUD)
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        page.click("#pausetour")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=T)
        after = page.evaluate("() => ({ cable: window.__mm.cablecar(), foot: window.__mm.foot().on, future: window.__mm.future().on })")
        page.click("#cruisebtn")
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        drive = page.evaluate("() => ({ ...window.__mm.driveSim(3, ['KeyW']), foot: window.__mm.foot().on, cable: window.__mm.cablecar() })")
        page.evaluate(FRAME)
        drive_hud = page.evaluate(HUD)
        credits = page.evaluate("() => document.querySelector('[data-i18n=\"creditFutureMore\"]').textContent + ' ' + document.querySelector('[data-i18n=\"creditFuture\"]').textContent")
        b.close()
    assert riding["phase"] == "riding" and riding["foot"]["on"] is True, riding
    assert "gehen" not in riding_hud["keybar"] and "einsteigen" not in riding_hud["keybar"], riding_hud
    assert "Pause" in riding_hud["keybar"] and "mit der Maus umschauen" in riding_hud["keybar"], riding_hud
    assert riding_hud["speedo"] is False and riding_hud["gear"] is False and riding_hud["trip"] is False and riding_hud["hint"] == CABIN_HINT_DE, riding_hud   # #2302
    assert after["cable"]["visible"] is False and after["cable"]["solidsOn"] == 0 and after["cable"]["phase"] == "waiting", after
    assert after["foot"] is False and after["future"] is False, after       # not left standing in a cabin
    assert "Gesamtheitliche Betrachtung eines ÖV-Systems in Hochlage Sisslerfeld" in credits and "Keine Seilbahn über den Rhein" in credits, credits   # About: both sources
    assert drive["foot"] is False and drive["speed"] > 3 and drive["cable"]["visible"] is False, drive   # normal car control
    assert drive_hud["ride"] is False and drive_hud["speedo"] is True and drive_hud["gear"] is True and drive_hud["trip"] is True, drive_hud   # the car's panels are back
    assert "fahren" in drive_hud["keybar"] and "umschauen" not in drive_hud["keybar"], drive_hud
    assert errors == []


def test_boarding_resets_the_eye(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        start_tour(page)
        tour = page.evaluate(TOUR)
        for k, st in enumerate(tour["stations"][:3]):
            arrive(page, st, k + 1)
        page.keyboard.press("KeyZ")
        page.wait_for_function("() => window.__mm.foot().on", timeout=T)
        walk_to(page, c["valley"]["x"], c["valley"]["z"] + 3)
        page.wait_for_function("() => window.__mm.foot().eye !== null", timeout=T)   # the on-foot camera has eased an eye
        eased = page.evaluate("() => window.__mm.foot().eye")
        page.evaluate("() => window.__mm.stepped(true)")                              # no frame between E and the read
        page.keyboard.press("e")
        after = page.evaluate("() => ({ eye: window.__mm.foot().eye, phase: window.__mm.cablecar().phase })")
        page.evaluate("() => window.__mm.stepped(false)")
        b.close()
    assert eased and "off" in eased, eased                        # the hook exposes the eased eye while on foot
    assert after["phase"] == "riding", after
    assert after["eye"] is None, after                           # boarding teleports -- the eased eye starts over
    assert errors == []


def test_j_does_nothing_while_riding_and_works_after_arrival(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        start_tour(page)
        board(page, c)
        page.evaluate("() => window.__mm.cableRideSim(20)")
        page.keyboard.press("j")
        page.evaluate(FRAME)
        riding = page.evaluate("() => ({ jump: !document.querySelector('#jump').hidden, cable: window.__mm.cablecar(), foot: window.__mm.foot().on })")
        page.evaluate("() => window.__mm.cableRideSim(120)")
        arrived = page.evaluate(ARRIVED)
        page.keyboard.press("j")
        jump_after = page.evaluate("() => !document.querySelector('#jump').hidden")
        b.close()
    assert riding["jump"] is False, riding                          # no jump dialog mid-air
    assert riding["cable"]["phase"] == "riding" and riding["foot"] is True, riding
    assert arrived is True, arrived
    assert jump_after is True                                        # at the far station J is a way out again
    assert errors == []


def test_no_pontoon_prompt_while_riding_the_cable_car(server):
    """#1683: the line crosses the Rhine, so the cabin passes within reach of both banks mid-ride -- where the
    HUD would otherwise show "U - Pontonbruecke bauen" in mid-air. Gated on CABLE.ride.phase === 'riding' only,
    so the prompt and U work again once arrived."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        start_tour(page)
        board(page, c)
        at_south_bank = page.evaluate("() => window.__mm.cableRideSim(40)")
        south_pontoon = page.evaluate("() => window.__mm.pontoon()")
        at_north_bank = page.evaluate("() => window.__mm.cableRideSim(35)")
        north_pontoon = page.evaluate("() => window.__mm.pontoon()")
        page.evaluate("() => window.__mm.stepped(true)")
        page.evaluate("() => window.__mm.tick(0.1)")
        prompt_mid_ride = page.text_content("#prompt")
        page.keyboard.press("u")
        after_u = page.evaluate("() => window.__mm.pontoon()")
        page.evaluate("() => window.__mm.stepped(false)")
        page.evaluate("() => window.__mm.cableRideSim(120)")
        arrived = page.evaluate(ARRIVED)
        b.close()
    assert at_south_bank["phase"] == "riding" and -450 < at_south_bank["foot"]["z"] < -390, at_south_bank
    assert at_north_bank["phase"] == "riding" and -650 < at_north_bank["foot"]["z"] < -600, at_north_bank
    assert south_pontoon["prompt"] is None, south_pontoon       # within reach of the south bank, still mid-air
    assert north_pontoon["prompt"] is None, north_pontoon        # within reach of the north bank, still mid-air
    assert prompt_mid_ride == "", prompt_mid_ride                 # the HUD line itself stays blank
    assert after_u["on"] is False, after_u                        # U laid no deck
    assert arrived is True, arrived
    assert errors == []


SHOWN = "(ids) => Object.fromEntries(ids.map(i => [i, (document.getElementById(i)?.getClientRects().length ?? 0) > 0]))"
TOUCH_IDS = ["tStick", "tG", "tE", "tMenu", "pausebtn"]


def test_phone_shows_only_the_ride_set_aboard(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}, has_touch=True, locale="en-US").new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html?mode=future")
        page.wait_for_function(READY, timeout=T)
        c = page.evaluate(CABLECAR)
        start_tour(page)
        board(page, c)
        page.evaluate(FRAME)
        ride = page.evaluate(SHOWN, TOUCH_IDS)
        ctx = page.evaluate("() => window.__mm.touch().ctx")
        page.evaluate("() => window.ggSetLang('de')")
        page.evaluate(FRAME)
        ride_de = page.evaluate(SHOWN, TOUCH_IDS)
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        page.click("#pausetour")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=T)
        page.click("#cruisebtn")
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        page.evaluate(FRAME)
        car = page.evaluate(SHOWN, TOUCH_IDS)
        car_ctx = page.evaluate("() => window.__mm.touch().ctx")
        b.close()
    assert ctx == "cable", ctx
    for r in (ride, ride_de):
        assert not r["tStick"] and not r["tG"] and not r["tE"] and not r["tMenu"], r
        assert r["pausebtn"], r                                      # pause stays, look is the finger drag
    assert car_ctx == "car" and car["tStick"] and car["tG"] and car["tMenu"], car   # the controls come back
    assert errors == []


def test_the_frame_loop_carries_the_cabin_to_the_top_station(server):
    """No cableRideSim: the real frame() body (via the stepped tick) moves the cabin from boarding to arrival."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        start_tour(page)
        board(page, c)
        page.evaluate("() => window.__mm.stepped(true)")
        run = page.evaluate("""() => { const seen = [];
            for (let i = 0; i < 3000 && !window.__mm.tour().rideDone; i++) {
              window.__mm.tick(0.1); if (i % 100 === 0) seen.push({ t: window.__mm.cablecar().t, y: window.__mm.foot().y }); }
            return { seen, tour: window.__mm.tour(), cable: window.__mm.cablecar(), foot: window.__mm.foot() }; }""")
        page.evaluate("() => window.__mm.stepped(false)")
        b.close()
    ts = [s["t"] for s in run["seen"]]
    assert len(ts) > 2 and ts == sorted(ts) and ts[-1] > ts[0], ts   # the cabin only ever moves up the line
    assert max(s["y"] for s in run["seen"]) > 40, run["seen"]        # high over the Rhine on the way
    assert run["tour"]["rideDone"] is True and run["cable"]["phase"] == "waiting", run["cable"]
    assert run["foot"]["on"] is True and abs(run["foot"]["z"] - c["top"]["z"]) < 3, run["foot"]
    assert errors == []


def test_the_ropes_end_on_a_wheel_in_the_top_station(server):          # #1684
    with sync_playwright() as p:
        b, page, errors = boot(p, server, terrain=True)
        c = page.evaluate(CABLECAR)
        start_cruise(page)
        page.evaluate("() => window.__mm.setFuture(true)")
        s = page.evaluate("() => window.__mm.cablecar().sheave")
        b.close()
    assert s is not None, "no wheel in the top station"
    assert abs(s["x"] - c["top"]["x"]) < 0.01 and abs(s["z"] - c["top"]["z"]) < 0.01, s   # on the line, at the top support
    assert abs(s["y"] - c["top"]["y"]) < 0.01, s                                         # at the rope's height
    assert errors == []


def test_the_ropes_start_on_a_wheel_in_the_valley_station(server):      # #1730
    with sync_playwright() as p:
        b, page, errors = boot(p, server, terrain=True)
        c = page.evaluate(CABLECAR)
        start_cruise(page)
        page.evaluate("() => window.__mm.setFuture(true)")
        s = page.evaluate("() => window.__mm.cablecar().valleySheave")
        b.close()
    assert s is not None, "no wheel in the valley station"
    assert abs(s["x"] - c["valley"]["x"]) < 0.01 and abs(s["z"] - c["valley"]["z"]) < 0.01, s
    assert abs(s["y"] - c["valley"]["y"]) < 0.01, s
    assert errors == []
