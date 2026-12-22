"""#582: the future mode „Sisslerfeld morgen" on Hochrhein (the OSM world; terrain blocked).
Slow (Playwright): run in the foreground."""
import math

from playwright.sync_api import sync_playwright

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.future && document.querySelector('#worldstatus')?.textContent"
MODES_OPEN = "() => !document.querySelector('#futurebtn').disabled"
T = 240000
BACHEM = "async () => (await import('./future.js')).BACHEM"
ARROW = "async () => (await import('./tourarrow.js')).TOUR_ARROW"   # #2179: the arrow's look-ahead along the road route


def boot(p, server, query="", locale="en-US"):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 1280, "height": 720}, locale=locale).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=T)
    return b, page, errors


def start_cruise(page):
    """The car only drives during a run, so the collision checks need one."""
    page.wait_for_function(MODES_OPEN, timeout=T)
    page.click("#cruisebtn", timeout=T)   # the menu renders the attract tour behind it (#2071), so a click waits as long as every other step
    page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)


def drive_north(page, x, z, secs=8):
    """Place the car south of the Bachem halls facing north and hold the gas; returns where it ended up.
    __mm.driveSim steps the car itself: a headless renderer draws under 1 fps, so wall-clock driving goes nowhere."""
    return page.evaluate(
        """([x, z, th, secs]) => { window.__mm.place(x, z, th); window.__mm.driveSim(secs, ['KeyW']);
            return { ...window.__mm.car(), inside: window.__mm.future().inside }; }""",
        [x, z, -math.pi / 2, secs])


def test_the_future_switch_hides_the_site_signs_and_puts_the_bachem_halls_up(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        bachem = page.evaluate(BACHEM)
        before = page.evaluate("() => window.__mm.future()")
        boxes_before = page.evaluate("() => window.__mm.mapBoxes()")
        signs_before = page.evaluate("() => window.__mm.roadSigns().filter(s => s.present).map(s => s.shown)")
        start_cruise(page)
        page.evaluate("() => window.__mm.setFuture(true)")
        after = page.evaluate("() => window.__mm.future()")
        cable = page.evaluate("() => window.__mm.cablecar().solids")   # #581: the cable car's stations and masts are future-only solids too
        cross = page.evaluate("() => window.__mm.futureCrossings().solids")   # #1686: so are the two Rhine crossings' parapets
        cleared = page.evaluate("() => window.__mm.futureCrossings().cleared")   # #1754: a building in a crossing's lane is gone in the future, off the minimap too
        boxes_on = page.evaluate("() => window.__mm.mapBoxes()")
        signs_after = page.evaluate("() => window.__mm.roadSigns().filter(s => s.present).map(s => s.shown)")
        inside_hall = page.evaluate("([x, z]) => { window.__mm.place(x, z, 0); return window.__mm.future().inside; }",
                                    [bachem["halls"][0]["x"], bachem["halls"][0]["z"]])
        blocked = drive_north(page, 720.0, 612.0)
        page.evaluate("() => window.__mm.setFuture(false)")
        back = page.evaluate("() => window.__mm.future()")
        boxes_back = page.evaluate("() => window.__mm.mapBoxes()")
        signs_back = page.evaluate("() => window.__mm.roadSigns().filter(s => s.present).map(s => s.shown)")
        through = drive_north(page, 720.0, 612.0)
        b.close()
    assert before["on"] is False and before["visible"] is False and before["solidsOn"] == 0, before
    # the halls show on the minimap during the tour only; #1686: the crossings' parapets are bridge solids, which the minimap never paints
    assert boxes_on == boxes_before + len(bachem["halls"]) + cable - cleared and after["solidsOn"] > 0 and cleared > 0, (boxes_before, boxes_on, after, cleared)
    assert boxes_back == boxes_before, (boxes_before, boxes_back)
    assert before["available"] is True and before["halls"] == len(bachem["halls"]), before
    assert signs_before == [True] * 4, signs_before            # #42: the four Südspange site signs stand today
    assert after["on"] is True and after["visible"] is True, after
    assert after["solidsOn"] == after["solids"] == len(bachem["halls"]) + cable + cross and cable > 0 and cross > 0, (after, cable, cross)
    assert signs_after == [False] * 4, signs_after
    assert math.hypot(after["ribbon"][0] - 1230.0, after["ribbon"][1] - 573.5) < 2, after   # the opening scene at station 1
    assert math.hypot(after["board"][0] - bachem["board"]["x"], after["board"][1] - bachem["board"]["z"]) < 2, after
    assert inside_hall is True, "the halls are solid while the future is on"
    assert through["z"] < 592, through                         # today the field is open: the car drives on through
    assert blocked["z"] > 594 and blocked["inside"] is False, blocked   # the wall of the first hall stops it
    assert back == before, (back, before)
    assert signs_back == [True] * 4, signs_back
    assert errors == []


TOUR = "async () => (await import('./future.js')).TOUR_DEFS.hochrhein"


def start_tour(page):
    page.wait_for_function(MODES_OPEN, timeout=T)
    page.click("#futurebtn", timeout=T)
    page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
    # the first frame of the tour is what sets its target; a headless renderer draws under 1 fps, so reading
    # __mm.tour() straight after the click can still see the state from before the start
    page.wait_for_function("() => window.__mm.tour().target", timeout=T)


def arrive(page, station, k):
    """Put the car on a station; the tour ticks it off on the next frame and its toast names it."""
    page.evaluate("([x, z]) => window.__mm.place(x, z, 0)", [station["x"], station["z"]])
    page.wait_for_function("(k) => window.__mm.tour().station === k", arg=k, timeout=T)
    return {"hint": page.text_content("#tuthint"), "hintIn": page.evaluate("() => window.__mm.tour().hintIn"),
            "kbd": page.evaluate("() => [...document.querySelectorAll('#tuthint kbd')].map(e => e.textContent)")}   # #2311


def ride(page):
    """#581: out of the car at the cable-car station, E at the waiting cabin, and the ride stepped to its arrival (#2112: the tour goes on)."""
    page.keyboard.press("KeyZ")
    page.wait_for_function("() => window.__mm.foot().on", timeout=T)
    page.evaluate("async () => { const v = (await import('./cablecar.js')).CABLECAR.valley; window.__mm.place(v.x, v.z + 3, 0); }")
    page.keyboard.press("e")
    page.wait_for_function("() => window.__mm.cablecar().phase === 'riding'", timeout=T)
    page.evaluate("() => window.__mm.cableRideSim(200)")


def test_the_tour_leads_through_its_stations_and_ends_back_in_today(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        tour = page.evaluate(TOUR)
        arrow = page.evaluate(ARROW)
        start_tour(page)
        begin = page.evaluate("""() => ({ ...window.__mm.car(), future: window.__mm.future().on, tour: window.__mm.tour(),
            line: document.querySelector('#tl .mode').textContent, pips: document.querySelector('#pips').children.length,
            clock: getComputedStyle(document.querySelector('#tr')).display, dist: document.querySelector('#dist').textContent })""")
        hints = [arrive(page, tour["stations"][0], 1)]
        toast1 = page.evaluate("() => window.__mm.toast().text")
        hints.append(arrive(page, tour["stations"][1], 2))
        hints.append(arrive(page, tour["stations"][2], 3))                   # #2112: the cable car is the third station
        reached3 = page.evaluate("() => ({ ...window.__mm.tour(), result: !document.querySelector('#result').hidden })")   # reaching it ends nothing
        ride(page)                                                            # ... its arrival continues the tour, on foot on the German bank
        across = page.evaluate("""() => ({ tour: window.__mm.tour(), hint: document.querySelector('#tuthint').textContent, foot: window.__mm.foot(),
            kbd: [...document.querySelectorAll('#tuthint kbd')].map(e => e.textContent),
            cable: window.__mm.cablecar().phase, result: !document.querySelector('#result').hidden })""")
        page.evaluate("() => window.__mm.stepped(true)")
        page.evaluate("() => { for (let i = 0; i < 200; i++) window.__mm.tick(0.1); }")   # #2195: 20 s on foot, not yet boarded
        still_waiting = page.evaluate("() => document.querySelector('#tuthint').textContent")
        page.evaluate("() => window.__mm.stepped(false)")
        page.evaluate("([x, z]) => window.__mm.place(x + 3, z, 0)", [across["foot"]["car"]["x"], across["foot"]["car"]["z"]])
        page.keyboard.press("KeyZ")                                           # walk to the car and get in
        page.wait_for_function("() => !window.__mm.foot().on", timeout=T)
        # getting in happens in the key handler, the arrow swings over on the tour's next frame -- under 1 fps that is later
        page.wait_for_function("([x, z]) => { const g = window.__mm.tour().goal; return g && Math.hypot(g.x - x, g.z - z) < 1; }",
                               arg=[tour["stations"][3]["x"], tour["stations"][3]["z"]], timeout=T)
        in_car = page.evaluate("() => window.__mm.tour()")
        in_car_hint = page.evaluate("() => document.querySelector('#tuthint').textContent")
        hints.append(arrive(page, tour["stations"][3], 4))                   # #1752/#2112: the planned Rhine bridge Sisseln, the last stop
        toast4 = page.evaluate("() => window.__mm.toast().text")
        done = page.evaluate("() => window.__mm.tour()")
        page.evaluate("() => window.__mm.tourSetEndIn(0.01)")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden && !document.querySelector('#result').hidden", timeout=T)
        # #2256: the slot fades in over .15 s -- a fast browser reads the opacity below mid-transition otherwise
        page.wait_for_function("() => getComputedStyle(document.querySelector('#result').parentElement).opacity === '1'", timeout=T)
        result = page.evaluate("""() => { const btn = document.querySelector('#tourmenubtn').getBoundingClientRect();
            return { text: document.querySelector('#result').textContent,
                link: document.querySelector('#result a')?.href, focus: document.activeElement.id,
                future: window.__mm.future().on,
                slot: getComputedStyle(document.querySelector('#result').parentElement).opacity,
                hit: document.elementFromPoint(btn.x + btn.width / 2, btn.y + btn.height / 2)?.id }; }""")
        page.click("#tourmenubtn", timeout=T)
        page.wait_for_function("() => document.querySelector('#result').hidden", timeout=T)
        after = page.evaluate("() => ({ future: window.__mm.future(), overlay: !document.querySelector('#overlay').hidden })")
        keys = page.evaluate("() => Object.keys(localStorage)")
        values = page.evaluate("() => Object.entries(localStorage).filter(([k]) => k !== 'mm.newSeen').map(([, v]) => v)")   # #2051: mm.newSeen retires the future button's NEW chip, it is no future state
        b.close()
    assert begin["future"] is True, begin
    assert math.hypot(begin["x"] - tour["start"]["x"], begin["z"] - tour["start"]["z"]) < 3, begin
    assert begin["tour"]["station"] == 0 and begin["tour"]["of"] == 4, begin
    assert math.hypot(begin["tour"]["goal"]["x"] - tour["stations"][0]["x"], begin["tour"]["goal"]["z"] - tour["stations"][0]["z"]) < 1, begin   # the marker stands on station 1
    # #2179: the arrow aims a look-ahead along the road route, not straight at the station across the fields ...
    aim = math.hypot(begin["tour"]["target"]["x"] - begin["x"], begin["tour"]["target"]["z"] - begin["z"])
    assert begin["tour"]["target"]["label"] == "Station 1/4" and arrow["lookM"] - 8 < aim < arrow["lookM"] + 3, (aim, begin)
    beeline = math.hypot(tour["start"]["x"] - tour["stations"][0]["x"], tour["start"]["z"] - tour["stations"][0]["z"])
    assert int(begin["dist"].split()[0]) > beeline + 50, (beeline, begin)   # ... and the HUD counts the road to drive, which is longer
    assert begin["line"] == "Sisslerfeld tomorrow · Hochrhein" and begin["pips"] == 4 and begin["clock"] == "none", begin
    assert "Südspange" in hints[0]["hint"], hints                            # tourHintSuedspange
    assert 8.5 < hints[0]["hintIn"] <= 10, hints                             # #2109: short text, close to the old 10 s
    assert "Bachem" in hints[1]["hint"] and "2030" in hints[1]["hint"] and "illustration" in hints[1]["hint"], hints   # tourHintBachem (spec, My calls)
    assert "ride across the Rhine" in hints[2]["hint"], hints                            # tourHintSeilbahn: get out and take the cable car
    assert hints[2]["kbd"] == ["Z", "E"], hints                          # #2311: the get-out and board keys draw as caps
    assert "road bridge over the Rhine" in hints[3]["hint"] and "Bad Säckingen" in hints[3]["hint"] and "approximate" in hints[3]["hint"], hints   # tourHintSisseln (#1752)
    assert 17 < hints[3]["hintIn"] <= 18.5, hints                            # #2109: the long Sisseln text gets reading time
    assert toast1 == "Station 1/4", toast1
    assert reached3["station"] == 3 and reached3["done"] is False and reached3["result"] is False and reached3["rideDone"] is False, reached3
    assert across["tour"]["station"] == 3 and across["tour"]["done"] is False and across["tour"]["rideDone"] is True and across["result"] is False, across
    assert across["foot"]["on"] is True and across["cable"] == "waiting", across   # on foot at the top station, the cabin back in the valley
    assert "Murger Weg" in across["hint"] and "Z" in across["hint"], across   # #2195: tourToCar names the car and the key to get in
    assert across["kbd"] == ["Z"], across                                # #2311: the get-in key draws as a cap
    assert "Murger Weg" in still_waiting and "Z" in still_waiting, still_waiting   # #2195: unchanged after 20 s on foot -- no timer, no fallback to "Follow the yellow arrow..."
    assert across["tour"]["target"]["label"] == "Your car" and abs(across["tour"]["target"]["x"] - 1046.0) < 1 and abs(across["tour"]["target"]["z"] + 696.0) < 1, across
    assert abs(across["foot"]["car"]["x"] - 1046.0) < 1 and abs(across["foot"]["car"]["z"] + 696.0) < 1, across   # the car stands on the Murger Weg
    assert in_car["target"]["label"] == "Station 4/4", in_car                # in the car again, the arrow leads to the last stop
    assert in_car["hintIn"] > 5 and "Murger Weg" in in_car_hint and "drive east" in in_car_hint, (in_car, in_car_hint)   # #2195: tourHintDrueben now, for its normal reading time
    assert done["station"] == 4 and done["done"] is True and done["target"] is None, done
    assert toast4 == "Station 4/4", toast4
    assert "Sisslerfeld tomorrow: tour complete!" in result["text"], result
    assert "The buildings in this tour are imagined, not official plans." in result["text"], result
    assert "plattform-sisslerfeld.com" in result["text"] and result["link"] == "https://www.plattform-sisslerfeld.com/", result
    assert "Back to main menu" in result["text"] and result["focus"] == "tourmenubtn", result
    assert result["slot"] == "1" and result["hit"] == "tourmenubtn", result   # #2256: the attract layout left the closing screen invisible and its button under the logo
    assert after["overlay"] is True and after["future"]["on"] is False and after["future"]["visible"] is False, after
    assert after["future"]["signsVisible"] == 4 and after["future"]["solidsOn"] == 0, after
    assert not any("future" in k.lower() for k in keys), keys                # the future state is never stored
    assert not any("future" in str(v).lower() for v in values), values       # neither as a key nor as a value (mm.lastMode)
    assert errors == []


def test_no_pontoon_prompt_at_the_rhine_bank_during_the_future_tour(server):
    """#2194: the Sisseln bridge of the tour is already there, so U must not offer to build a pontoon at its bank --
    unlike #1683 (the cable car), this is gated on the tour itself (R.mode === 'future' && R.state === 'armed'),
    not on where the car stands."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        start_tour(page)
        page.evaluate("() => window.__mm.place(1352, -420, 0)")   # the Sisseln end of the planned Rhine bridge
        at_bank = page.evaluate("() => window.__mm.pontoon()")
        b.close()
    assert at_bank["prompt"] is None, at_bank
    assert errors == []


def test_a_station_hint_goes_after_its_time_and_the_drive_to_line_follows(server):
    # #1751: the station text shows on arrival, not all the way to the next station
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        tour = page.evaluate(TOUR)
        start_tour(page)
        hint = arrive(page, tour["stations"][0], 1)
        page.evaluate("() => window.__mm.tourSetHintIn(0.01)")
        page.wait_for_function("() => document.getElementById('tuthint').textContent.includes('station 2 of 4')", timeout=T)
        after = page.text_content("#tuthint")
        b.close()
    assert not errors, errors
    assert "Südspange" in hint["hint"], hint
    assert after == "Follow the yellow arrow to station 2 of 4", after


def test_during_the_tour_ctrl_y_stays_today_and_end_tour_restores_the_present(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future", locale="de-CH")
        start_tour(page)
        page.keyboard.press("Control+y")
        during = page.evaluate("() => ({ ...window.__mm.future(), toast: window.__mm.toast().text })")
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        shown = page.evaluate("() => Object.fromEntries(['pauserestart', 'pausemenu', 'pausetutorial', 'pausetour'].map(i => [i, !document.getElementById(i).hidden]))")
        label = page.text_content("#pausetour")
        page.click("#pausetour", timeout=T)
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=T)
        after = page.evaluate("() => ({ ...window.__mm.future(), abandon: !document.querySelector('#abandon').hidden })")
        page.click("#cruisebtn", timeout=T)
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        page.keyboard.press("Control+y")
        cruise = page.evaluate("() => window.__mm.future()")
        b.close()
    assert during["on"] is True and during["era"] is False, during           # future and 1952 are never on together
    assert "1952" in during["toast"] or "Tour" in during["toast"], during
    assert shown == {"pauserestart": False, "pausemenu": False, "pausetutorial": False, "pausetour": True}, shown
    assert label == "Tour beenden", label
    assert after["on"] is False and after["visible"] is False and after["solidsOn"] == 0 and after["signsVisible"] == 4, after
    assert after["abandon"] is False, after                                  # no clock, so no abandon question
    assert cruise["on"] is False and cruise["era"] is True, cruise           # outside the tour Ctrl+Y works as before
    assert errors == []


def test_driving_through_the_opening_ribbon_tears_it_until_the_next_tour(server):
    """#1958: the red ribbon at station 1 tears when the car drives through and is whole on a new tour."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        start_tour(page)
        whole = page.evaluate("() => window.__mm.future()")
        placed = page.evaluate("""() => { const f = window.__mm.future(), [ux, uz] = f.ribbonAxis, [x, z] = f.ribbon;
            window.__mm.place(x - ux * 12, z - uz * 12, Math.atan2(uz, ux)); return window.__mm.future().ribbonTorn; }""")
        page.evaluate("() => window.__mm.driveSim(4, ['KeyW'])")
        torn = page.evaluate("() => window.__mm.future().ribbonTorn")
        page.evaluate("() => window.__mm.tourRestart()")
        again = page.evaluate("() => window.__mm.future().ribbonTorn")
        b.close()
    assert whole["ribbonTorn"] is False and whole["ribbonAxis"] is not None, whole
    assert placed is False, "a placement does not tear it"
    assert torn is True, "driving through tears it"
    assert again is False, "a new tour shows it whole"
    assert errors == []
