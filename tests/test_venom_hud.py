"""#2133: the flight values instead of the car's gauges. Outside the cockpit the Venom's cells show heading,
wind, AGL, vertical speed, g and throttle in three regions of the screen (the Cub keeps AGL, throttle and wind),
the g reads about 1 in level flight and above 1.2 in a bank, and the cells keep clear of the mission plate, the
clock, the map, the pause button, the speed plate and the touch buttons at a desktop and two phone sizes. In
the Venom's cockpit view the green HUD canvas draws instead: body.jethud, green pixels, the doubled readouts
hidden, and its layout between the windscreen frame and the glareshield (cockpitNdc).
Real world file (the airfield is in it). Slow (Playwright): run in the foreground."""
import math
import re

import pytest
from playwright.sync_api import sync_playwright

from test_carselect import MMH_ROUTE, wait_frames
from test_plane import FRAMES, WIND_ROUTE
from test_venom_flight import CUB_STAND, VENOM_AT, board_at, needs_world, open_page, plane, plane_pose, plane_sim
from test_venom_cockpit import level_flight, to_cockpit

# the three flight regions' rectangles, the six values' text and visibility, all in one read
CELLS_JS = """() => { const out = { regions: {}, values: {} };
  const shown = (e) => { if (!e) return null; const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    return (!e.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0)
      ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; };
  for (const id of ['fl-nav', 'fl-alt', 'fl-eng']) out.regions[id] = shown(document.getElementById(id));
  for (const id of ['fl-hdg', 'fl-wind', 'fl-agl', 'fl-vs', 'fl-g', 'fl-thr']) {
    const e = document.getElementById(id);
    out.values[id] = { rect: shown(e), text: e.textContent.trim() };
  }
  return out; }"""

# the regions' rectangles plus everything they must not touch: the mission plate, the clock, the map, the
# pause button, the touch speed plate and every touch button
LAYOUT_JS = """() => { const shown = (e) => { if (!e) return null; const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    return (!e.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0)
      ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; };
  const out = { cells: {}, guard: {} };
  for (const id of ['fl-nav', 'fl-alt', 'fl-eng']) out.cells[id] = shown(document.getElementById(id));
  for (const id of ['tl', 'tr', 'br', 'pausebtn', 'speedplate']) out.guard[id] = shown(document.getElementById(id));
  out.guard.touch = [...document.querySelectorAll('#touch button, #tStick')].map(shown).filter(Boolean);
  return out; }"""

# sampled green pixels on the #jethud canvas -- the HUD's #46ff8c is far greener than it is red or blue
GREEN_PIXELS = """() => { const c = document.getElementById('jethud'); if (!c) return -1;
  const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
  for (let i = 0; i < d.length; i += 16) { if (d[i + 3] > 0 && d[i + 1] > d[i] + 40 && d[i + 1] > d[i + 2] + 40) n++; }
  return n; }"""


def apart(a, b):
    return a["x"] + a["w"] <= b["x"] or b["x"] + b["w"] <= a["x"] or a["y"] + a["h"] <= b["y"] or b["y"] + b["h"] <= a["y"]


def page_in(b, server, errors, viewport, has_touch=False, scale=1):
    """A second page on the same GPU browser, in its own viewport -- a phone's view of the same world."""
    ctx = b.new_context(viewport=viewport, has_touch=has_touch, locale="en-US", device_scale_factor=scale)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route(WIND_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?advent=0")
    page.wait_for_function("() => window.__mm && window.__mm.sim && window.__mm.venom && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn", timeout=180000)
    page.evaluate(FRAMES)
    return page


@needs_world
def test_the_venoms_flight_cells_show_the_values_in_three_regions(server):
    """Chase view: heading, AGL, VS, g and throttle in cells top centre, left and right; level g about 1,
    banked above 1.2; German labels; the Cub keeps only AGL, throttle and the wind's place."""
    errors = []
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=300, v=120, throttle=0.6)
        plane_sim(page, 2)                       # level flight settles; the g reads about 1
        page.evaluate(FRAMES)
        g_level = plane(page)["g"]
        cells = page.evaluate(CELLS_JS)
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=300, v=120, throttle=0.6, roll=0.9)   # a steady bank, latched below rollMax
        g_banked = plane_sim(page, 1.5)["g"]   # the turn runs; the readout eases onto it
        page.evaluate("() => window.ggSetLang('de')")    # the labels follow at the next frame
        page.evaluate(FRAMES)
        de = page.evaluate(CELLS_JS)
        stand = plane(page)["stand"]
        plane_pose(page, x=stand["x"], z=stand["z"], agl=0, v=0, throttle=0)
        page.keyboard.press("KeyE")             # out of the jet, into the parked car
        wait_frames(page, 2)
        board_at(page, *CUB_STAND)              # the Cub's own stand
        wait_frames(page, 2)
        cub = page.evaluate(CELLS_JS)
        b.close()

    for name in ("fl-nav", "fl-alt", "fl-eng"):
        assert cells["regions"][name], f"the Venom's {name} region shows a cell"
    for a, bb in (("fl-nav", "fl-alt"), ("fl-nav", "fl-eng"), ("fl-alt", "fl-eng")):
        assert apart(cells["regions"][a], cells["regions"][bb]), f"{a} and {bb} sit apart"
    assert re.search(r"\d{3}°", cells["values"]["fl-hdg"]["text"]), cells["values"]["fl-hdg"]
    assert re.search(r"\d+ m", cells["values"]["fl-agl"]["text"]), cells["values"]["fl-agl"]
    assert re.search(r"[+-]?\d+", cells["values"]["fl-vs"]["text"]), cells["values"]["fl-vs"]
    assert re.search(r"\d+[.,]\d", cells["values"]["fl-g"]["text"]), cells["values"]["fl-g"]
    assert "%" in cells["values"]["fl-thr"]["text"], cells["values"]["fl-thr"]
    assert 0.9 <= g_level <= 1.2, g_level
    assert g_banked > 1.2, g_banked
    assert "Kurs" in de["values"]["fl-hdg"]["text"], de["values"]["fl-hdg"]
    assert "ü. Grund" in de["values"]["fl-agl"]["text"], de["values"]["fl-agl"]
    assert "Gas" in de["values"]["fl-thr"]["text"], de["values"]["fl-thr"]
    for name in ("fl-hdg", "fl-vs", "fl-g"):
        assert cub["values"][name]["rect"] is None, f"the Cub shows no {name}"
    assert cub["values"]["fl-agl"]["rect"], "the Cub shows its AGL"
    assert cub["values"]["fl-thr"]["rect"], "the Cub shows its throttle"
    assert apart(cub["regions"]["fl-alt"], cub["regions"]["fl-eng"]), "the Cub's AGL and throttle sit apart"
    assert not errors, errors


@needs_world
def test_the_venoms_cockpit_view_draws_the_green_hud_and_no_value_twice(server):
    """C into the seat: body.jethud, green pixels on #jethud, the speedometer, the speed and altitude plates
    and the doubled cells hidden, the wind cell allowed; the HUD's rectangles stay between the windscreen frame and
    the glareshield (cockpitNdc)."""
    errors = []
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        to_cockpit(page)
        level_flight(page, -math.pi / 2)
        page.evaluate(FRAMES)
        body_class = page.evaluate("() => document.body.classList.contains('jethud')")
        hud = page.evaluate("() => window.__mm.jetHud()")
        green = page.evaluate(GREEN_PIXELS)
        hidden = {k: page.evaluate(
            "(id) => { const e = document.getElementById(id); return !e || e.hidden || getComputedStyle(e).display === 'none'; }", k)
            for k in ("speedo", "speedplate", "altplate", "fl-alt", "fl-eng", "fl-hdg")}
        ndc = page.evaluate("() => window.__mm.cockpitNdc()")
        wind = []
        for size in ({"width": 390, "height": 844}, {"width": 1280, "height": 720}):
            page.set_viewport_size(size)
            page.evaluate(FRAMES)
            wind.append(page.evaluate("""() => { const e = document.getElementById('fl-wind'); e.hidden = false; e.textContent = '270° 12 km/h';
              const r = e.getBoundingClientRect(); return { h: r.height, bottom: r.bottom, tape: window.__mm.jetHud().layout.heading.y }; }"""))
        page.keyboard.press("Control+h")        # Ctrl+H hides the HUD canvas with the rest
        page.evaluate(FRAMES)
        hud_off = page.evaluate("() => window.__mm.jetHud().on && getComputedStyle(document.getElementById('jethud')).visibility === 'hidden'")
        b.close()

    assert body_class and hud["on"], "the cockpit view turns the green HUD on"
    assert green > 50, green
    assert all(hidden.values()), hidden
    for name, r in hud["layout"].items():
        top = 1 - 2 * r["y"] / hud["h"]
        bottom = 1 - 2 * (r["y"] + r["h"]) / hud["h"]
        assert top < ndc["topRail"], (name, "below the windscreen frame", top, ndc)
        assert bottom > ndc["panelTop"], (name, "above the glareshield", bottom, ndc)
    for w in wind:   # #2594: the heading tape moved up, still clear of the wind cell
        assert w["h"] > 0 and w["bottom"] < w["tape"], wind
    assert hud_off, "Ctrl+H hides the canvas too"
    assert not errors, errors


@needs_world
def test_the_green_hud_fits_a_scaled_screen_and_hides_while_looking_back(server):
    """At 125 % display scaling the canvas covers exactly the window (the altitude tape inside the right edge);
    B held or a drag look-around turns the projected HUD off, letting go brings it back."""
    errors = []
    with sync_playwright() as p:
        b, first, errors = open_page(p, server)
        page = page_in(b, server, errors, {"width": 1280, "height": 720}, scale=1.25)
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        to_cockpit(page)
        level_flight(page, -math.pi / 2)
        page.evaluate(FRAMES)
        rect = page.evaluate("() => { const r = document.getElementById('jethud').getBoundingClientRect(); return { w: r.width, h: r.height, iw: innerWidth, ih: innerHeight }; }")
        ahead = page.evaluate("() => window.__mm.jetHud()")
        page.keyboard.down("KeyB")
        page.evaluate(FRAMES)
        back = page.evaluate("() => window.__mm.jetHud()")
        green_back = page.evaluate(GREEN_PIXELS)
        page.keyboard.up("KeyB")
        page.evaluate(FRAMES)
        again = page.evaluate("() => window.__mm.jetHud()")
        b.close()
    assert abs(rect["w"] - rect["iw"]) < 1 and abs(rect["h"] - rect["ih"]) < 1, rect
    assert ahead["drawn"] is True, ahead
    assert back["drawn"] is False and green_back == 0, (back, green_back)
    assert again["drawn"] is True, again
    assert not errors, errors


VIEWPORTS = [((1280, 720), False), ((390, 844), True), ((844, 390), True)]


@needs_world
def test_the_cells_keep_clear_of_the_rest_of_the_hud_at_three_screen_sizes(server):
    """Desktop 1280x720, phone portrait 390x844 and phone landscape 844x390: the three cell regions do not
    overlap each other or the mission plate, the clock, the map, the pause button, the touch speed plate and
    the touch buttons."""
    errors = []
    layouts = []
    with sync_playwright() as p:
        b, page, errs = open_page(p, server)
        errors += errs
        for (w, h), touch in VIEWPORTS:
            vp = page if (w, h) == (1280, 720) else page_in(b, server, errors, {"width": w, "height": h}, touch)
            board_at(vp, VENOM_AT[0], VENOM_AT[1] + 12)
            plane_pose(vp, x=-1300, z=4200, th=-math.pi / 2, agl=300, v=120, throttle=0.6)
            plane_sim(vp, 0.1)
            vp.evaluate(FRAMES)
            layouts.append(((w, h), vp.evaluate(LAYOUT_JS)))
            if vp is not page:
                vp.context.close()
        b.close()

    for (w, h), lay in layouts:
        cells, guard = lay["cells"], lay["guard"]
        for name in ("fl-nav", "fl-alt", "fl-eng"):
            assert cells[name], f"{w}x{h} {name} shows"
        for a, bb in (("fl-nav", "fl-alt"), ("fl-nav", "fl-eng"), ("fl-alt", "fl-eng")):
            assert apart(cells[a], cells[bb]), f"{w}x{h} {a} overlaps {bb}"
        for gname, grect in guard.items():
            rects = grect if isinstance(grect, list) else [grect]
            for r in rects:
                if r is None:
                    continue
                for cname, crect in cells.items():
                    assert apart(crect, r), f"{w}x{h} {cname} overlaps {gname}: {crect} vs {r}"
    assert not errors, errors
