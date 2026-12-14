"""#1151: bridge and underpass heights from swissTLM3D. One page load; every assertion reads the Hochrhein world against the
part-1 fixture (tests/fixtures/tlm_hochrhein_crossings.json, game heights: rail deck = TLM top of rail - 0.3)."""
import json
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
WORLD = ROOT / "data" / "world_hochrhein.json"
MMH = ROOT / "data" / "terrain_hochrhein.mmh"
FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "tlm_hochrhein_crossings.json").read_text(encoding="utf-8"))["crossings"]
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
DECK = 1.2            # UNDERPASS.deck: the stone box under the surface
TOL = 0.5             # AC-3: deck and road within 0.5 m of TLM
needs_world = pytest.mark.skipif(not (WORLD.exists() and MMH.exists()), reason="run pipeline/osm.py build and terrain.py first")
STEIN = (-888, 1206)
# crossings whose road passes under a deck farther from every tlmUnder sample than TLM_UNDER_REACH (8 m): the world data has no measured
# road height for them, the cut keeps its pre-TLM depth. test_uncovered_crossings_are_really_uncovered checks the exemption against the data.
UNCOVERED = [(-650, 1062), (-610, 1064), (-3996, 498)]
UNDER_REACH = 8
# #1416: the Fischingerbach centre line under the Mumpf rail decks (railBridges[2]/[3]), and the Sissle under railBridges[16]
FISCHINGERBACH = [(-3362.5, 744), (-3363.6, 740), (-3364.7, 736), (-3365.8, 732)]
SISSLE = (1688.0, 602)


def load(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=240000)
        page.wait_for_function("() => window.__mm && window.__mm.crossings && window.__mm.place", timeout=240000)
        page.click("#startbtn", timeout=180000)
        out = {"rail": page.evaluate("() => window.__mm.crossings()"), "road": page.evaluate("() => window.__mm.roadCrossings()"),
               "decks": page.evaluate("() => window.__mm.tlmDecks()"),
               "probe": {(-3412.1, 734.0): page.evaluate("() => window.__mm.probe(-3412.1, 734).terrain")}}   # #1649: the embankment 3 m south of the Ankengasse rail deck's west end
        for d in out["decks"]:
            (x0, z0), (x1, z1) = d["pts"][0], d["pts"][-1]
            d["ground"] = [page.evaluate(f"() => window.__mm.ground({x}, {z}, {h + 2})") for (x, z), h in (((x0, z0), d["h0"]), ((x1, z1), d["h1"]))]
        probe = lambda x, z: page.evaluate(f"() => window.__mm.probe({x}, {z}).terrain")
        out["streams"] = {"fischingerbach": [(z, probe(x, z), probe(x - 1.5, z), probe(x + 1.5, z), probe(x + 8, z)) for x, z in FISCHINGERBACH],
                          "sissle": probe(*SISSLE)}
        b.close()
    assert errors == [], errors
    return out


@pytest.fixture(scope="module")
def world(server):
    return load(server)


def game_at(world, f):
    """The game crossing within 3 m of a fixture crossing: (deck, road, clearance)."""
    best = min(world[f["kind"]], key=lambda c: math.hypot(c["x"] - f["x"], c["z"] - f["z"]))
    if math.hypot(best["x"] - f["x"], best["z"] - f["z"]) > 3:
        return None
    return best["deck"], best["deck"] - DECK - best["clearance"], best["clearance"]


@needs_world
def test_matched_crossings_follow_tlm(world):
    bad, n = [], 0
    for f in FIXTURE:
        if f["tlm"] is None:
            continue
        if any(math.hypot(f["x"] - x, f["z"] - z) < 3 for x, z in UNCOVERED):
            continue
        g = game_at(world, f)
        n += 1
        if g is None:
            bad.append((f["road"], round(f["x"]), round(f["z"]), "no game crossing")); continue
        deck, road, clearance = g
        if abs(deck - f["tlm"]["deck"]) > TOL or abs(road - f["tlm"]["road"]) > TOL or clearance < 3.0:
            bad.append((f["road"], round(f["x"]), round(f["z"]), f["tlm"], [round(deck, 2), round(road, 2), round(clearance, 2)]))
    print("matched crossings:", n)
    for b in bad:
        print("BAD", b)
    assert n > 0 and bad == [], bad


@needs_world
def test_koenigsweg_and_ankengasse(world):
    koenig = [c for c in world["rail"] if math.hypot(c["x"] - 4609, c["z"] - 5563) < 6]
    assert len(koenig) == 2 and all(c["capped"] is None for c in koenig), koenig   # #388: the track w56451841 goes on
    for f in FIXTURE:
        if f["road"] != "Ankengasse" or f["tlm"] is None:
            continue
        g = game_at(world, f)
        assert g is not None, f
        assert abs(g[0] - f["tlm"]["deck"]) <= TOL and abs(g[1] - f["tlm"]["road"]) <= TOL and g[2] >= 3.0, (f["kind"], f["x"], f["z"], f["tlm"], g)


@needs_world
def test_stein_has_no_dip(world):
    stein = [c for c in world["rail"] if math.hypot(c["x"] - STEIN[0], c["z"] - STEIN[1]) < 30]
    assert stein
    for c in stein:
        road = c["deck"] - DECK - c["clearance"]
        assert abs(road - 20.4) <= TOL, (c["x"], c["z"], road)


@needs_world
def test_rail_deck_ends_meet_the_ground(world):
    rails = [c for c in world["rail"] if c["tlm"]]
    assert rails and all(c["railGap"] < 0.3 for c in rails), [(c["x"], c["z"], c["railGap"]) for c in rails if c["railGap"] >= 0.3]
    decks, bad, grades = [d for d in world["decks"] if d["kind"] == "rail"], [], []
    for d in decks:
        for k, (h, ground) in enumerate(zip((d["h0"], d["h1"]), d["endGround"])):
            if abs(ground - h) > TOL:
                bad.append((d["id"], k, round(h, 2), round(ground, 2)))
        for a, b in (d["prof"][:2], d["prof"][-2:]):
            grades.append(abs(b[1] - a[1]) / max(b[0] - a[0], 1e-6))
    print("rail decks:", len(decks), "max end-blend grade:", round(max(grades), 3))
    assert decks and bad == [], bad


@needs_world
def test_road_deck_ends_have_no_step(world):
    decks, bad = [d for d in world["decks"] if d["kind"] == "road"], []
    for d in decks:
        for k, (h, ground) in enumerate(zip((d["h0"], d["h1"]), d["ground"])):
            if d["joint"][k]:   # joined only to another bridge piece (or to nothing): there is no bank road to meet, the deck keeps its TLM end height
                continue
            if abs(ground - h) >= 0.1:
                bad.append((d["id"], k, round(h, 3), round(ground, 3)))
    print("road decks:", len(decks))
    for b in bad:
        print("BAD", b)
    assert decks and bad == [], bad


@needs_world
def test_untouched_crossings_unchanged(world):
    # #1231 re-baselined three A3 bridges (Kaistenbergstrasse x2, the unnamed road at -873/1091): their generic decks are
    # seated on the approach carriageway, whose surface moved when the paired carriageways were clipped at the median
    # #1296 re-baselined six more: #1328 seats the A3 one-way twin decks (Kaistenbergstrasse x2, -873/1091 pair) on one shared
    # line; #1257's DGM1 moved the German-side roads (Fabrikstraße 4352, Murgtalstraße 4523)
    n, bad = 0, []
    for f in FIXTURE:
        if f["tlm"] is not None:
            continue
        g = game_at(world, f)
        n += 1
        b = f["before"]
        if g is None or abs(g[0] - b["deck"]) > 0.01 or abs(g[1] - b["road"]) > 0.01 or abs(g[2] - b["clearance"]) > 0.01:
            bad.append((f["road"], round(f["x"]), round(f["z"]), b, g and [round(v, 3) for v in g]))
    print("untouched crossings:", n)
    assert n > 0 and bad == [], bad


@needs_world
def test_uncovered_crossings_are_really_uncovered():
    """The exemption in test_matched_crossings_follow_tlm holds only while the world has no measured road height within reach."""
    pieces = [r for r in json.loads(WORLD.read_text(encoding="utf-8"))["roads"] if r.get("tlmUnder")]
    for x, z in UNCOVERED:
        d = min(math.hypot(u[0] - x, u[1] - z) for r in pieces for u in r["tlmUnder"])
        assert d > UNDER_REACH, ((x, z), d)


FOOTBRIDGE = "138786586"      # #1326: the path footbridge under the A3 at the Gartenstrasse (game x 3907.7 / z 4039.2)
A3_UNDERSIDE = 54.9
GARTENSTRASSE = (3907.7, 4039.2, 75)   # x, z, heading in degrees: the car drives up the footbridge here


@needs_world
def test_footbridge_under_the_a3_does_not_climb_into_the_deck(server):
    x0, z0, heading = GARTENSTRASSE
    dx, dz = math.sin(math.radians(heading)), -math.cos(math.radians(heading))
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=240000)
        page.wait_for_function("() => window.__mm && window.__mm.ground && window.__mm.tlmDecks", timeout=240000)
        page.click("#startbtn", timeout=180000)
        ground = [page.evaluate(f"() => window.__mm.ground({x0 + dx * s}, {z0 + dz * s}, 52.8)") for s in range(0, 11)]
        decks = page.evaluate("() => window.__mm.tlmDecks()")
        b.close()
    assert errors == [], errors
    print("\n#1326 ground along the footbridge:", [round(g, 2) for g in ground])
    assert all(51.7 <= g <= 52.9 for g in ground), ground      # the service road / footbridge, not the A3 deck (55.9-56.3)
    assert max(abs(q - p) for p, q in zip(ground, ground[1:])) <= 0.5, ground   # a path grade, no ramp into the deck
    for d in decks:
        if str(d["id"]) == FOOTBRIDGE:
            assert max(h for _, h in d["prof"]) < A3_UNDERSIDE, d["prof"]


@needs_world
def test_road_fit_leaves_the_ankengasse_rail_embankment_alone(world):
    """#1649: road 136754542's fit (ramped since #1275) cut 2.65 m into the embankment south of the deck end."""
    ground = world["probe"][(-3412.1, 734.0)]      # __mm.probe(-3412.1, 734).terrain
    assert ground > 25.5, ground                   # before #1275: 25.82; broken: 23.14


@needs_world
def test_streams_keep_their_bed_under_rail_decks(world):
    """#1416: the #1202 rail fill rose up to 22 m over the Fischingerbach (DTM ~8 m) and the ribbon climbed it."""
    rows = world["streams"]["fischingerbach"]
    for z, c, l, r, east in rows:
        assert c <= 10.5, (z, c)
        assert max(c, l, r) - min(c, l, r) <= 1.5, (z, c, l, r)
    z, c, _, _, east = next(row for row in rows if row[0] == 740)
    assert east >= c + 3, (z, c, east)   # the embankment is kept beside the channel
    assert world["streams"]["sissle"] <= 14.6, world["streams"]["sissle"]
