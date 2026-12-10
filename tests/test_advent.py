"""#1422: the Christmas tree with the Advent calendar at (490, 170): E opens 24 doors, every due door opens once,
future doors never; ?advent=0 and 1952 (Ctrl+Y) hide it. Needs the Hochrhein world. Slow (Playwright): run in the foreground."""
import math
import re
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && window.__mm.advent && document.querySelector('#worldstatus')?.textContent"
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
ADVENT = "() => window.__mm.advent()"


def open_game(p, server, query):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html{query}")
    page.wait_for_function(READY, timeout=240000)
    page.click("#startbtn", timeout=180000)
    return b, page


def jump_names(page):   # the J list is filled while the dialog is open
    page.keyboard.press("j")
    page.wait_for_function("() => window.__mm.jumpList().length > 0", timeout=60000)
    rows = [r["n"] for r in page.evaluate("() => window.__mm.jumpList()")]
    page.keyboard.press("Escape")
    return rows


def jump_to_tree(page):
    page.keyboard.press("j")
    page.wait_for_function("() => window.__mm.jumpList().length > 0", timeout=60000)
    page.keyboard.type("weihnacht")
    page.keyboard.press("Enter")


@needs_world
def test_tree_calendar_opens_due_doors_only(server):
    with sync_playwright() as p:
        b, page = open_game(p, server, "?advent=6")
        a = page.evaluate(ADVENT)
        assert a["on"] is True and a["day"] == 6 and a["tree"]["shown"], a
        jump_to_tree(page)
        page.wait_for_function("() => Math.abs(window.__mm.car().x - 490) < 30", timeout=60000)
        c = page.evaluate("() => window.__mm.car()")
        assert math.hypot(c["x"] - 490, c["z"] - 170) < 30, c   # the J landing is on the service road, 23 m off the trunk
        assert page.evaluate(ADVENT)["near"] is False
        page.evaluate("() => window.__mm.place(502, 170, 1.5)")   # then drive up to the tree: within the 18 m reach
        page.wait_for_function("() => window.__mm.advent().near", timeout=60000)
        page.keyboard.press("KeyE")
        page.wait_for_function("() => !document.querySelector('#advent').hidden", timeout=60000)
        assert page.is_disabled('#adventgrid button[data-day="7"]')
        assert not page.is_disabled('#adventgrid button[data-day="3"]')
        page.click('#adventgrid button[data-day="3"]')
        a = page.evaluate(ADVENT)
        stored = page.evaluate("() => localStorage.getItem('mm.advent.' + window.__mm.advent().year)")   # the year follows the clock
        locked_gift = page.evaluate("() => window.__mm.adventOpen(7)")
        door3_disabled = page.is_disabled('#adventgrid button[data-day="3"]')
        page.reload(wait_until="commit", timeout=240000)
        page.wait_for_function(READY, timeout=240000)
        reloaded = page.evaluate(ADVENT)
        b.close()
    assert a["opened"] == [3] and a["timers"]["grip"] > 0, a
    assert a["tree"]["drawCalls"] <= 6, a
    assert stored == "[3]", stored
    assert locked_gift is None
    assert door3_disabled
    assert reloaded["opened"] == [3] and reloaded["timers"]["grip"] == 0, reloaded
    assert page.errors == []


@needs_world
def test_gift_chip_shows_and_does_not_overlap_the_hud(server):   # #1727
    with sync_playwright() as p:
        b, page = open_game(p, server, "?advent=1")
        assert page.evaluate("() => document.querySelector('#giftchips').hidden") is True
        got = page.evaluate("() => window.__mm.adventOpen(1)")   # day 1 = turbo, 90 s
        page.wait_for_function("() => document.querySelectorAll('#giftchips .chip').length === 1", timeout=60000)
        chip = page.inner_text("#giftchips .chip")
        toast = page.inner_text("#toast")
        boxes = {}
        for size in ({"width": 1280, "height": 720}, {"width": 390, "height": 844}, {"width": 640, "height": 360}):
            page.set_viewport_size(size)
            boxes[size["width"]] = page.evaluate("""() => {
              const r = (s) => { const e = document.querySelector(s); if (!e || e.offsetParent === null) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
              return { chips: r('#giftchips'), others: ['#tr', '#tc', '#navi', '#pausebtn'].map(r), vw: innerWidth, vh: innerHeight };
            }""")
        b.close()
    assert got == "turbo"
    assert "Turbo" in chip and re.search(r"\d:\d\d", chip), chip
    assert "works right away" in toast.lower(), toast   # #toast renders uppercase (text-transform), so compare case-insensitively
    for v in boxes.values():
        c = v["chips"]
        assert c and c[0] >= 0 and c[2] <= v["vw"] and c[3] <= v["vh"], v
        for o in v["others"]:
            if o:
                assert c[2] <= o[0] or o[2] <= c[0] or c[3] <= o[1] or o[3] <= c[1], (c, o)
    assert page.errors == []


@needs_world
def test_tree_off_and_hidden_in_1952(server):
    with sync_playwright() as p:
        b, page = open_game(p, server, "?advent=0")
        off = page.evaluate(ADVENT)
        off_names = jump_names(page)
        b.close()
        b, page = open_game(p, server, "?advent=6")
        on_names = jump_names(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        era_state = page.evaluate(ADVENT)
        era_names = jump_names(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        back = page.evaluate(ADVENT)
        b.close()
    assert off["on"] is False and not off["tree"]["shown"], off
    assert "Weihnachtsbaum" not in off_names
    assert "Weihnachtsbaum" in on_names
    assert not era_state["tree"]["shown"] and "Weihnachtsbaum" not in era_names, era_state
    assert back["tree"]["shown"], back
    assert page.errors == []


@needs_world
def test_tree_calendar_not_from_the_helicopter(server):   # #1422: depotNear() refuses FLY.on too
    with sync_playwright() as p:
        b, page = open_game(p, server, "?advent=6")
        page.evaluate("() => window.__mm.place(502, 170, 1.5)")
        page.wait_for_function("() => window.__mm.advent().near", timeout=60000)
        page.keyboard.press("KeyF")
        page.wait_for_function("() => window.__mm.fly().on", timeout=60000)
        flying = page.evaluate(ADVENT)
        b.close()
    assert flying["near"] is False, flying
    assert page.errors == []
