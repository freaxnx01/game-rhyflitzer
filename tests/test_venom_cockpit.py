"""#2132: the Venom J-1648 has a drawn cockpit. In the seat view a dark panel with four round dials, a reflector
gunsight over the glareshield and the windscreen's slim arch (#2594: one glass bubble behind it, no bow, rails or rear
arch) sit around the eye, the nose deck runs out to the pod's nose, the
needles follow speed, throttle and heading on the jet's own scales, and the green flight HUD (#2133) draws over the
sight's band while the flight cells hide. The Cub's own cockpit (#1866/#1927) is untouched.
Real world file (the airfield is in it). Slow (Playwright): run in the foreground."""
import math

import pytest
from playwright.sync_api import sync_playwright

from test_carselect import wait_frames
from test_plane import CELL_NDC, PLATE_SHOWN
from test_venom_flight import CAM_STEP, CUB_STAND, VENOM_AT, board_at, needs_world, open_page, plane, plane_pose, plane_sim

# the two classes a camera-path flight sets for a clean frame (game.js): HUD off, and the toast with it. Only the
# screenshots want this -- the plate the assertions read is measured before it goes on.
CLEAN_FRAME = "() => document.body.classList.add('hud-off', 'campath-play')"

# whether the Venom's cockpit view has the green HUD on (game.js stepPlanePlate), and whether the flight
# cells it doubles are hidden by its body class (index.html)
JETHUD_JS = ("() => ({ on: document.body.classList.contains('jethud'),"
             " cellsHidden: ['fl-alt', 'fl-eng', 'fl-hdg'].every(id => getComputedStyle(document.getElementById(id)).display === 'none') })")


def to_cockpit(page):
    """C until the seat view is on -- the view the last aircraft was left in carries over to the next one."""
    for _ in range(len(("chase", "near", "cockpit", "drone", "side")) + 1):
        page.evaluate(CAM_STEP, 2)
        if plane(page)["view"] == "cockpit":
            return
        page.keyboard.press("KeyC")
    pytest.fail("C never reached the cockpit view")


def level_flight(page, th, v=120.0, throttle=0.6):
    plane_pose(page, x=-1300, z=4200, th=th, agl=300, v=v, throttle=throttle)
    plane_sim(page, 0.05)        # a few steps so the needles read the pose
    page.evaluate(CAM_STEP, 3)


@needs_world
def test_the_venom_cockpit_draws_a_panel_a_gunsight_and_a_windscreen_arch(server, tmp_path):
    """The four cabin edges land where the spec puts them, the near plane is the cockpit's, and the green flight
    HUD (#2133) is on with the doubled cells hidden."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        to_cockpit(page)
        seat = plane(page)
        level_flight(page, -math.pi / 2)
        ndc = page.evaluate("() => window.__mm.cockpitNdc()")
        cam = page.evaluate("() => window.__mm.cam()")
        page.wait_for_function(PLATE_SHOWN, timeout=120000)
        hud = page.evaluate(JETHUD_JS)
        page.evaluate(CLEAN_FRAME)                                 # the HUD and the camera toast out of the way, as campath does
        page.evaluate(CAM_STEP, 2)
        page.screenshot(path=str(tmp_path / "venom-cockpit-level.png"))
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=300, v=120, throttle=0.6, roll=30 * math.pi / 180)
        page.evaluate(CAM_STEP, 3)
        page.screenshot(path=str(tmp_path / "venom-cockpit-bank30.png"))
        b.close()

    assert seat["cockpit"] and seat["kind"] == "venom", seat
    assert seat["drawCalls"] == 7, seat            # cabin, panes, reticle, four needles -- the exterior is hidden
    assert cam["near"] == 0.2, cam                 # close enough to draw the cabin around the eye
    assert sorted(ndc) == ["noseEnd", "panelTop", "sight", "topRail"], ndc
    assert -0.7 < ndc["panelTop"] < -0.4, ndc      # the dark panel keeps to the bottom third
    assert 0.5 < ndc["topRail"] < 0.8, ndc         # #2594: the windscreen arch's crown over the eye, the glass bubble open behind it
    assert 0 < ndc["sight"] < 0.2, ndc             # the reticle sits on the horizon in level flight
    assert -0.35 < ndc["noseEnd"] < -0.25, ndc     # the nose deck ends just under the horizon (#2594: lower than #2132's, more world ahead)
    assert hud == {"on": True, "cellsHidden": True}, hud   # #2133: the green HUD on, the cells it doubles hidden
    assert not errors, errors


@needs_world
def test_the_venom_needles_follow_speed_throttle_and_heading_on_the_jets_scales(server):
    """At 175 m/s the airspeed needle reads 35 degrees -- 630 of the jet dial's 1000 km/h on the 270 degree sweep,
    where the Cub's own 200 km/h scale would have pinned it at the stop long before."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        to_cockpit(page)
        level_flight(page, -math.pi / 2, v=40, throttle=0.0)
        slow = plane(page)["gauges"]
        fast = plane_sim(page, 15, ["Space"])["gauges"]            # full throttle, straight on
        level_flight(page, -math.pi / 2, v=175, throttle=1.0)      # the jet's own top speed, 630 km/h
        top = plane(page)["gauges"]
        level_flight(page, -math.pi / 2 + 1.0, v=175, throttle=1.0)   # a radian further round the compass
        turned = plane(page)["gauges"]
        b.close()

    assert set(slow) == {"airspeed", "altitude", "rpm", "compass"}, slow
    assert fast["airspeed"] > slow["airspeed"] + 10, (slow, fast)
    assert fast["rpm"] > slow["rpm"], (slow, fast)
    assert abs(top["airspeed"] - 35.1) < 0.5, top                  # -135 + 270 * 0.63
    assert abs(top["rpm"] - 135) < 1e-6, top                       # the throttle dial reads full at the upper stop
    assert abs(turned["compass"] - top["compass"]) > 50, (top, turned)   # a radian of heading is 57 degrees on the card
    assert not errors, errors


@needs_world
def test_the_cubs_own_cockpit_is_unchanged_next_to_the_jets(server):
    """Both aircraft report their own cabin edges through the one cockpitNdc() hook; the Venom's seat view has
    the green HUD on with the doubled cells hidden, the Cub keeps its cells at the screen edges and no HUD (#2133)."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        to_cockpit(page)
        level_flight(page, -math.pi / 2)
        jet_hud = page.evaluate(JETHUD_JS)
        stand = plane(page)["stand"]
        plane_pose(page, x=stand["x"], z=stand["z"], agl=0, v=0, throttle=0)
        page.keyboard.press("KeyE")                                # out of the jet, into the parked car
        wait_frames(page, 2)
        board_at(page, *CUB_STAND)
        to_cockpit(page)
        cub = plane(page)
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=120, v=25, throttle=0.3)
        plane_sim(page, 0.05)
        page.evaluate(CAM_STEP, 3)
        cub_ndc = page.evaluate("() => window.__mm.cockpitNdc()")
        page.wait_for_function(PLATE_SHOWN, timeout=120000)
        cub_cells = page.evaluate(CELL_NDC)
        cub_hud = page.evaluate(JETHUD_JS)
        b.close()

    assert jet_hud == {"on": True, "cellsHidden": True}, jet_hud
    assert cub["kind"] == "cub" and cub["cockpit"], cub
    assert sorted(cub_ndc) == ["cowlEnd", "gaugeTop", "panelTop", "shieldFront", "topRail"], cub_ndc
    assert cub_ndc["panelTop"] < -0.35, cub_ndc
    assert 0.4 < cub_ndc["topRail"] < 0.75, cub_ndc
    assert -0.35 < cub_ndc["cowlEnd"] < -0.1, cub_ndc
    assert cub_hud == {"on": False, "cellsHidden": False}, cub_hud   # no green HUD in the Cub, and its cells stay
    assert cub_cells["alt"]["bottom"] > cub_ndc["panelTop"] and cub_cells["eng"]["bottom"] > cub_ndc["panelTop"], (cub_ndc, cub_cells)   # #2133: the cells sit at the edges, clear of the panel
    assert cub_cells["alt"]["x"] + cub_cells["alt"]["w"] < cub_cells["nav"]["x"], cub_cells
    assert not errors, errors
