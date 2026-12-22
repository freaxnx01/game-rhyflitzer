"""#1946: the Venom J-1648 flies. E by the display mount at Schupfart boards a flying twin on the strip's east end (the
display one keeps its mount), W takes it off, full throttle runs past 150 m/s, N lights the afterburner, the jet voice
plays instead of the Cub's prop, and E stopped on the ground gets back out into the parked car -- after which E by the
Cub's own stand still boards the Cub. Real world file (the airfield is in it), terrain blocked like test_plane.
Slow (Playwright): run in the foreground."""
import json
import math
import re
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from test_carselect import ARGS, MMH_ROUTE, wait_frames
from test_plane import WIND_ROUTE

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
VENOM_AT = (-1020.0, 4700.0)
CUB_STAND = (-1112.0, 4676.0)
RUNWAY_A, RUNWAY_B = (-1523.8, 4700.6), (-1014.3, 4556.7)
# #2132: what the seat view draws now that the Venom has a cockpit -- the opaque cabin, the one glass mesh carrying every
# pane, the gunsight's reticle and the four needles. The exterior, the gear and the afterburner are all hidden from it.
COCKPIT_CALLS = 7
needs_world = pytest.mark.skipif(
    not WORLD.exists() or "flugplatzSchupfart" not in json.loads(WORLD.read_text(encoding="utf-8"))["anchors"]["landmarks"],
    reason="world without the Schupfart airfield (#47)")


def open_page(p, server):
    """The real world with the airfield in it, autoplay allowed so the SFX voices exist and __mm.audio() reports a mix."""
    b = p.chromium.launch(args=ARGS + ["--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.route(WIND_ROUTE, lambda r: r.fulfill(status=404, body=""))   # #2376: no live wind, so the Venom boards on its east-end stand
    page.goto(f"{server}/index.html?advent=0")
    page.wait_for_function("() => window.__mm && window.__mm.sim && window.__mm.venom && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#startbtn", timeout=180000)
    page.wait_for_function("() => window.__mm.audio().ctx === 'running'", timeout=60000)
    wait_frames(page)
    return b, page, errors


def plane(page):
    return page.evaluate("() => window.__mm.plane()")


def plane_sim(page, secs, hold=()):
    return page.evaluate("([s, h]) => window.__mm.planeSim(s, h)", [secs, list(hold)])


def plane_pose(page, **pose):
    return page.evaluate("(p) => window.__mm.planePose(p)", pose)


def audio(page, hold=(), frames=4):
    """The SFX mix after a few real frames with `hold` pressed -- planeSim does not run the sound loop."""
    for k in hold:
        page.keyboard.down(k)
    wait_frames(page, frames)
    state = page.evaluate("() => window.__mm.audio()")
    for k in hold:
        page.keyboard.up(k)
    return state


def sim_with_nitro(page, secs):
    """planeSim with Space and N held, and the nitro state read in the same JS turn -- planeSim clears the keys when it returns."""
    return page.evaluate("(s) => ({ plane: window.__mm.planeSim(s, ['Space', 'KeyN']), nitro: window.__mm.planeNitro() })", secs)


CAM_STEP = "(n) => { for (let i = 0; i < n; i++) window.__mm.camStep(1 / 60); }"


def board_at(page, x, z):
    page.evaluate("([x, z]) => window.__mm.place(x, z, Math.PI / 2)", [x, z])
    wait_frames(page, 2)
    action = page.evaluate("() => window.__mm.keybar().action")
    page.keyboard.press("KeyE")
    wait_frames(page, 2)
    return action


@needs_world
def test_e_by_the_venom_flies_the_jet_with_afterburner_and_back_out(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)

        # E in the car 12 m off the mount boards the flying twin; the display Venom never leaves its stand
        action = board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        boarded = plane(page)
        display = page.evaluate("() => window.__mm.venom()")

        # C cycles the five views; the seat view hides the exterior and draws the cockpit instead (#2132)
        views = []
        for _ in range(5):
            page.evaluate(CAM_STEP, 2)
            views.append({k: plane(page)[k] for k in ("view", "cockpit", "drawCalls")})
            page.keyboard.press("KeyC")
        page.evaluate(CAM_STEP, 2)
        back_to_chase = plane(page)["view"]

        # Space and S take it off the strip
        off = plane_sim(page, 10, ["Space", "KeyS"])

        # full throttle in level flight runs past 150 m/s
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=300, v=100, throttle=1)
        fast = plane_sim(page, 40, ["Space"])

        # the jet voice plays and the prop voice is silent; N multiplies the roar and lights the flame
        dry = audio(page, ["Space"])
        burn = audio(page, ["Space", "KeyN"])
        lit = sim_with_nitro(page, 1)
        endured = sim_with_nitro(page, 10)

        # E stopped on its runway stand gets out into the parked car
        stand = boarded["stand"]
        plane_pose(page, x=stand["x"], z=stand["z"], th=boarded["th"], agl=0, v=0, throttle=0)
        page.keyboard.press("KeyE")
        wait_frames(page, 2)
        out = plane(page)

        # and the next E by the Cub's own stand still boards the Cub, which drones instead of roaring
        cub_action = board_at(page, *CUB_STAND)
        cub = plane(page)
        cub_voice = audio(page, ["Space"])
        b.close()

    assert action == "board", action
    assert boarded["on"] and boarded["kind"] == "venom" and boarded["ground"], boarded
    assert display["visible"] and display["solidsOff"] == 0, display
    nose = math.atan2(RUNWAY_A[1] - RUNWAY_B[1], RUNWAY_A[0] - RUNWAY_B[0])
    assert abs(math.atan2(math.sin(boarded["th"] - nose), math.cos(boarded["th"] - nose))) < 1e-6, boarded["th"]
    assert math.hypot(boarded["x"] - RUNWAY_B[0], boarded["z"] - RUNWAY_B[1]) < 40, boarded

    assert [v["view"] for v in views] == ["chase", "near", "cockpit", "drone", "side"], views
    assert views[2]["cockpit"] and views[2]["drawCalls"] == COCKPIT_CALLS, views[2]
    assert views[0]["drawCalls"] == 3 and views[3]["drawCalls"] == 3, views  # #1994: +1 for the gear, down on the stand
    assert back_to_chase == "chase", back_to_chase

    assert off["ground"] is False, off
    assert fast["v"] > 150, fast

    assert dry["jet"]["whineGain"] + dry["jet"]["roarGain"] > 0, dry["jet"]
    assert dry["prop"]["gain"] == 0, dry["prop"]
    assert burn["jet"]["roarGain"] >= 1.5 * dry["jet"]["roarGain"], (burn["jet"], dry["jet"])
    assert burn["jet"]["rumbleGain"] > 0, burn["jet"]
    assert lit["nitro"]["boost"] and lit["nitro"]["flame"], lit["nitro"]
    assert endured["plane"]["on"], endured["plane"]
    assert endured["nitro"]["boost"] and endured["nitro"]["flame"], endured["nitro"]

    assert out["on"] is False and out["kind"] == "cub", out
    assert out["groups"]["venom"] is False, out["groups"]
    assert cub_action == "board", cub_action
    assert cub["on"] and cub["kind"] == "cub", cub
    assert cub_voice["prop"]["gain"] > 0, cub_voice["prop"]
    assert cub_voice["jet"]["whineGain"] == 0 and cub_voice["jet"]["roarGain"] == 0, cub_voice["jet"]
    assert not errors, errors


SHOWN = """(id) => { const e = document.getElementById(id); if (!e) return false;
  const cs = getComputedStyle(e), b = e.getBoundingClientRect();
  return !e.hidden && cs.display !== 'none' && b.width > 0 && b.height > 0; }"""


@needs_world
def test_the_car_gauges_hide_in_the_venom(server):
    """#2278: in the jet too, Gear and Trip are hidden; Damage stays."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        page.evaluate("() => window.__mm.setDamage(0.3)")   # a damaged car keeps the dmg plate awake (hudfade hides it at 0 %)
        action = board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        page.wait_for_function("() => document.body.classList.contains('planeflight')")
        flying = {k: page.evaluate(SHOWN, k) for k in ("gearplate", "tripplate", "dmgplate")}
        b.close()
    assert action == "board", action
    assert flying == {"gearplate": False, "tripplate": False, "dmgplate": True}, flying
    assert not errors, errors


@needs_world
def test_the_venom_folds_its_gear_in_flight(server):
    """#1994: the flying twin's gear is down on the stand, retracts above 15 m AGL, keeps its state between 10 and
    15 m, extends again below 10 m, stays hidden in the cockpit view and comes back down after a crash or a reboarding.
    A cockpit-view round trip while inside the 10-15 m band must not corrupt that memory either. The display Venom
    on its mount never leaves it and keeps its own two draw calls throughout."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)

        before = page.evaluate("() => window.__mm.venom()")
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        boarded = plane(page)
        # #1994 regression: climbing out at 12 m (within the 10-15 m band, gear still down) and looking at the
        # cockpit must not erase the hysteresis memory -- back in chase the gear has to still read down, since
        # altitude never crossed the 15 m up-threshold
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=12, v=60, vy=5)
        climbing = plane(page)
        page.keyboard.press("KeyC"); page.keyboard.press("KeyC")          # chase -> near -> cockpit
        page.evaluate(CAM_STEP, 2)
        seat_climbing = plane(page)
        for _ in range(3): page.keyboard.press("KeyC")                    # -> drone -> side -> chase
        page.evaluate(CAM_STEP, 2)
        chase_climbing = plane(page)
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=300, v=100, throttle=1)
        high = plane(page)
        page.keyboard.press("KeyC"); page.keyboard.press("KeyC")          # chase -> near -> cockpit
        page.evaluate(CAM_STEP, 2)
        seat = plane(page)
        for _ in range(3): page.keyboard.press("KeyC")                     # -> drone -> side -> chase
        page.evaluate(CAM_STEP, 2)
        chase_high = plane(page)
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=12, v=60, vy=-2)
        low_from_up = plane(page)
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=5, v=60, vy=-2)
        near_ground = plane(page)
        page.evaluate("() => window.__mm.planePose({ x: -1300, z: 4200, agl: 300, v: 100 })")
        page.evaluate("() => window.__mm.planeCrash()")
        crashed = plane(page)
        page.keyboard.press("KeyR"); wait_frames(page, 2)
        page.keyboard.press("KeyE"); wait_frames(page, 2)          # out of the crashed jet, still parked by its stand
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        again = plane(page)
        after = page.evaluate("() => window.__mm.venom()")
        b.close()

    assert before["drawCalls"] == 2 and before["visible"], before
    assert boarded["kind"] == "venom" and boarded["gear"] is True, boarded
    assert climbing["gear"] is True, climbing
    assert seat_climbing["cockpit"] and seat_climbing["gear"] is False, seat_climbing
    assert chase_climbing["view"] == "chase" and chase_climbing["gear"] is True, chase_climbing
    assert high["gear"] is False, high
    assert seat["cockpit"] and seat["drawCalls"] == COCKPIT_CALLS, seat
    assert chase_high["view"] == "chase" and chase_high["gear"] is False and chase_high["drawCalls"] == 2, chase_high
    assert low_from_up["gear"] is False, low_from_up        # 12 m: between 10 and 15, it keeps its state
    assert near_ground["gear"] is True, near_ground
    assert crashed["on"] and crashed["ground"] and crashed["gear"] is True, crashed
    assert again["gear"] is True, again
    assert after["drawCalls"] == 2 and after["visible"], after  # the display Venom stays on its mount
    assert not errors, errors


def needle_angle(transform):
    """'rotate(<a> 150 150)' -> <a> as a float."""
    return float(re.match(r"rotate\(([-\d.]+) 150 150\)", transform).group(1))


@needs_world
def test_jet_dial_plume_and_chase_distance(server):
    """#2015: in the Venom the speedometer reads to 1200 km/h, N held at full throttle shows the afterburner's glow
    and plume, and the chase camera settles closer than the Cub's x1.4 static distance would put it at jet speed."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)

        road_labels = page.evaluate("() => window.__mm.hud()")["labels"]

        action = board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        boarded = plane(page)

        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=300, v=175, throttle=1)
        wait_frames(page, 2)
        jet_hud = page.evaluate("() => window.__mm.hud()")

        page.evaluate(CAM_STEP, 600)  # 10 s of chase-camera easing at v 175, PLANE.cam re-seeded by planePose above
        cam = page.evaluate("() => window.__mm.cam()")
        chase_d = math.hypot(*cam["d"])

        lit = sim_with_nitro(page, 1)
        plume = lit["nitro"]["plume"]
        plane_sim(page, 1, ["Space"])  # N released
        off = page.evaluate("() => window.__mm.planeNitro()")

        stand = boarded["stand"]
        plane_pose(page, x=stand["x"], z=stand["z"], th=boarded["th"], agl=0, v=0, throttle=0)
        page.keyboard.press("KeyE")
        wait_frames(page, 2)
        out_hud = page.evaluate("() => window.__mm.hud()")
        b.close()

    assert action == "board", action
    assert road_labels == ["0", "40", "80", "120", "160", "200", "240"], road_labels

    assert jet_hud["labels"] == ["0", "200", "400", "600", "800", "1000", "1200"], jet_hud["labels"]
    assert jet_hud["dial"] == 1200, jet_hud["dial"]
    expected = -135 + 630 / 1200 * 270  # v 175 m/s * 3.6 = 630 km/h
    assert abs(needle_angle(jet_hud["needle"]) - expected) < 1.5, jet_hud["needle"]

    assert abs(chase_d - 22.75) < 0.6, chase_d

    assert plume == {"glow": True, "len": 2.6}, plume   # #2145: the outer cone is now 2.6 m so its tip ends ahead of the tailplane
    assert off["flame"] is False and off["plume"]["glow"] is False, off

    assert out_hud["labels"] == road_labels, out_hud["labels"]
    assert out_hud["dial"] == 240, out_hud["dial"]
    assert not errors, errors
