"""#2132: the Venom J-1648 has a drawn cockpit. In the seat view a dark panel with four round dials, a reflector
gunsight over the glareshield and the canopy's bow sit around the eye, the nose deck runs out to the pod's nose, the
needles follow speed, throttle and heading on the jet's own scales, and the altitude plate moves into the sky band
under the bow, clear of the panel and the sight. The Cub's own cockpit (#1866/#1927) is untouched.
Real world file (the airfield is in it). Slow (Playwright): run in the foreground."""
import math

import pytest
from playwright.sync_api import sync_playwright

from test_carselect import wait_frames
from test_venom_flight import CAM_STEP, CUB_STAND, VENOM_AT, board_at, needs_world, open_page, plane, plane_pose, plane_sim

# the #planeplate HUD plate's top and bottom edge as NDC y, the same frame cockpitNdc() reports in (test_plane.py)
PLATE_NDC = ("() => { const r = document.getElementById('planeplate').getBoundingClientRect(), h = window.innerHeight;"
             " return { top: 1 - 2 * r.top / h, bottom: 1 - 2 * r.bottom / h }; }")
PLATE_SHOWN = "() => !document.getElementById('planeplate').hidden"   # hud() un-hides it on a real frame, which a slow renderer may owe us
# the two classes a camera-path flight sets for a clean frame (game.js): HUD off, and the toast with it. Only the
# screenshots want this -- the plate the assertions read is measured before it goes on.
CLEAN_FRAME = "() => document.body.classList.add('hud-off', 'campath-play')"

# the reflector glass's own top edge in NDC y: the pane is 0.24 m tall, leaning back 22 degrees, centred 0.05 m over the
# eye line 0.77 m ahead (jetcockpit.js), so its top corner sits 0.161 m up at 0.725 m ahead -- NDC 0.37. The plate has to
# stay over that, not merely over the reticle row cockpitNdc() reports as `sight`.
SIGHT_GLASS_TOP = 0.37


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
def test_the_venom_cockpit_draws_a_panel_a_gunsight_and_a_canopy_bow(server, tmp_path):
    """The four cabin edges land where the spec puts them, the near plane is the cockpit's, and the plate sits in the
    sky band between the bow and the gunsight's glass."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        to_cockpit(page)
        seat = plane(page)
        level_flight(page, -math.pi / 2)
        ndc = page.evaluate("() => window.__mm.cockpitNdc()")
        cam = page.evaluate("() => window.__mm.cam()")
        page.wait_for_function(PLATE_SHOWN, timeout=120000)
        plate = page.evaluate(PLATE_NDC)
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
    assert 0.5 < ndc["topRail"] < 0.8, ndc         # the canopy's bow over the eye, the sky open under it
    assert 0 < ndc["sight"] < 0.2, ndc             # the reticle sits on the horizon in level flight
    assert -0.35 < ndc["noseEnd"] < -0.1, ndc      # the nose deck ends just under the horizon
    assert ndc["topRail"] > plate["top"] > plate["bottom"] > SIGHT_GLASS_TOP, (ndc, plate)
    assert plate["bottom"] > ndc["panelTop"] and plate["bottom"] > ndc["sight"], (ndc, plate)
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
    """Both aircraft report their own cabin edges through the one cockpitNdc() hook, and the Cub keeps the five keys
    and the glareshield plate position it has had since #1927."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        to_cockpit(page)
        level_flight(page, -math.pi / 2)
        jet_classes = page.evaluate("() => document.getElementById('planeplate').className")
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
        cub_plate = page.evaluate(PLATE_NDC)
        cub_classes = page.evaluate("() => document.getElementById('planeplate').className")
        b.close()

    assert "jet" in jet_classes.split() and "cockpit" in jet_classes.split(), jet_classes
    assert cub["kind"] == "cub" and cub["cockpit"], cub
    assert sorted(cub_ndc) == ["cowlEnd", "gaugeTop", "panelTop", "shieldFront", "topRail"], cub_ndc
    assert cub_ndc["panelTop"] < -0.35, cub_ndc
    assert 0.4 < cub_ndc["topRail"] < 0.75, cub_ndc
    assert -0.35 < cub_ndc["cowlEnd"] < -0.1, cub_ndc
    assert cub_ndc["shieldFront"] > cub_plate["top"] > cub_plate["bottom"] > cub_ndc["gaugeTop"], (cub_ndc, cub_plate)
    assert "jet" not in cub_classes.split(), cub_classes          # the Cub's plate keeps the glareshield rule alone
    assert not errors, errors
