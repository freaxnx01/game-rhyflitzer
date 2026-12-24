"""#2140: the aircraft carrier in the Rhine at Sisslerfeld -- built in code the first time a plane is boarded (like the
Venom twin), standing on the water with its flight deck 16 m up, four arrestor wires and the parked Venoms. Real world
(the Rhine and the airfield are in it), terrain blocked like test_plane. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_plane import board, jump_into, needs_world, open_page, plane, plane_pose, plane_sim

STERN_X, STERN_Z = 850 - 267 / 2, -524.5   # the stern centre: the carrier lies east-west, bow to the east
DECK_Y = 5.5 + 16   # the water level at berth B plus the Essex freeboard (carrier.js deckY)


def carrier(page):
    return page.evaluate("() => window.__mm.carrier()")


@needs_world
def test_carrier_builds_lazily_and_stands_on_the_water(server):
    """Before anyone flies there is no carrier at all; boarding the Venom builds it once, shows it, with its four wires,
    its parked jets and the deck top at the water level plus the freeboard."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        before = carrier(page)
        jump_into(page, "Venom (ready")
        after = carrier(page)
        b.close()
    assert before == {"built": False, "shown": False, "active": False}, before
    assert after["built"] is True and after["shown"] is True, after
    assert after["wires"] == 4 and after["parked"] >= 2, after
    assert abs(after["deckY"] - DECK_Y) < 0.6, after
    assert errors == []


@needs_world
def test_shown_only_while_flying(server):
    """The carrier is in sight while a plane is boarded, gone again once the player leaves the plane, and 1952 never shows it."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        flying = carrier(page)
        page.evaluate("() => window.__mm.planeCrash()")   # back on the stand, stopped
        page.keyboard.press("KeyE")
        left = carrier(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        jump_into(page, "Venom (ready")
        era = carrier(page)
        b.close()
    assert flying["shown"] is True and flying["active"] is True, flying
    assert left["shown"] is False and left["active"] is False, left
    assert era["shown"] is False and era["active"] is False, era
    assert errors == []


@needs_world
def test_cub_lands_freely_on_the_deck(server):
    """A soft Cub touchdown on the planks is a landing on the deck (y = the deck's top), not a crash into the hull."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        before = plane(page)["crashes"]
        plane_pose(page, x=STERN_X + 20, z=STERN_Z, agl=2, v=25, vy=-1.5, th=0, throttle=0)   # the strip test's soft touchdown (a throttle-0 Cub at 20 m/s sinks faster than the 5 m/s crash limit)
        end = plane_sim(page, 12, ["AltLeft"])
        b.close()
    assert end["ground"] is True and end["last"] == "landed", end
    assert abs(end["y"] - DECK_Y) < 0.6, end
    assert STERN_X < end["x"] < STERN_X + 267 and abs(end["z"] - STERN_Z) < 16.5, end
    assert end["crashes"] == before, end
    assert errors == []


@needs_world
def test_flying_into_the_hull_side_is_a_crash(server):
    """Below the deck, the hull is a wall: a Cub flying into it from the west crashes."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        before = plane(page)["crashes"]
        ground_y = plane_pose(page, x=STERN_X - 60, z=STERN_Z, agl=0)["y"]   # the water there, to pose at y 15
        plane_pose(page, x=STERN_X - 60, z=STERN_Z, agl=15 - ground_y, v=40, vy=0, th=0, throttle=1)
        after = plane_sim(page, 3)
        b.close()
    assert after["crashes"] == before + 1, after
    assert errors == []


def toast_text(page):
    return page.evaluate("() => window.__mm.toast().text")


def on_deck_pose(page, along, **pose):
    """Pose the Venom `along` metres from the stern on the centre line (the hook sits 6 m behind the gear)."""
    return plane_pose(page, x=STERN_X + along + 6, z=STERN_Z, th=0, **pose)


@needs_world
def test_venom_catches_a_wire_and_stops_hard(server):
    """The hook crosses a wire on the touchdown: the toast names it, the jet stops within about a second and a few
    metres, still on the deck, no crash."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        before = plane(page)["crashes"]
        start = on_deck_pose(page, 33, agl=0.1, v=45, vy=-1, throttle=0)
        mid = plane_sim(page, 1.3)
        toast = toast_text(page)
        end = plane_sim(page, 0.7)
        info = carrier(page)
        b.close()
    import re
    assert re.match(r"Wire [1-4] caught!", toast), toast
    assert mid["v"] < 0.5 and mid["ground"] is True, mid
    assert end["crashes"] == before and end["last"] != "crash", end
    assert 0 < end["x"] - start["x"] < 35, (start, end)
    assert info["trap"] is None and info["bolter"] is False, info
    assert errors == []


@needs_world
def test_venom_past_the_wires_is_a_bolter_and_rolls_off_without_throttle(server):
    """Touching down past the last wire is a bolter: the deck does not brake it even with the brake held, so it rolls
    off the bow into the water; with the throttle it flies off past the bow instead."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        before = plane(page)["crashes"]
        on_deck_pose(page, 100, agl=0.1, v=40, vy=-1, throttle=0)
        plane_sim(page, 0.4, ["AltLeft"])
        toast = toast_text(page)
        flag = carrier(page)["bolter"]
        end = plane_sim(page, 12, ["AltLeft"])
        on_deck_pose(page, 100, agl=0.1, v=40, vy=-1, throttle=0)
        up = plane_sim(page, 4, ["Space", "ArrowDown"])
        b.close()
    assert toast == "Bolter – go around!", toast
    assert flag is True, flag
    assert end["crashes"] == before + 1, end
    assert up["ground"] is False and up["x"] > STERN_X + 267, up
    assert errors == []


@needs_world
def test_venom_from_the_east_never_catches(server):
    """Landing against the carrier's heading (from the bow end, nose west) the hook catches nothing: a bolter."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        plane_pose(page, x=STERN_X + 150, z=STERN_Z, agl=0.3, v=45, vy=-1, th=3.141592653589793, throttle=0)
        plane_sim(page, 1.5)
        toast = toast_text(page)
        info = carrier(page)
        b.close()
    assert toast == "Bolter – go around!", toast
    assert info["trap"] is None, info
    assert errors == []


@needs_world
def test_hook_lowers_near_the_carrier(server):
    """The hook is up at the airfield stand and down 60 m over the water beside the carrier."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        at_stand = carrier(page)["hook"]
        plane_pose(page, x=300, z=-524.5, agl=60, v=40, vy=0, th=0, throttle=0.6)
        near = carrier(page)["hook"]
        b.close()
    assert at_stand is False and near is True, (at_stand, near)
    assert errors == []


@needs_world
def test_takeoff_roll_from_the_deck_is_no_bolter_and_still_brakes(server):
    """A roll that did not start with a touchdown from the air (standing past the wires) gets no verdict: no bolter
    toast or flag under throttle, and the brake still slows the jet afterwards."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        on_deck_pose(page, 150, agl=0, v=0, throttle=0)
        fast = plane_sim(page, 2, ["Space"])
        flag = carrier(page)["bolter"]
        toast = toast_text(page)
        on_deck_pose(page, 150, agl=0, v=12, throttle=0)   # rolling at 12 m/s with the throttle closed
        braked = plane_sim(page, 1.5, ["AltLeft"])
        braked_flag = carrier(page)["bolter"]
        b.close()
    assert fast["v"] > 5 and flag is False and toast != "Bolter – go around!", (fast, flag, toast)
    assert braked["v"] < 11 and braked_flag is False, braked
    assert errors == []


def land_and_stop_on_deck(page, kind):
    """Bring the Venom (caught wire) or the Cub (free landing, brake held) to rest on the deck."""
    if kind == "venom":
        on_deck_pose(page, 33, agl=0.1, v=45, vy=-1, throttle=0)
        return plane_sim(page, 2)
    plane_pose(page, x=STERN_X + 20, z=STERN_Z, agl=2, v=25, vy=-1.5, th=0, throttle=0)
    return plane_sim(page, 12, ["AltLeft"])


def catapult_launch(server, kind):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        if kind == "venom":
            jump_into(page, "Venom (ready")
        else:
            board(page)
        before = plane(page)["crashes"]
        rest = land_and_stop_on_deck(page, kind)
        page.keyboard.press("KeyK")
        armed = plane(page)
        end = plane_sim(page, 6, ["Space"])
        b.close()
    assert rest["ground"] is True and rest["v"] < 0.5, rest
    assert armed["x"] > STERN_X + 160 and abs(armed["z"] - (STERN_Z - 6)) < 1, armed   # K put it on the catapult line
    assert end["ground"] is False and end["x"] > STERN_X + 267, end   # airborne east of the bow
    assert end["crashes"] == before and end["last"] != "crash", end
    return end


@needs_world
def test_catapult_launches_the_venom_off_the_bow(server):
    """After a caught wire K puts the jet on the catapult; with full throttle it is flung off the bow and flies."""
    end = catapult_launch(server, "venom")
    assert end["v"] >= 48, end


@needs_world
def test_catapult_launches_the_cub_too(server):
    """The same for the Cub after a free landing."""
    end = catapult_launch(server, "cub")
    assert end["v"] >= 23, end


@needs_world
def test_k_does_nothing_off_the_deck(server):
    """K in the air and on the runway changes nothing and arms no catapult."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        on_runway = plane(page)
        page.keyboard.press("KeyK")
        runway_after = plane(page)
        plane_pose(page, x=STERN_X + 100, z=STERN_Z, agl=60, v=60, th=0, throttle=0.6)
        air = plane(page)
        page.keyboard.press("KeyK")
        air_after = plane(page)   # the live loop keeps flying it a little: compare the state, not the exact position
        cat = page.evaluate("() => window.__mm.carrier().cat")
        b.close()
    assert runway_after["x"] == on_runway["x"] and runway_after["z"] == on_runway["z"], (on_runway, runway_after)
    assert air_after["ground"] is False and air_after["agl"] > 30 and abs(air_after["z"] - air["z"]) < 5, (air, air_after)
    assert not cat, cat
    assert errors == []


@needs_world
def test_leaving_or_resetting_clears_the_carrier_state(server):
    """R mid-catapult and E after a trap leave trap, bolter and cat cleared, and the carrier is hidden after E."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        land_and_stop_on_deck(page, "venom")
        page.keyboard.press("KeyK")
        armed = carrier(page)
        page.keyboard.press("KeyR")
        after_r = carrier(page)
        on_deck_pose(page, 33, agl=0.1, v=45, vy=-1, throttle=0)
        plane_sim(page, 0.3)
        mid_trap = carrier(page)
        plane_sim(page, 1.7)
        page.keyboard.press("KeyE")
        after_e = carrier(page)
        b.close()
    assert armed["cat"] is True, armed
    assert after_r["cat"] is False and after_r["trap"] is None and after_r["bolter"] is False, after_r
    assert mid_trap["trap"] is not None, mid_trap
    assert after_e["cat"] is False and after_e["trap"] is None and after_e["bolter"] is False and after_e["shown"] is False, after_e
    assert errors == []


@needs_world
def test_touchdown_that_would_hop_still_gets_the_hook(server):
    """Final review I1: a touchdown at 50 m/s, and one at 45 m/s with the nose held up, both reach a wire (or are a
    bolter) -- the jet never lifts off again unjudged and rolls on with the brakes."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        results = []
        for v, hold in ((50, []), (45, ["ArrowDown"])):
            on_deck_pose(page, 10, agl=0.1, v=v, vy=-1, throttle=0)
            plane_sim(page, 0.15)   # the touchdown; the nose is pulled up only after it (a held pull would just flare the jet)
            seen = False
            for _ in range(8):
                plane_sim(page, 0.15, hold)
                seen = seen or carrier(page)["trap"] is not None or carrier(page)["bolter"]
            results.append((v, seen, plane_sim(page, 2, hold)))
        b.close()
    for v, seen, end in results:
        assert seen, (v, end)
        assert end["ground"] is True and end["v"] < 0.5 or end["ground"] is False, (v, end)
    assert errors == []


@needs_world
def test_catapult_hint_says_k_first_and_k_then_space_launches(server):
    """Final review I2: the hint names the working order; K then hold Space launches."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        land_and_stop_on_deck(page, "venom")
        plane_sim(page, 1.6)
        hint = toast_text(page)
        page.keyboard.press("KeyK")
        end = plane_sim(page, 6, ["Space"])
        b.close()
    assert hint == "Catapult: K, then full throttle", hint
    assert end["ground"] is False and end["x"] > STERN_X + 267, end
    assert errors == []


@needs_world
def test_a_j_beam_clears_the_catapult(server):
    """Final review I3: K on the deck, then J to a target: the plane flies on, it does not hang frozen in the air."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        land_and_stop_on_deck(page, "venom")
        page.keyboard.press("KeyK")
        page.keyboard.press("KeyJ")
        page.keyboard.type("münst")
        page.keyboard.press("Enter")
        cat = carrier(page)["cat"]
        flown = plane_sim(page, 1)
        b.close()
    assert cat is False, cat
    assert flown["v"] > 5 and flown["ground"] is False, flown
    assert errors == []


@needs_world
def test_letting_go_of_space_mid_stroke_does_not_stop_the_jet(server):
    """Final review M1: once the shuttle runs, it runs to the end of the stroke whatever the throttle does."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        land_and_stop_on_deck(page, "venom")
        page.keyboard.press("KeyK")
        plane_sim(page, 0.8, ["Space"])
        mid = plane(page)
        end = plane_sim(page, 5)   # Space let go
        b.close()
    assert mid["v"] > 5, mid
    assert end["ground"] is False and end["x"] > STERN_X + 267, end
    assert errors == []


@needs_world
def test_rolling_into_a_parked_jet_is_a_crash(server):
    """Final review M2: a ground roll into the island or a parked jet crashes (spec), it does not just damage."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        jump_into(page, "Venom (ready")
        before = plane(page)["crashes"]
        on_deck_pose(page, 185, agl=0, v=12, throttle=0)
        # parked jets sit at cross 8, the centre line is cross 0 -> roll at the jets' side
        plane_pose(page, x=STERN_X + 185 + 6, z=STERN_Z + 8, th=0, agl=0, v=12, throttle=0)
        end = plane_sim(page, 3)
        b.close()
    assert end["crashes"] == before + 1, end
    assert errors == []
