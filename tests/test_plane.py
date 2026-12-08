"""#1430: the Super Cub at Flugplatz Schupfart -- J lands beside it, E boards it, W takes it off the grass runway, it lands
or crashes back onto its stand. Real world (the airfield is in it), terrain blocked like test_jump (flat ground, fast load).
planeSim steps the flight headless (a headless frame is slow). Slow (Playwright): run in the foreground."""
import json
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
STAND = (-1112.0, 4676.0)
RUNWAY_A, RUNWAY_B = (-1523.8, 4700.6), (-1014.3, 4556.7)
needs_world = pytest.mark.skipif(not WORLD.exists() or "flugplatzSchupfart" not in json.loads(WORLD.read_text(encoding="utf-8"))["anchors"]["landmarks"],
                                 reason="world without the Schupfart airfield (#47)")


def open_page(p, server, errors=None):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720})
    if errors is not None:
        page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?advent=0")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn", timeout=180000)
    return b, page


def car(page):
    return page.evaluate("() => window.__mm.car()")


def plane(page):
    return page.evaluate("() => window.__mm.plane()")


def jump_to_airfield(page):
    page.keyboard.press("KeyJ")
    page.keyboard.type("flugplatz")
    page.keyboard.press("Enter")


def board(page):
    jump_to_airfield(page)
    page.keyboard.press("KeyE")
    return plane(page)


@needs_world
def test_j_lands_beside_the_plane_and_e_boards_it(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_to_airfield(page)
        c = car(page)
        action = page.evaluate("() => window.__mm.keybar().action")
        page.keyboard.press("KeyE")
        pl = plane(page)
        b.close()
    assert math.hypot(c["x"] - STAND[0], c["z"] - STAND[1]) < 12, c
    assert action == "board"
    assert pl["on"] is True
    assert pl["shown"] is True
    assert pl["drawCalls"] <= 5
    assert math.hypot(pl["car"]["x"] - c["x"], pl["car"]["z"] - c["z"]) < 0.01, "the car stays parked where it was"
    assert math.hypot(pl["x"] - STAND[0], pl["z"] - STAND[1]) < 0.5, "the player sits in the plane on its stand"
    assert errors == []
