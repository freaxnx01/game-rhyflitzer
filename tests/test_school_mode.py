"""#2618: school mode -- the debug panel's block for the class visit. Textures off and on again, the sun on its two
sliders and back on Reset, the big coordinates, and the two switches that only press Ctrl+G / Ctrl+B. Slow
(Playwright): run in the foreground."""
import re

from playwright.sync_api import sync_playwright

from conftest import start_ready
from test_world_fingerprint import needs_world

T = 300000
SPOT = (1605, -307)   # the Sisseln Hauptstrasse, houses and road all around the car


@needs_world
def test_school_mode_flattens_the_textures_moves_the_sun_and_shows_the_coordinates(server):
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_context(viewport={"width": 1536, "height": 872}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html?season=green&advent=0&gfx=light&debug")
        page.wait_for_selector("#startbtn", timeout=T)
        page.wait_for_function(start_ready(), timeout=T)
        page.click("#startbtn", timeout=180000)
        page.evaluate(f"() => window.__mm.place({SPOT[0]}, {SPOT[1]}, 0)")

        before = page.evaluate("() => window.__mm.school()")
        page.click("#schooltex")
        # a tile that streamed in right after the click is caught by the next sweep, no later than 2 s
        page.wait_for_function("() => window.__mm.school().mapped === 0", timeout=30000)
        flat = page.evaluate("() => window.__mm.school()")
        flat_pressed = page.get_attribute("#schooltex", "aria-pressed")
        page.click("#schooltex")
        back = page.evaluate("() => window.__mm.school()")

        # the sliders move the sun, Reset puts it back on the offset the game has always used
        page.evaluate("""() => { for (const [id, v] of [['schoolsunaz', '90'], ['schoolsunel', '20']]) {
            const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input')); } }""")
        page.wait_for_function("() => Math.round(window.__mm.school().sun.y) !== 400", timeout=30000)
        moved = page.evaluate("() => window.__mm.school().sun")
        page.click("#schoolsunreset")
        page.wait_for_function("() => { const s = window.__mm.school().sun; return s.x === -300 && s.y === 400 && s.z === -200; }", timeout=30000)

        # the big coordinates fill while the car stands where it was put
        page.click("#schoolcoordsbtn")
        page.wait_for_function("() => /^x -?\\d+ +z -?\\d+\\nLV95 \\d+ \\/ \\d+$/.test(document.getElementById('schoolcoords').textContent)", timeout=30000)
        coords = page.evaluate("() => document.getElementById('schoolcoords').textContent")

        # the two reused views: the key and the button are the same switch
        page.keyboard.press("Control+g")
        wire_pressed = page.get_attribute("#schoolwire", "aria-pressed")
        page.click("#schoolwire")
        wire_off = page.evaluate("() => window.__mm.wire().on")
        page.keyboard.press("Control+b")
        mono_pressed = page.get_attribute("#schoolmono", "aria-pressed")
        page.click("#schoolmono")
        mono_off = page.evaluate("() => document.body.classList.contains('mono')")
        b.close()

    assert before["textures"] and before["flat"] == 0 and before["mapped"] > 5, before
    assert flat["textures"] is False and flat["flat"] > 5 and flat["mapped"] == 0, flat
    assert flat_pressed == "false"
    assert back["textures"] and back["flat"] == 0 and back["mapped"] > 5, back
    assert round(moved["y"]) == 184 and round(moved["x"]) == 0, moved   # due east, 20 degrees up
    car = re.match(r"x (-?\d+)  z (-?\d+)\nLV95 (\d+) / \d+$", coords)
    assert car, coords
    assert abs(int(car[1]) - SPOT[0]) <= 3 and abs(int(car[2]) - SPOT[1]) <= 3, coords   # the car may roll a little
    assert car[3].startswith("26"), coords   # LV95 east of Sisseln
    assert wire_pressed == "true" and wire_off is False
    assert mono_pressed == "true" and mono_off is False
    assert errors == []
