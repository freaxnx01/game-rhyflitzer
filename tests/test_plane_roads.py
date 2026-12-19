"""#1868: the Super Cub lands on and takes off from roads and motorways -- a wide carriageway forgives a bit of heading,
a narrow lane only its centreline; a lamp damages the plane, a building still crashes it back onto its stand.
The roads and the landing spots come out of data/world_hochrhein.json, so no coordinate is hand-copied here.
Real world with the measured terrain, so the roads lie at their own heights. Slow (Playwright): run in the foreground."""
import math
from functools import lru_cache

import pytest
from playwright.sync_api import sync_playwright

from test_plane import ARGS, FRAMES, THRESHOLD_07, WIND_ROUTE, WORLD, board, needs_world, plane, plane_pose, plane_sim

BOUNDS = {"x0": -4396, "x1": 4484, "z0": -2116, "z1": 5356}   # plane.js BOUNDS: past it the plane turns home by itself
CELL = 100          # m: the obstacle lookup grid
FREE = 8            # m from a road's centreline that must be free of anything solid (the plane's hitMargin is 3 m)
SOLID_PROPS = ("lamp", "hydrant")   # game.js PROP_SOLID: the only street props with a collider
APART = 12          # m: no second road may reach this close to the narrow road, or a miss would land on it instead


# the measured terrain is loaded here, unlike in test_plane: a road's own height decides whether a glide reaches
# it, and the stand-in terrain the blocked .mmh leaves behind drapes the roads over made-up hills
def open_page(p, server, errors=None):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720})
    if errors is not None:
        page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(WIND_ROUTE, lambda r: r.fulfill(status=404, body=""))   # #2183: no live reading -- a deterministic 07 takeoff
    page.goto(f"{server}/index.html?advent=0")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=600000)
    page.click("#startbtn", timeout=180000)
    return b, page


@lru_cache(maxsize=1)
def world():
    import json
    return json.loads(WORLD.read_text(encoding="utf-8"))


def inside(x, z, pad=50):
    return BOUNDS["x0"] + pad < x < BOUNDS["x1"] - pad and BOUNDS["z0"] + pad < z < BOUNDS["z1"] - pad


def bucketed(spots):
    """The (x, z, radius) spots in CELL-metre cells, so a clearance query only looks at its own neighbourhood."""
    grid = {}
    for x, z, radius in spots:
        grid.setdefault((int(x // CELL), int(z // CELL)), []).append((x, z, radius))
    return grid


@lru_cache(maxsize=1)
def walls():
    """Every building (as centre + radius) and every wood's outline point: what a flying plane crashes into."""
    return bucketed([(b["rect"][0], b["rect"][1], math.hypot(b["rect"][2], b["rect"][3]) / 2) for b in world()["buildings"]]
                    + [(x, z, 0.0) for f in world()["forests"] for x, z in f["ring"]])


@lru_cache(maxsize=1)
def everything_solid():
    """The walls plus the solid street props: nothing of this may stand where the plane is to land."""
    return bucketed([spot for cell in walls().values() for spot in cell]
                    + [(p["x"], p["z"], 0.0) for p in world()["props"] if p["kind"] in SOLID_PROPS])


def clearance(grid, x, z, reach=60):
    """Metres to the nearest spot in the grid, capped at reach."""
    cx, cz, span, best = int(x // CELL), int(z // CELL), int(reach // CELL) + 1, reach
    for i in range(cx - span, cx + span + 1):
        for j in range(cz - span, cz + span + 1):
            for ox, oz, radius in grid.get((i, j), ()):
                best = min(best, math.hypot(x - ox, z - oz) - radius)
    return best


def corridor_clear(seg, half):
    """The narrowest clearance along +-half metres of the segment's centreline."""
    return min(clearance(everything_solid(), seg["x"] + math.cos(seg["th"]) * t, seg["z"] + math.sin(seg["th"]) * t)
               for t in range(-int(half), int(half) + 1, 5))


def segment_distance(x, z, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    length2 = dx * dx + dz * dz
    u = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / length2)) if length2 else 0.0
    return math.hypot(x - (a[0] + dx * u), z - (a[1] + dz * u))


def nearest_other_road(seg):
    """Metres from the segment's midpoint to the pavement of any other road segment."""
    best = math.inf
    for r in world()["roads"]:
        for i in range(len(r["pts"]) - 1):
            if r["id"] == seg["id"] and i == seg["i"]:
                continue
            best = min(best, segment_distance(seg["x"], seg["z"], r["pts"][i], r["pts"][i + 1]) - r["w"] / 2)
    return best


def segments(matches, min_length):
    for r in world()["roads"]:
        if r["bridge"] or r["layer"] != 0 or not matches(r):
            continue
        for i in range(len(r["pts"]) - 1):
            (ax, az), (bx, bz) = r["pts"][i], r["pts"][i + 1]
            length = math.hypot(bx - ax, bz - az)
            x, z = (ax + bx) / 2, (az + bz) / 2
            if length < min_length or not inside(x, z):
                continue
            yield {"len": length, "x": x, "z": z, "th": math.atan2(bz - az, bx - ax), "w": r["w"], "id": r["id"], "i": i}


def clear_segments(matches, min_length, room):
    """The longest straight segments, longest first, with room metres of clear centreline either side of the midpoint."""
    found = [s for s in sorted(segments(matches, min_length), key=lambda s: -s["len"])
             if corridor_clear(s, min(room, s["len"] / 2)) > FREE]
    if not found:
        pytest.skip("no long, clear road segment in this world")
    return found[:8]


# the game's own road heights decide whether a glide reaches the tarmac: on a road that falls away as fast as the
# plane sinks it floats on and lands steeply, so the spot is picked in the page, from what skyGround really says
LEVEL = """([segs, reach]) => segs.find(s => {
  const hs = [];
  for (let t = -reach; t <= reach; t += 10) hs.push(window.__mm.skyGround(s.x + Math.cos(s.th) * t, s.z + Math.sin(s.th) * t));
  return Math.max(...hs) - Math.min(...hs) < 0.01 * 2 * reach;
}) || null"""


def level_spot(page, segs, reach=40):
    """The first candidate whose road surface stays under a 1 % grade over +-reach metres of the touchdown point."""
    seg = page.evaluate(LEVEL, [segs, reach])
    if seg is None:
        pytest.skip("no level stretch of road in this world")
    return seg


@lru_cache(maxsize=1)
def motorways():
    """Carriageways long enough to land on, roll out and take off again (14 m wide, so 15° of heading is forgiven)."""
    return clear_segments(lambda r: r["cls"] == "motorway", 400, 400)


@lru_cache(maxsize=1)
def narrow_roads():
    """5.5 m lanes, each far from any other road: 4 m off the centreline there is nothing else to land on."""
    found = [s for s in clear_segments(lambda r: r["w"] == 5.5, 150, 150) if nearest_other_road(s) > APART]
    if not found:
        pytest.skip("no lonely narrow road in this world")
    return found


@lru_cache(maxsize=1)
def lonely_lamp():
    """A street lamp with nothing else near it, so a plane at its height meets the lamp and nothing more."""
    lamps = [(round(clearance(walls(), p["x"], p["z"]), 1), p["x"], p["z"]) for p in world()["props"]
             if p["kind"] == "lamp" and inside(p["x"], p["z"])]
    free, x, z = max(lamps)
    assert free > 40, (free, x, z)
    return {"x": x, "z": z}


@lru_cache(maxsize=1)
def lonely_building():
    """The largest tall building with no street prop near it, so the plane meets the wall itself and crashes."""
    solid = [(p["x"], p["z"]) for p in world()["props"] if p["kind"] in SOLID_PROPS]
    houses = [(round(b["rect"][2] * b["rect"][3], 1), b["rect"][0], b["rect"][1], b["h"]) for b in world()["buildings"]
              if b["h"] >= 8 and inside(b["rect"][0], b["rect"][1])
              and all(math.hypot(b["rect"][0] - px, b["rect"][1] - pz) > 30 for px, pz in solid)]
    area, x, z, height = max(houses)
    assert area > 200 and height >= 8, (area, x, z, height)
    return {"x": x, "z": z}


def beside(seg, cross):
    """A point cross metres to the right of the segment's centreline (z south, so right is (-sin, cos))."""
    return seg["x"] - math.sin(seg["th"]) * cross, seg["z"] + math.cos(seg["th"]) * cross


# the strip test's approach, held lower: 25 m/s sinking 1.5 m/s from 1.2 m up, so the wheels are down before the
# lift thinning with the gliding plane's speed steepens the sink into a firm landing
def approach(page, x, z, th):
    plane_pose(page, x=x, z=z, agl=1.2, th=th, v=25, vy=-1.5, roll=0)
    return plane_sim(page, 4)


def damage_percent(page):
    return int(page.evaluate("() => document.getElementById('dmg').getAttribute('aria-valuenow')"))


@needs_world
def test_an_aligned_touchdown_on_the_motorway_lands_and_takes_off_again(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        seg = level_spot(page, motorways())
        landed = approach(page, seg["x"], seg["z"], seg["th"])
        rolled = plane_sim(page, 10, ["AltLeft"])
        up = plane_sim(page, 20, ["Space"])
        b.close()
    assert landed["last"] == "landed", landed
    assert landed["crashes"] == 0 and landed["ground"] is True, landed
    assert rolled["ground"] is True and rolled["v"] < 1, rolled   # braked to a stop on the carriageway
    assert up["ground"] is False and up["agl"] > 5, up
    assert errors == []


@needs_world
def test_a_touchdown_across_the_motorway_crashes_back_to_the_stand(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        board(page)
        seg = level_spot(page, motorways())
        crashed = approach(page, seg["x"], seg["z"], seg["th"] + 0.8)   # 46° across the carriageway
        b.close()
    assert crashed["last"] == "crash", crashed
    assert crashed["crashes"] == 1
    assert math.hypot(crashed["x"] - THRESHOLD_07[0], crashed["z"] - THRESHOLD_07[1]) < 2, crashed


@needs_world
def test_a_narrow_road_needs_its_centreline(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        board(page)
        seg = level_spot(page, narrow_roads())
        x, z = beside(seg, 4)
        missed = approach(page, x, z, seg["th"])
        landed = approach(page, seg["x"], seg["z"], seg["th"])
        b.close()
    assert missed["last"] == "crash", missed       # 4 m off a 5.5 m lane is the field beside it
    assert landed["last"] == "landed", landed
    assert landed["crashes"] == 1, landed          # only the miss crashed


@needs_world
def test_a_lamp_damages_the_flying_plane_and_a_building_still_crashes_it(server):
    lamp, house = lonely_lamp(), lonely_building()
    with sync_playwright() as p:
        b, page = open_page(p, server)
        board(page)
        page.evaluate(FRAMES)
        fresh, fresh_bar = plane(page), damage_percent(page)
        plane_pose(page, x=lamp["x"], z=lamp["z"], agl=3, th=0, v=25, throttle=1)
        hit = plane_sim(page, 0.2)
        page.evaluate(FRAMES)
        bar = damage_percent(page)
        plane_pose(page, x=house["x"], z=house["z"], agl=4, th=0, v=25, throttle=1)
        wall = plane_sim(page, 0.2)
        b.close()
    assert fresh["dmg"] == 0 and fresh_bar == 0, (fresh, fresh_bar)
    assert hit["dmg"] > 0 and hit["crashes"] == 0, hit     # the lamp damages the plane, it keeps flying
    assert hit["ground"] is False, hit
    assert bar == round(hit["dmg"] * 100), (bar, hit)      # the damage bar shows the plane's own damage
    assert wall["last"] == "crash", wall
    assert math.hypot(wall["x"] - THRESHOLD_07[0], wall["z"] - THRESHOLD_07[1]) < 2, wall
