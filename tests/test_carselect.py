"""#7: the car selection screen -- Choose car opens it, the live car turns on the stage, stat bars and texts come from the
vehicle table, paint swatches recolour the body, the choice is remembered, a further table entry appears by itself. The start car is
the Hatchback (#236, glTF, loaded on demand, paintable); the DeLorean look-alike (#126, brushed steel, paint fixed) and the Little
Classic (#463, Mini look-alike, fixed paint, armchair option) follow. The compact only stands in while a glTF car loads (#830).
Hand-traced layout (world + terrain blocked): no data files needed, deterministic and fast.
Slow (Playwright): run in the foreground."""
import json

import pytest
from playwright.sync_api import sync_playwright

MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && window.__mm.carsel && document.querySelector('#worldstatus')?.textContent"
T = 120000
SLOW = "(() => { const c = window.__mm.vehicles().compact; c.drive.top = 30; c.mass = 2; return c; })()"


def open_page(p, server, phone=False, stored=None, query="", before=None):
    b = p.chromium.launch(args=ARGS)
    if phone:
        # has_touch without is_mobile (see test_pause.py): index.html has no <meta name="viewport">, so is_mobile would lay out at 980 px
        ctx = b.new_context(viewport={"width": 360, "height": 740}, has_touch=True, locale="de-CH")
    else:
        ctx = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US")
    if stored is not None:
        ctx.add_init_script(f"try {{ localStorage.setItem('mm.car', {json.dumps(stored)}); }} catch (e) {{}}")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
    if before:
        before(page)
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=240000)
    return b, page, errors


def carsel(page):
    return page.evaluate("() => window.__mm.carsel()")


def wait_frames(page, n=2):
    """Wait until the game loop has drawn n more frames (see test_vehicles.py: a headless renderer can draw under 1 fps)."""
    page.evaluate("() => { if (!window.__frames) { window.__frames = { n: 0 }; const tick = () => { window.__frames.n++; requestAnimationFrame(tick); }; requestAnimationFrame(tick); } window.__frames.n = 0; }")
    page.wait_for_function(f"() => window.__frames.n >= {n}", timeout=T)


SETTLED = """() => { const id = window.__mm.carsel().id, def = window.__mm.vehicles()[id];
  return !def.gltf || ['ready', 'failed'].includes(window.__mm.gltfVehicle(def.gltf.id).state); }"""


def wait_for_the_start_car(page):
    """#830: the start car is the glTF hatchback, with the compact standing in until assets/hatchback.glb arrives --
    wait for the chosen car's own file (any car the test stored), or the swap lands mid-test."""
    page.wait_for_function(SETTLED, timeout=T)


def open_carsel(page):
    page.click("#carbtn")
    page.wait_for_function("() => !document.querySelector('#carsel').hidden && window.__mm.carsel().open", timeout=T)


def pick_vehicle(page, vid, timeout=T):
    """Pick a vehicle from the All vehicles gallery (#1971: the blank garage tiles are gone).
    Opens the gallery unless it is already open, selects the 'all' chip, clicks the tile for `vid`,
    and waits until the gallery has closed with the selection screen still open.
    Callers wait for the id themselves: a vehicle whose model failed falls back to another one."""
    if page.evaluate("() => document.querySelector('#csgallery').hidden"):
        page.click("#csgallerybtn", timeout=timeout)
        page.wait_for_function("() => !document.querySelector('#csgallery').hidden", timeout=timeout)
    page.click('#csgallery button[data-type="all"]', timeout=timeout)
    page.wait_for_function("() => window.__mm.carGallery().type === 'all'", timeout=timeout)
    page.click(f'#csgallery button[data-id="{vid}"]', timeout=timeout)
    page.wait_for_function("() => window.__mm.carsel().open && document.querySelector('#csgallery').hidden", timeout=timeout)


def lit_counts(page):
    return page.evaluate("() => [...document.querySelectorAll('#csstats .cs-stat')].map(s => ({ lit: s.querySelectorAll('.cs-cells i.lit, .cs-cells i.tip').length, score: +s.querySelector('.cs-score').textContent }))")


def test_choose_car_opens_the_screen_with_the_hatchback(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, query="?mode=trial")   # #551: cruise is the default now; this test stays a trial's
        assert page.evaluate("() => [...document.querySelector('#overlay .bar .row').children].map(b => b.id)") == ["cruisebtn", "startbtn", "blitzbtn", "huntbtn", "viewbtn", "tutorialbtn", "timegroup", "deliverybtn", "carbtn", "mpbtn"]   # #107 Delivery; #1969 the Zeitreise group holds 1952 and the future tour
        assert page.evaluate("() => [...document.querySelector('#overlay .row.secondary').children].map(b => b.id).slice(0, 3)") == ["worldbtn", "ytbtn", "stylebtn2"]   # the YouTube link (fc446778) sits between World and Style
        open_carsel(page)
        wait_for_the_start_car(page)
        wait_frames(page)
        got = carsel(page)
        shown = page.evaluate("""() => ({
            overlayHidden: document.querySelector('#overlay').hidden,
            role: document.querySelector('#carsel').getAttribute('role'), modal: document.querySelector('#carsel').getAttribute('aria-modal'),
            title: document.querySelector('#carseltitle').textContent, mode: document.querySelector('#carselmode').textContent,
            count: document.querySelector('#cscount').textContent,
            name: document.querySelector('#csname').textContent, cls: document.querySelector('#csclass').textContent,
            desc: document.querySelector('#csdesc').textContent,
            paintName: document.querySelector('#cspaintname').textContent,
            swatches: [...document.querySelectorAll('#cspaints button')].map(b => b.getAttribute('aria-pressed')),
            selected: window.__mm.carsel().id,
            garage: document.querySelector('#csgaragelabel').textContent,
            back: document.querySelector('#csback').textContent, race: document.querySelector('#csrace').textContent })""")
        bars = lit_counts(page)
        b.close()
    assert shown["overlayHidden"] is True and shown["role"] == "dialog" and shown["modal"] == "true"
    assert shown["title"] == "Choose car" and shown["mode"] == "Time trial · Hochrhein" and shown["count"] == "Car 1 of 28"
    assert shown["name"] == "Hatchback" and shown["cls"] == "Compact hatchback · Class A" and shown["desc"].startswith("A proper little")
    assert shown["paintName"] == "Swiss red" and shown["swatches"] == ["false"] * 3 + ["true"] + ["false"] * 11 and shown["selected"] == "hatchback"
    assert shown["garage"] == "Garage · 28 vehicles" and shown["back"] == "‹ Back" and shown["race"] == "Race! ›"
    assert bars == [{"lit": 9, "score": 9}, {"lit": 9, "score": 9}, {"lit": 9, "score": 9}, {"lit": 4, "score": 4}]
    assert got["open"] is True and got["id"] == "hatchback" and got["paint"] == "swiss" and got["focus"] == "csrace"      # #830: the factory red, as any first pick of the hatchback
    assert got["carVisible"] is True and got["bodyColor"] == "e0322d" and got["paintable"] is True
    assert errors == []


def test_garage_has_no_blank_tiles(server):
    """#1971: the blank garage tiles are gone; the row keeps 'Garage · N vehicles' and the All vehicles button."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        open_carsel(page)
        wait_for_the_start_car(page)
        assert page.evaluate("() => document.querySelector('#csgarage') === null")
        assert page.evaluate("() => document.querySelector('#csgaragelabel').textContent") == "Garage · 28 vehicles"
        assert page.is_visible("#csgallerybtn")
        assert errors == []
        b.close()


def test_turntable_spins_and_esc_goes_back(server):
    """V before opening: the car must still show on the turntable and be hidden again after Back."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        page.keyboard.press("KeyV"); wait_frames(page)
        assert page.evaluate("() => window.__mm.hud().carVisible") is False
        view_before = page.evaluate("() => window.__mm.cam().view")
        open_carsel(page)
        wait_frames(page); a0 = carsel(page)["angle"]
        wait_frames(page, 3); a1 = carsel(page)["angle"]              # idle: the turntable turns by itself
        page.keyboard.down("ArrowRight"); wait_frames(page, 3); a2 = carsel(page)["angle"]
        page.keyboard.up("ArrowRight"); wait_frames(page); a3 = carsel(page)["angle"]
        wait_frames(page, 2); a4 = carsel(page)["angle"]              # just released: still, auto resumes only after 2 s
        visible_on_stage = carsel(page)["carVisible"]
        no_game_key = page.evaluate("() => window.__mm.cam().view")
        page.keyboard.press("KeyC"); page.keyboard.press("KeyB"); wait_frames(page)
        view_inside = page.evaluate("() => window.__mm.cam().view")
        page.keyboard.press("Escape")
        page.wait_for_function("() => document.querySelector('#carsel').hidden && !document.querySelector('#overlay').hidden", timeout=T)
        wait_frames(page, 2)
        after = page.evaluate("() => ({ focus: document.activeElement?.id, view: window.__mm.cam().view, carVisible: window.__mm.hud().carVisible, open: window.__mm.carsel().open })")
        b.close()
    assert a1 != a0 and a2 != a1 and a4 == a3, (a0, a1, a2, a3, a4)
    assert visible_on_stage is True
    assert view_inside == view_before == no_game_key            # C is ignored while choosing
    assert after == {"focus": "carbtn", "view": view_before, "carVisible": False, "open": False}
    assert errors == []


def test_paint_recolours_and_persists(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        open_carsel(page)
        wait_for_the_start_car(page)
        page.click("#cspaints button[data-paint=sunflower]")
        got = carsel(page)
        shown = page.evaluate("""() => ({ stored: localStorage.getItem('mm.car'), name: document.querySelector('#cspaintname').textContent,
            pressed: document.querySelector('#cspaints button[data-paint=sunflower]').getAttribute('aria-pressed'),
            focus: document.activeElement?.dataset?.paint })""")
        page.reload(timeout=240000, wait_until="commit"); page.wait_for_function(READY, timeout=240000)   # like test_i18n: the load event is slow on a loaded box
        reloaded = carsel(page)
        b.close()
    assert got["bodyColor"] == "ffc61a" and got["paint"] == "sunflower"
    assert json.loads(shown["stored"]) == {"id": "hatchback", "paint": "sunflower", "paintChosen": True} and shown["name"] == "Sunflower" and shown["pressed"] == "true"
    assert shown["focus"] == "sunflower"                        # the re-render kept the focus on the clicked swatch
    assert reloaded["bodyColor"] == "ffc61a" and reloaded["paint"] == "sunflower" and reloaded["open"] is False
    assert errors == []


@pytest.mark.parametrize("stored,query", [
    ('{"id":"tank","paint":"zebra"}', ""),
    ("not json", ""),
    (None, "?vehicle=tank"),
    (None, "?vehicle=compact"),      # #830: the stand-in is no longer an id the player can ask for
])
def test_bad_stored_choice_or_unknown_query_falls_back(server, stored, query):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, stored=stored, query=query)
        wait_for_the_start_car(page)
        got = carsel(page)
        top = page.evaluate("() => window.__mm.vehicle().drive.top")
        b.close()
    assert got["id"] == "hatchback" and got["paint"] == "swiss" and got["bodyColor"] == "e0322d" and top == 64
    assert errors == []


def test_third_vehicle_and_race(server):
    """A third table entry appears in the counter, ‹ ›, the garage and the bars without any change to the screen; Race! starts
    the run with it, in the current mode. The entry has no strings, so its id is the name. ‹ from the first car wraps to it."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, query="?mode=trial")   # #551: Race! starts the preselected mode; here a trial's
        page.evaluate(f"() => window.__mm.registerVehicle('slow', {SLOW})")
        open_carsel(page)
        count1 = page.text_content("#cscount")
        page.click("#csprev")
        page.wait_for_function("() => window.__mm.carsel().id === 'slow'", timeout=T)
        shown = page.evaluate("""() => ({ count: document.querySelector('#cscount').textContent, name: document.querySelector('#csname').textContent,
            cls: document.querySelector('#csclass').textContent, selected: window.__mm.carsel().id,
            garage: document.querySelector('#csgaragelabel').textContent, top: window.__mm.vehicle().drive.top })""")
        bars = lit_counts(page)
        page.click("#csnext")                                       # wraps back to the start car
        page.wait_for_function("() => window.__mm.carsel().id === 'hatchback'", timeout=T)
        pick_vehicle(page, "slow")                                # a gallery pick selects too
        page.wait_for_function("() => window.__mm.carsel().id === 'slow'", timeout=T)
        page.click("#csrace")
        page.wait_for_function("() => document.querySelector('#carsel').hidden && document.querySelector('#overlay').hidden", timeout=T)
        raced = page.evaluate("() => ({ open: window.__mm.carsel().open, top: window.__mm.vehicle().drive.top, stored: localStorage.getItem('mm.car'), mode: window.__mm.blitz().mode })")
        b.close()
    assert count1 == "Car 1 of 29"
    assert shown["count"] == "Car 29 of 29" and shown["name"] == "slow" and shown["cls"] == "Class C" and shown["selected"] == "slow"   # #493: no type name, but the class is computed from its drive values
    assert shown["garage"] == "Garage · 29 vehicles" and shown["top"] == 30
    assert bars[0] == {"lit": 4, "score": 4} and bars[3] == {"lit": 7, "score": 7}, bars
    assert raced["open"] is False and raced["top"] == 30 and raced["mode"] == "trial" and json.loads(raced["stored"]) == {"id": "slow", "paint": "navy"}
    assert errors == []


def test_delorean_has_fixed_paint_and_its_own_texts_and_bars(server):
    """#126's brushed-steel DeLorean look-alike: › shows it with real name / class / description, 7 / 5 / 7 / 3 and no paint choice."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        open_carsel(page)
        page.click("#csnext")
        page.wait_for_function("() => window.__mm.carsel().id === 'delorean'", timeout=T)
        # #831: the DeLorean is a glTF car now, so the stage car stays the compact until delorean.glb is there; carsel().paintable
        # reads the built car, and only the swapped-in model answers for the DeLorean (the swatches are off from the pick on).
        page.wait_for_function("() => window.__mm.gltfVehicle('delorean').state === 'ready' && window.__mm.vehicle().model === 'delorean'", timeout=180000)
        fixed = page.evaluate("() => ({ disabled: [...document.querySelectorAll('#cspaints button')].every(b => b.disabled), name: document.querySelector('#cspaintname').textContent, paintable: window.__mm.carsel().paintable })")
        texts = page.evaluate("() => ({ count: document.querySelector('#cscount').textContent, name: document.querySelector('#csname').textContent, cls: document.querySelector('#csclass').textContent, desc: document.querySelector('#csdesc').textContent, model: window.__mm.vehicle().model })")
        bars = lit_counts(page)
        page.click("#csprev")
        page.wait_for_function("() => window.__mm.carsel().id === 'hatchback'", timeout=T)
        back = page.evaluate("() => ({ disabled: [...document.querySelectorAll('#cspaints button')].some(b => b.disabled), paintable: window.__mm.carsel().paintable })")
        b.close()
    assert fixed == {"disabled": True, "name": "fixed", "paintable": False}
    assert texts["count"] == "Car 2 of 28" and texts["model"] == "delorean" and texts["name"] == "Rhy Gullwing" and texts["cls"] == "Stainless coupé · Class C" and texts["desc"].startswith("Brushed steel")
    assert [b["score"] for b in bars] == [7, 5, 7, 3], bars
    assert back == {"disabled": False, "paintable": True}
    assert errors == []


def test_phone_layout_de(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, phone=True)
        open_carsel(page)
        wait_frames(page)
        got = page.evaluate("""() => { const cs = document.querySelector('#carsel'); return {
            title: document.querySelector('#carseltitle').textContent, count: document.querySelector('#cscount').textContent,
            labels: [...document.querySelectorAll('#csstats .cs-label')].map(e => e.textContent),
            scrollW: cs.scrollWidth, docScrollW: document.documentElement.scrollWidth,
            minBtn: Math.min(...[...cs.querySelectorAll('button')].filter(b => !b.closest('[hidden]')).map(b => b.getBoundingClientRect().height)),   // #463: skip the hidden armchair row -- a display:none button is no tap target
            swatchRows: new Set([...document.querySelectorAll('#cspaints button')].map(b => Math.round(b.getBoundingClientRect().top))).size,
            nav: getComputedStyle(document.querySelector('#game-nav')).display, touch: getComputedStyle(document.querySelector('#touch')).display,
            race: document.querySelector('#csrace').textContent }; }""")
        b.close()
    assert got["title"] == "Auto wählen" and got["count"] == "Auto 1 von 28" and got["race"] == "Los! ›"
    assert got["labels"] == ["Höchsttempo", "Beschleunigung", "Handling", "Masse"]
    assert got["scrollW"] <= 360 and got["docScrollW"] <= 360, got
    assert got["minBtn"] >= 44, got
    assert got["swatchRows"] == 2, got                          # fifteen swatches in a fixed eight-column grid: 8 + 7
    assert got["nav"] == "none" and got["touch"] == "none"
    assert errors == []


def test_language_toggle_rerenders_the_open_screen(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        open_carsel(page)
        page.click("#gg-lang-toggle")
        page.wait_for_function("() => document.querySelector('#cscount').textContent === 'Auto 1 von 28'", timeout=T)
        got = page.evaluate("""() => ({ title: document.querySelector('#carseltitle').textContent, name: document.querySelector('#csname').textContent,
            cls: document.querySelector('#csclass').textContent, paint: document.querySelector('#cspaintname').textContent,
            garage: document.querySelector('#csgaragelabel').textContent, race: document.querySelector('#csrace').textContent,
            prev: document.querySelector('#csprev').getAttribute('aria-label'), carbtn: document.querySelector('#carbtn').textContent })""")
        b.close()
    assert got == {"title": "Auto wählen", "name": "Hatchback", "cls": "Kompaktklasse · Klasse A", "paint": "Schweizer Rot",
                   "garage": "Garage · 28 Fahrzeuge", "race": "Los! ›", "prev": "Vorheriges Fahrzeug", "carbtn": "Auto wählen"}
    assert errors == []


CLICK = "(sel) => document.querySelector(sel).click()"
RUN = """() => ({ pause: window.__mm.pause(), dmg: window.__mm.hunt().dmg, top: window.__mm.vehicle().drive.top,
  flags: window.__mm.raceFlags(), paused: !document.querySelector('#pause').hidden })"""


def pause_in_a_run(page):
    """#189: racing, a clock of 12.5 s and 40 % damage in zero frames (test hook), then the pause menu."""
    wait_for_the_start_car(page)      # #830: race in the hatchback itself, not in the stand-in it starts on
    page.click("#startbtn", timeout=T)
    page.evaluate("() => window.__mm.raceNow(12.5, 0.4)")
    page.keyboard.press("Escape")
    page.wait_for_function("() => window.__mm.pause().on", timeout=T)


def open_swap(page):
    page.evaluate(CLICK, "#pausevehicle")
    page.wait_for_function("() => window.__mm.carsel().open", timeout=T)


def test_changing_the_vehicle_mid_race_keeps_the_run_and_flags_it(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        pause_in_a_run(page)
        before = page.evaluate(RUN)
        open_swap(page)
        shown = page.evaluate("() => ({ pauseShown: !document.querySelector('#pause').hidden, drive: document.querySelector('#csrace').textContent })")
        page.evaluate(CLICK, "#csnext")
        page.wait_for_function("() => window.__mm.carsel().id === 'delorean'", timeout=T)
        page.wait_for_function("() => !document.querySelector('#csrace').disabled", timeout=180000)   # #831: Drive on waits for delorean.glb, as it does for every glTF car
        page.evaluate(CLICK, "#csrace")
        page.wait_for_function("() => !window.__mm.carsel().open && !window.__mm.pause().on", timeout=T)
        after = page.evaluate(RUN)
        page.evaluate("() => window.__mm.finishNow()")
        result = page.inner_text("#result")
        b.close()
    assert 12.5 <= before["pause"]["t"] < 13 and before["top"] == 64 and before["flags"]["swapped"] is False
    assert shown == {"pauseShown": False, "drive": "Drive on ›"}
    assert after["top"] == 49 and after["flags"]["swapped"] is True
    assert (after["pause"]["x"], after["pause"]["z"]) == (before["pause"]["x"], before["pause"]["z"])
    assert before["pause"]["t"] <= after["pause"]["t"] < before["pause"]["t"] + 1      # the clock resumes where it stopped (a few capped frames at most)
    assert after["dmg"] == 0.4
    assert "with a vehicle change, not counted" in result.lower(), result
    assert errors == []


def test_back_in_a_vehicle_change_restores_the_choice_and_flags_nothing(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        pause_in_a_run(page)
        open_swap(page)
        page.evaluate(CLICK, "#csnext")
        page.wait_for_function("() => window.__mm.carsel().id === 'delorean'", timeout=T)
        page.keyboard.press("Escape")
        page.wait_for_function("() => !window.__mm.carsel().open", timeout=T)
        got = page.evaluate(RUN)
        stored = page.evaluate("() => JSON.parse(localStorage.getItem('mm.car')).id")
        focus = page.evaluate("() => window.__mm.pause().focus")
        chosen = page.evaluate("() => window.__mm.carsel().id")
        b.close()
    assert chosen == "hatchback" and stored == "hatchback" and got["top"] == 64
    assert got["paused"] is True and got["pause"]["on"] is True and focus == "pausevehicle"
    assert got["flags"]["swapped"] is False and 12.5 <= got["pause"]["t"] < 13
    assert errors == []


def test_closing_the_pause_during_a_vehicle_change_cancels_it(server):
    """Any exit from the pause other than the carsel's own Back (here closePause directly) restores vehicle + paint and leaves no half-open panel."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        pause_in_a_run(page)
        open_swap(page)
        page.evaluate(CLICK, "#csnext")
        page.wait_for_function("() => window.__mm.carsel().id === 'delorean'", timeout=T)
        page.evaluate("() => window.__mm.closePause()")
        got = page.evaluate("() => ({ run: null, carsel: window.__mm.carsel().open, id: window.__mm.carsel().id, pauseOn: window.__mm.pause().on, carselShown: !document.querySelector('#carsel').hidden, pauseShown: !document.querySelector('#pause').hidden })")
        run = page.evaluate(RUN)
        b.close()
    assert got["carsel"] is False and got["carselShown"] is False and got["pauseOn"] is False and got["pauseShown"] is False
    assert got["id"] == "hatchback" and run["top"] == 64 and run["flags"]["swapped"] is False
    assert errors == []


def test_a_paint_change_mid_race_is_not_a_vehicle_change(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        pause_in_a_run(page)
        open_swap(page)
        page.evaluate("() => document.querySelector('#cspaints button:not([aria-pressed=\"true\"])').click()")
        page.evaluate(CLICK, "#csrace")
        page.wait_for_function("() => !window.__mm.carsel().open && !window.__mm.pause().on", timeout=T)
        got = page.evaluate(RUN)
        b.close()
    assert got["flags"]["swapped"] is False and got["top"] == 64


def test_car_mesh_follows_the_reset_after_a_run_is_abandoned(server):
    """#210: Main menu sends P back to the start; the mesh must go with it, or Choose car shows only the shadow."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        wait_for_the_start_car(page)      # #830: Start stays disabled while the start car's model is on its way
        page.evaluate("() => document.getElementById('startbtn').click()")
        page.wait_for_function("() => document.querySelector('#overlay').hidden", polling=250, timeout=T)
        page.evaluate("() => window.__mm.step(2, ['KeyW', 'KeyA'])")        # drive off and turn: mesh and P leave the start
        page.wait_for_function("() => window.__mm.pause().state === 'racing'", polling=250, timeout=T)   # stepRace flips the state in the loop, not in step(); the pause freezes whatever it finds
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", polling=250, timeout=T)
        page.evaluate("() => document.getElementById('pausemenu').click()")  # state is 'racing' after step: confirm the abandon
        page.wait_for_function("() => window.__mm.pause().confirm", polling=250, timeout=T)
        page.evaluate("() => document.getElementById('abandonok').click()")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", polling=250, timeout=T)
        got = page.evaluate("""() => { const c = window.__mm.car(), p = window.__mm.carPose();
            return { dx: p.pos[0] - c.x, dy: p.pos[1] - c.y, dz: p.pos[2] - c.z, yaw: p.rot[1] + window.__mm.heading() }; }""")
        b.close()
    assert max(abs(got["dx"]), abs(got["dy"]), abs(got["dz"])) < 1e-6, got
    assert abs(got["yaw"]) < 1e-6, got
    assert errors == []


# ---------- #463: the armchair on the Little Classic's roof ----------
CHAIR_JS = "() => window.__mm.chair()"


def chair_state(page):
    return page.evaluate("""() => ({ hidden: document.querySelector('#cschairrow').hidden,
        checked: document.querySelector('#cschair').getAttribute('aria-checked'), role: document.querySelector('#cschair').getAttribute('role'),
        label: document.querySelector('#cschairrow .cs-label').textContent })""")


def test_chair_toggle_only_for_the_mini(server):
    """#463: the armchair toggle shows only under the Little Classic; the DeLorean and the Hatchback keep their paint
    rows as the last option."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, stored='{"id":"mini"}')
        open_carsel(page)
        states = {}
        for vid in ["mini", "delorean", "hatchback"]:
            page.wait_for_function(f"() => window.__mm.carsel().id === '{vid}'", timeout=T)
            states[vid] = page.evaluate("() => document.querySelector('#cschairrow').hidden")
            page.click("#csprev")
        b.close()
    assert states == {"mini": False, "delorean": True, "hatchback": True}, states
    assert errors == [], errors


def test_chair_persists_and_lifts_the_cockpit_eye(server):
    """#463: the toggle straps the armchair to the roof (stored as chair:true in mm.car, still on after a reload), the
    cockpit view moves up into the chair, and the car's measured size stays the bare Mini. Since #468 the real model
    (assets/mini.glb) could load between the two size reads and swap the car; it is kept away, so this test
    stays on the primitives stand-in (the model's chair: test_mini_model.py)."""
    no_glb = lambda page: page.route("**/assets/mini.glb", lambda r: r.fulfill(status=404, body=""))
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, before=no_glb)   # no stored init script: the reload must see what the page itself saved
        open_carsel(page)
        pick_vehicle(page, "mini")
        page.wait_for_function("() => window.__mm.carsel().id === 'mini'", timeout=T)
        page.wait_for_function("() => window.__mm.vehicle().model === 'mini'", timeout=T)   # built once the model arrives or fails, never before
        off = chair_state(page)
        size_off = page.evaluate("() => window.__mm.carSize()")
        page.click("#cschair")
        on = chair_state(page)
        chair = page.evaluate(CHAIR_JS)
        stored = page.evaluate("() => JSON.parse(localStorage.getItem('mm.car'))")
        size_on = page.evaluate("() => window.__mm.carSize()")
        page.click("#csrace")
        page.wait_for_function("() => document.querySelector('#carsel').hidden && document.querySelector('#overlay').hidden", timeout=T)
        for _ in range(2):
            page.keyboard.press("KeyC")        # chase -> near -> cockpit
        wait_frames(page)
        cam_on = page.evaluate("() => window.__mm.cam()")
        page.reload(timeout=240000, wait_until="commit"); page.wait_for_function(READY, timeout=240000)
        reloaded = page.evaluate(CHAIR_JS)
        b.close()
    assert off["hidden"] is False and off["checked"] == "false"
    assert on["checked"] == "true" and on["role"] == "switch"
    assert chair["on"] is True and chair["visible"] is True, chair
    assert 2.4 <= chair["eye"][1] <= 2.5, chair
    assert stored["id"] == "mini" and stored["chair"] is True
    assert size_on["h"] == pytest.approx(size_off["h"], abs=1e-9) and size_on["h"] == pytest.approx(1.35, abs=0.05)
    assert cam_on["view"] == 2 and cam_on["d"][1] == pytest.approx(2.45, abs=0.05), cam_on
    assert reloaded["on"] is True and reloaded["visible"] is True
    assert errors == [], errors


def test_chair_survives_switching_cars(server):
    """#463: the flag is kept when the player switches to another car and back; the other car never shows a chair."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, stored='{"id":"mini"}')
        open_carsel(page)
        page.click("#cschair")
        page.wait_for_function("() => window.__mm.chair().on === true", timeout=T)
        pick_vehicle(page, "delorean")
        page.wait_for_function("() => window.__mm.carsel().id === 'delorean'", timeout=T)
        other_chair = page.evaluate(CHAIR_JS)
        other_eye = page.evaluate("() => window.__mm.vehicle().camera.cockpit.eye")
        pick_vehicle(page, "mini")
        page.wait_for_function("() => window.__mm.carsel().id === 'mini'", timeout=T)
        page.wait_for_function("() => window.__mm.vehicle().model === 'mini'", timeout=T)   # built once the model arrives or fails, never before
        back = page.evaluate(CHAIR_JS)
        b.close()
    assert other_chair["on"] is False and other_chair["visible"] is False, other_chair
    assert other_eye == [-0.15, 0.95, -0.38], other_eye
    assert back["on"] is True and back["visible"] is True, back
    assert errors == [], errors


def test_chair_flag_on_a_car_without_the_option_is_ignored(server):
    """#463: a stored chair:true on the DeLorean (no chair option) loads without a chair, error or moved eye."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, stored='{"id":"delorean","paint":"navy","chair":true}')
        chair = page.evaluate(CHAIR_JS)
        eye = page.evaluate("() => window.__mm.vehicle().camera.cockpit.eye")
        b.close()
    assert chair["on"] is False and chair["visible"] is False, chair
    assert eye == [-0.15, 0.95, -0.38], eye
    assert errors == [], errors


def test_cancelled_swap_restores_the_chair(server):
    """#189 + #463: opening Change vehicle, toggling the chair, then Esc restores the previous chair state too."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, stored='{"id":"mini"}')
        pause_in_a_run(page)
        open_swap(page)
        page.click("#cschair")
        page.wait_for_function("() => window.__mm.chair().on === true", timeout=T)
        page.keyboard.press("Escape")
        page.wait_for_function("() => !window.__mm.carsel().open", timeout=T)
        chair = page.evaluate(CHAIR_JS)
        stored = page.evaluate("() => JSON.parse(localStorage.getItem('mm.car'))")
        b.close()
    assert chair["on"] is False and chair["visible"] is False, chair
    assert stored == {"id": "mini", "paint": "navy"}, stored     # the chair flag is gone, exactly as the swap started
    assert errors == [], errors


def test_vehicle_change_while_flying_shows_the_car_not_the_heli(server):
    """#693: in flight, Change vehicle must show the car on the turntable; the heli is hidden while it is open
    and visible again after Back (pause still open) and after Drive on (still flying)."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        page.click("#startbtn", timeout=T)
        page.keyboard.press("KeyF")
        page.wait_for_function("() => window.__mm.fly().on && window.__mm.fly().heliVisible", timeout=T)
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        open_swap(page)
        wait_frames(page)
        open_state = page.evaluate("() => ({ heli: window.__mm.fly().heliVisible, car: window.__mm.carsel().carVisible })")
        page.keyboard.press("Escape")
        page.wait_for_function("() => !window.__mm.carsel().open && window.__mm.pause().on", timeout=T)
        back_state = page.evaluate("() => ({ heli: window.__mm.fly().heliVisible, flying: window.__mm.fly().on })")
        open_swap(page)
        page.evaluate(CLICK, "#csrace")
        page.wait_for_function("() => !window.__mm.carsel().open && !window.__mm.pause().on", timeout=T)
        wait_frames(page)
        drive_state = page.evaluate("() => ({ heli: window.__mm.fly().heliVisible, flying: window.__mm.fly().on })")
        b.close()
    assert open_state == {"heli": False, "car": True}
    assert back_state == {"heli": True, "flying": True}
    assert drive_state == {"heli": True, "flying": True}


# ---------- #625: the preview of a car that rolled over ----------
def test_choose_car_after_a_rollover_shows_an_upright_car_with_all_its_wheels(server):
    """#625: a Wobbler on its side (and wrecked, its wheels off) is frozen by the pause; Change vehicle must not show it that way."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        wait_for_the_start_car(page)      # #830: the start car's own swap must have landed, or it replaces the Wobbler on Start and nothing tips over
        page.evaluate("async () => { await window.__mm.loadVehicle('wobbler'); window.__mm.setVehicle(window.__mm.vehicles().wobbler); }")
        wait_frames(page)
        page.click("#startbtn", timeout=T)
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        tip = page.evaluate("() => window.__mm.tipSim(40, 1.3, ['KeyD'])")      # held fast corner: it falls onto its side
        page.evaluate("() => window.__mm.setDamage(1)")                         # the landing wrecks it: the wheels fly off
        before = page.evaluate("() => ({ roll: window.__mm.carPose().rot[0], off: window.__mm.damage().wheelsOff })")
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        open_swap(page)
        wait_frames(page, 3)
        shown = page.evaluate("() => ({ roll: window.__mm.carPose().rot[0], off: window.__mm.damage().wheelsOff, wrecked: window.__mm.damage().wrecked })")
        b.close()
    assert tip["phase"] in ("falling", "down") and abs(before["roll"]) > 0.5 and before["off"] > 0, (tip, before)
    assert abs(shown["roll"]) < 0.05, shown
    assert shown["off"] == 0 and shown["wrecked"] is False, shown
    assert errors == []
