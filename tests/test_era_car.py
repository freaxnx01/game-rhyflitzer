"""#1968: the 1952 mode puts the player in the Ente and gives their own car back.
Needs the Hochrhein world (run pipeline/osm.py build first). Slow (Playwright): run in the foreground."""
import json
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from test_carselect import pick_vehicle, wait_frames

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && window.__mm.era && document.querySelector('#worldstatus')?.textContent"
T = 180000
ERA_CAR = "() => window.__mm.eraCar()"
BEETLE = '{"id":"beetle","paint":"swiss","paintChosen":true}'
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")


def open_game(p, server, stored=BEETLE, before=None):
    """The game in the world that has an era layer (unlike test_carselect's open_page, which 404s it), already driving."""
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US")
    ctx.add_init_script(f"try {{ localStorage.setItem('mm.car', {json.dumps(stored)}); }} catch (e) {{}}")
    page = ctx.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    if before:
        before(page)
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=240000)
    page.click("#startbtn", timeout=T)
    return b, page


def wait_built(page, vid):
    page.wait_for_function(f"() => window.__mm.eraCar().built === '{vid}'", timeout=T)


def era_toggle(page, on):
    page.keyboard.press("Control+y")
    page.wait_for_function(f"() => {'' if on else '!'}window.__mm.era().on", timeout=T)


@needs_world
def test_ctrl_y_puts_the_player_in_the_grey_ente_and_back(server):
    """Into 1952: the Ente in charcoal, whatever the player chose; out again: their own car and paint. mm.car never holds the Ente."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        wait_built(page, "beetle")
        era_toggle(page, True)
        wait_built(page, "duck")
        e1 = page.evaluate(ERA_CAR)
        era_toggle(page, False)
        wait_built(page, "beetle")
        e2 = page.evaluate(ERA_CAR)
        b.close()
    assert e1["id"] == "duck" and e1["paint"] == "charcoal" and e1["before"] == {"id": "beetle", "paint": "swiss"}, e1
    assert json.loads(e1["stored"])["id"] == "beetle", e1          # the switch does not persist
    assert e2["id"] == "beetle" and e2["paint"] == "swiss" and e2["before"] is None, e2
    assert page.errors == []


@needs_world
def test_a_car_picked_in_1952_stays_after_leaving(server):
    """The player may drive any car in 1952; their own pick is not overridden on the way out."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        wait_built(page, "beetle")
        era_toggle(page, True)
        wait_built(page, "duck")
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        page.evaluate("() => document.querySelector('#pausevehicle').click()")
        page.wait_for_function("() => window.__mm.carsel().open", timeout=T)
        pick_vehicle(page, "modelt")
        page.wait_for_function("() => window.__mm.carsel().id === 'modelt'", timeout=T)
        page.click("#csrace")
        page.wait_for_function("() => document.querySelector('#carsel').hidden", timeout=T)
        wait_built(page, "modelt")
        era_toggle(page, False)
        wait_frames(page, 3)
        e = page.evaluate(ERA_CAR)
        b.close()
    assert e["id"] == "modelt" and e["before"] is None, e
    assert page.errors == []


@needs_world
def test_ctrl_y_before_the_model_loads_still_ends_in_the_ente(server):
    """duck.glb is held back: Ctrl+Y while it is still in flight must still end in the Ente once it arrives."""
    held = []
    with sync_playwright() as p:
        b, page = open_game(p, server, before=lambda pg: pg.route("**/duck.glb", lambda r: held.append(r)))
        wait_built(page, "beetle")
        era_toggle(page, True)
        loading = page.evaluate(ERA_CAR)
        while not held:
            page.wait_for_timeout(50)
        held[0].continue_()
        wait_built(page, "duck")
        e = page.evaluate(ERA_CAR)
        b.close()
    assert loading["built"] != "duck" and loading["id"] == "duck", loading
    assert e["id"] == "duck" and e["paint"] == "charcoal", e
    assert page.errors == []


@needs_world
def test_a_failed_duck_glb_keeps_the_players_own_car(server):
    """duck.glb is answered 404 (a flaky fetch): Ctrl+Y must leave the player in their own car, not in the generic
    fallback -- from the fallback, leaving 1952 would never give the beetle back."""
    with sync_playwright() as p:
        b, page = open_game(p, server, before=lambda pg: pg.route("**/duck.glb", lambda r: r.fulfill(status=404, body="")))
        wait_built(page, "beetle")
        page.wait_for_function("() => window.__mm.gltfVehicle('duck').state === 'failed'", timeout=T)
        era_toggle(page, True)
        wait_frames(page, 3)
        e1 = page.evaluate(ERA_CAR)
        era_toggle(page, False)
        wait_frames(page, 3)
        e2 = page.evaluate(ERA_CAR)
        b.close()
    assert e1["id"] == "beetle" and e1["paint"] == "swiss" and e1["before"] is None, e1   # #1968: nothing remembered, nothing to give back
    assert e1["built"] == "beetle", e1
    assert e2["id"] == "beetle" and e2["paint"] == "swiss" and e2["before"] is None, e2
    assert page.errors == []


@needs_world
def test_duck_glb_failing_in_1952_gives_the_car_back_at_once(server):
    """duck.glb is held back, Ctrl+Y runs while it is in flight, then the fetch fails: the player goes back to their own
    car rather than being stranded in the fallback compact."""
    held = []
    with sync_playwright() as p:
        b, page = open_game(p, server, before=lambda pg: pg.route("**/duck.glb", lambda r: held.append(r)))
        wait_built(page, "beetle")
        era_toggle(page, True)
        loading = page.evaluate(ERA_CAR)
        while not held:
            page.wait_for_timeout(50)
        held[0].abort()
        page.wait_for_function("() => window.__mm.eraCar().id === 'beetle'", timeout=T)
        wait_frames(page, 3)
        e = page.evaluate(ERA_CAR)
        b.close()
    assert loading["id"] == "duck" and loading["before"] == {"id": "beetle", "paint": "swiss"}, loading
    assert e["id"] == "beetle" and e["paint"] == "swiss" and e["before"] is None, e
    assert page.errors == []


@needs_world
def test_tutorial_start_gives_the_car_back(server):
    """#1149: starting the tutorial switches 1952 off through toggleEra -- so it gives the car back too."""
    with sync_playwright() as p:
        b, page = open_game(p, server)
        wait_built(page, "beetle")
        era_toggle(page, True)
        wait_built(page, "duck")
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=T)
        page.evaluate("() => document.querySelector('#pausemenu').click()")   # the #game-nav footer overlaps the last pause button
        page.wait_for_function("() => !document.querySelector('#overlay').hidden", timeout=T)
        page.click("#tutorialbtn")
        page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
        wait_built(page, "beetle")
        e = page.evaluate(ERA_CAR)
        era_on = page.evaluate("() => window.__mm.era().on")
        b.close()
    assert not era_on
    assert e["id"] == "beetle" and e["paint"] == "swiss" and e["before"] is None, e
    assert page.errors == []
