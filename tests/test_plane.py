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
WIND_ROUTE = "https://api.open-meteo.com/**"   # #2183: blocked in every plane test below, so a real reading never makes the takeoff end non-deterministic
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
STAND = (-1112.0, 4676.0)
RUNWAY_A, RUNWAY_B = (-1523.8, 4700.6), (-1014.3, 4556.7)
needs_world = pytest.mark.skipif(not WORLD.exists() or "flugplatzSchupfart" not in json.loads(WORLD.read_text(encoding="utf-8"))["anchors"]["landmarks"],
                                 reason="world without the Schupfart airfield (#47)")


# #2183: with no wind reading (WIND_ROUTE blocked below) boarding always picks runway end 07 (the calm tie-break) --
# the threshold 25 m in from RUNWAY_A, facing along the strip towards RUNWAY_B
def _runway_unit():
    ln = math.hypot(RUNWAY_B[0] - RUNWAY_A[0], RUNWAY_B[1] - RUNWAY_A[1])
    return (RUNWAY_B[0] - RUNWAY_A[0]) / ln, (RUNWAY_B[1] - RUNWAY_A[1]) / ln


_UX, _UZ = _runway_unit()
THRESHOLD_07 = (RUNWAY_A[0] + _UX * 25, RUNWAY_A[1] + _UZ * 25)


def open_page(p, server, errors=None):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720})
    if errors is not None:
        page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route(WIND_ROUTE, lambda r: r.fulfill(status=404, body=""))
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
    assert math.hypot(c["x"] + 1117.3, c["z"] - 4684.8) < 1.0, "the car lands on the apron point itself, no road snap"
    assert math.hypot(c["x"] - STAND[0], c["z"] - STAND[1]) > 8, "#1629: beside the plane, not head-on in front of it"
    assert action == "board"
    assert pl["on"] is True
    assert pl["shown"] is True
    assert pl["drawCalls"] <= 5
    assert math.hypot(pl["car"]["x"] - c["x"], pl["car"]["z"] - c["z"]) < 0.01, "the car stays parked where it was"
    # #2183: no wind reading (blocked by WIND_ROUTE) -- boarding puts the Cub on the 07 threshold, not the apron stand
    assert math.hypot(pl["x"] - THRESHOLD_07[0], pl["z"] - THRESHOLD_07[1]) < 0.5, pl
    assert abs(pl["th"] - HEADING_07) < 1e-6, pl
    assert errors == []


def jump_into(page, query):
    page.keyboard.press("KeyJ")
    page.keyboard.type(query)
    page.keyboard.press("Enter")
    return plane(page)


@needs_world
def test_j_seats_the_player_in_the_cub_or_the_venom_ready_for_take_off(server):
    """J lists both aircraft: the pick parks the car at the airfield and seats the player on the runway, ready to roll."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        cub = jump_into(page, "super cub")
        jet = jump_into(page, "venom (")
        b.close()
    assert cub["on"] is True and cub["kind"] == "cub" and cub["ground"] is True and cub["v"] == 0, cub
    assert math.hypot(cub["x"] - THRESHOLD_07[0], cub["z"] - THRESHOLD_07[1]) < 0.5, cub
    assert math.hypot(cub["car"]["x"] + 1117.3, cub["car"]["z"] - 4684.8) < 1.0, "the car waits where the airfield's own J parks it"
    assert jet["on"] is True and jet["kind"] == "venom" and jet["ground"] is True and jet["v"] == 0, "from the Cub straight into the Venom"
    assert errors == []


FRAMES = "() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))"
HEADING_07 = math.atan2(RUNWAY_B[1] - RUNWAY_A[1], RUNWAY_B[0] - RUNWAY_A[0])


def strip(along, cross=0.0):
    """A point in the runway frame: along from threshold 07, cross to the right of the centreline."""
    ln = math.hypot(RUNWAY_B[0] - RUNWAY_A[0], RUNWAY_B[1] - RUNWAY_A[1])
    ux, uz = (RUNWAY_B[0] - RUNWAY_A[0]) / ln, (RUNWAY_B[1] - RUNWAY_A[1]) / ln
    return RUNWAY_A[0] + ux * along - uz * cross, RUNWAY_A[1] + uz * along + ux * cross


def plane_sim(page, secs, hold=()):
    return page.evaluate("([s, h]) => window.__mm.planeSim(s, h)", [secs, list(hold)])


def plane_pose(page, **pose):
    return page.evaluate("(p) => window.__mm.planePose(p)", pose)


# #2133: the three flight-cell regions' rectangles as NDC y (like cockpitNdc()'s values), with their CSS x/width
CELL_NDC = ("() => { const nd = id => { const r = document.getElementById(id).getBoundingClientRect(), h = window.innerHeight;"
            " return { top: 1 - 2 * r.top / h, bottom: 1 - 2 * r.bottom / h, x: r.x, w: r.width }; };"
            " return { nav: nd('fl-nav'), alt: nd('fl-alt'), eng: nd('fl-eng') }; }")

PLATE_SHOWN = "() => !document.getElementById('planeplate').hidden"   # hud() un-hides it on a real frame; a slow CI renderer may not have drawn one yet


def text(page, sel):
    return page.evaluate("(s) => document.querySelector(s).textContent", sel)


@needs_world
def test_w_takes_off_from_the_grass_and_the_altitude_plate_shows(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        x, z = strip(40)
        plane_pose(page, x=x, z=z, agl=0, th=HEADING_07, v=0)
        taxi = plane_sim(page, 2)
        up = plane_sim(page, 20, ["Space"])
        page.evaluate(FRAMES)
        plate = page.evaluate("() => { const el = document.getElementById('planeplate'); return { hidden: el.hidden, agl: document.getElementById('fl-agl').textContent }; }")
        kmh = text(page, "#kmhplate")
        b.close()
    assert taxi["ground"] is True
    assert up["ground"] is False and up["agl"] > 5, up
    assert plate["hidden"] is False and "m" in plate["agl"], plate   # #2133: the AGL cell carries the height
    assert abs(int(kmh) - round(up["v"] * 3.6)) <= 15, (kmh, up["v"])
    assert errors == []


@needs_world
def test_the_runway_is_the_meadows_grass_in_both_styles(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        jump_to_airfield(page)
        r = page.evaluate("() => window.__mm.runway()")
        assert r["lanes"] == 12 and r["sharesGrassMap"] is True
        assert 1.0 <= r["shades"][0] < r["shades"][1] <= 1.2
        page.evaluate("() => window.__mm.setStyle('smooth')")
        r2 = page.evaluate("() => window.__mm.runway()")
        smooth_grass = page.evaluate("() => '#' + window.__mm.grassColour()")
        assert r2["hasMap"] is False and r2["colour"] == smooth_grass
        b.close()


@needs_world
def test_a_soft_touchdown_on_the_strip_lands_and_off_it_crashes_back_to_the_stand(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=2, th=HEADING_07, v=25, vy=-1.5, roll=0)
        landed = plane_sim(page, 4)
        x, z = strip(250, 100)
        plane_pose(page, x=x, z=z, agl=2, th=HEADING_07, v=25, vy=-1.5, roll=0)
        before = plane(page)["crashes"]
        crashed = plane_sim(page, 4)
        b.close()
    assert landed["last"] == "landed", landed
    assert crashed["last"] == "crash", crashed
    assert crashed["crashes"] == before + 1
    assert crashed["on"] is True
    # #2183: a crash puts it back on the 07 threshold too (the same wind-driven start boarding uses), not the apron stand
    assert math.hypot(crashed["x"] - THRESHOLD_07[0], crashed["z"] - THRESHOLD_07[1]) < 2, crashed
    assert errors == []


@needs_world
def test_e_on_the_stand_gets_out_into_the_parked_car(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        jump_to_airfield(page)
        parked = car(page)
        page.keyboard.press("KeyE")
        plane_sim(page, 1, ["Space"])
        moving = plane(page)
        page.keyboard.press("KeyE")                   # still rolling: stays in
        still_in = plane(page)["on"]
        page.keyboard.press("KeyR")                   # back to the stand, stopped
        page.keyboard.press("KeyE")
        out = plane(page)
        c = car(page)
        b.close()
    assert moving["v"] > 0.5
    assert still_in is True
    assert out["on"] is False
    assert math.hypot(c["x"] - parked["x"], c["z"] - parked["z"]) < 0.01, (c, parked)


SHOWN = """(id) => { const e = document.getElementById(id); if (!e) return false;
  const cs = getComputedStyle(e), b = e.getBoundingClientRect();
  return !e.hidden && cs.display !== 'none' && b.width > 0 && b.height > 0; }"""


@needs_world
def test_the_car_gauges_hide_in_the_cub_and_come_back_in_the_car(server):
    """#2278: Gear and Trip are car readouts; Damage and Altitude stay."""
    with sync_playwright() as p:
        b, page = open_page(p, server)
        page.evaluate("() => window.__mm.setDamage(0.3)")   # a damaged car keeps the dmg plate awake (hudfade hides it at 0 %)
        page.evaluate(FRAMES)
        in_car = {k: page.evaluate(SHOWN, k) for k in ("gearplate", "tripplate", "dmgplate")}
        board(page)
        page.wait_for_function("() => document.body.classList.contains('planeflight')")
        flying = {k: page.evaluate(SHOWN, k) for k in ("gearplate", "tripplate", "dmgplate")}
        plane_sim(page, 1, ["Space"])
        page.keyboard.press("KeyR")                   # back to the stand, stopped (as the stand test)
        page.keyboard.press("KeyE")
        page.wait_for_function("() => !document.body.classList.contains('planeflight')")
        page.evaluate(FRAMES)
        back = {k: page.evaluate(SHOWN, k) for k in ("gearplate", "tripplate", "dmgplate")}
        b.close()
    assert in_car == {"gearplate": True, "tripplate": True, "dmgplate": True}, in_car
    assert flying == {"gearplate": False, "tripplate": False, "dmgplate": True}, flying
    assert back == in_car, back


@needs_world
def test_a_run_with_the_plane_is_not_counted(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        board(page)
        flags = page.evaluate("() => window.__mm.raceFlags()")
        page.keyboard.press("KeyR")
        page.keyboard.press("KeyE")
        page.evaluate("() => window.__mm.finishNow()")
        result = text(page, "#result")
        b.close()
    assert flags["planed"] is True
    assert "with the plane, not counted" in result, result


@needs_world
def test_b_looks_back_in_the_plane(server):
    """#1675: hold B -- the plane's chase cam snaps in front of it, looking back; release -- back behind."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        ahead = "() => { const c = window.__mm.cam(), th = window.__mm.plane().th; return c.d[0] * Math.cos(th) + c.d[2] * Math.sin(th); }"
        looks_back = "() => { const c = window.__mm.cam(), th = window.__mm.plane().th; return c.look[0] * Math.cos(th) + c.look[2] * Math.sin(th); }"
        step = "(n) => { for (let i = 0; i < n; i++) window.__mm.camStep(1 / 60); }"
        page.evaluate(step, 240)               # boarding sits right after a jump cut: let the chase ease in from wherever it was
        behind = page.evaluate(ahead)
        page.keyboard.down("KeyB")
        page.evaluate(step, 1)                 # the snap frame: in front at once, no swing through the plane
        front_snap = page.evaluate(ahead)
        snap_look = page.evaluate(looks_back)
        page.evaluate(step, 30)
        front_held = page.evaluate(ahead)
        held_look = page.evaluate(looks_back)
        page.keyboard.up("KeyB")
        page.evaluate(step, 1)                 # snapped back behind at once
        behind_again = page.evaluate(ahead)
        b.close()
    assert behind < -5, behind
    assert front_snap > 5, front_snap
    assert snap_look < 0, snap_look
    assert front_held > 5, front_held
    assert held_look < 0, held_look
    assert behind_again < -5, behind_again
    assert errors == []


@needs_world
def test_ctrl_y_hides_the_plane_and_it_cannot_be_boarded(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_to_airfield(page)
        before = plane(page)
        page.keyboard.press("Control+y")
        after = plane(page)
        b.close()
    assert before["shown"] is True and before["near"] is True
    assert after["shown"] is False and after["near"] is None
    assert errors == []


@needs_world
def test_c_cycles_the_plane_views_and_the_cockpit_hides_the_hull(server):
    """#1676: C steps chase, near, cockpit, drone, side and wraps, Shift+C goes back; the cockpit sits on the pilot's
    seat with the hull round the eye hidden and banks with the plane, and leaving puts the Cub and a level horizon back."""
    errors = []
    step = "(n) => { for (let i = 0; i < n; i++) window.__mm.camStep(1 / 60); }"
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        car_view = page.evaluate("() => window.__mm.cam().view")
        seen, toasts = [plane(page)["view"]], []
        for _ in range(5):
            page.keyboard.press("KeyC")
            page.evaluate(step, 2)
            seen.append(plane(page)["view"])
            toasts.append(text(page, "#toast"))
        assert seen == ["chase", "near", "cockpit", "drone", "side", "chase"], seen
        assert "Cockpit" in toasts[1], toasts
        page.keyboard.press("Shift+KeyC")      # backwards from chase wraps to the side view
        page.evaluate(step, 2)
        assert plane(page)["view"] == "side", plane(page)
        for _ in range(2):                     # side -> drone -> cockpit, backwards
            page.keyboard.press("Shift+KeyC")
            page.evaluate(step, 2)
        inside, eye = plane(page), page.evaluate("() => window.__mm.cam()")
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=120, th=HEADING_07, v=25, roll=0.5)
        page.evaluate(step, 2)
        banked = page.evaluate("() => window.__mm.cam().up")
        page.evaluate(step, 2)
        plane_pose(page, x=STAND[0], z=STAND[1], agl=0, th=HEADING_07, v=0)
        page.keyboard.press("KeyE")            # back into the car: the Cub whole again, the horizon level
        page.evaluate(step, 2)
        out, after = plane(page), page.evaluate("() => window.__mm.cam()")
        b.close()
    assert inside["view"] == "cockpit" and inside["cockpit"] is True, inside
    assert inside["drawCalls"] == 10, inside                    # #1866: the cabin, its skylight pane, four needles and the propeller; #1952: plus the airframe (its tail group only), the struts and gear, the wheels
    assert math.hypot(eye["d"][0], eye["d"][2]) < 2 and 0 < eye["d"][1] < 3, eye   # the eye sits in the cabin, not behind the plane
    assert abs(banked[1]) < 0.95, banked                        # the horizon tilts with the bank
    assert out["on"] is False and out["cockpit"] is False, out
    assert after["up"] == [0, 1, 0], after
    assert after["view"] == car_view, after                     # the car kept the view it was parked in
    assert errors == []


@needs_world
def test_the_cockpit_look_around_keeps_the_tail_and_the_struts(server):
    """#1952: from the seat only the hull round the eye and the greenhouse are hidden -- the rear fuselage with the tail
    (the airframe's second draw group), the struts and the gear stay, so a look back or sideways sees a whole Cub; B turns
    the eye to the tail, and leaving the view puts every part back."""
    errors = []
    step = "(n) => { for (let i = 0; i < n; i++) window.__mm.camStep(1 / 60); }"
    looks_back = "() => { const c = window.__mm.cam(), th = window.__mm.plane().th; return c.look[0] * Math.cos(th) + c.look[2] * Math.sin(th); }"
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        whole = plane(page)["parts"]
        for _ in range(2):                     # chase -> near -> cockpit
            page.keyboard.press("KeyC")
            page.evaluate(step, 2)
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=120, th=HEADING_07, v=25)
        page.evaluate(step, 2)
        seat = plane(page)
        ahead = page.evaluate(looks_back)
        page.keyboard.down("KeyB")
        page.evaluate(step, 2)
        back, near = page.evaluate(looks_back), page.evaluate("() => window.__mm.cam().near")
        page.keyboard.up("KeyB")
        page.evaluate(step, 2)
        plane_pose(page, x=STAND[0], z=STAND[1], agl=0, th=HEADING_07, v=0)
        page.keyboard.press("KeyE")
        page.evaluate(step, 2)
        out = plane(page)["parts"]
        b.close()
    assert whole == {"hull": True, "tail": True, "glass": True, "metal": True, "tyres": True, "prop": True}, whole
    assert seat["cockpit"] is True, seat
    assert seat["parts"] == {"hull": False, "tail": True, "glass": False, "metal": True, "tyres": True, "prop": True}, seat["parts"]
    assert ahead > 0.9, ahead
    assert back < -0.9, back                                    # B: straight back at the tail
    assert near == 0.2, near                                    # still the cockpit's near plane, nothing of the cabin cut away
    assert out == whole, out
    assert errors == []


@needs_world
def test_the_cockpit_has_a_low_panel_live_gauges_and_a_skylight(server):
    """#1866: in the cockpit the cream panel stays in the bottom third, the windshield's top rail sits in the upper half
    with the skylight above it, the cowl ends just under the horizon, and the four needles follow speed, rpm and heading."""
    errors = []
    step = "(n) => { for (let i = 0; i < n; i++) window.__mm.camStep(1 / 60); }"
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        for _ in range(2):                     # chase -> near -> cockpit
            page.keyboard.press("KeyC")
            page.evaluate(step, 2)
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=120, th=HEADING_07, v=25)
        plane_sim(page, 0.05)              # a few steps so the needles read the pose; level, throttle closed
        page.evaluate(step, 2)
        cam = page.evaluate("() => window.__mm.cam()")
        ndc = page.evaluate("() => window.__mm.cockpitNdc()")
        page.wait_for_function(PLATE_SHOWN, timeout=120000)
        cells = page.evaluate(CELL_NDC)
        g1 = plane(page)["gauges"]
        plane_pose(page, x=x, z=z, agl=120, th=HEADING_07 + 1.0, v=40)
        plane_sim(page, 1, ["Space"])       # faster, turned a radian, the throttle open
        page.evaluate(step, 2)
        g2 = plane(page)["gauges"]
        page.keyboard.press("KeyC")            # on to the drone view: the near plane goes back out
        page.evaluate(step, 2)
        near_out = page.evaluate("() => window.__mm.cam().near")
        page.wait_for_function(PLATE_SHOWN, timeout=120000)
        cells_out = page.evaluate(CELL_NDC)
        page.keyboard.press("Shift+KeyC")      # back into the cockpit, then out of the plane altogether
        page.evaluate(step, 2)
        plane_pose(page, x=STAND[0], z=STAND[1], agl=0, th=HEADING_07, v=0)
        page.keyboard.press("KeyE")
        page.evaluate(step, 2)
        near_car = page.evaluate("() => window.__mm.cam().near")
        b.close()
    assert cam["near"] == 0.2, cam
    assert ndc["panelTop"] < -0.35, ndc                         # the panel keeps to the bottom third
    assert 0.4 < ndc["topRail"] < 0.75, ndc                     # the top rail in the upper half, skylight above it
    assert -0.35 < ndc["cowlEnd"] < -0.1, ndc                   # the nose ends just under the horizon
    assert cells["alt"]["bottom"] > ndc["panelTop"] and cells["eng"]["bottom"] > ndc["panelTop"], (ndc, cells)   # #2133: the cells sit at the screen edges, clear of the panel in the cockpit too
    assert cells["alt"]["x"] + cells["alt"]["w"] < cells["nav"]["x"], cells     # left cell left of the top-centre one
    assert abs(cells_out["alt"]["top"] - cells["alt"]["top"]) < 1, (cells, cells_out)   # and every view keeps them in the same place -- the cockpit rule is gone
    assert set(g1) == {"airspeed", "altitude", "rpm", "compass"}, g1
    assert g2["airspeed"] > g1["airspeed"] + 10, (g1, g2)
    assert g2["compass"] != g1["compass"], (g1, g2)
    assert g2["rpm"] > g1["rpm"], (g1, g2)
    assert near_out == 0.5, near_out
    assert near_car == 0.5, near_car                            # and back in the car it stays out
    assert errors == []


@needs_world
def test_n_boosts_the_cub_endlessly_with_a_flame(server):
    """#1948: a held N boosts for as long as it is held -- the take-off roll is faster, the boost keeps running after
    10 s, a blue flame shows (never in the cockpit), the HUD row is hidden while flying and the car's tank is untouched."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        page.wait_for_function("() => window.__mm.plane().on", timeout=120000)   # boarded, not the HUD row
        page.evaluate(FRAMES)                                                    # let hud() hide the nitro row
        row_hidden = page.evaluate("() => window.__mm.planeNitro().shown")
        car_before = page.evaluate("() => window.__mm.nitroTank()")
        x, z = strip(40)
        plane_pose(page, x=x, z=z, agl=0, th=HEADING_07, v=0)
        plain = plane_sim(page, 2, ["Space"])
        plane_pose(page, x=x, z=z, agl=0, th=HEADING_07, v=0)
        boosted = plane_sim(page, 2, ["Space", "KeyN"])
        car_after = page.evaluate("() => window.__mm.nitroTank()")
        page.keyboard.down("KeyN")                 # held for real: planeSim lets go of its own keys when it returns, and the loop's next frame would then read N as released
        plane_sim(page, 10, ["Space"])              # endless: ten seconds of holding N, the throttle open
        ten = page.evaluate("() => window.__mm.planeNitro()")
        plane_sim(page, 0.1)
        flaming = page.evaluate("() => window.__mm.planeNitro()")
        page.keyboard.press("KeyC")                # chase -> near -> cockpit: from the seat the flame stays out of the picture
        page.keyboard.press("KeyC")
        plane_sim(page, 0.1)
        inside = page.evaluate("() => window.__mm.planeNitro()")
        page.keyboard.up("KeyN")
        plane_sim(page, 0.1)
        cold = page.evaluate("() => window.__mm.planeNitro()")
        plane_pose(page, x=STAND[0], z=STAND[1], agl=0, th=HEADING_07, v=0)
        page.keyboard.press("KeyE")                # back in the car: the row goes by the car's rule again
        page.evaluate(FRAMES)
        out = page.evaluate("() => ({ ...window.__mm.nitroTank(), flame: window.__mm.planeNitro().flame })")
        b.close()
    assert row_hidden is False, row_hidden                          # the HUD nitro row is hidden while flying
    assert boosted["v"] > plain["v"] + 1, (plain["v"], boosted["v"])  # 1.5x thrust shortens the take-off roll
    assert car_after["level"] == car_before["level"], (car_before, car_after)   # flying never touches the car's tank
    assert ten["boost"] is True and ten["flame"] is True, ten        # after 10 s of holding N it is still boosting
    assert flaming["boost"] is True and flaming["flame"] is True, flaming
    assert inside["boost"] is True and inside["flame"] is False, inside
    assert cold["boost"] is False and cold["flame"] is False, cold
    assert out["shown"] == out["on"], out                            # out of the plane the row follows the mode again
    assert out["flame"] is False, out
    assert errors == []


@needs_world
def test_j_in_the_plane_beams_it_into_the_air_over_the_target(server):
    """#1945: J while flying keeps the plane flying, 150 m over the target, at cruise, facing it."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        parked = plane(page)["car"]
        page.keyboard.press("KeyJ")
        page.keyboard.type("münst")
        page.keyboard.press("Enter")
        after = plane(page)
        flown = page.evaluate("() => window.__mm.planeSim(5)")
        b.close()
    assert after["on"] is True and after["ground"] is False, after
    assert 140 <= after["agl"] <= 160, after
    assert abs(after["v"] - 28) < 1, after
    assert flown["on"] is True and flown["ground"] is False and flown["stalled"] is False, flown
    assert flown["agl"] > 100, flown
    assert after["car"] == parked
    assert errors == []


@needs_world
def test_a_held_pull_loops_and_a_held_bank_key_rolls_the_cub(server):
    """#1939: a held ↓ carries the Cub over the top, with the Looping! toast; a held → rolls it through.
    #2373: the pull first sits 1.5 s at the climb stop; #2374: letting go on its back half-rolls it upright."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=250, v=48, throttle=1)
        climb = plane_sim(page, 1.2, ["ArrowDown"])  # at the stop, still a climb
        plane_pose(page, x=x, z=z, agl=250, v=48, throttle=1)
        page.keyboard.down("ArrowDown")              # held for real: planeSim lets go of its own keys, a live frame between calls would end the loop
        pulled = plane_sim(page, 2.5)
        toast = text(page, "#toast")
        over = plane_sim(page, 1.5)                  # still held: over the top
        page.keyboard.up("ArrowDown")
        out = plane_sim(page, 5)                     # let go on its back
        plane_pose(page, x=x, z=z, agl=250, v=45, throttle=0.6)
        rolled = plane_sim(page, 2.4, ["ArrowRight"])   # ~1.75 s to the roll, then it spins
        released = plane_sim(page, 4)
        b.close()
    assert abs(climb["pitch"] - 0.35) < 1e-6, climb            # held at the climb stop, no loop yet
    assert pulled["pitch"] > 0.35, pulled                      # past pitchMax: in the loop
    assert "Looping" in toast, toast
    assert over["pitch"] > math.pi / 2, over                   # on its back over the top
    assert abs(out["pitch"]) <= 0.35 and abs(out["roll"]) < 0.1, out   # rolled upright and flying on
    assert abs(rolled["roll"]) > 0.7, rolled                   # past the usual bank clamp
    assert abs(released["roll"]) < 0.1, released               # level again after the release
    assert errors == []


@needs_world
def test_releasing_the_bank_key_upside_down_keeps_the_cub_inverted(server):
    """#2580: → let go on its back stays there, ↓ then lowers the nose, → again rolls it upright."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=300, v=45, throttle=0.8)
        plane_sim(page, 2.9, ["ArrowRight"])           # about 173° of roll
        inverted = plane_sim(page, 5)
        pulled = plane_sim(page, 0.5, ["ArrowDown"])
        plane_sim(page, 1.3, ["ArrowRight"])
        upright = plane_sim(page, 5)
        b.close()
    assert abs(abs(inverted["roll"]) - math.pi) < 0.1, inverted
    assert inverted["ground"] is False and inverted["agl"] > 200, inverted
    assert pulled["pitch"] < inverted["pitch"] - 0.2, pulled
    assert abs(upright["roll"]) < 0.1, upright
    assert errors == []


@needs_world
def test_a_bank_key_leaves_a_loop(server):
    """#2374 (replaces #2339's roll inside the loop): left/right during a loop ends it and banks the Cub that way."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=250, v=48, throttle=1)
        page.keyboard.down("ArrowDown")                        # held for real, as above
        pulled = plane_sim(page, 2.5)                          # into the loop
        turned = plane_sim(page, 1.0, ["ArrowRight"])          # → in the loop, the pull still held
        page.keyboard.up("ArrowDown")
        b.close()
    assert pulled["pitch"] > 0.35, pulled                     # in the loop
    assert turned["pitch"] <= 0.35 + 1e-6, turned              # out of it, the nose back at the climb stop or lower
    assert turned["roll"] > 0.3, turned                        # banked right
    assert errors == []


@needs_world
def test_a_steep_dive_reaches_about_70_degrees_and_gains_speed(server):
    """#2340: a held ↑ pushes the nose down to about 70°, well past the old 20° pitchMax, and the Cub speeds up."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=500, v=30, throttle=0.6)
        dived = plane_sim(page, 3, ["ArrowUp"])
        b.close()
    assert -1.23 <= dived["pitch"] <= -1.1, dived
    assert dived["v"] > 40, dived
    assert errors == []


# #2140: the Fridolinsbrücke's stone deck runs along (UX, UZ) from the first to the third pier; MID is the gap between the first two piers.
# The test world has no terrain: water at 0, bed at -6, deck 0.3, its parapet boxes solid from -1.2, and the Venom's fin from 2.3 m under that.
BRIDGE_AXIS = (0.946, 0.324)
BRIDGE_GAP = (-1371.6, 490.5)


def _across_the_bridge(page, agl, under=True):
    """Pose the Venom 40 m before the deck line, on the river line between two piers, flying across it at 60 m/s (the Venom sinks below ~45), and sim 1.6 s."""
    ax, az = BRIDGE_AXIS
    nx, nz = -az, ax
    crashes = plane(page)["crashes"]
    plane_pose(page, x=BRIDGE_GAP[0] - 40 * nx, z=BRIDGE_GAP[1] - 40 * nz, agl=agl, v=60, vy=0, th=math.atan2(nz, nx), throttle=0.8, under=under)
    after = plane_sim(page, 1.6)
    return after, after["crashes"] - crashes, (after["x"] - BRIDGE_GAP[0]) * nx + (after["z"] - BRIDGE_GAP[1]) * nz


@needs_world
def test_the_venom_flies_under_the_fridolinsbruecke(server):
    """#2140: the deck is not the ground below it -- low between two piers the Venom passes under, 2 m higher, where its fin would strike the underside, it hits the deck."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        under, under_crashes, under_past = _across_the_bridge(page, 1.5)
        higher, higher_crashes, _ = _across_the_bridge(page, 3.5)
        b.close()
    assert under_crashes == 0 and under["dmg"] == 0, under
    assert under["on"] is True and under["ground"] is False and under["agl"] > 0, under
    assert under_past > 10, f"past the deck line: {under_past}"
    assert higher_crashes > 0 or higher["dmg"] > 0, higher
    assert errors == []


# #2602: the top-centre flight cells (#fl-nav inside #planeplate) must sit below whatever #tc shows at the top
# centre -- the key bar, the checkpoint arrow/distance/name, the toast -- never on top of it. Boards the Venom so
# #fl-hdg gives #fl-nav a real width (the Cub's #fl-nav holds only the wind cell, which is empty with the wind
# route blocked).
OVERLAP_JS = """() => { const tc = document.getElementById('tc');
  const nav = document.getElementById('fl-nav').getBoundingClientRect();
  const hit = [];
  for (const ch of ['keybar', 'arrow', 'dist', 'cpname'].map(id => document.getElementById(id))) {   // the fixed top-centre group
    const cs = getComputedStyle(ch);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;   // the key bar's faded ghost still shows, so it counts
    const r = ch.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const overlap = !(nav.right <= r.left || r.right <= nav.left || nav.bottom <= r.top || r.bottom <= nav.top);
    if (overlap) hit.push(ch.id || ch.tagName);
  }
  return { hit, nav: { x: nav.x, y: nav.y, w: nav.width, h: nav.height }, vh: innerHeight }; }"""


def _board_venom_and_read_overlap(page):
    jump_into(page, "venom (")
    page.wait_for_function(PLATE_SHOWN, timeout=120000)
    page.evaluate(FRAMES)
    return page.evaluate(OVERLAP_JS)


@needs_world
def test_the_flight_cells_never_cover_the_key_bar_or_the_arrow(server):
    """#2602: #fl-nav sits below whatever #tc shows (key bar, checkpoint arrow/distance/name, toast), never on
    top of it, at desktop 1280x720 and 1920x1200."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        res_1280 = _board_venom_and_read_overlap(page)
        # the tester's shot: the faded key bar after its 30 s -- hold the ghost class (stepKeybar re-toggles it every frame)
        page.evaluate("() => { const k = document.getElementById('keybar'); const hold = () => { if (!k.classList.contains('ghost')) k.classList.add('ghost'); }; new MutationObserver(hold).observe(k, { attributes: true, attributeFilter: ['class'] }); hold(); }")
        page.wait_for_timeout(1200)
        page.evaluate(FRAMES)
        res_ghost = page.evaluate(OVERLAP_JS)
        ctx = b.new_context(viewport={"width": 1920, "height": 1200}, locale="en-US")
        p2 = ctx.new_page()
        p2.on("pageerror", lambda e: errors.append(str(e)))
        p2.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        p2.route(WIND_ROUTE, lambda r: r.fulfill(status=404, body=""))
        p2.goto(f"{server}/index.html?advent=0")
        p2.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        p2.click("#startbtn", timeout=180000)
        res_1920 = _board_venom_and_read_overlap(p2)
        ctx.close()
        b.close()
    for vp, res in (("1280x720", res_1280), ("1280x720 faded key bar", res_ghost), ("1920x1200", res_1920)):
        assert res["hit"] == [], f"{vp}: #fl-nav overlaps a #tc child {res['hit']}; #fl-nav rect {res['nav']}"
        assert res["nav"]["y"] < 0.3 * res["vh"], f"{vp}: #fl-nav pushed down into the picture {res['nav']}"   # not by the toast or the name rows
    assert errors == []
