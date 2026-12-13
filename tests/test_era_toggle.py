"""#530: Ctrl+Y shows the Swiss villages as in 1952 (newer buildings hidden, colliders off) and back; the borders toggle stays put.
Needs the Hochrhein world (run pipeline/osm.py build first). Slow (Playwright): run in the foreground."""
import json
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && window.__mm.era && document.querySelector('#worldstatus')?.textContent"
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")


def open_game(p, server, query=""):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=240000)
    page.click("#startbtn", timeout=180000)
    return b, page


ERA = "() => window.__mm.era()"
BORDERS = "() => window.__mm.borders().on"


def specials(page):
    return page.evaluate("() => window.__mm.eraSpecials()")


def jnames(page):   # the J list is filled while the dialog is open (as in test_suedspange_and_its_signs_are_gone_in_1952)
    page.keyboard.press("j")
    page.wait_for_function("() => window.__mm.jumpList().length > 0", timeout=60000)
    rows = [r["n"] for r in page.evaluate("() => window.__mm.jumpList()")]
    page.keyboard.press("Escape")
    return rows


def test_help_lists_ctrl_y_with_the_era_label(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 640, "height": 360}, locale="en-US").new_page()
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html", wait_until="domcontentloaded")
        label = page.evaluate("""() => document.querySelector('[data-cmd="ctrl+KeyY"] + [data-i18n="keyEra"]')?.textContent""")
        b.close()
    assert label, "help row with Ctrl+Y followed by keyEra is missing"


@needs_world
def test_ctrl_y_hides_newer_buildings_and_back(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        e0 = page.evaluate(ERA); borders0 = page.evaluate(BORDERS)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        e1 = page.evaluate(ERA); toast = page.evaluate("() => document.querySelector('#toast').textContent"); borders1 = page.evaluate(BORDERS)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        e2 = page.evaluate(ERA); borders2 = page.evaluate(BORDERS)
        b.close()
    assert e0["available"] and e0["solids"] > 1000 and e0["off"] == 0 and e0["visible"], e0
    assert e1["on"] and e1["off"] == e1["solids"] and not e1["visible"], e1
    assert "Ctrl+Y" in toast, toast
    assert borders0 == borders1 == borders2
    assert not e2["on"] and e2["off"] == 0 and e2["visible"], e2
    assert page.errors == []


@needs_world
def test_switching_back_inside_a_building_moves_the_player(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        x, z = page.evaluate("() => window.__mm.era().sample")
        page.evaluate("([x, z]) => window.__mm.place(x, z)", [x, z])
        inside_before = page.evaluate(ERA)["inside"]
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        car = page.evaluate("() => window.__mm.car()"); after = page.evaluate(ERA)
        b.close()
    assert inside_before, "the sample spot lies inside a hidden building"
    assert not after["inside"] and math.hypot(car["x"] - x, car["z"] - z) > 1, (car, x, z)
    assert page.errors == []


@needs_world
def test_style_switch_keeps_the_layer(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        before = page.evaluate(ERA)["materials"]
        page.keyboard.press("t")
        page.wait_for_function("(m) => JSON.stringify(window.__mm.era().materials) !== m", arg=__import__("json").dumps(before), timeout=60000)
        during = page.evaluate(ERA)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        after = page.evaluate(ERA)
        b.close()
    assert not during["visible"] and during["on"], during
    assert after["visible"], after
    assert page.errors == []


@needs_world
def test_delivery_refuses_the_layer_and_a_shift_switches_back(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.evaluate("() => window.__mm.deliveryStart(1)")
        page.wait_for_function("() => window.__mm.delivery().on", timeout=60000)
        started = page.evaluate(ERA)
        page.keyboard.press("Control+y")
        refused = page.evaluate(ERA); toast = page.evaluate("() => document.querySelector('#toast').textContent")
        b.close()
    assert not started["on"] and started["visible"], started
    assert not refused["on"], (refused, toast)
    assert page.errors == []


def modern_unique_plate():
    import json
    from collections import Counter
    bs = json.loads(WORLD.read_text(encoding="utf-8"))["buildings"]
    counts = Counter(b["addr"] for b in bs if b.get("addr"))
    return next(b["addr"] for b in bs if b.get("modern") and b.get("addr") and counts[b["addr"]] == 1)


@needs_world
def test_hidden_buildings_leave_map_plates_and_jumps(server):
    plate = modern_unique_plate()
    with sync_playwright() as p:
        b, page = open_game(p, server)
        boxes0 = page.evaluate("() => window.__mm.mapBoxes()")
        spots0 = page.evaluate("(t) => window.__mm.plateSpots(t)", plate)
        page.keyboard.press("j")
        page.wait_for_function("() => window.__mm.jumpList().length > 0", timeout=60000)
        jumps0 = page.evaluate("() => window.__mm.jumpList()")
        page.keyboard.press("Escape")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        boxes1 = page.evaluate("() => window.__mm.mapBoxes()")
        spots1 = page.evaluate("(t) => window.__mm.plateSpots(t)", plate)
        page.keyboard.press("j")
        page.wait_for_function("() => window.__mm.jumpList().length > 0", timeout=60000)
        jumps1 = page.evaluate("() => window.__mm.jumpList()")
        page.keyboard.press("Escape")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        boxes2 = page.evaluate("() => window.__mm.mapBoxes()")
        spots2 = page.evaluate("(t) => window.__mm.plateSpots(t)", plate)
        page.keyboard.press("j")
        page.wait_for_function("() => window.__mm.jumpList().length > 0", timeout=60000)
        jumps2 = page.evaluate("() => window.__mm.jumpList()")
        page.keyboard.press("Escape")
        b.close()
    assert boxes0 - boxes1 >= 1000, (boxes0, boxes1)
    assert len(spots0) == 1 and spots1 == [], (spots0, spots1)
    assert any(r.get("modern") for r in jumps0), "no modern J entry in the Hochrhein data: the filter would be untested"
    assert not any(r.get("modern") for r in jumps1), jumps1
    assert len(jumps1) < len(jumps0) and len(jumps2) == len(jumps0), (len(jumps0), len(jumps1), len(jumps2))
    assert boxes2 == boxes0 and spots2 == spots0
    assert page.errors == []


BLOCK_RAY = [1860.0, -365.5, 1899.7, -365.5]   # #1961: from west of the Winkelackerstrasse block (OSM 171822637) onto its wall
SISSELN_EAST = [1872.7, -289.6]                # the playtest spot of #1961: only modern houses within the 60 m label radius
SISSELN_OLD = [1625.4, -458.6]                 # old houses that still stand in 1952, with modern ones among them
LABELS_T = 300000                              # the labels follow the car on a debugTick every 250 ms -- a headless renderer
                                               # stalls for most of a minute while it re-uploads the meshes after a toggle


def labels_near(buildings, spot):
    """the buildings whose height label the game picks at `spot`: the rect centre within the 60 m label radius (pickLabels)."""
    return {b["id"] for b in buildings if math.hypot(b["rect"][0] - spot[0], b["rect"][1] - spot[1]) <= 60}


def place_at(page, spot):
    page.evaluate("([x, z]) => window.__mm.place(x, z)", spot)


def wait_for_labels(page, expected):
    """block until the shown height labels are exactly `expected` -- a timeout here is the failed assertion."""
    page.wait_for_function("(ids) => { const shown = window.__mm.debug().heights.map(l => l.id);"
                           " return shown.length === ids.length && shown.every(id => ids.includes(id)); }",
                           arg=sorted(expected), timeout=LABELS_T)


@needs_world
def test_1952_hides_the_winkelacker_block_and_the_labels_of_gone_buildings(server):
    """#1961: a post-war block the GWR register dates before 1919, and the height labels of the houses hidden around it."""
    buildings = json.loads(WORLD.read_text(encoding="utf-8"))["buildings"]
    modern = {b["id"] for b in buildings if b.get("modern")}
    east, old = labels_near(buildings, SISSELN_EAST), labels_near(buildings, SISSELN_OLD)
    assert 171822637 in modern, "the world file does not flag the Winkelackerstrasse block as modern"
    assert east and east <= modern, sorted(east - modern)   # at the playtest spot every house within the radius is gone in 1952
    assert old - modern, "the second spot has no old houses: the labels that must stay would be untested"
    role = f"() => window.__mm.wallRoleAt({', '.join(str(v) for v in BLOCK_RAY)})"
    with sync_playwright() as p:
        b, page = open_game(p, server, "?debug")
        role0 = page.evaluate(role)
        place_at(page, SISSELN_EAST)
        wait_for_labels(page, east)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        role1 = page.evaluate(role)
        place_at(page, SISSELN_EAST)
        wait_for_labels(page, set())            # every label went with its house
        place_at(page, SISSELN_OLD)
        wait_for_labels(page, old - modern)     # the houses still standing keep theirs
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        place_at(page, SISSELN_EAST)
        wait_for_labels(page, east)             # and in today's view they are all back
        role2 = page.evaluate(role)
        b.close()
    assert role0 == "hall" and role2 == "hall", (role0, role2)   # the block stands today, before and after the layer
    assert role1 is None, role1                                  # and is gone in 1952
    assert page.errors == []


@needs_world
def test_about_names_the_gwr(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.evaluate("() => document.querySelector('#about')?.removeAttribute('hidden')")
        text = page.evaluate("() => document.querySelector('#about').textContent")
        href = page.evaluate("() => document.querySelector('#about a[data-link=gwr]').href")
        b.close()
    assert "GWR" in text and href.startswith("https://www.housing-stat.ch"), (text[:200], href)
    assert page.errors == []


@needs_world
def test_a_race_in_1952_is_flagged_and_not_clean(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.evaluate("() => window.__mm.startHunt(1)")
        before = page.evaluate("() => window.__mm.raceFlags()")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        armed = page.evaluate("() => window.__mm.raceFlags()")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        page.evaluate("() => window.__mm.startHunt(1)")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.evaluate("() => window.__mm.startHunt(1)")  # armed again with the layer on
        rearmed = page.evaluate("() => window.__mm.raceFlags()")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        page.evaluate("() => window.__mm.startHunt(1)")
        after = page.evaluate("() => window.__mm.raceFlags()")
        b.close()
    assert not before["era"] and armed["era"] and rearmed["era"] and not after["era"], (before, armed, rearmed, after)
    assert page.errors == []


@needs_world
def test_era_hides_new_roads_and_bridge_deck(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        e0 = page.evaluate(ERA)
        gx, gz = e0["goneSample"]; dx, dz = e0["deckSample"]
        road0 = page.evaluate("([x, z]) => window.__mm.era().roadMeshAt(x, z)", [gx, gz])
        deck0 = page.evaluate("([x, z]) => window.__mm.era().bridgeAt(x, z)", [dx, dz])
        mesh0 = page.evaluate("([x, z]) => window.__mm.era().meshAt(x, z)", [dx, dz])
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        road1 = page.evaluate("([x, z]) => window.__mm.era().roadMeshAt(x, z)", [gx, gz])
        deck1 = page.evaluate("([x, z]) => window.__mm.era().bridgeAt(x, z)", [dx, dz])
        mesh1 = page.evaluate("([x, z]) => window.__mm.era().meshAt(x, z)", [dx, dz])
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        road2 = page.evaluate("([x, z]) => window.__mm.era().roadMeshAt(x, z)", [gx, gz])
        deck2 = page.evaluate("([x, z]) => window.__mm.era().bridgeAt(x, z)", [dx, dz])
        b.close()
    assert e0["roadsHidden"] > 50, e0["roadsHidden"]
    assert road0 and deck0, (road0, deck0)
    assert not road1 and not deck1, (road1, deck1)
    assert mesh0 and not mesh1, (mesh0, mesh1)
    assert road2 and deck2, (road2, deck2)
    assert page.errors == []


def toast_text(page):
    return page.evaluate("() => window.__mm.toast().text")


def car_of(page):
    return page.evaluate("() => window.__mm.car()")


@needs_world
def test_era_road_gone_moves_car_off_street(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        gx, gz = page.evaluate(ERA)["goneSample"]
        page.evaluate("([x, z]) => window.__mm.place(x, z)", [gx, gz])
        assert page.evaluate(ERA)["goneHere"], "the sample lies on a road gone in 1952"
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        toast = toast_text(page)
        car = car_of(page); e = page.evaluate(ERA)
        ground = page.evaluate("([x, z]) => window.__mm.probe(x, z).terrain", [car["x"], car["z"]])
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        car2 = car_of(page); toast2 = toast_text(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        toast3 = toast_text(page)
        b.close()
    assert "did not exist" in toast, toast
    assert math.hypot(car["x"] - gx, car["z"] - gz) > 3, (car, gx, gz)
    assert not e["goneHere"] and abs(car["y"] - ground) < 1.5, (e, car, ground)
    assert math.hypot(car2["x"] - car["x"], car2["z"] - car["z"]) < 1, (car, car2)
    assert "did not exist" not in toast2 and "1952" in toast2, toast2
    assert "did not exist" not in toast3, toast3
    assert page.errors == []


@needs_world
def test_era_road_gone_moves_car_off_bridge(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        dx, dz = page.evaluate(ERA)["deckSample"]
        page.evaluate("([x, z]) => window.__mm.place(x, z)", [dx, dz])
        y0 = car_of(page)["y"]
        assert page.evaluate(ERA)["goneHere"], "the deck sample counts as a gone spot"
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.wait_for_timeout(2000)
        car = car_of(page); e = page.evaluate(ERA)
        page.wait_for_timeout(500)
        car_later = car_of(page)
        water = page.evaluate("([x, z]) => window.__mm.probe(x, z).water", [car["x"], car["z"]])
        b.close()
    assert not e["goneHere"], e
    assert water is None or car["y"] > water, (car, water)
    assert abs(car_later["y"] - car["y"]) < 0.3, (car, car_later)
    assert math.hypot(car["x"] - dx, car["z"] - dz) > 3, (car, dx, dz)
    assert page.errors == []


@needs_world
def test_era_road_logic_follows_layer(server):
    with sync_playwright() as p:
        b, page = open_game(p, server, "?patime=10:00")   # buses run by the Zurich clock: none late at night (CI ran at 23:00)
        page.keyboard.press("KeyO"); page.keyboard.type("Smile"); page.keyboard.press("Enter")
        page.wait_for_function("() => window.__mm.auto().on", timeout=60000)
        page.wait_for_function("() => window.__mm.era().buses > 0", timeout=120000)
        e0 = page.evaluate(ERA); j0 = e0["jumpableRoads"]
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        auto = page.evaluate("() => window.__mm.auto().on"); e = page.evaluate(ERA)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        j2 = page.evaluate(ERA)["jumpableRoads"]
        b.close()
    assert auto is False
    assert e0["buses"] > 0, "buses ran before the toggle"
    assert e0["jumpsOnGone"] > 0, "some J entry lands on a road gone in 1952 while the layer is off"
    assert e["jumpsOnGone"] == 0 and e["buses"] == 0, e
    assert e["jumpableRoads"] < j0 and j2 == j0, (j0, e["jumpableRoads"], j2)
    assert page.errors == []


@needs_world
def test_1952_fields_appear_only_in_1952(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        e0 = page.evaluate(ERA)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        e1 = page.evaluate(ERA)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        e2 = page.evaluate(ERA)
        b.close()
    assert e0["pastFields"] > 50 and not e0["pastVisible"], e0
    assert e1["pastVisible"], e1
    assert not e2["pastVisible"], e2
    assert page.errors == []


@needs_world
def test_1952_hides_village_and_site_parking_and_dsm_landmarks(server):
    hidden_lots = sum(1 for lot in json.loads(WORLD.read_text(encoding="utf-8"))["parking"] if lot.get("modern"))
    with sync_playwright() as p:
        b, page = open_game(p, server)
        e0 = page.evaluate(ERA)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        e1 = page.evaluate(ERA)
        b.close()
    assert e0["landmarkSolidsOff"] == 0 and e0["parkingHidden"] == 0, e0
    assert e1["landmarkSolidsOff"] == 2, e1
    assert e1["parkingHidden"] == hidden_lots and hidden_lots > 200, e1   # #1148: 3 site lots + the Swiss village lots
    assert page.errors == []


@needs_world
def test_style_switch_while_today_restyles_the_1952_fields(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        before = page.evaluate(ERA)["pastMaterials"]
        page.keyboard.press("t")
        page.wait_for_function("(m) => JSON.stringify(window.__mm.era().pastMaterials) !== m", arg=__import__("json").dumps(before), timeout=60000)
        after = page.evaluate(ERA)["pastMaterials"]
        b.close()
    assert before and set(before) == set(after)
    assert all(before[r] != after[r] for r in before), (before, after)
    assert page.errors == []


@needs_world
def test_1952_hides_the_depot(server):
    """#530: the vehicle depot stands on the meadow west of the Sisslerfeld site (#1301): in 1952 its vehicles, covers and colliders are gone, no J entry, no boarding."""
    depot = "() => window.__mm.depot()"
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.evaluate("() => window.__mm.sim(345, 170, 0, 0, 0.1, [])")   # #1301: 55 m short of the new depot centre, within show
        page.wait_for_function("() => { const d = window.__mm.depot(); return d.slots.length > 0 && d.slots.some(s => s.shown && s.solid); }", timeout=240000)
        page.keyboard.press("j")
        page.wait_for_function("() => window.__mm.jumpList().length > 0", timeout=60000)
        names0 = [r["n"] for r in page.evaluate("() => window.__mm.jumpList()")]
        page.keyboard.press("Escape")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.wait_for_function("() => { const d = window.__mm.depot(); return d.slots.length > 0 && d.slots.every(s => !s.shown && !s.solid) && d.near === null; }", timeout=60000)
        page.keyboard.press("j")
        page.wait_for_function("() => window.__mm.jumpList().length > 0", timeout=60000)
        names1 = [r["n"] for r in page.evaluate("() => window.__mm.jumpList()")]
        page.keyboard.press("Escape")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        page.wait_for_function("() => window.__mm.depot().slots.some(s => s.shown && s.solid)", timeout=60000)
        b.close()
    assert "Fahrzeug-Depot" in names0 and "Fahrzeug-Depot" not in names1, (names0, names1)
    assert page.errors == []


@needs_world
def test_traced_houses_hidden_today(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        e = page.evaluate(ERA)
        b.close()
    assert e["pastHouses"] == 28 and e["pastHouseSolidsOn"] == 0 and not e["pastVisible"], e
    assert page.errors == []


@needs_world
def test_traced_houses_shown_in_1952(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        e1 = page.evaluate(ERA)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        e2 = page.evaluate(ERA)
        b.close()
    assert e1["pastHouseSolidsOn"] == 28 and e1["pastVisible"], e1
    assert e2["pastHouseSolidsOn"] == 0 and not e2["pastVisible"], e2
    assert page.errors == []


@needs_world
def test_car_moved_out_of_appearing_house(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        x, z = page.evaluate(ERA)["pastSample"]
        page.evaluate("([x, z]) => window.__mm.place(x, z)", [x, z])
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        car = page.evaluate("() => window.__mm.car()"); after = page.evaluate(ERA)
        b.close()
    assert not after["insidePast"] and math.hypot(car["x"] - x, car["z"] - z) > 1, (car, x, z)
    assert page.errors == []


@needs_world
def test_minimap_paints_traced_houses_only_in_1952(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        boxes0 = page.evaluate("() => window.__mm.mapBoxes()"); modern = page.evaluate(ERA)["pastModernBoxes"]
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        boxes1 = page.evaluate("() => window.__mm.mapBoxes()")
        b.close()
    # 1952 drops the hidden modern boxes and paints the 28 traced houses instead
    assert boxes0 - boxes1 == modern - 28, (boxes0, boxes1, modern)
    assert page.errors == []


def test_about_names_the_swisstopo_history(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.evaluate("() => document.querySelector('#about')?.removeAttribute('hidden')")
        text = page.evaluate("() => document.querySelector('#about').textContent")
        href = page.evaluate("() => document.querySelector('#about a[data-link=hist]').href")
        b.close()
    assert "SWISSIMAGE HIST" in text and href.startswith("https://map.geo.admin.ch"), (text[:200], href)
    assert page.errors == []


SUEDSPANGE_AT = (1300.0, 576.0)   # on -42001, the stretch over the cutting


@needs_world
def test_suedspange_and_its_signs_are_gone_in_1952(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        def names():   # the J list is filled while the dialog is open (as in test_hidden_buildings_leave_map_plates_and_jumps)
            page.keyboard.press("j")
            page.wait_for_function("() => window.__mm.jumpList().length > 0", timeout=60000)
            rows = [r["n"] for r in page.evaluate("() => window.__mm.jumpList()")]
            page.keyboard.press("Escape")
            return rows
        signs = lambda: page.evaluate("() => window.__mm.roadSigns()")
        today = (names(), signs())
        page.evaluate("([x, z]) => window.__mm.place(x, z)", list(SUEDSPANGE_AT))
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = (names(), signs(), car_of(page), page.evaluate(ERA))
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        back = (names(), signs())
        b.close()
    assert "Südspange Sisslerfeld" in today[0] and "Südspange Sisslerfeld" not in past[0] and "Südspange Sisslerfeld" in back[0]
    assert len(today[1]) == 4 and all(s["shown"] for s in today[1]) and all(s["shown"] for s in back[1])
    assert all(not s["shown"] and s["modern"] for s in past[1]), past[1]
    car, era = past[2], past[3]
    assert math.hypot(car["x"] - SUEDSPANGE_AT[0], car["z"] - SUEDSPANGE_AT[1]) > 3 and not era["goneHere"], (car, era)
    assert page.errors == []


@needs_world
def test_1952_hides_special_objects(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        today = specials(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = specials(page)
        b.close()
    assert today["hallenbad"] == {"solidOff": False, "shown": True} and today["radar"]["shown"]
    assert past["hallenbad"] == {"solidOff": True, "shown": False} and not past["radar"]["shown"]
    assert page.errors == []


@needs_world
def test_1952_hides_the_straussenfarm(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.evaluate("() => window.__mm.place(2345, -318)")
        page.wait_for_function("() => window.__mm.eraSpecials().ostriches.steps > 0", timeout=60000)
        today = (specials(page)["ostriches"], jnames(page))
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on && !window.__mm.eraSpecials().ostriches.visible", timeout=60000)
        s1 = specials(page)["ostriches"]; page.wait_for_timeout(3000); s2 = specials(page)["ostriches"]
        past = jnames(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.eraSpecials().ostriches.fenceOff === 0", timeout=60000)
        b.close()
    assert today[0]["fenceTotal"] > 0 and today[0]["fenceOff"] == 0 and "Straussenfarm Sisseln" in today[1]
    assert s1["fenceOff"] == s1["fenceTotal"] and s2["steps"] == s1["steps"]
    assert "Straussenfarm Sisseln" not in past
    assert page.errors == []


@needs_world
def test_1952_hides_bus_stops_and_their_prompt(server):
    """#1242: the Postautos are off in 1952, so their stops -- pole, shelter, board, zigzag, collider, E prompt -- go too."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => window.__mm.busStops && window.__mm.postauto().ready", timeout=240000)
        stop = page.evaluate("() => window.__mm.busStops()[0]")
        today = page.evaluate(ERA)
        page.evaluate("([x, z]) => window.__mm.place(x, z)", [stop["pole"][0], stop["pole"][1]])
        near0 = page.evaluate("() => window.__mm.timetable().near")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = page.evaluate(ERA)
        near1 = page.evaluate("() => window.__mm.timetable().near")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        back = page.evaluate(ERA)
        b.close()
    assert today["busStopGroups"] > 0 and today["visible"] and today["busStopSolidsOff"] == 0, today
    assert near0 == stop["uic"], near0
    assert not past["visible"] and past["busStopSolidsOff"] == past["busStopSolids"] > 0, past
    assert near1 is None, near1
    assert back["visible"] and back["busStopSolidsOff"] == 0, back
    assert page.errors == []


@needs_world
def test_1952_hides_bodenacker6_and_the_row_houses(server):
    """#1241: 6a-6d and the Rhyblick row houses were built after 1952 -- colliders off, J row and Enterable entry gone; back today."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        today = (specials(page), jnames(page))
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = (specials(page), jnames(page))
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        back = specials(page)
        b.close()
    assert today[0]["bodenacker6"] == {"solidOff": False} and "Bodenackerstrasse 6" in today[1]
    assert today[0]["rowHouses"]["total"] == 16 and today[0]["rowHouses"]["off"] == 0, today[0]
    assert past[0]["bodenacker6"] == {"solidOff": True} and "Bodenackerstrasse 6" not in past[1]
    assert past[0]["rowHouses"]["off"] == 16, past[0]
    assert back["bodenacker6"] == {"solidOff": False} and back["rowHouses"]["off"] == 0
    assert page.errors == []


@needs_world
def test_1952_has_no_6c_interior(server):
    """#1241: in 1952 no housing, no interior built near the porch, no hall floor under the walker, no E prompt; back today it all returns."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => window.__mm.bodenacker6", timeout=240000)
        e = page.evaluate("() => window.__mm.bodenacker6().porches.find(p => p.house === '6c').entrance")
        out = [e["x"] - math.cos(e["th"]) * 6, e["z"] - math.sin(e["th"]) * 6, e["th"]]
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", out)
        page.keyboard.press("t"); page.wait_for_timeout(300)   # a style switch must not re-show the housing
        page.keyboard.press("z"); page.wait_for_timeout(300)   # on foot at the porch
        page.evaluate("() => window.__mm.footSim(0.5, [])")
        past = page.evaluate("() => ({ ...window.__mm.interior(), prompt: window.__mm.enterables.prompt() })")
        page.keyboard.press("z"); page.wait_for_timeout(300)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", out)
        page.evaluate("() => window.__mm.footSim(0.2, [])")
        today = page.evaluate("() => window.__mm.interior()")
        b.close()
    assert past["gone"] is True and past["built"] is False and past["housingShown"] is False, past
    assert past["indoors"] is False and past["prompt"] is None, past
    assert today["gone"] is False and today["built"] is True and today["housingShown"] is True, today
    assert page.errors == []


def _into_6c(page, level, a=0.7, b=-0.7):
    e = page.evaluate("() => window.__mm.bodenacker6().porches.find(p => p.house === '6c').entrance")
    page.evaluate("([x, z, th]) => window.__mm.place(x - Math.cos(th) * 12, z - Math.sin(th) * 12, th)", [e["x"], e["z"], e["th"]])
    page.keyboard.press("z"); page.wait_for_timeout(300)
    i = page.evaluate("() => window.__mm.interior()"); en, d = i["entrance"], i["porch"]["d"]
    c, s = math.cos(en["th"]), math.sin(en["th"]); ox, oz = en["x"] + c * d, en["z"] + s * d
    page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", [ox + c * a - s * b, oz + s * a + c * b, en["th"]])
    page.evaluate("(k) => { const lv = window.__mm.interior().levels; window.__mm.setFootY(lv[k < 0 ? lv.length + k : k]); }", level)
    page.evaluate("() => window.__mm.footSim(0.3, [])")
    return e


@needs_world
@pytest.mark.parametrize("level", [5, -1])   # -1: the roof (the last level)
def test_ctrl_y_puts_a_walker_inside_6c_on_a_road(server, level):
    """#1241: the building is not there in 1952 -- whoever stands in it (a landing or the roof) goes out to the nearest 1952 road."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => window.__mm.bodenacker6", timeout=240000)
        e = _into_6c(page, level)
        inside = page.evaluate("() => window.__mm.interior()")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.evaluate("() => window.__mm.footSim(0.5, [])")
        after = page.evaluate("() => ({ ...window.__mm.interior(), car: window.__mm.car(), era: window.__mm.era() })")
        b.close()
    assert inside["indoors"] is True, inside
    assert after["indoors"] is False and after["gone"] is True, after
    assert math.hypot(after["car"]["x"] - e["x"], after["car"]["z"] - e["z"]) > 5, after["car"]
    assert page.errors == []


@needs_world
def test_ctrl_y_leaves_a_walker_outside_the_porch_alone(server):
    """#1241: only someone inside is moved; 6 m in front of the porch stays put."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => window.__mm.bodenacker6", timeout=240000)
        e = page.evaluate("() => window.__mm.bodenacker6().porches.find(p => p.house === '6c').entrance")
        x, z = e["x"] - math.cos(e["th"]) * 6, e["z"] - math.sin(e["th"]) * 6
        page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", [x, z, e["th"]])
        page.keyboard.press("z"); page.wait_for_timeout(300)
        before = page.evaluate("() => window.__mm.foot()")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        after = page.evaluate("() => window.__mm.foot()")
        b.close()
    assert math.hypot(after["x"] - before["x"], after["z"] - before["z"]) < 0.5, (before, after)
    assert page.errors == []


TUT_OVERLAY_HIDDEN = "() => document.querySelector('#overlay').hidden"


@needs_world
def test_tutorial_refuses_the_layer_and_it_works_again_afterwards(server):
    """#1149: the tutorial runs in today's layer only; Ctrl+Y is refused while it runs."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.keyboard.press("Escape"); page.click("#pausemenu")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=60000)
        page.click("#tutorialbtn")
        page.wait_for_function(TUT_OVERLAY_HIDDEN, timeout=60000)
        page.keyboard.press("Control+y")
        refused = page.evaluate(ERA); toast = page.evaluate("() => document.querySelector('#toast').textContent")
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=60000)
        page.click("#pausetutorial")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=60000)
        page.click("#cruisebtn")
        page.wait_for_function(TUT_OVERLAY_HIDDEN, timeout=60000)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        b.close()
    assert not refused["on"] and refused["visible"], refused
    assert toast == "Not during the tutorial", toast
    assert page.errors == []


@needs_world
def test_tutorial_start_switches_1952_off(server):
    """#1149: starting the tutorial with 1952 on puts today's world back, so the Plattform photo is possible."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        page.keyboard.press("Escape"); page.click("#pausemenu")
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=60000)
        page.click("#tutorialbtn")
        page.wait_for_function(TUT_OVERLAY_HIDDEN, timeout=60000)
        era = page.evaluate(ERA); step = page.evaluate("() => window.__mm.tutorial().step")
        b.close()
    assert not era["on"] and era["visible"], era
    assert step == "drive", step
    assert page.errors == []


# #1969: the Time travel group in the main menu, and 1952 = Sisseln only
@needs_world
def test_menu_1952_starts_in_sisseln_and_menu_returns_today(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function(READY, timeout=240000)
        page.wait_for_function("() => !document.querySelector('#erabtn').disabled", timeout=180000)
        page.click("#erabtn")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        on = page.evaluate(ERA); mode = page.evaluate("() => document.body.classList.contains('cruise')")
        page.keyboard.press("Escape"); page.click("#pausemenu")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        b.close()
    assert on["on"] and on["village"] and on["outside"] > 4000 and mode, on


@needs_world
def test_1952_hides_buildings_and_landmarks_outside_sisseln(server):
    """The LANDI-Turm (Eiken) and the Münster (Bad Säckingen) go; a 1952 house in Sisseln and Bahnhof Sisseln stay."""
    spots = {"landi": (1832.7, 627.7), "muenster": (-1331.0, -172.7), "kapelle": (1744.18, -424.69), "bahnhof": (1940.5, 539.0)}
    with sync_playwright() as p:
        b, page = open_game(p, server)
        today = {k: page.evaluate(f"() => window.__mm.solidAt({x}, {z})") for k, (x, z) in spots.items()}
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = {k: page.evaluate(f"() => window.__mm.solidAt({x}, {z})") for k, (x, z) in spots.items()}
        errors = page.errors
        b.close()
    assert all(v["any"] and v["on"] for v in today.values()), today
    assert not past["landi"]["on"] and not past["muenster"]["on"], past
    assert past["kapelle"]["on"] and past["bahnhof"]["on"], past
    assert errors == []


def test_a_world_without_an_era_hides_the_time_travel_group(server):
    """#1969: Ehrendingen has neither 1952 nor the future tour, so the whole group goes."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
        page.errors = []
        page.on("pageerror", lambda e: page.errors.append(str(e)))
        page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html?region=ehrendingen")
        page.wait_for_function(READY, timeout=240000)
        shown = page.evaluate("""() => Object.fromEntries(['timegroup', 'erabtn', 'futurebtn'].map(id => [id, !document.getElementById(id).hidden]))""")
        errors = page.errors
        b.close()
    assert shown == {"timegroup": False, "erabtn": False, "futurebtn": False}, shown
    assert errors == []
